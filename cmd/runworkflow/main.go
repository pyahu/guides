// Command runworkflow runs one job of a generated project's GitHub Actions workflow on this machine, so CI proves
// the workflow a user gets instead of a copy of it.
//
//	go run ./cmd/runworkflow -dir orders [-workflow .github/workflows/ci.yml] [-job build]
//	go run ./cmd/runworkflow -format azure -dir orders [-schema service-schema.json]
//
// It runs what the project templates use and refuses anything else, so a new kind of step cannot pass untested:
// run steps with bash, docker:// actions, checkout (already on disk), and optional GitHub dependency caches
// (skipped locally; builds still run). Expressions (${{ }}) are refused in executed commands. In a step's env, the
// run is a first push: an expression that reads only the triggering event is empty, and contains() on it is false.
package main

import (
	"flag"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	"go.yaml.in/yaml/v3"
)

type workflow struct {
	Env  map[string]string `yaml:"env"`
	Jobs map[string]job    `yaml:"jobs"`
}

type job struct {
	Env   map[string]string `yaml:"env"`
	Steps []step            `yaml:"steps"`
}

type step struct {
	Name string            `yaml:"name"`
	Run  string            `yaml:"run"`
	Uses string            `yaml:"uses"`
	With map[string]string `yaml:"with"`
	Env  map[string]string `yaml:"env"`
}

func main() {
	dir := flag.String("dir", ".", "the generated project")
	format := flag.String("format", "github", "github for GitHub Actions, azure for Azure Pipelines (azure.go)")
	file := flag.String("workflow", "", "the workflow, relative to -dir: .github/workflows/ci.yml or azure-pipelines.yml")
	jobName := flag.String("job", "build", "the job to run")
	stage := flag.String("stage", "ci", "azure: the stage of the job")
	schema := flag.String("schema", "", "azure: validate the pipeline against this JSON schema first")
	flag.Parse()
	var err error
	switch *format {
	case "github":
		err = run(*dir, or(*file, ".github/workflows/ci.yml"), *jobName)
	case "azure":
		err = runAzure(*dir, or(*file, "azure-pipelines.yml"), *stage, *jobName, *schema)
	default:
		err = fmt.Errorf("unknown format %q", *format)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "runworkflow:", err)
		os.Exit(1)
	}
}

func run(dir, file, jobName string) error {
	abs, err := filepath.Abs(dir)
	if err != nil {
		return err
	}
	b, err := os.ReadFile(filepath.Join(abs, file))
	if err != nil {
		return err
	}
	var w workflow
	if err := yaml.Unmarshal(b, &w); err != nil {
		return fmt.Errorf("%s: %w", file, err)
	}
	j, ok := w.Jobs[jobName]
	if !ok {
		return fmt.Errorf("%s: no job %s", file, jobName)
	}
	for i, s := range j.Steps {
		label := s.Name
		if label == "" {
			label = s.Uses
		}
		fmt.Printf("::group::step %d: %s\n", i+1, label)
		stepEnv, err := firstPush(s.Env)
		if err != nil {
			fmt.Println("::endgroup::")
			return fmt.Errorf("step %d (%s): %w", i+1, label, err)
		}
		s.Env = stepEnv
		env := merge(w.Env, j.Env, s.Env)
		if err := runStep(abs, s, env); err != nil {
			fmt.Println("::endgroup::")
			return fmt.Errorf("step %d (%s): %w", i+1, label, err)
		}
		fmt.Println("::endgroup::")
	}
	return nil
}

var (
	// ${{ github.event.a || github.event.b }}: the event's fields, none of which a first push has.
	eventFields = regexp.MustCompile(`^\$\{\{ *github\.event\.[a-z_.]+( *\|\| *github\.event\.[a-z_.]+)* *\}\}$`)
	// ${{ contains(github.event.x.*.name, 'label') }}: no pull request, so no label.
	eventContains = regexp.MustCompile(`^\$\{\{ *contains\(github\.event\.[a-z_.*]+, *'[^']*'\) *\}\}$`)
)

// firstPush resolves the expressions of a step's env as GitHub would for the first push of a repository.
func firstPush(env map[string]string) (map[string]string, error) {
	out := map[string]string{}
	for k, v := range env {
		switch {
		case !strings.Contains(v, "${{"):
			out[k] = v
		case eventFields.MatchString(v):
			out[k] = ""
		case eventContains.MatchString(v):
			out[k] = "false"
		default:
			return nil, fmt.Errorf("env %s: expression not supported: %q", k, v)
		}
	}
	return out, nil
}

func runStep(dir string, s step, env map[string]string) error {
	for _, text := range append([]string{s.Run, s.With["args"]}, values(s.Env)...) {
		if strings.Contains(text, "${{") {
			return fmt.Errorf("expressions are not supported: %q", text)
		}
	}
	switch {
	case s.Run != "":
		// What GitHub runs for a bash step on Linux.
		cmd := exec.Command("bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", s.Run)
		return execute(cmd, dir, env)
	case strings.HasPrefix(s.Uses, "actions/checkout@"):
		fmt.Println("skipped: the project is already on disk")
		return nil
	case strings.HasPrefix(s.Uses, "actions/cache@"):
		fmt.Println("skipped: GitHub dependency cache; every build step still runs")
		return nil
	case strings.HasPrefix(s.Uses, "actions/upload-artifact@"):
		fmt.Println("skipped: GitHub artifact upload; the reports stay in build/reports")
		return nil
	case strings.HasPrefix(s.Uses, "docker://"):
		for k := range s.With {
			if k != "args" {
				return fmt.Errorf("with.%s is not supported", k)
			}
		}
		args := []string{"run", "--rm", "-v", dir + ":/github/workspace", "-w", "/github/workspace"}
		for _, k := range sortedKeys(env) {
			args = append(args, "-e", k+"="+env[k])
		}
		args = append(args, strings.TrimPrefix(s.Uses, "docker://"))
		args = append(args, strings.Fields(s.With["args"])...)
		return execute(exec.Command("docker", args...), dir, env)
	default:
		return fmt.Errorf("unsupported step: uses %q", s.Uses)
	}
}

func execute(cmd *exec.Cmd, dir string, env map[string]string) error {
	cmd.Dir = dir
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	cmd.Env = os.Environ()
	for _, k := range sortedKeys(env) {
		cmd.Env = append(cmd.Env, k+"="+env[k])
	}
	return cmd.Run()
}

func or(value, fallback string) string {
	if value == "" {
		return fallback
	}
	return value
}

func merge(maps ...map[string]string) map[string]string {
	out := map[string]string{}
	for _, m := range maps {
		for k, v := range m {
			out[k] = v
		}
	}
	return out
}

func values(m map[string]string) []string {
	var out []string
	for _, k := range sortedKeys(m) {
		out = append(out, m[k])
	}
	return out
}

func sortedKeys(m map[string]string) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}
