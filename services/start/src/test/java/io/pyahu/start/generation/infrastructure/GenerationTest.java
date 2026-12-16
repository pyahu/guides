package io.pyahu.start.generation.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;

import io.pyahu.start.generation.domain.Baseline;
import io.pyahu.start.generation.domain.MonorepoRequest;
import io.pyahu.start.generation.domain.ProjectDescription;
import io.pyahu.start.generation.domain.ProjectFile;
import io.pyahu.start.generation.domain.ProjectRecipe;
import io.pyahu.start.generation.domain.ProjectRequest;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.yaml.snakeyaml.LoaderOptions;
import org.yaml.snakeyaml.Yaml;
import org.yaml.snakeyaml.constructor.SafeConstructor;

/** The real templates, checklist and baseline from the jar, rendered without Spring. */
class GenerationTest {

    private static final ClasspathTemplates templates = new ClasspathTemplates();
    private static final Baseline baseline = new ClasspathBaselines().active();
    private static final ProjectRecipe recipe = new ProjectRecipe(templates, new ClasspathChecklists(templates));
    private static final MustacheProjectWriter writer = new MustacheProjectWriter(templates);

    /**
     * Every supported combination: the 16 the matrix workflow builds, each with every choice of API, of what starts the
     * local dependencies and of the delivery options (ADR 0010). A delivery option at its default is left out, as a
     * request without it leaves it out.
     */
    static List<Map<String, String>> combinations() {
        List<Map<String, String>> all = new ArrayList<>();
        for (Map<String, String> options : defaults()) {
            for (Map<String, String> delivery : List.of(
                    Map.<String, String>of(),
                    Map.of("deploy", "helm"),
                    Map.of("ci", "azure-devops"),
                    Map.of("deploy", "helm", "ci", "azure-devops"))) {
                Map<String, String> combination = new HashMap<>(options);
                combination.putAll(delivery);
                all.add(Map.copyOf(combination));
            }
        }
        return all;
    }

    /** The combinations without the delivery options, as every project was before ADR 0010. */
    static List<Map<String, String>> defaults() {
        List<Map<String, String>> all = new ArrayList<>();
        for (String architecture : List.of("hexagonal", "ddd-layered")) {
            for (String database : List.of("none", "postgres")) {
                for (String auth : List.of("none", "oidc")) {
                    for (String frontend : List.of("none", "nextjs")) {
                        for (String api : List.of("grpc", "rest", "grpc+rest")) {
                            for (String local : List.of("pyahu", "compose")) {
                                all.add(Map.of(
                                        "name",
                                        "orders",
                                        "group",
                                        "io.acme",
                                        "architecture",
                                        architecture,
                                        "database",
                                        database,
                                        "auth",
                                        auth,
                                        "frontend",
                                        frontend,
                                        "api",
                                        api,
                                        "local",
                                        local));
                            }
                        }
                    }
                }
            }
        }
        return all;
    }

