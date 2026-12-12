package io.pyahu.start.generation.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;

import io.pyahu.start.generation.domain.Baseline;
import io.pyahu.start.generation.domain.ProjectFile;
import io.pyahu.start.generation.domain.ProjectRecipe;
import io.pyahu.start.generation.domain.ProjectRequest;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.yaml.snakeyaml.LoaderOptions;
import org.yaml.snakeyaml.Yaml;
import org.yaml.snakeyaml.constructor.SafeConstructor;

/**
 * The Azure pipeline of a project runs the steps of its GitHub workflow (ADR 0010): for every combination, each step
 * that runs something on GitHub has a step of the same name on Azure, in the same order, with the same script once
 * the names of each CI are swapped. The steps Azure runs another way say why; the rest of the proof is
 * cmd/runworkflow, which runs the Azure steps in the Start workflow.
 */
class AzurePipelinesTest {

    private static final ClasspathTemplates templates = new ClasspathTemplates();
    private static final Baseline baseline = new ClasspathBaselines().active();
    private static final ProjectRecipe recipe = new ProjectRecipe(templates, new ClasspathChecklists(templates));
    private static final MustacheProjectWriter writer = new MustacheProjectWriter(templates);

    /** What each CI calls the same thing, GitHub's first. */
    private static final Map<String, String> NAMES = new LinkedHashMap<>();

    static {
        NAMES.put(".github/scripts/gradle-ci.sh", "ci/gradle-ci.sh");
        // Azure's Cache task takes a path, not an environment variable, so the cache lives in the pipeline workspace.
        NAMES.put("$HOME/.cache/pyahu-gradle", "$PIPELINE_WORKSPACE/pyahu-gradle");
        // The run, its attempt and the commit, for the quality report.
        NAMES.put(
                "-e CI -e GITHUB_ACTIONS -e GITHUB_SERVER_URL -e GITHUB_REPOSITORY -e GITHUB_RUN_ID"
                        + " -e GITHUB_RUN_ATTEMPT -e GITHUB_SHA",
                "-e CI -e TF_BUILD -e SYSTEM_COLLECTIONURI -e SYSTEM_TEAMPROJECT -e BUILD_BUILDID"
                        + " -e SYSTEM_JOBATTEMPT -e BUILD_SOURCEVERSION");
    }

    private static final Pattern MACRO = Pattern.compile("\\$\\(([A-Za-z_][A-Za-z0-9_.]*)\\)");

    /** Steps whose script differs on purpose, and why. */
    private static final Map<String, String> ADAPTED = Map.of(
            "Contract",
            "Azure Pipelines has no commit before a push and no pull request labels: the base is the target branch's"
                    + " merge base or the commit before, and a breaking change is approved by a run parameter or the"
                    + " commit trailer.",
            "Quality report",
            "Azure Pipelines takes a Markdown summary through the task.uploadsummary logging command.");

    static Stream<Map<String, String>> combinations() {
        return GenerationTest.defaults().stream()
                .flatMap(options -> Stream.of(options, with(options, Map.of("deploy", "helm"))))
                .map(options -> with(options, Map.of()));
    }

    @ParameterizedTest
    @MethodSource("combinations")
    void azureRunsTheStepsOfGitHub(Map<String, String> options) {
        Map<String, Object> workflow = yaml(file(options, ".github/workflows/ci.yml"));
        Map<String, Object> pipeline = yaml(file(with(options, Map.of("ci", "azure-devops")), "azure-pipelines.yml"));

        List<String> github = new ArrayList<>();
        Map<String, String> expected = new HashMap<>();
        for (Map<String, Object> step :
                steps(map(map(workflow.get("jobs")).get("build")).get("steps"))) {
            String uses = (String) step.getOrDefault("uses", "");
            String script;
            if (step.get("run") instanceof String run) {
                // GitHub runs bash with -eo pipefail and Azure does not: a script block on Azure sets them first.
                script = run.endsWith("\n") ? "set -eo pipefail\n" + run : run;
            } else if (uses.startsWith("docker://")) {
                script = "docker run --rm -v \"$PWD:/w\" -w /w " + uses.substring("docker://".length()) + " "
                        + map(step.get("with")).get("args");
            } else {
                // checkout, the dependency cache and the reports artifact: built-in steps of each CI.
                assertThat(uses).startsWith("actions/");
                continue;
            }
            for (Map.Entry<String, String> name : NAMES.entrySet()) {
                script = script.replace(name.getKey(), name.getValue());
            }
            String title = (String) step.get("name");
            github.add(title);
            expected.put(title, script.strip());
        }

        Map<String, Object> ci = map(
                steps(map(steps(pipeline.get("stages")).getFirst()).get("jobs")).getFirst());
        List<String> azure = new ArrayList<>();
        for (Map<String, Object> step : steps(ci.get("steps"))) {
            if (!(step.get("bash") instanceof String script)) {
                continue;
            }
            String title = (String) step.get("displayName");
            azure.add(title);
            // Azure expands $(Name.Part) and $(VARIABLE) before bash runs; scripts read the environment instead.
            Matcher macro = MACRO.matcher(script);
            while (macro.find()) {
                String name = macro.group(1);
                assertThat(name.contains(".")
                                || map(pipeline.get("variables")).keySet().stream()
                                        .anyMatch(v -> v.equalsIgnoreCase(name)))
                        .as(title + " uses the macro $(" + name + ")")
                        .isFalse();
            }
            assertThat(expected)
                    .as("an Azure step without a GitHub twin: " + title)
                    .containsKey(title);
            if (!ADAPTED.containsKey(title)) {
                assertThat(script.strip()).as(title).isEqualTo(expected.get(title));
            }
        }
        assertThat(azure).as("the same steps in the same order").containsExactlyElementsOf(github);

        // The same images and pins, under the same names.
        Map<String, Object> env = map(workflow.get("env"));
        Map<String, Object> variables = map(pipeline.get("variables"));
        env.forEach((name, value) -> assertThat(variables).as(name).containsEntry(name, value));
    }

    private static Map<String, String> with(Map<String, String> options, Map<String, String> more) {
        Map<String, String> all = new HashMap<>(options);
        all.putAll(more);
        return all;
    }

    private static String file(Map<String, String> options, String path) {
        return writer.files(recipe.describe(ProjectRequest.of(options), baseline)).stream()
                .filter(f -> f.path().equals(path))
                .findFirst()
                .flatMap(ProjectFile::text)
                .orElseThrow();
    }

    private static Map<String, Object> yaml(String text) {
        return new Yaml(new SafeConstructor(new LoaderOptions())).load(text);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> map(Object value) {
        return (Map<String, Object>) value;
    }

    /** The steps of a list, leaving out the conditional insertions (${{ if }}) the publish stage adds. */
    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> steps(Object value) {
        return ((List<Map<String, Object>>) value)
                .stream()
                        .filter(step -> step.keySet().stream().noneMatch(k -> k.startsWith("${{")))
                        .toList();
    }
}
