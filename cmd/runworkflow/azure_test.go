package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func writePipeline(t *testing.T, text string) string {
	t.Helper()
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "azure-pipelines.yml"), []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
	return dir
}

const jobOfStage = `stages:
  - stage: ci
    jobs:
      - job: build
        steps:
`

func TestAzureRunsBashStepsAndSkipsTheTasksThatOnlyCacheOrPublish(t *testing.T) {
	dir := writePipeline(t, jobOfStage+`          - checkout: self
          - task: Cache@2
            inputs: {key: k, path: p}
          - bash: printf "$TF_BUILD $BUILD_BUILDID" > marker
            displayName: Mark
          - task: PublishPipelineArtifact@1
            inputs: {targetPath: build, artifact: reports}
`)
	if err := runAzure(dir, "azure-pipelines.yml", "ci", "build", ""); err != nil {
		t.Fatal(err)
	}
	if content, err := os.ReadFile(filepath.Join(dir, "marker")); err != nil || string(content) != "True 1" {
		t.Fatalf("the bash step did not run as an agent would: %v %q", err, content)
	}
}

func TestAzureRefusesWhatItCannotRunTheSameWay(t *testing.T) {
	for _, tc := range []struct{ name, steps, want string }{
		{"another task", "          - task: AzureCLI@2\n", "unsupported task"},
		{"a macro in a script", "          - bash: echo $(Build.SourceVersion)\n", "macro $(Build.SourceVersion)"},
		{"a macro of a pipeline variable", "          - bash: echo $(jdk_image)\n", "macro $(jdk_image)"},
		{"a template in a script", "          - bash: echo ${{ variables.X }}\n", "template expressions"},
		{"another condition", "          - ${{ if eq(variables.X, 'y') }}:\n              - bash: true\n", "template expression not supported"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			err := runAzure(writePipeline(t, "variables:\n  JDK_IMAGE: x\n"+jobOfStage+tc.steps), "azure-pipelines.yml", "ci", "build", "")
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("want an error with %q, got %v", tc.want, err)
			}
		})
	}
}

// Azure expands $(name) only when a variable has that name, so a command substitution runs as bash wrote it.
func TestAzureLeavesCommandSubstitutionToBash(t *testing.T) {
	dir := writePipeline(t, "variables:\n  JDK_IMAGE: x\n"+jobOfStage+"          - bash: f=$(mktemp) && test -f \"$f\" && touch ran\n")
	if err := runAzure(dir, "azure-pipelines.yml", "ci", "build", ""); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, "ran")); err != nil {
		t.Fatal("the command substitution did not run")
	}
}

func TestAzureInsertsStepsOnlyWhenTheirVariableIsSet(t *testing.T) {
	for _, set := range []bool{false, true} {
		value := `""`
		if set {
			value = "registry"
		}
		dir := writePipeline(t, "variables:\n  REGISTRY_CONNECTION: "+value+"\n"+jobOfStage+
			"          - ${{ if ne(variables.REGISTRY_CONNECTION, '') }}:\n              - bash: touch inserted\n")
		if err := runAzure(dir, "azure-pipelines.yml", "ci", "build", ""); err != nil {
			t.Fatal(err)
		}
		if _, err := os.Stat(filepath.Join(dir, "inserted")); (err == nil) != set {
			t.Fatalf("variable set %v, step ran %v", set, err == nil)
		}
	}
}

func TestAzureGivesAStepItsParametersAsTheServiceWould(t *testing.T) {
	dir := writePipeline(t, "parameters:\n  - name: allowBreakingChange\n    type: boolean\n    default: false\n"+jobOfStage+
		"          - bash: printf \"$ALLOW\" > marker\n            env:\n              ALLOW: ${{ parameters.allowBreakingChange }}\n")
	if err := runAzure(dir, "azure-pipelines.yml", "ci", "build", ""); err != nil {
		t.Fatal(err)
	}
	if content, _ := os.ReadFile(filepath.Join(dir, "marker")); string(content) != "False" {
		t.Fatalf("want False, as a template expression renders a boolean, got %q", content)
	}
}

// An agent runs a bash step without -e: a script that must stop at the first failure sets it, which
// AzurePipelinesTest requires of every script block.
func TestAzureBashHasNoErrexitOfItsOwn(t *testing.T) {
	dir := writePipeline(t, jobOfStage+"          - bash: |\n              false\n              touch reached\n")
	if err := runAzure(dir, "azure-pipelines.yml", "ci", "build", ""); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, "reached")); err != nil {
		t.Fatal("the line after a failure did not run, unlike on an agent")
	}
	dir = writePipeline(t, jobOfStage+"          - bash: |\n              set -eo pipefail\n              false\n              touch reached\n")
	if err := runAzure(dir, "azure-pipelines.yml", "ci", "build", ""); err == nil {
		t.Fatal("set -e did not stop the step")
	}
}

func TestAzureSchemaIsCheckedAfterTheTemplatesExpand(t *testing.T) {
	schema := filepath.Join(t.TempDir(), "schema.json")
	// A pipeline is stages of jobs of steps; a step is a bash script or a task with its typed inputs.
	err := os.WriteFile(schema, []byte(`{
  "type": "object", "required": ["stages"],
  "properties": {"variables": {"type": "object"}, "stages": {"type": "array", "items": {"type": "object",
    "properties": {"jobs": {"type": "array", "items": {"type": "object", "properties": {"steps": {"type": "array",
      "items": {"type": "object", "additionalProperties": false, "properties": {
        "bash": {"type": "string"}, "displayName": {"type": "string"}, "continueOnError": {"type": "boolean"}}}}}}}}}}}
}`), 0o644)
	if err != nil {
		t.Fatal(err)
	}
	good := "variables:\n  REGISTRY_CONNECTION: \"\"\n" + jobOfStage +
		"          - bash: true\n            continueOnError: true\n" +
		"          - ${{ if ne(variables.REGISTRY_CONNECTION, '') }}:\n              - bash: true\n"
	if err := runAzure(writePipeline(t, good), "azure-pipelines.yml", "ci", "build", schema); err != nil {
		t.Fatalf("a valid pipeline was refused: %v", err)
	}
	// The inserted step is checked although the variable is empty in the file.
	bad := strings.Replace(good, "              - bash: true\n", "              - bassh: true\n", 1)
	err = runAzure(writePipeline(t, bad), "azure-pipelines.yml", "ci", "build", schema)
	if err == nil || !strings.Contains(err.Error(), "bassh") {
		t.Fatalf("want the inserted step's typo, got %v", err)
	}
}