    @ParameterizedTest
    @MethodSource("combinations")
    void everyTemplateRendersWithoutLeftovers(Map<String, String> options) throws NoSuchAlgorithmException {
        Map<String, String> files = render(ProjectRequest.of(options));
        assertThat(files)
                .containsKeys(
                        ".gitignore",
                        "gradlew",
                        "gradlew.bat",
                        "gradle/wrapper/gradle-wrapper.jar",
                        "build.gradle.kts",
                        "gradle/libs.versions.toml",
                        "Dockerfile",
                        "renovate.json",
                        "src/main/resources/application.yaml",
                        "deploy/apply.sh",
                        "src/main/java/io/acme/orders/Application.java",
                        "src/test/java/io/acme/orders/ArchitectureTest.java",
                        "CHECKLIST.md",
                        "AGENTS.md",
                        "CLAUDE.md",
                        ".agents/skills/pyahu-production-guides/SKILL.md");
        files.forEach((path, content) -> {
            if (!path.startsWith("gradlew") && !path.endsWith(".jar") && !path.startsWith(".agents/skills/")) {
                assertThat(content)
                        .as(path)
                        .doesNotContain("[[")
                        .doesNotContain("{{=")
                        .doesNotContain("\n\n\n");
            }
        });
        String releaseNotes =
                "https://initializer.pyahu.io/releases/#" + baseline.id().replace('.', '-');
        assertThat(files.get("README.md")).contains("(" + releaseNotes + ")");
        assertThat(files.get("AGENTS.md")).contains("(" + releaseNotes + ")");
        boolean postgres = options.get("database").equals("postgres");
        boolean nextjs = options.get("frontend").equals("nextjs");
        boolean pyahu = options.get("local").equals("pyahu");
        assertThat(files.containsKey("pyahu.yaml")).isEqualTo(pyahu);
        assertThat(files.containsKey("compose.yml")).isEqualTo(!pyahu);
        assertThat(files.get("build.gradle.kts").contains("spring.boot.docker.compose"))
                .isEqualTo(!pyahu);
        assertThat(files.containsKey("db/roles.sql")).isEqualTo(postgres);
        boolean helm = "helm".equals(options.get("deploy"));
        boolean azure = "azure-devops".equals(options.get("ci"));
        // One CI: GitHub Actions, or Azure Pipelines with the Gradle script in ci/ (ADR 0010).
        String ci = azure ? "azure-pipelines.yml" : ".github/workflows/ci.yml";
        assertThat(files).containsKey(ci);
        assertThat(files.keySet().stream().anyMatch(f -> f.startsWith(".github/")))
                .isEqualTo(!azure);
        assertThat(files.containsKey("azure-pipelines.yml")).isEqualTo(azure);
        String gradleCi = azure ? "ci/gradle-ci.sh" : ".github/scripts/gradle-ci.sh";
        assertThat(files).containsKey(gradleCi);
        assertThat(files.get("Dockerfile")).contains("COPY " + gradleCi + " ");
        assertThat(files.get(".dockerignore")).contains("!" + gradleCi);
        assertThat(files.get("gradle/quality-report/src/main/java/io/pyahu/quality/Report.java")
                        .contains("TF_BUILD"))
                .isEqualTo(azure);
        // One tool renders the manifests: the Kustomize base and overlays, or the chart (ADR 0010).
        assertThat(files.containsKey("deploy/base/deployment.yaml")).isEqualTo(!helm);
        assertThat(files.containsKey("deploy/overlays/prod/kustomization.yaml")).isEqualTo(!helm);
        assertThat(files.keySet().stream()
                        .anyMatch(f -> f.startsWith("deploy/overlays/") || f.startsWith("deploy/base/")))
                .isEqualTo(!helm);
        assertThat(files.containsKey("deploy/chart/Chart.yaml")).isEqualTo(helm);
        assertThat(files.containsKey("deploy/render.sh")).isEqualTo(helm);
        assertThat(files.containsKey("deploy/base/migration-job.yaml")).isEqualTo(postgres && !helm);
        assertThat(files.containsKey("deploy/chart/templates/migration-job.yaml"))
                .isEqualTo(postgres && helm);
        assertThat(files.containsKey("deploy/chart/templates/web/deployment.yaml"))
                .isEqualTo(nextjs && helm);
        assertThat(files.containsKey("deploy/chart/values-local.yaml")).isEqualTo(pyahu && helm);
        assertThat(files.containsKey("deploy/local/deploy.sh")).isEqualTo(pyahu && helm);
        assertThat(files.containsKey("deploy/overlays/local/deploy.sh")).isEqualTo(pyahu && !helm);
        assertThat(files.get("mise.toml").contains("deploy/local/deploy.sh")).isEqualTo(pyahu && helm);
        assertThat(files.get(ci).contains("bash deploy/render.sh prod")).isEqualTo(helm);
        assertThat(files.get(ci).contains("kustomize")).isEqualTo(!helm);
        // The checklist follows the delivery options: the items of the other tool or CI are left out.
        String checklist = files.get("CHECKLIST.md");
        assertThat(checklist.contains("CI-01")).isEqualTo(!azure);
        assertThat(checklist.contains("CI-16")).isEqualTo(azure);
        assertThat(checklist.contains("MAN-05")).isEqualTo(!helm);
        assertThat(checklist.contains("MAN-13")).isEqualTo(helm);
        assertThat(files.containsKey("frontends/web/package-lock.json")).isEqualTo(nextjs);
        assertThat(files.containsKey("frontends/web/.gitignore")).isEqualTo(nextjs);
        // next dev writes its block for coding agents into this file; carrying it keeps the working tree clean.
        assertThat(files.containsKey("frontends/web/AGENTS.md")).isEqualTo(nextjs);
        assertThat(files.containsKey("frontends/web/src/app/pyahu.css")).isEqualTo(nextjs);
        if (nextjs) {
            String css = files.get("frontends/web/src/app/pyahu.css");
            Matcher checksum =
                    Pattern.compile("/\\* SHA-256 ([0-9a-f]{64}) \\*/\\n").matcher(css);
            assertThat(checksum.lookingAt()).isTrue();
            byte[] body = css.substring(checksum.end()).getBytes(StandardCharsets.UTF_8);
            assertThat(HexFormat.of()
                            .formatHex(MessageDigest.getInstance("SHA-256").digest(body)))
                    .isEqualTo(checksum.group(1));
            assertThat(css)
                    .contains(".py-card", ".py-button--primary", ".py-badge--positive", "prefers-color-scheme")
                    .doesNotContain("@import", "url(");
            assertThat(files.get("frontends/web/src/app/layout.tsx"))
                    .contains("import './pyahu.css'", "import './globals.css'", "data-py-theme=\"auto\"");
            assertThat(files.get("frontends/web/src/app/layout.tsx"))
                    .contains("@fontsource-variable/space-grotesk")
                    .doesNotContain("<main");
            assertThat(files.get("frontends/web/src/app/error.tsx")).contains("retry");
            assertThat(files.get("frontends/web/src/app/retry.tsx"))
                    .contains("useTransition", "Check again", "Try again");
            assertThat(files.get("frontends/web/src/api/ping.ts"))
                    .contains("unauthorized", "forbidden", "timeout", "invalid");
            assertThat(files.get("frontends/web/package.json"))
                    .contains("npm run typecheck", "vitest", "playwright")
                    .doesNotContain("@pyahu/", "@tanstack/react-query");
            assertThat(files.containsKey("frontends/web/tests/session.test.ts"))
                    .isEqualTo(options.get("auth").equals("oidc"));
            String page = files.get("frontends/web/src/app/page.tsx");
            assertThat(page).contains("Service connection", "data.message");
            assertThat(page.contains("Sign in")).isEqualTo(options.get("auth").equals("oidc"));
            assertThat(page.contains("Pings in PostgreSQL"))
                    .isEqualTo(options.get("database").equals("postgres"));
            assertThat(page.contains("gRPC · Ping"))
                    .isEqualTo(options.get("api").contains("grpc"));
            assertThat(files.get("frontends/web/AGENTS.md"))
                    .contains("Read the root `AGENTS.md` first")
                    .contains("<!-- BEGIN:nextjs-agent-rules -->");
        }
        assertThat(files.containsKey("frontends/web/src/auth.ts"))
                .isEqualTo(nextjs && options.get("auth").equals("oidc"));
        assertThat(files.containsKey("src/main/java/io/acme/orders/config/SecurityConfig.java"))
                .isEqualTo(options.get("auth").equals("oidc"));
        boolean grpc = options.get("api").contains("grpc");
        boolean rest = options.get("api").contains("rest");
        assertThat(files.containsKey("src/main/openapi/api.yaml")).isEqualTo(rest);
        assertThat(files.containsKey("buf.yaml")).isEqualTo(grpc);
        assertThat(files.containsKey("src/main/proto/io/acme/orders/v1/ping_service.proto"))
                .isEqualTo(grpc);
        assertThat(files.containsKey("src/main/java/io/acme/orders/config/GrpcSecurityConfig.java"))
                .isEqualTo(grpc && options.get("auth").equals("oidc"));
        // The frontend calls gRPC when the service serves it, with the TypeScript buf generate would write.
        assertThat(files.containsKey("frontends/web/src/gen/io/acme/orders/v1/ping_service_pb.ts"))
                .isEqualTo(nextjs && grpc);
        assertThat(files.containsKey("frontends/web/src/api/schema.d.ts")).isEqualTo(nextjs && !grpc);
    }

