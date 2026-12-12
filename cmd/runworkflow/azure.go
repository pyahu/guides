package main

// Azure Pipelines (ADR 0010): the stage and job of a generated azure-pipelines.yml, run on this machine as an agent
// would run them, after an optional check against the schema Azure DevOps publishes. Like the GitHub mode it runs what
// the templates use and refuses anything else: bash steps, the checkout, and the built-in tasks that only cache or
// publish (skipped locally), and a conditional insertion on whether a variable is set.

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/santhosh-tekuri/jsonschema/v6"
	"go.yaml.in/yaml/v3"
)

// skippedTasks are the built-in tasks a generated pipeline uses that only cache or publish; every build step still
// runs without them.
var skippedTasks = map[string]string{
	"Cache@2":                   "Azure dependency cache; every build step still runs",
	"PublishTestResults@2":      "Azure test results; the JUnit files stay in build/test-results",
	"PublishPipelineArtifact@1": "Azure artifact; the files stay in build/",
}

// ${{ if ne(variables.NAME, ”) }}: insert the items below when a variable is set.
const ifVariableSetText = `\$\{\{ *if ne\(variables\.([A-Za-z_][A-Za-z0-9_]*), *''\) *\}\}`

var (
	ifVariableSet = regexp.MustCompile(`^` + ifVariableSetText + `$`)
	// The same condition anywhere in a file.
	ifVariableSetAnywhere = regexp.MustCompile(ifVariableSetText)
	// ${{ parameters.NAME }} or ${{ variables.NAME }} as a whole value.
	templateValue = regexp.MustCompile(`^\$\{\{ *(parameters|variables)\.([A-Za-z_][A-Za-z0-9_]*) *\}\}$`)
	// $(Name) or $(Name.Part): Azure's macro syntax, which this runner does not expand. Scripts read the environment.
	macro = regexp.MustCompile(`\$\(([A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)*)\)`)
)

type pipeline struct {
	Parameters []struct {
		Name    string `yaml:"name"`
		Default any    `yaml:"default"`
	} `yaml:"parameters"`
	Variables map[string]string `yaml:"variables"`
	Stages    []yaml.Node       `yaml:"stages"`
}

type azureStage struct {
	Stage string      `yaml:"stage"`
	Jobs  []yaml.Node `yaml:"jobs"`
}

type azureJob struct {
	Job   string      `yaml:"job"`
	Steps []yaml.Node `yaml:"steps"`
}

type azureStep struct {
	Bash        string            `yaml:"bash"`
	Checkout    string            `yaml:"checkout"`
	Task        string            `yaml:"task"`
	DisplayName string            `yaml:"displayName"`
	Env         map[string]string `yaml:"env"`
}

// runAzure runs one job of one stage of an Azure pipeline in dir.
func runAzure(dir, file, stageName, jobName, schema string) error {
	abs, err := filepath.Abs(dir)
	if err != nil {
		return err
	}
	b, err := os.ReadFile(filepath.Join(abs, file))
	if err != nil {
		return err
	}
	var p pipeline
	if err := yaml.Unmarshal(b, &p); err != nil {
		return fmt.Errorf("%s: %w", file, err)
	}
	values := map[string]string{}
	for _, param := range p.Parameters {
		values["parameters."+param.Name] = azureString(param.Default)
	}
	for k, v := range p.Variables {
		if strings.Contains(v, "$(") || strings.Contains(v, "${{") {
			return fmt.Errorf("variable %s: expressions are not supported: %q", k, v)
		}
		values["variables."+k] = v
	}
	if schema != "" {
		if err := validateExpanded(b, schema, values); err != nil {
			return fmt.Errorf("%s: %w", file, err)
		}
		fmt.Printf("%s: valid against %s, as generated and with every conditional part in\n", file, schema)
	}
	job, err := findJob(p, stageName, jobName, values)
	if err != nil {
		return fmt.Errorf("%s: %w", file, err)
	}
	steps, err := expand(job.Steps, values)
	if err != nil {
		return err
	}
	base := merge(predefined(abs), p.Variables)
	for i, s := range steps {
		label := s.DisplayName
		if label == "" {
			label = s.Task + s.Checkout
		}
		fmt.Printf("##[group]step %d: %s\n", i+1, label)
		err := runAzureStep(abs, s, base, values)
		fmt.Println("##[endgroup]")
		if err != nil {
			return fmt.Errorf("step %d (%s): %w", i+1, label, err)
		}
	}
	return nil
}

