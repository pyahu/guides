package io.pyahu.start.generation.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;

import io.pyahu.start.generation.domain.Baseline;
import io.pyahu.start.generation.domain.MonorepoRequest;
import io.pyahu.start.generation.domain.ProjectFile;
import io.pyahu.start.generation.domain.ProjectRecipe;
import io.pyahu.start.generation.domain.ProjectRequest;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;

/**
 * A project asked for without the delivery options is the project the generator gave before them (ADR 0010):
 * services/start/defaults.sha256 holds the hash of every default project's files. The Agent Skill is left out: it is
 * skills/ copied as it is (ADR 0009), which GenerationTest checks byte for byte, and changes with the text of a guide or
 * of the release notes. With {@code -Ddefaults.write=true} (./gradlew :start:regenerateDefaults) the file is written
 * again, for a change that is meant to reach every project, such as a new baseline.
 */
class DefaultsTest {

    private static final Path ROOT =
            Path.of(System.getProperty("repository.root", "../..")).toAbsolutePath();
    private static final Path FILE = ROOT.resolve("services/start/defaults.sha256");
    private static final boolean WRITE = Boolean.getBoolean("defaults.write");

    private static final ClasspathTemplates templates = new ClasspathTemplates();
    private static final Baseline baseline = new ClasspathBaselines().active();
    private static final ProjectRecipe recipe = new ProjectRecipe(templates, new ClasspathChecklists(templates));
    private static final MustacheProjectWriter writer = new MustacheProjectWriter(templates);

    @Test
    void withoutTheDeliveryOptionsEveryZipIsTheOneBefore() throws IOException {
        Map<String, String> hashes = new TreeMap<>();
        for (Map<String, String> options : GenerationTest.defaults()) {
            hashes.put(label(options), hash(writer.files(recipe.describe(ProjectRequest.of(options), baseline))));
        }
        for (Map<String, String> options : monorepos()) {
            hashes.put(label(options), hash(writer.files(recipe.describe(MonorepoRequest.of(options), baseline))));
        }
        String actual = hashes.entrySet().stream()
                        .map(e -> e.getValue() + "  " + e.getKey())
                        .collect(Collectors.joining("\n"))
                + "\n";
        if (WRITE) {
            Files.writeString(FILE, header() + actual, StandardCharsets.UTF_8);
        }
        List<String> expected = new ArrayList<>();
        for (String line : Files.readAllLines(FILE, StandardCharsets.UTF_8)) {
            if (!line.startsWith("#") && !line.isBlank()) {
                expected.add(line);
            }
        }
        assertThat(actual.lines().toList())
                .as("a default project changed; ./gradlew :start:regenerateDefaults when that is meant")
                .containsExactlyElementsOf(expected);
    }

    /** The defaults asked for by name give the same bytes as the options left out. */
    @Test
    void theDefaultsByNameAreTheDefaults() {
        for (Map<String, String> options : GenerationTest.defaults()) {
            Map<String, String> named = new LinkedHashMap<>(options);
            named.putAll(DEFAULTS);
            assertThat(zip(named)).as(label(options)).isEqualTo(zip(options));
        }
    }

    /** The delivery options at their defaults (ADR 0010). */
    static final Map<String, String> DEFAULTS = Map.of("deploy", "kustomize", "ci", "github");

    private static byte[] zip(Map<String, String> options) {
        return writer.write(recipe.describe(ProjectRequest.of(options), baseline))
                .content();
    }

    /** The monorepo of the fixture and the one the Start workflow builds. */
    private static List<Map<String, String>> monorepos() throws IOException {
        Map<String, String> market = new LinkedHashMap<>();
        market.put("layout", "monorepo");
        market.put("name", "market");
        market.put("group", "org.zeta.platform");
        market.put(
                "verticals",
                "catalog:ddd-layered:postgres:rest,orders:hexagonal:postgres:grpc+rest,search-index:hexagonal:none");
        return List.of(MonorepoFixtureTest.options(), market);
    }

    private static String label(Map<String, String> options) {
        return new TreeMap<>(options)
                .entrySet().stream().map(e -> e.getKey() + "=" + e.getValue()).collect(Collectors.joining("&"));
    }

    private static String header() {
        return "# The files of every default request but the Agent Skill, as DefaultsTest hashes them (ADR 0010). Written by\n"
                + "# ./gradlew :start:regenerateDefaults; regenerate it only for a change meant for every project.\n";
    }

    /** Every file but the skill's: its path, whether it is executable and its bytes. */
    private static String hash(List<ProjectFile> files) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            for (ProjectFile file : files) {
                if (file.path().startsWith(".agents/skills/")) {
                    continue;
                }
                digest.update((file.path() + "\0" + file.executable() + "\0").getBytes(StandardCharsets.UTF_8));
                digest.update(file.content());
                digest.update((byte) 0);
            }
            return HexFormat.of().formatHex(digest.digest());
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