    @Test
    void theCatalogCarriesTheBaseline() {
        String catalog = render(ProjectRequest.of(Map.of("database", "postgres", "api", "grpc+rest")))
                .get("gradle/libs.versions.toml");
        assertThat(catalog)
                .contains("spring-boot = \"" + baseline.springBoot() + "\"")
                .contains("protobuf = \"" + baseline.version("protobuf-java") + "\"")
                .contains("grpc = \"" + baseline.version("grpc-java") + "\"")
                .contains("guava = \"" + baseline.version("guava") + "\"")
                .contains("openapi-generator = \"" + baseline.version("openapi-generator-gradle-plugin") + "\"")
                .contains("datasource-micrometer = \"" + baseline.version("datasource-micrometer") + "\"")
                .contains("jspecify = { module = \"org.jspecify:jspecify\" }")
                .contains("nullaway = { module = \"com.uber.nullaway:nullaway\", version.ref = \"nullaway\" }");
    }

    @Test
    void onlyHexagonalBringsJMolecules() {
        String hexagonal =
                render(ProjectRequest.of(Map.of("architecture", "hexagonal"))).get("build.gradle.kts");
        String layered =
                render(ProjectRequest.of(Map.of("architecture", "ddd-layered"))).get("build.gradle.kts");
        assertThat(hexagonal).contains("implementation(libs.jmolecules.hexagonal.architecture)");
        assertThat(layered).doesNotContain("jmolecules");
    }