func findJob(p pipeline, stageName, jobName string, values map[string]string) (azureJob, error) {
	stages, err := expandNodes(p.Stages, values)
	if err != nil {
		return azureJob{}, err
	}
	for _, n := range stages {
		var s azureStage
		if err := n.Decode(&s); err != nil {
			return azureJob{}, err
		}
		if s.Stage != stageName {
			continue
		}
		jobs, err := expandNodes(s.Jobs, values)
		if err != nil {
			return azureJob{}, err
		}
		for _, jn := range jobs {
			var j azureJob
			if err := jn.Decode(&j); err != nil {
				return azureJob{}, err
			}
			if j.Job == jobName {
				return j, nil
			}
		}
	}
	return azureJob{}, fmt.Errorf("no job %s in stage %s", jobName, stageName)
}

// expandNodes resolves conditional insertions: an item whose only key is ${{ if ne(variables.X, ”) }} stands for its
// items when X is set, and for nothing otherwise.
func expandNodes(nodes []yaml.Node, values map[string]string) ([]yaml.Node, error) {
	var out []yaml.Node
	for _, n := range nodes {
		if n.Kind == yaml.MappingNode && len(n.Content) == 2 && strings.HasPrefix(n.Content[0].Value, "${{") {
			m := ifVariableSet.FindStringSubmatch(n.Content[0].Value)
			if m == nil {
				return nil, fmt.Errorf("template expression not supported: %q", n.Content[0].Value)
			}
			if values["variables."+m[1]] == "" {
				continue
			}
			items := make([]yaml.Node, 0, len(n.Content[1].Content))
			for _, item := range n.Content[1].Content {
				items = append(items, *item)
			}
			inner, err := expandNodes(items, values)
			if err != nil {
				return nil, err
			}
			out = append(out, inner...)
			continue
		}
		out = append(out, n)
	}
	return out, nil
}

func expand(nodes []yaml.Node, values map[string]string) ([]azureStep, error) {
	expanded, err := expandNodes(nodes, values)
	if err != nil {
		return nil, err
	}
	steps := make([]azureStep, 0, len(expanded))
	for _, n := range expanded {
		var s azureStep
		if err := n.Decode(&s); err != nil {
			return nil, err
		}
		steps = append(steps, s)
	}
	return steps, nil
}

func runAzureStep(dir string, s azureStep, base, values map[string]string) error {
	switch {
	case s.Checkout != "":
		fmt.Println("skipped: the project is already on disk")
		return nil
	case s.Task != "":
		why, ok := skippedTasks[s.Task]
		if !ok {
			return fmt.Errorf("unsupported task %q", s.Task)
		}
		fmt.Println("skipped:", why)
		return nil
	case s.Bash != "":
		if strings.Contains(s.Bash, "${{") {
			return fmt.Errorf("template expressions are not supported in a script: %q", s.Bash)
		}
		if m := macroIn(s.Bash, values); m != "" {
			return fmt.Errorf("macro %s is not supported in a script; read the environment variable instead", m)
		}
		env := map[string]string{}
		for k, v := range s.Env {
			resolved, err := resolve(v, values)
			if err != nil {
				return fmt.Errorf("env %s: %w", k, err)
			}
			env[k] = resolved
		}
		// What the agent runs for a bash step: no -e and no pipefail unless the script sets them.
		cmd := exec.Command("bash", "--noprofile", "--norc", "-c", s.Bash)
		return execute(cmd, dir, merge(base, env))
	default:
		return fmt.Errorf("unsupported step")
	}
}