    /**
     * The single-hexagonal fixture copies these two files with a plain replace of [[dbName]] and [[name]]
     * (fixtures/single-hexagonal/build.gradle.kts), so they hold no section.
     */
    @Test
    void theRoleScriptsTheFixtureCopiesHoldNoSection() {
        for (String file : List.of("postgres/db/roles.sql", "postgres/db/init-local.sh")) {
            String raw = new String(templates.read(file), java.nio.charset.StandardCharsets.UTF_8);
            assertThat(raw.replace("[[dbName]]", "").replace("[[name]]", ""))
                    .as(file)
                    .doesNotContain("[[");
        }
    }

    /** The database image of the tests, the local stack and CI is the baseline's, by digest. */
    @Test
    void postgresRunsTheBaselineImage() {
        Map<String, String> files = render(ProjectRequest.of(Map.of("name", "orders", "database", "postgres")));
        String digest = baseline.pin("postgres-image").digest();
        String image = "postgres:" + baseline.version("postgres-image") + "@" + digest;
        assertThat(files.get("pyahu.yaml")).contains("image: " + image);
        assertThat(render(ProjectRequest.of(Map.of("name", "orders", "database", "postgres", "local", "compose")))
                        .get("compose.yml"))
                .contains(image);
        assertThat(files.get(".github/workflows/ci.yml")).contains(digest);
        assertThat(files.get("src/test/java/com/example/orders/Postgres.java")).contains("postgres@" + digest);
        assertThat(files.get("src/main/resources/application.yaml"))
                .contains("enabled: false")
                .contains("include: readinessState,migrations");
    }

    /** The workflow template's pins are tooling Renovate moves; kustomize has to stay on the baseline's version. */
    @Test
    void theWorkflowRunsTheBaselineKustomize() {
        String ci = render(ProjectRequest.of(Map.of())).get(".github/workflows/ci.yml");
        Matcher m = Pattern.compile("kustomize/kustomize:v([0-9.]+)@sha256:[0-9a-f]{64}")
                .matcher(ci);
        assertThat(m.find()).isTrue();
        assertThat(m.group(1)).isEqualTo(baseline.version("kustomize"));
    }

    /** Renovate moves these pins one file at a time; a pull request that moves only some of them fails here. */
    @Test
    void imagesPinnedInSeveralFilesAgree() {
        Map<String, String> files = render(ProjectRequest.of(
                Map.of("database", "postgres", "auth", "oidc", "frontend", "nextjs", "local", "compose")));
        String ci = files.get(".github/workflows/ci.yml");
        String version = (String) section(yaml(files.get("frontends/web/package.json")), "devDependencies")
                .get("@playwright/test");
        assertThat(ci).contains("playwright:v" + version + "-noble@sha256:", "npm run test:e2e");
        String node = files.get("frontends/web/.node-version").strip();
        Matcher nodeImage = Pattern.compile("NODE_IMAGE: (node:[^\\s]+)").matcher(ci);
        assertThat(nodeImage.find()).isTrue();
        assertThat(nodeImage.group(1)).startsWith("node:" + node + "-");
        assertThat(files.get("frontends/web/Dockerfile"))
                .contains("FROM " + nodeImage.group(1) + " AS build")
                .contains("FROM " + nodeImage.group(1) + " AS runtime");
        Matcher oidcImage = Pattern.compile("OIDC_IMAGE: ([^\\s]+)").matcher(ci);
        assertThat(oidcImage.find()).isTrue();
        assertThat(files.get("compose.yml")).contains("image: " + oidcImage.group(1));
    }

    /**
     * pyahu.yaml declares what the service needs and nothing else; the build runs the service against it as the
     * runtime role, migrating as the migration role, with the trust store for ZITADEL (local development guide).
     */
    @Test
    void thePyahuStackHoldsWhatTheServiceUses() {
        Map<String, String> files = render(ProjectRequest.of(
                Map.of("name", "order-history", "database", "postgres", "auth", "oidc", "frontend", "nextjs")));
        Map<String, Object> services = section(yaml(files.get("pyahu.yaml")), "services");
        assertThat(services).containsOnlyKeys("postgres", "zitadel", "lgtm");
        Map<String, Object> database = first(section(services, "postgres"), "databases");
        assertThat(database)
                .containsEntry("name", "order_history")
                .containsEntry("seed", "db/roles.sql")
                .containsEntry("seedVariables", Map.of("migrator_password", "local", "app_password", "local"));
        Map<String, Object> zitadel = section(services, "zitadel");
        assertThat(zitadel).containsEntry("version", "v" + baseline.version("zitadel"));
        Map<String, Object> project = first(zitadel, "projects");
        // The project's ID is the audience the service accepts.
        assertThat(project).containsEntry("id", "order-history");
        assertThat(files.get("src/main/resources/application.yaml"))
                .contains("${OIDC_ISSUER_URI:https://zitadel.localhost}")
                .contains("${OIDC_AUDIENCE:order-history}");
        Map<String, Object> app = first(project, "apps");
        assertThat(app)
                .containsEntry("name", "order-history-web")
                .containsEntry("redirectURIs", List.of("http://localhost:3001/api/auth/callback/oidc"))
                .containsEntry("envFile", "frontends/web/.env.development.local");
        assertThat(files.get("frontends/web/.gitignore")).contains(".env*.local");
        assertThat(files.get(".gitignore")).contains(".pyahu/");
        assertThat(files.get("frontends/web/src/auth.ts")).contains("'https://zitadel.localhost'");
        assertThat(files.get("frontends/web/instrumentation.ts")).contains("setDefaultCACertificates");
        assertThat(files.get("build.gradle.kts"))
                .contains("environment(\"SPRING_DATASOURCE_USERNAME\", \"order_history_app\")")
                .contains("environment(\"SPRING_LIQUIBASE_USER\", \"order_history_migrator\")")
                .contains("environment(\"OTEL_EXPORTER_OTLP_ENDPOINT\", \"http://localhost:4318\")")
                .contains(".pyahu/local/certs/truststore.p12")
                .doesNotContain("docker");
        assertThat(files.get("README.md"))
                .contains("pyahu up")
                .contains("[Pyahu CLI](https://cli.pyahu.io/docs/installation/) " + baseline.version("pyahu-cli"));
    }

    /** ZITADEL keeps its data in PostgreSQL, so a service without a database still declares the server. */
    @Test
    void anIdentityProviderWithoutADatabaseStillNamesPostgres() {
        Map<String, String> files = render(ProjectRequest.of(Map.of("name", "orders", "auth", "oidc")));
        Map<String, Object> services = section(yaml(files.get("pyahu.yaml")), "services");
        assertThat(section(services, "postgres")).containsOnlyKeys("image");
        // Without a frontend, the app is there for pyahu token.
        assertThat(first(first(section(services, "zitadel"), "projects"), "apps"))
                .containsEntry("name", "orders-cli")
                .doesNotContainKey("envFile");
        assertThat(files.get("README.md")).contains("token=$(pyahu token)");
        assertThat(files.get("frontends/web/instrumentation.ts")).isNull();
    }

    @Test
    void withoutOptionsTheStackIsTelemetryOnly() {
        Map<String, String> files = render(ProjectRequest.of(Map.of("name", "orders")));
        assertThat(section(yaml(files.get("pyahu.yaml")), "services")).containsOnlyKeys("lgtm");
        assertThat(files.get("build.gradle.kts")).doesNotContain("truststore").doesNotContain("SPRING_DATASOURCE");
    }

    /** Docker Compose keeps the loop it had: a mock identity provider and one database user. */
    @Test
    void composeKeepsItsOwnLoop() {
        Map<String, String> files = render(ProjectRequest.of(Map.of(
                "name", "orders", "database", "postgres", "auth", "oidc", "frontend", "nextjs", "local", "compose")));
        assertThat(files.get("compose.yml")).contains("mock-oauth2-server");
        assertThat(files.get("src/main/resources/application.yaml"))
                .contains("${OIDC_ISSUER_URI:http://localhost:8090/default}");
        assertThat(files.get("build.gradle.kts"))
                .contains("developmentOnly(libs.spring.boot.docker.compose)")
                .doesNotContain("SPRING_DATASOURCE_USERNAME")
                .doesNotContain("truststore");
        assertThat(files.get("frontends/web/instrumentation.ts")).doesNotContain("setDefaultCACertificates");
        assertThat(files.get("frontends/web/.gitignore")).doesNotContain(".env");
        assertThat(files.get(".gitignore")).doesNotContain(".pyahu");
        assertThat(files.get("README.md")).doesNotContain("pyahu up");
        assertThat(files.get("mise.toml"))
                .doesNotContain("pyahu up")
                .contains("with the profiles\n# java and node.")
                .contains("[tasks.run]\ndescription = \"Run the service after the containers of compose.yml")
                .contains("depends = [\"run\", \"compile:watch\", \"web\"]");
    }