// macroIn finds a macro Azure would expand before the script runs: a dotted name, which is always a predefined
// variable such as $(Build.SourceVersion), or the name of a variable the pipeline defines. Azure leaves any other
// $(name) as it is, so bash still runs a command substitution such as $(mktemp).
func macroIn(script string, values map[string]string) string {
	for _, m := range macro.FindAllStringSubmatch(script, -1) {
		if strings.Contains(m[1], ".") {
			return m[0]
		}
		for k := range values {
			if strings.HasPrefix(k, "variables.") && strings.EqualFold(strings.TrimPrefix(k, "variables."), m[1]) {
				return m[0]
			}
		}
	}
	return ""
}

func resolve(v string, values map[string]string) (string, error) {
	if !strings.Contains(v, "${{") && !strings.Contains(v, "$(") {
		return v, nil
	}
	m := templateValue.FindStringSubmatch(v)
	if m == nil {
		return "", fmt.Errorf("expression not supported: %q", v)
	}
	value, ok := values[m[1]+"."+m[2]]
	if !ok {
		return "", fmt.Errorf("no %s %s", m[1], m[2])
	}
	return value, nil
}

// azureString renders a parameter's default as a template expression gives it: booleans as True and False.
func azureString(v any) string {
	switch t := v.(type) {
	case bool:
		if t {
			return "True"
		}
		return "False"
	case nil:
		return ""
	case string:
		return t
	default:
		return fmt.Sprint(t)
	}
}

// predefined gives the variables an agent sets that the generated pipeline reads, for a first push to main. The
// workspace holds the Gradle cache; it defaults to ~/.cache, so a local run shares the GitHub mode's cache.
func predefined(dir string) map[string]string {
	workspace := os.Getenv("PIPELINE_WORKSPACE")
	if workspace == "" {
		home, _ := os.UserHomeDir()
		workspace = filepath.Join(home, ".cache")
	}
	commit := ""
	if out, err := exec.Command("git", "-C", dir, "rev-parse", "HEAD").Output(); err == nil {
		commit = strings.TrimSpace(string(out))
	}
	return map[string]string{
		"TF_BUILD":             "True",
		"BUILD_BUILDID":        "1",
		"SYSTEM_JOBATTEMPT":    "1",
		"BUILD_SOURCEVERSION":  commit,
		"BUILD_SOURCEBRANCH":   "refs/heads/main",
		"SYSTEM_COLLECTIONURI": "https://dev.azure.com/runworkflow/",
		"SYSTEM_TEAMPROJECT":   "local run",
		"PIPELINE_WORKSPACE":   workspace,
	}
}

// asStrings turns a YAML document into maps, lists and the text of each scalar.
func asStrings(n *yaml.Node) any {
	switch n.Kind {
	case yaml.DocumentNode:
		return asStrings(n.Content[0])
	case yaml.MappingNode:
		m := make(map[string]any, len(n.Content)/2)
		for i := 0; i+1 < len(n.Content); i += 2 {
			m[n.Content[i].Value] = asStrings(n.Content[i+1])
		}
		return m
	case yaml.SequenceNode:
		l := make([]any, 0, len(n.Content))
		for _, item := range n.Content {
			l = append(l, asStrings(item))
		}
		return l
	case yaml.AliasNode:
		return asStrings(n.Alias)
	default:
		return n.Value
	}
}

// scalarText is the text a typed scalar of the schema stands for, as the service parses it.
var scalarText = map[string]string{
	"boolean": `^(?i:true|false|y|yes|n|no|on|off)$`,
	"integer": `^-?[0-9]+$`,
	"number":  `^-?[0-9]+(\.[0-9]+)?$`,
}