    /**
     * The service runs in the cluster of pyahu.yaml with the manifests of every environment (local development guide,
     * step 11): an image registry, the roles as the Secrets every environment reads, and an overlay of what a laptop
     * needs only. The frontend stays on the laptop.
     */
    @Test
    void theServiceRunsInTheLocalClusterWithItsOwnManifests() {
        Map<String, String> files = render(ProjectRequest.of(
                Map.of("name", "orders", "database", "postgres", "auth", "oidc", "frontend", "nextjs")));
        Map<String, Object> stack = yaml(files.get("pyahu.yaml"));
        assertThat(section(section(stack, "cluster"), "registry"))
                .containsEntry("enabled", true)
                .containsEntry("port", 5111);
        assertThat(section(stack, "secrets")).containsOnlyKeys("orders-db-app", "orders-db-migrator");
        String overlay = files.get("deploy/overlays/local/kustomization.yaml");
        assertThat(overlay)
                .contains("namespace: orders-dev")
                .contains("SPRING_DATASOURCE_URL=jdbc:postgresql://postgres:5432/orders")
                .contains("OIDC_ISSUER_URI=https://zitadel.localhost")
                .contains("newName: localhost:5111/orders")
                .contains("name: pyahu-local-ca")
                .contains("name: orders-web");
        assertThat(files.get("deploy/apply.sh")).contains("local) namespace=orders-dev ;;");
        assertThat(files.get("deploy/overlays/local/deploy.sh"))
                .contains("context=k3d-orders")
                .contains("./gradlew bootJar")
                .contains("bash \"$work/deploy/apply.sh\" --context \"$context\" local release");
        assertThat(files.get("mise.toml")).contains("run = \"bash deploy/overlays/local/deploy.sh\"");
        Map<String, String> compose =
                render(ProjectRequest.of(Map.of("name", "orders", "database", "postgres", "local", "compose")));
        assertThat(compose).doesNotContainKey("deploy/overlays/local/kustomization.yaml");
        assertThat(compose.get("deploy/apply.sh")).doesNotContain("local)");
    }

    /**
     * One command runs the loop (local development guide, step 9): the stack first, then the service, the compiler
     * that makes devtools restart it and the frontend. The tools come from the Pyahu Toolchain, so the file names
     * none.
     */
    @Test
    void miseRunsTheInnerLoop() {
        Map<String, String> files = render(ProjectRequest.of(
                Map.of("name", "orders", "database", "postgres", "auth", "oidc", "frontend", "nextjs")));
        assertThat(files.get("mise.toml"))
                .startsWith("# The inner loop (local development guide, step 9)")
                .contains("with the profiles\n# java, node and cloud.")
                .contains("min_version = \"" + baseline.version("mise") + "\"")
                .doesNotContain("[tools]")
                .contains("[tasks.\"deps:up\"]\ndescription = \"Start the stack of pyahu.yaml and wait until it is"
                        + " ready\"\nrun = \"pyahu up\"")
                .contains("depends = [\"deps:up\", \"compile\"]\nrun = \"./gradlew bootRun --console=plain\"")
                .contains("run = \"./gradlew classes --continuous --console=plain --quiet\"")
                .contains("depends = [\"deps:up\", \"web:install\"]\nrun = \"npm --prefix frontends/web run dev\"")
                .contains("depends = [\"run\", \"compile:watch\", \"web\"]")
                .contains("[tasks.token]");
        assertThat(files.get("build.gradle.kts"))
                .contains("environment(\"APP_LOGS_CONSOLE\", \"text\")")
                .contains("host = \"localhost\"\n        port = 5005\n        server = true\n        suspend = false");
        // JSON by default, so every environment but the laptop's bootRun keeps it.
        assertThat(files.get("src/main/resources/logback-spring.xml"))
                .contains("source=\"app.logs.console\" defaultValue=\"structured\"")
                .contains("<appender-ref ref=\"${CONSOLE_STYLE}\"/>");
        assertThat(render(ProjectRequest.of(Map.of("name", "orders"))).get("mise.toml"))
                .doesNotContain("[tasks.web]")
                .doesNotContain("[tasks.token]")
                .contains("depends = [\"run\", \"compile:watch\"]");
    }

    @Test
    void theChecklistKeepsOnlyWhatApplies() {
        String hexagonal =
                render(ProjectRequest.of(Map.of("architecture", "hexagonal"))).get("CHECKLIST.md");
        String layered =
                render(ProjectRequest.of(Map.of("architecture", "ddd-layered"))).get("CHECKLIST.md");
        String everything = render(
                        ProjectRequest.of(Map.of("database", "postgres", "auth", "oidc", "frontend", "nextjs")))
                .get("CHECKLIST.md");
        assertThat(hexagonal)
                .contains("## Part 1: Foundations")
                .contains("- [ ] **BLD-01**")
                .contains("**ARCH-04**")
                .doesNotContain("**KAFKA-")
                .doesNotContain("**DB-")
                .doesNotContain("**SEC-01**")
                .doesNotContain("**NEXT-");
        assertThat(layered).doesNotContain("**ARCH-04**");
        assertThat(everything).contains("**DB-01**").contains("**SEC-01**").contains("**NEXT-04**");
    }