// textScalars makes the schema read every scalar as text, as the service does: most of Azure's schema already says
// "true" for a boolean, but some task inputs and step fields are typed as JSON booleans or numbers, which the editor
// coerces. A typed scalar becomes a string with the pattern of that type.
func textScalars(v any) {
	switch t := v.(type) {
	case map[string]any:
		if kind, ok := t["type"].(string); ok {
			if pattern, typed := scalarText[kind]; typed {
				t["type"] = "string"
				if _, has := t["pattern"]; !has {
					t["pattern"] = pattern
				}
			}
		}
		for _, child := range t {
			textScalars(child)
		}
	case []any:
		for _, child := range t {
			textScalars(child)
		}
	}
}

// validateExpanded checks the pipeline as Azure DevOps does, after it expands the template expressions: once with
// the variables as the file sets them, once with every variable a conditional insertion tests set, so the parts a
// team turns on are checked too.
func validateExpanded(pipelineYAML []byte, schemaFile string, values map[string]string) error {
	on := map[string]string{}
	for k, v := range values {
		on[k] = v
	}
	for _, m := range ifVariableSetAnywhere.FindAllStringSubmatch(string(pipelineYAML), -1) {
		on["variables."+m[1]] = "set-for-validation"
	}
	for _, v := range []map[string]string{values, on} {
		var root yaml.Node
		if err := yaml.Unmarshal(pipelineYAML, &root); err != nil {
			return err
		}
		expanded, err := expandTemplate(&root, v)
		if err != nil {
			return err
		}
		if err := validate(expanded, schemaFile); err != nil {
			return err
		}
	}
	return nil
}

// expandTemplate resolves conditional insertions and whole-value expressions, as the service does before it
// validates a pipeline.
func expandTemplate(n *yaml.Node, values map[string]string) (*yaml.Node, error) {
	switch n.Kind {
	case yaml.DocumentNode, yaml.MappingNode:
		for i, child := range n.Content {
			expanded, err := expandTemplate(child, values)
			if err != nil {
				return nil, err
			}
			n.Content[i] = expanded
		}
	case yaml.SequenceNode:
		items := make([]yaml.Node, 0, len(n.Content))
		for _, item := range n.Content {
			items = append(items, *item)
		}
		kept, err := expandNodes(items, values)
		if err != nil {
			return nil, err
		}
		n.Content = n.Content[:0]
		for i := range kept {
			expanded, err := expandTemplate(&kept[i], values)
			if err != nil {
				return nil, err
			}
			n.Content = append(n.Content, expanded)
		}
	case yaml.ScalarNode:
		if strings.Contains(n.Value, "${{") {
			v, err := resolve(n.Value, values)
			if err != nil {
				return nil, err
			}
			n.Value = v
		}
	}
	return n, nil
}

// validate checks an expanded pipeline against the JSON schema Azure DevOps publishes for YAML pipelines.
func validate(root *yaml.Node, schemaFile string) error {
	// The service reads every scalar as a string, and its schema says so: true is "true", 30 is "30".
	j, err := json.Marshal(asStrings(root))
	if err != nil {
		return err
	}
	instance, err := jsonschema.UnmarshalJSON(bytes.NewReader(j))
	if err != nil {
		return err
	}
	sb, err := os.ReadFile(schemaFile)
	if err != nil {
		return err
	}
	schemaDoc, err := jsonschema.UnmarshalJSON(bytes.NewReader(sb))
	if err != nil {
		return fmt.Errorf("%s: %w", schemaFile, err)
	}
	textScalars(schemaDoc)
	c := jsonschema.NewCompiler()
	const url = "https://runworkflow.local/azure-pipelines.schema.json"
	if err := c.AddResource(url, schemaDoc); err != nil {
		return err
	}
	sch, err := c.Compile(url)
	if err != nil {
		return fmt.Errorf("%s: %w", schemaFile, err)
	}
	return sch.Validate(instance)
}