    /** Every project carries the guides of its baseline as the Agent Skill of this repository, byte for byte. */
    @Test
    void everyProjectCarriesTheSkillAsItIs() throws IOException {
        Path skill = Path.of(System.getProperty("repository.root", "../.."), "skills/pyahu-production-guides");
        List<String> expected;
        try (Stream<Path> walk = Files.walk(skill)) {
            expected = walk.filter(Files::isRegularFile)
                    .map(p -> skill.relativize(p).toString().replace('\\', '/'))
                    .sorted()
                    .toList();
        }
        assertThat(expected).contains("SKILL.md", "checklist.md", "releases.md", "guides/database.md");
        List<ProjectFile> service =
                writer.files(recipe.describe(ProjectRequest.of(Map.of("name", "orders")), baseline));
        List<ProjectFile> platform = writer.files(recipe.describe(
                MonorepoRequest.of(
                        Map.of("layout", "monorepo", "name", "shop", "verticals", "orders:hexagonal:none:grpc")),
                baseline));
        for (List<ProjectFile> files : List.of(service, platform)) {
            Map<String, byte[]> carried = new TreeMap<>();
            for (ProjectFile file : files) {
                if (file.path().startsWith(".agents/skills/pyahu-production-guides/")) {
                    carried.put(
                            file.path().substring(".agents/skills/pyahu-production-guides/".length()), file.content());
                }
            }
            assertThat(carried.keySet()).containsExactlyElementsOf(expected);
            for (String path : expected) {
                assertThat(carried.get(path)).as(path).isEqualTo(Files.readAllBytes(skill.resolve(path)));
            }
        }
    }

    /** The Start workflow compares the charts with the Helm the projects download (ADR 0010). */
    @Test
    void helmIsTheSameInTheProjectsAndInTheStartWorkflow() throws IOException {
        String ci = render(ProjectRequest.of(Map.of("deploy", "helm"))).get(".github/workflows/ci.yml");
        String start = Files.readString(
                Path.of(System.getProperty("repository.root", "../..")).resolve(".github/workflows/start.yml"));
        for (String pin : List.of("HELM_VERSION", "HELM_SHA256")) {
            Matcher project = Pattern.compile(pin + ": (\\S+)").matcher(ci);
            Matcher workflow = Pattern.compile(pin + ": (\\S+)").matcher(start);
            assertThat(project.find()).as(pin).isTrue();
            assertThat(workflow.find()).as(pin).isTrue();
            assertThat(workflow.group(1)).as(pin).isEqualTo(project.group(1));
        }
    }

    @Test
    void sameRequestGivesTheSameBytes() {
        ProjectRequest request = ProjectRequest.of(
                Map.of("name", "orders", "architecture", "ddd-layered", "database", "postgres", "frontend", "nextjs"));
        byte[] first = writer.write(recipe.describe(request, baseline)).content();
        byte[] second = writer.write(recipe.describe(request, baseline)).content();
        assertThat(first).isEqualTo(second);
    }

    @Test
    void theZipHasOneFolderAndAnExecutableWrapper() throws IOException {
        byte[] zip = writer.write(recipe.describe(ProjectRequest.of(Map.of("name", "orders")), baseline))
                .content();
        Map<String, byte[]> entries = new HashMap<>();
        try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(zip))) {
            for (ZipEntry e = in.getNextEntry(); e != null; e = in.getNextEntry()) {
                assertThat(e.getName()).startsWith("orders/");
                entries.put(e.getName(), in.readAllBytes());
            }
        }
        assertThat(entries.get("orders/gradle/wrapper/gradle-wrapper.jar"))
                .isEqualTo(templates.read("base/gradle/wrapper/gradle-wrapper.jar"));
        assertThat(new String(entries.get("orders/gradlew"))).startsWith("#!/bin/sh");
    }

    private static Map<String, String> render(ProjectRequest request) {
        ProjectDescription d = recipe.describe(request, baseline);
        Map<String, String> files = new LinkedHashMap<>();
        for (ProjectFile file : writer.files(d)) {
            files.put(file.path(), file.text().orElse(""));
        }
        return files;
    }

    private static Map<String, Object> yaml(String text) {
        Map<String, Object> document = new Yaml(new SafeConstructor(new LoaderOptions())).load(text);
        return document;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> section(Map<String, Object> parent, String key) {
        assertThat(parent).containsKey(key);
        return (Map<String, Object>) parent.get(key);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> first(Map<String, Object> parent, String key) {
        assertThat(parent).containsKey(key);
        return ((List<Map<String, Object>>) parent.get(key)).getFirst();
    }

    @Test
    void portalUsesOnlySelectedServicesAndRetainsTheirOriginalPorts() {
        var fields = Map.of(
                "name",
                "shop",
                "auth",
                "oidc",
                "verticals",
                "stock,order-history:hexagonal:postgres:rest,billing:ddd-layered:none:grpc+rest",
                "webVerticals",
                "order-history,billing");
        var description = recipe.describe(MonorepoRequest.of(fields), baseline);
        Map<String, String> files = new TreeMap<>();
        for (ProjectFile file : writer.files(description)) {
            assertThat(files.put(file.path(), file.text().orElse("")))
                    .as(file.path())
                    .isNull();
        }
        assertThat(files)
                .containsKeys(
                        "packages/platform-ui/portal.tsx",
                        "portal/src/server/auth.ts",
                        "portal/src/app/account/access/page.tsx",
                        "portal/src/app/api/platform/members/route.ts",
                        "portal/src/server/management.ts",
                        "portal/src/app/api/platform/management/route.ts",
                        "portal/src/server/access.ts",
                        "e2e/access.spec.ts",
                        "verticals/order-history/web/src/app/page.tsx",
                        "verticals/billing/web/src/app/page.tsx",
                        "portal/src/app/api/platform/services/order-history/route.ts",
                        "verticals/stock/service/build.gradle.kts")
                .doesNotContainKeys("verticals/stock/web/package.json", "scripts/resources.ts", ".env.oidc.local");
        assertThat(files.get("package-lock.json"))
                .contains("@example/web-order-history")
                .doesNotContain("@example/orders");
        assertThat(files.get("packages/session-client/zones.json"))
                .containsSubsequence("/billing", "/order-history")
                .doesNotContain("stock");
        assertThat(files.get("verticals/order-history/api/client.ts"))
                .contains("127.0.0.1:8120", "API_ORDER_HISTORY_REST_URL");
        assertThat(files.get("verticals/billing/api/client.ts")).contains("127.0.0.1:8132", "createGrpcTransport");
        for (String vertical : List.of("order-history", "billing")) {
            String root = "verticals/" + vertical + "/";
            var checks = files.entrySet().stream()
                    .filter(file -> file.getKey().startsWith(root + "service/"))
                    .filter(file -> file.getKey().endsWith("/config/ProjectAccess.java"))
                    .toList();
            assertThat(checks).hasSize(1);
            Matcher lookup = Pattern.compile("TIMEOUT = Duration.ofMillis\\((\\d+)\\)")
                    .matcher(checks.getFirst().getValue());
            Matcher deadline = Pattern.compile("(?:defaultTimeoutMs: |AbortSignal.timeout\\()(\\d+)")
                    .matcher(files.get(root + "api/client.ts"));
            assertThat(lookup.find()).as("%s UserInfo timeout", vertical).isTrue();
            assertThat(deadline.find()).as("%s portal deadline", vertical).isTrue();
            assertThat(Integer.parseInt(lookup.group(1)))
                    .as("%s UserInfo must finish within the portal deadline", vertical)
                    .isPositive()
                    .isLessThan(Integer.parseInt(deadline.group(1)));
        }
        assertThat(files.get("portal/src/app/api/platform/services/order-history/route.ts"))
                .contains("operation('order-history', ping)");
        assertThat(files.get("pyahu.yaml"))
                .contains(
                        "username: reviewer",
                        "portal_sessions",
                        "shop-web",
                        "shop-cli",
                        "order_history",
                        "initialProjectOwners: [developer]",
                        "portal.manage",
                        "reviewer: [ order-history.viewer ]",
                        "billing.operator",
                        "billing.viewer")
                .doesNotContain("stock.viewer", "stock.operator");
        assertThat(files.get("scripts/settings.mjs")).contains("audience = 'shop'");
        assertThat(files.get(".github/workflows/ci.yml")).contains("needs: [build, vertical, web]");
        var plain = recipe.describe(MonorepoRequest.of(Map.of("auth", "oidc", "verticals", "orders")), baseline);
        var empty = recipe.describe(
                MonorepoRequest.of(Map.of("auth", "oidc", "verticals", "orders", "webVerticals", "")), baseline);
        assertThat(writer.write(plain).content()).isEqualTo(writer.write(empty).content());
    }
}
