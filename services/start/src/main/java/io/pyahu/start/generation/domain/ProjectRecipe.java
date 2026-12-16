package io.pyahu.start.generation.domain;

import io.pyahu.start.generation.domain.Contribution.CatalogLibrary;
import io.pyahu.start.generation.domain.Contribution.CatalogPlugin;
import io.pyahu.start.generation.domain.Contribution.CatalogVersion;
import io.pyahu.start.generation.domain.Contribution.ChecklistEntry;
import io.pyahu.start.generation.domain.Contribution.Dependency;
import io.pyahu.start.generation.domain.Contribution.PlatformVertical;
import io.pyahu.start.generation.domain.Contribution.Property;
import io.pyahu.start.generation.domain.Contribution.Section;
import io.pyahu.start.generation.domain.Contribution.Value;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import org.jspecify.annotations.Nullable;

/**
 * What goes into a project: the base every project gets, the architecture, then each option. Each part is a list of
 * contributions; composition happens here, in code, so the templates hold no more than a section per option.
 */
public final class ProjectRecipe {

    /**
     * The Helm release the chart's checks run, downloaded and verified against the checksum of its linux-amd64
     * archive; it joins data/versions.yaml at the next baseline (ADR 0010).
     */
    static final String HELM_VERSION = "4.3.3";

    static final String HELM_SHA256 = "6cdf79e68da335e67f615c89c9ff090ff4733dbfef5ee8fd5f93ffbdd7460656";

    /** The script that retries Gradle's downloads in CI, where each CI keeps its scripts. */
    private static final String GITHUB_GRADLE_CI = ".github/scripts/gradle-ci.sh";

    private static final String AZURE_GRADLE_CI = "ci/gradle-ci.sh";

    /** The template set every project gets. */
    public static final String BASE = "base";
    /** The Agent Skill with the guides, copied as it is from skills/ by the build. */
    public static final String AGENTS = "agents";

    private final TemplateCatalog templates;
    private final Checklists checklists;

    public ProjectRecipe(TemplateCatalog templates, Checklists checklists) {
        this.templates = templates;
        this.checklists = checklists;
    }

    public ProjectDescription describe(ProjectRequest request, Baseline baseline) {
        ProjectDescription d = new ProjectDescription(request, baseline);
        String architecture = request.architecture().id();
        boolean rest = request.rest();
        // A Helm chart in place of the Kustomize base and overlays (ADR 0010).
        Function<String, @Nullable String> manifests = file -> request.helm() && kustomizeOnly(file) ? null : file;
        // Azure Pipelines in place of GitHub Actions, with the same Gradle wrapper script in ci/ (ADR 0010).
        Function<String, @Nullable String> delivery = file -> {
            if (!request.azure() || !file.startsWith(".github/")) {
                return manifests.apply(file);
            }
            return file.equals(GITHUB_GRADLE_CI) ? AZURE_GRADLE_CI : null;
        };
        // Without REST the service has no OpenAPI contract and the sample no controller.
        files(d, BASE, "", file -> rest || !file.equals("src/main/openapi/api.yaml") ? delivery.apply(file) : null);
        if (request.azure()) {
            files(d, "azure");
        }
        files(d, architecture, "", file -> rest || !restOnly(file) ? file : null);
        // pyahu.yaml for the Pyahu CLI, or compose.yml for Docker Compose (local development guide, steps 2 and 3).
        files(d, request.pyahu() ? "pyahu" : "compose", "", manifests);
        if (request.helm()) {
            files(d, "helm", "", file -> inChart(file, request));
            // The chart's checks download Helm and verify it (Kubernetes manifests guide, step 8).
            d.add(new Value("helmVersion", HELM_VERSION)).add(new Value("helmSha256", HELM_SHA256));
        }
        // The guides of this baseline, for the coding tools AGENTS.md sends to them (ADR 0009).
        files(d, AGENTS);
        base(d);
        // The stack of pyahu.yaml is named after the project, and its namespace holds the service in the local
        // cluster (local development guide, step 11).
        d.add(new Value("stackName", request.name())).add(new Value("localNamespace", request.name() + "-dev"));
        switch (request.architecture()) {
            case HEXAGONAL -> hexagonal(d);
            case DDD_LAYERED -> dddLayered(d);
        }
        if (request.database() == Database.POSTGRES) {
            files(d, "postgres", "", manifests);
            files(d, architecture + "-postgres");
            postgres(d);
        }
        if (request.auth() == Auth.OIDC) {
            files(d, "oidc");
            oidc(d);
        }
        if (request.grpc()) {
            // One project: the contract's .proto files and buf.yaml sit at its root, next to the code they generate.
            files(d, "grpc", "", file -> file.startsWith("api/") ? file.substring("api/".length()) : file);
            files(d, architecture + "-grpc");
            if (request.auth() == Auth.OIDC) {
                files(d, "oidc-grpc");
            }
            // Outside the application's packages, as in a monorepo, so every capability and the configuration may
            // use the generated classes (Protobuf contracts guide, step 1).
            d.add(new Value("grpcPackage", contractPackage(request.group(), request.name()) + ".v1"));
            grpc(d);
            protobuf(d);
        }
        if (request.frontend() == Frontend.NEXTJS) {
            files(d, "nextjs", "", manifests);
            // The frontend calls the service over gRPC when it serves gRPC (gRPC behind a Next.js frontend guide,
            // step 1), otherwise over REST with types from the OpenAPI contract (Next.js guide, step 2).
            files(d, request.grpc() ? "nextjs-grpc" : "nextjs-rest");
            // The package files differ by the login library and the API; so does the lock file npm writes from them.
            String login = "nextjs-" + (request.auth() == Auth.OIDC ? "oidc" : "plain");
            if (request.grpc()) {
                files(
                        d,
                        login,
                        "",
                        file -> file.endsWith("package.json") || file.endsWith("package-lock.json") ? null : file);
                files(d, login + "-grpc");
            } else {
                files(d, login);
            }
        }
        runtimeLauncher(d);
        checklist(d);
        return d;
    }

    /**
     * A monorepo (monorepo guide, ADR 0004): each vertical composed like one service, in {@code
     * verticals/<name>/service/} with its contract beside it in {@code api/}, then the platform around them, whose catalog holds every vertical's versions.
     */
    public MonorepoDescription describe(MonorepoRequest request, Baseline baseline) {
        List<ProjectDescription> verticals = new ArrayList<>();
        for (Vertical vertical : request.verticals()) {
            verticals.add(vertical(request, vertical, baseline));
        }
        return new MonorepoDescription(request, platform(request, baseline, verticals), verticals);
    }

    private ProjectDescription vertical(MonorepoRequest platform, Vertical vertical, Baseline baseline) {
        ProjectRequest r = platform.service(vertical);
        ProjectDescription d = new ProjectDescription(r, baseline);
        String architecture = r.architecture().id();
        String prefix = "verticals/" + vertical.name() + "/";
        files(d, BASE, prefix, file -> inVertical(file, vertical.name(), r.rest()));
        files(d, architecture, prefix, file -> r.rest() || !restOnly(file) ? inService(file) : null);
        d.add(new Value("platform", platform.name()))
                // The contract lives in the vertical's api project, outside its own packages (monorepo guide,
                // step 4), so another vertical can use it and the vertical's module rules never see it.
                .add(new Value("apiPackage", contractPackage(platform.group(), vertical.name())))
                .add(new Value("grpcPackage", contractPackage(platform.group(), vertical.name()) + ".v1"))
                .add(new Value("contractPackageRoot", platform.group() + ".api"))
                .add(new Value("groupPackage", platform.group()))
                .add(new Value("port", Integer.toString(vertical.port())))
                .add(new Value("managementPort", Integer.toString(vertical.port() + 1)))
                .add(new Value("grpcPort", Integer.toString(vertical.grpcPort())))
                .add(new Value("debugPort", Integer.toString(vertical.debugPort())));
        base(d);
        switch (r.architecture()) {
            case HEXAGONAL -> hexagonal(d);
            case DDD_LAYERED -> dddLayered(d);
        }
        if (r.database() == Database.POSTGRES) {
            files(d, "postgres", prefix, ProjectRecipe::inService);
            files(d, architecture + "-postgres", prefix, ProjectRecipe::inService);
            postgres(d);
        }
        if (r.auth() == Auth.OIDC) {
            files(d, "oidc", prefix, ProjectRecipe::inService);
            oidc(d);
        }
        if (r.grpc()) {
            // The contract's .proto files and buf.yaml go to the api project; the service gets its gRPC adapter.
            files(d, "grpc", prefix, file -> file.startsWith("api/") ? file : inService(file));
            files(d, architecture + "-grpc", prefix, ProjectRecipe::inService);
            if (r.auth() == Auth.OIDC) {
                files(d, "oidc-grpc", prefix, ProjectRecipe::inService);
            }
            grpc(d);
        }
        // The local overlay and its deploy script; pyahu.yaml itself belongs to the platform (step 11).
        files(d, "pyahu", prefix, file -> file.startsWith("deploy/") ? inService(file) : null);
        d.add(new Value("stackName", platform.name())).add(new Value("localNamespace", platform.name() + "-dev"));
        files(d, "vertical", prefix, file -> {
            String path = file.replace("_vertical_", vertical.name());
            // The vertical's own guide and its contract sit beside the service, not in it.
            return path.equals("AGENTS.md") || path.startsWith("api/") ? path : inService(path);
        });
        if (platform.webVerticals().contains(vertical.name())) {
            d.add(new Value("serviceEnv", vertical.name().replace('-', '_').toUpperCase(java.util.Locale.ROOT)));
            files(d, "web-security", prefix, ProjectRecipe::inService);
            files(d, "web-vertical", prefix, file -> file);
            String endpoint = "portal/src/app/api/platform/services/" + vertical.name() + "/";
            files(d, "web-operation", endpoint, file -> file);
            if (r.grpc()) {
                files(
                        d,
                        "nextjs-grpc",
                        prefix + "api/",
                        file -> file.startsWith("frontends/web/src/gen/")
                                ? file.substring("frontends/web/src/".length())
                                : null);
            } else {
                files(
                        d,
                        "nextjs-rest",
                        prefix + "api/",
                        file -> file.endsWith("/schema.d.ts") ? "gen/schema.d.ts" : null);
            }
        }
        runtimeLauncher(d);
        d.add(new Value("verticalDependencies", verticalDependencies(d)));
        return d;
    }

    /**
     * From the base set, a vertical's service takes its code, its manifests and its Dockerfile; its contract moves
     * into the api project beside it. The build, CI and documents belong to the platform.
     */
    private static @Nullable String inVertical(String file, String name, boolean rest) {
        if (file.equals("src/main/openapi/api.yaml")) {
            return rest ? "api/src/main/openapi/" + name + ".yaml" : null;
        }
        return file.startsWith("src/") || file.startsWith("deploy/") || file.equals("Dockerfile")
                ? inService(file)
                : null;
    }

    /** The Kustomize base, overlays and the script that applies them, which a project with a Helm chart leaves out. */
    private static boolean kustomizeOnly(String file) {
        return file.startsWith("deploy/base/") || file.startsWith("deploy/overlays/") || file.equals("deploy/apply.sh");
    }

    /** The chart's files a project uses: the frontend's, the migration and the local cluster's only when it has them. */
    private static @Nullable String inChart(String file, ProjectRequest r) {
        boolean used = (r.frontend() == Frontend.NEXTJS || !file.startsWith("deploy/chart/templates/web/"))
                && (r.database() == Database.POSTGRES || !file.endsWith("/migration-job.yaml"))
                && (r.pyahu() || !(file.endsWith("/values-local.yaml") || file.startsWith("deploy/local/")));
        return used ? file : null;
    }

    /** The sample's REST controller and its test, which a vertical without REST leaves out. */
    private static boolean restOnly(String file) {
        return file.contains("/ping/adapter/in/web/") || file.contains("/ping/presentation/PingController");
    }

    /** The package of a contract's generated code, outside the packages of the service that offers it. */
    private static String contractPackage(String group, String name) {
        return group + ".api." + name.replace("-", "");
    }

    /** A file of a vertical's service, in {@code service/} next to the vertical's contract. */
    private static String inService(String file) {
        return "service/" + file;
    }

    /** What the platform takes from the base set: the wrapper, the shared settings and the catalog. */
    private static @Nullable String atPlatformRoot(String file) {
        if (file.startsWith("gradle/quality-report/src/")) {
            // The quality report is part of build-logic, applied by the service convention.
            return "build-logic/" + file.substring("gradle/quality-report/".length());
        }
        boolean shared = file.startsWith("gradle/wrapper/")
                || file.startsWith("config/")
                || List.of(
                                "gradlew",
                                "gradlew.bat",
                                "gitignore",
                                "gitattributes",
                                "renovate.json",
                                "CHECKLIST.md",
                                "CLAUDE.md",
                                "gradle/libs.versions.toml",
                                ".github/scripts/gradle-ci.sh")
                        .contains(file);
        return shared ? file : null;
    }

    /**
     * The libraries a vertical adds to what its convention plugin gives every service: its database, its security
     * and the test support for them, as lines of its build file.
     */
    private static String verticalDependencies(ProjectDescription d) {
        List<String> main = new ArrayList<>();
        List<String> test = new ArrayList<>();
        main.add("implementation(project(\":" + d.request().name() + "-api\"))");
        for (Dependency dependency : d.all(Dependency.class)) {
            if (dependency.section() == Section.PLATFORMS
                    || dependency.section() == Section.ANALYSIS
                    || dependency.section() == Section.DEVELOPMENT
                    || BY_CONVENTION.contains(dependency.notation())) {
                continue;
            }
            String line = dependency.configuration() + "(" + dependency.notation() + ")";
            (dependency.section() == Section.TEST ? test : main).add(line);
        }
        StringBuilder lines = new StringBuilder();
        main.forEach(l -> lines.append("    ").append(l).append('\n'));
        if (!test.isEmpty()) {
            lines.append('\n');
            test.forEach(l -> lines.append("    ").append(l).append('\n'));
        }
        return lines.toString().stripTrailing();
    }

    /** What the service convention plugin of build-logic declares for every vertical. */
    private static final Set<String> BY_CONVENTION = Set.of(
            "libs.spring.boot.starter.webmvc",
            "libs.spring.boot.starter.validation",
            "libs.spring.boot.starter.actuator",
            "libs.spring.boot.starter.opentelemetry",
            "libs.opentelemetry.logback.appender",
            "libs.jspecify",
            "libs.spring.boot.starter.webmvc.test",
            "libs.spring.modulith.starter.test",
            "libs.archunit.junit5",
            "libs.junit.platform.launcher");

    private ProjectDescription platform(
            MonorepoRequest request, Baseline baseline, List<ProjectDescription> verticals) {
        // The platform renders with the request of one service: its name, group and flags (postgres when any
        // vertical keeps a database, oidc for the shared identity provider).
        ProjectRequest r = new ProjectRequest(
                request.name(),
                request.group(),
                request.group(),
                request.description(),
                Architecture.DEFAULT,
                request.anyPostgres() ? Database.POSTGRES : Database.NONE,
                request.auth(),
                Frontend.NONE);
        ProjectDescription d = new ProjectDescription(r, baseline);
        files(d, "monorepo", "", file -> file);
        if (!request.webVerticals().isEmpty()) {
            files(d, "portal");
            String reviewApp = request.verticals().stream()
                    .map(Vertical::name)
                    .filter(request.webVerticals()::contains)
                    .findFirst()
                    .orElseThrow();
            d.add(new Value("reviewApp", reviewApp));
        }
        files(d, AGENTS);
        files(d, BASE, "", ProjectRecipe::atPlatformRoot);
        base(d);
        // One catalog for every project: what each vertical needs, then what the api projects and build-logic use.
        for (ProjectDescription vertical : verticals) {
            for (Contribution c : vertical.contributions()) {
                if ((c instanceof CatalogVersion || c instanceof CatalogLibrary || c instanceof CatalogPlugin)
                        && !d.has(c)) {
                    d.add(c);
                }
            }
        }
        if (!d.has(new CatalogLibrary("junit-platform-launcher", "", null))) {
            library(d, "junit-platform-launcher", "org.junit.platform:junit-platform-launcher", null);
        }
        library(d, "junit-jupiter", "org.junit.jupiter:junit-jupiter", null);
        library(d, "spring-web", "org.springframework:spring-web", null);
        library(d, "spring-context", "org.springframework:spring-context", null);
        library(d, "jakarta-validation-api", "jakarta.validation:jakarta.validation-api", null);
        library(d, "jackson-annotations", "com.fasterxml.jackson.core:jackson-annotations", null);
        library(d, "jakarta-annotation-api", "jakarta.annotation:jakarta.annotation-api", null);
        // The api convention compiles .proto files with protoc and the gRPC generator at the versions of the gRPC
        // and Protocol Buffers libraries Spring Boot manages, also for a vertical added later (Protobuf contracts
        // guide, step 1).
        version(d, "protobuf", "protobuf-java");
        version(d, "grpc", "grpc-java");
        version(d, "protobuf-plugin", "protobuf-gradle-plugin");
        d.add(new CatalogPlugin("protobuf", "com.google.protobuf", "protobuf-plugin"));
        library(d, "grpc-protobuf", "io.grpc:grpc-protobuf", null);
        library(d, "grpc-stub", "io.grpc:grpc-stub", null);
        // The Guava without the vulnerability of the one gRPC Java brings; build-logic constrains every project to it.
        if (!d.has(new CatalogVersion("guava", ""))) {
            version(d, "guava", "guava");
            library(d, "guava", "com.google.guava:guava", "guava");
        }
        if (!d.has(new CatalogVersion("jmolecules", ""))) {
            // The service convention imports the jMolecules BOM for every vertical.
            version(d, "jmolecules", "jmolecules-bom");
            library(d, "jmolecules-bom", "org.jmolecules:jmolecules-bom", "jmolecules");
        }
        for (Vertical v : request.verticals()) {
            d.add(new PlatformVertical(
                    v.name(),
                    v.architecture().id(),
                    v.architecture().title(),
                    v.database() == Database.POSTGRES,
                    v.api().contains(Api.GRPC),
                    v.api().contains(Api.REST),
                    request.webVerticals().contains(v.name()),
                    v.port()));
        }
        checklist(d, request.options());
        return d;
    }

    private void files(ProjectDescription d, String set) {
        files(d, set, "", file -> file);
    }

    /**
     * Adds a template set's files under {@code prefix}. {@code place} gives each file's path inside the prefix, or
     * null to leave the file out.
     */
    private void files(ProjectDescription d, String set, String prefix, Function<String, @Nullable String> place) {
        String packagePath = d.request().packagePath();
        for (String file : templates.files(set)) {
            String placed = place.apply(file);
            if (placed == null) {
                continue;
            }
            String path = placed.replace("_package_", packagePath);
            if (path.equals("gitignore") || path.equals("gitattributes")) {
                path = "." + path;
            } else if (path.endsWith("/gitignore")
                    || path.endsWith("/dockerignore")
                    || path.endsWith("/prettierignore")) {
                int slash = path.lastIndexOf('/');
                path = path.substring(0, slash + 1) + "." + path.substring(slash + 1);
            }
            d.add(new Contribution.File(
                    prefix + path, set + "/" + file, path.equals("gradlew") || path.endsWith(".sh")));
        }
    }

    private static void base(ProjectDescription d) {
        ProjectRequest r = d.request();
        Baseline b = d.baseline();

        d.add(new Value("baseline", b.id()))
                // The release notes after this baseline say how to upgrade the project (data/releases.yaml).
                .add(new Value("releaseNotes", "https://initializer.pyahu.io/releases/#" + b.id().replace('.', '-')))
                .add(new Value("javaFeature", Integer.toString(b.javaFeature())))
                .add(new Value("springBoot", b.springBoot()))
                .add(new Value("gradleVersion", b.version("gradle")))
                .add(new Value("gradleSha256", b.required("gradle", Pin::distributionSha256Sum, "checksum")))
                .add(new Value("jdkImage", image(b, "temurin-jdk-image")))
                .add(new Value("jdkDigest", b.required("temurin-jdk-image", Pin::digest, "digest")))
                .add(new Value("jreImage", image(b, "temurin-jre-image")))
                .add(new Value(
                        "lgtmImage",
                        "grafana/otel-lgtm:" + b.version("otel-lgtm-image") + "@"
                                + b.required("otel-lgtm-image", Pin::digest, "digest")))
                .add(new Value("podSecurityVersion", podSecurityVersion(b)))
                // The local stack's PostgreSQL also holds ZITADEL's data, so a project without a database names it too;
                // the platform's CI keeps it ready for a vertical with a database, also one added later.
                .add(new Value("postgresImage", image(b, "postgres-image")))
                // The local stack of pyahu.yaml (local development guide, steps 2 and 5).
                .add(new Value("pyahuCliVersion", b.version("pyahu-cli")))
                .add(new Value("zitadelVersion", "v" + b.version("zitadel")))
                // The oldest mise that runs the tasks of mise.toml as the Start workflow tested them (step 9).
                .add(new Value("miseVersion", b.version("mise")))
                // The folder of gradle-ci.sh, which the Dockerfile's build stage also runs.
                .add(new Value(
                        "gradleCiDir", (r.azure() ? AZURE_GRADLE_CI : GITHUB_GRADLE_CI).replace("/gradle-ci.sh", "")))
                .add(new Value("architectureTitle", r.architecture().title()))
                .add(new Value("architectureGuide", r.architecture().guide()));

        version(d, "spring-boot", "spring-boot");
        version(d, "spring-modulith", "spring-modulith");
        version(d, "opentelemetry-logback-appender", "opentelemetry-logback-appender");
        version(d, "archunit", "archunit");
        version(d, "error-prone", "error-prone");
        version(d, "nullaway", "nullaway");
        version(d, "palantir-java-format", "palantir-java-format");
        version(d, "errorprone-gradle-plugin", "errorprone-gradle-plugin");
        version(d, "spotless", "spotless-gradle-plugin");
        version(d, "pmd", "pmd");
        version(d, "jacoco", "jacoco");
        version(d, "pitest", "pitest");
        version(d, "pitest-junit5", "pitest-junit5-plugin");
        version(d, "pitest-gradle-plugin", "pitest-gradle-plugin");
        version(d, "cyclonedx", "cyclonedx-gradle-plugin");

        d.add(new CatalogPlugin("spring-boot", "org.springframework.boot", "spring-boot"))
                .add(new CatalogPlugin("errorprone", "net.ltgt.errorprone", "errorprone-gradle-plugin"))
                .add(new CatalogPlugin("spotless", "com.diffplug.spotless", "spotless"))
                .add(new CatalogPlugin("pitest", "info.solidsoft.pitest", "pitest-gradle-plugin"))
                .add(new CatalogPlugin("cyclonedx", "org.cyclonedx.bom", "cyclonedx"));
        if (r.rest()) {
            // The build generates the controllers' interfaces from the OpenAPI contract (REST APIs guide, step 2).
            version(d, "openapi-generator", "openapi-generator-gradle-plugin");
            d.add(new CatalogPlugin("openapi-generator", "org.openapi.generator", "openapi-generator"));
        }

        // Three BOMs through platform(), repeated for the configurations that need them (build quality guide,
        // step 3). The jMolecules BOM joins them in the hexagonal recipe.
        library(d, "spring-boot-dependencies", "org.springframework.boot:spring-boot-dependencies", "spring-boot");
        library(d, "spring-modulith-bom", "org.springframework.modulith:spring-modulith-bom", "spring-modulith");
        for (String configuration : List.of("implementation", "testImplementation")) {
            platform(d, configuration, "spring-boot-dependencies");
            platform(d, configuration, "spring-modulith-bom");
        }
        platform(d, "testRuntimeOnly", "spring-boot-dependencies");
        platform(d, "developmentOnly", "spring-boot-dependencies");

        implementation(d, "spring-boot-starter-webmvc", "org.springframework.boot:spring-boot-starter-webmvc");
        implementation(d, "spring-boot-starter-validation", "org.springframework.boot:spring-boot-starter-validation");
        implementation(d, "spring-boot-starter-actuator", "org.springframework.boot:spring-boot-starter-actuator");
        implementation(
                d, "spring-boot-starter-opentelemetry", "org.springframework.boot:spring-boot-starter-opentelemetry");
        library(
                d,
                "opentelemetry-logback-appender",
                "io.opentelemetry.instrumentation:opentelemetry-logback-appender-1.0",
                "opentelemetry-logback-appender");
        d.add(new Dependency(Section.MAIN, "implementation", "libs.opentelemetry.logback.appender"));
        implementation(d, "jspecify", "org.jspecify:jspecify");

        // Local loop only: never in the production jar (local development guide, steps 3 and 8). With the Pyahu CLI
        // the build passes the local settings to bootRun instead of Docker Compose support (step 2).
        if (!r.pyahu()) {
            library(d, "spring-boot-docker-compose", "org.springframework.boot:spring-boot-docker-compose", null);
            d.add(new Dependency(Section.DEVELOPMENT, "developmentOnly", "libs.spring.boot.docker.compose"));
        }
        library(d, "spring-boot-devtools", "org.springframework.boot:spring-boot-devtools", null);
        d.add(new Dependency(Section.DEVELOPMENT, "developmentOnly", "libs.spring.boot.devtools"));

        library(d, "error-prone-core", "com.google.errorprone:error_prone_core", "error-prone");
        library(d, "nullaway", "com.uber.nullaway:nullaway", "nullaway");
        d.add(new Dependency(Section.ANALYSIS, "errorprone", "libs.error.prone.core"))
                .add(new Dependency(Section.ANALYSIS, "errorprone", "libs.nullaway"));

        test(d, "spring-boot-starter-webmvc-test", "org.springframework.boot:spring-boot-starter-webmvc-test", null);
        test(d, "spring-modulith-starter-test", "org.springframework.modulith:spring-modulith-starter-test", null);
        test(d, "archunit-junit5", "com.tngtech.archunit:archunit-junit5", "archunit");

        // One application.yaml with local defaults that each environment overrides (configuration guide, step 1).
        property(d, "spring.application.name", r.name());
        property(d, "spring.threads.virtual.enabled", "true");
        property(d, "spring.lifecycle.timeout-per-shutdown-phase", "20s");
        property(d, "spring.mvc.problemdetails.enabled", "true");
        // Behind the ingress: trust its forwarded headers, so HSTS and client addresses are right (security guide,
        // step 5). Narrow server.tomcat.remoteip.internal-proxies to the ingress in each environment.
        property(d, "server.request.header.forwarded.strategy", "web-server");
        property(d, "logging.structured.format.console", "ecs");
        property(d, "management.server.port", "8081");
        property(d, "management.endpoints.web.exposure.include", "health,info");
        property(d, "management.endpoint.health.probes.add-additional-paths", "true");
        property(d, "management.opentelemetry.resource-attributes.[service.version]", "${APP_VERSION:dev}");
        property(
                d,
                "management.opentelemetry.resource-attributes.[deployment.environment.name]",
                "${DEPLOYMENT_ENVIRONMENT:local}");
        property(d, "management.otlp.metrics.export.base-time-unit", "seconds");
        property(d, "management.otlp.metrics.export.step", "30s");
        property(d, "management.tracing.sampling.probability", "${TRACING_SAMPLING_PROBABILITY:0.1}");
        property(d, "management.metrics.distribution.percentiles-histogram.[http.server.requests]", "true");
    }

    private static void hexagonal(ProjectDescription d) {
        String p = d.request().packageName();
        boolean postgres = d.request().database() == Database.POSTGRES;
        version(d, "jmolecules", "jmolecules-bom");
        library(d, "jmolecules-bom", "org.jmolecules:jmolecules-bom", "jmolecules");
        platform(d, "implementation", "jmolecules-bom");
        platform(d, "testImplementation", "jmolecules-bom");
        implementation(d, "jmolecules-hexagonal-architecture", "org.jmolecules:jmolecules-hexagonal-architecture");
        test(d, "jmolecules-archunit", "org.jmolecules.integrations:jmolecules-archunit", null);
        apiPackage(d, p + ".ping.adapter.in.web.api");
        d.add(new Value(
                "layout",
                rows(
                        "src/main/java/.../ping/domain/",
                        "The rules, plain Java.",
                        "src/main/java/.../ping/application/port/",
                        "What the capability offers and needs.",
                        "src/main/java/.../ping/application/service/",
                        "The use cases behind the ports.",
                        "src/main/java/.../ping/adapter/",
                        postgres ? "The web and the database." : "The web and, later, the database.")));
    }

    private static void dddLayered(ProjectDescription d) {
        String p = d.request().packageName();
        boolean postgres = d.request().database() == Database.POSTGRES;
        apiPackage(d, p + ".ping.presentation.api");
        d.add(new Value(
                "layout",
                rows(
                        "src/main/java/.../ping/presentation/",
                        "The web layer.",
                        "src/main/java/.../ping/application/",
                        "The use cases.",
                        "src/main/java/.../ping/domain/",
                        "The rules, plain Java.",
                        "src/main/java/.../ping/infrastructure/",
                        postgres ? "The database." : "The database and clients, later.")));
    }

    /**
     * PostgreSQL through JDBC (database guide). The application only reads and writes data; a Job applies the
     * changelog with the migration role; readiness waits for it.
     */
    private static void postgres(ProjectDescription d) {
        ProjectRequest r = d.request();
        Baseline b = d.baseline();
        // Unquoted SQL names: the database, the schema and the roles share this prefix.
        String db = r.name().replace('-', '_');
        d.add(new Value("dbName", db))
                .add(new Value("postgresVersion", b.version("postgres-image")))
                .add(new Value("postgresDigest", b.required("postgres-image", Pin::digest, "digest")));

        implementation(d, "spring-boot-starter-jdbc", "org.springframework.boot:spring-boot-starter-jdbc");
        implementation(d, "spring-boot-starter-liquibase", "org.springframework.boot:spring-boot-starter-liquibase");
        // JDBC spans and the trace ID in the pool's logs (observability guide, step 3).
        version(d, "datasource-micrometer", "datasource-micrometer");
        library(
                d,
                "datasource-micrometer-spring-boot",
                "net.ttddyy.observation:datasource-micrometer-spring-boot",
                "datasource-micrometer");
        d.add(new Dependency(Section.MAIN, "implementation", "libs.datasource.micrometer.spring.boot"));
        library(d, "postgresql", "org.postgresql:postgresql", null);
        d.add(new Dependency(Section.MAIN, "runtimeOnly", "libs.postgresql"));
        test(d, "spring-boot-testcontainers", "org.springframework.boot:spring-boot-testcontainers", null);
        test(d, "testcontainers-junit-jupiter", "org.testcontainers:testcontainers-junit-jupiter", null);
        test(d, "testcontainers-postgresql", "org.testcontainers:testcontainers-postgresql", null);

        // A local default the Deployment replaces: the database of pyahu.yaml, or Docker Compose's on the laptop
        // (configuration guide).
        property(d, "spring.datasource.url", "jdbc:postgresql://localhost:5432/" + db);
        // A small, fixed pool and short waits, in milliseconds (database guide, steps 1, 2 and 9).
        property(d, "spring.datasource.hikari.maximum-pool-size", "5");
        property(d, "spring.datasource.hikari.minimum-idle", "5");
        property(d, "spring.datasource.hikari.connection-timeout", "3000");
        property(d, "spring.datasource.hikari.max-lifetime", "1500000");
        property(d, "spring.datasource.hikari.keepalive-time", "120000");
        property(d, "spring.datasource.hikari.leak-detection-threshold", "60000");
        property(d, "spring.datasource.hikari.schema", db);
        property(d, "spring.datasource.hikari.data-source-properties.ApplicationName", r.name());
        property(d, "spring.transaction.default-timeout", "10s");
        property(d, "spring.jdbc.template.query-timeout", "5s");
        // The migration Job turns it on; the application never migrates (step 5).
        property(d, "spring.liquibase.enabled", "false");
        property(d, "spring.liquibase.default-schema", db);
        property(d, "management.endpoint.health.group.readiness.include", "readinessState,migrations");
    }

    /**
     * gRPC next to the web server (gRPC services guide): the server on its own port, named health checks for the
     * probes, reflection off and connections that move between pods.
     */
    private static void grpc(ProjectDescription d) {
        ProjectRequest r = d.request();
        String protoFile = r.packagePath() + "/v1/ping_service.proto";
        d.add(new Value("protoFile", protoFile))
                // The names protoc-gen-es gives the generated TypeScript (gRPC frontend guide, step 2).
                .add(new Value("protoModule", protoFile.replace(".proto", "")))
                .add(new Value(
                        "protoSymbol", "file_" + protoFile.replace(".proto", "").replace('/', '_')))
                .add(new Value(
                        "protoDescriptor",
                        SampleProto.descriptor(
                                protoFile,
                                r.packageName() + ".v1",
                                d.value("grpcPackage"),
                                r.database() == Database.POSTGRES)));
        implementation(
                d, "spring-boot-starter-grpc-server", "org.springframework.boot:spring-boot-starter-grpc-server");
        test(
                d,
                "spring-boot-starter-grpc-server-test",
                "org.springframework.boot:spring-boot-starter-grpc-server-test",
                null);
        // Tools such as grpcurl list the methods through reflection: on for the laptop only (step 8).
        property(d, "spring.grpc.server.reflection.enabled", "false");
        // Liveness and readiness as named checks, never the overall health (step 8).
        property(d, "management.endpoint.health.probes.enabled", "true");
        property(d, "spring.grpc.server.health.service.liveness.include", "livenessState");
        property(
                d,
                "spring.grpc.server.health.service.readiness.include",
                r.database() == Database.POSTGRES ? "readinessState,migrations" : "readinessState");
        // Clients reconnect now and then, so new pods get calls behind a plain Service (step 9).
        property(d, "spring.grpc.server.keepalive.connection.max-age", "5m");
        // gRPC Java brings a Guava with a fixed high vulnerability; the build constrains it to this one.
        version(d, "guava", "guava");
        library(d, "guava", "com.google.guava:guava", "guava");
    }

    /**
     * The protobuf plugin of a project of one service, which compiles its own contract with protoc and the gRPC
     * generator at the versions of the libraries Spring Boot manages (Protobuf contracts guide, step 1).
     */
    private static void protobuf(ProjectDescription d) {
        version(d, "protobuf", "protobuf-java");
        version(d, "grpc", "grpc-java");
        version(d, "protobuf-plugin", "protobuf-gradle-plugin");
        d.add(new CatalogPlugin("protobuf", "com.google.protobuf", "protobuf-plugin"));
    }

    /** A resource server that accepts only tokens for this API (security guide, steps 1 to 4). */
    private static void oidc(ProjectDescription d) {
        ProjectRequest r = d.request();
        implementation(
                d,
                "spring-boot-starter-security-oauth2-resource-server",
                "org.springframework.boot:spring-boot-starter-security-oauth2-resource-server");
        test(
                d,
                "spring-boot-starter-security-oauth2-resource-server-test",
                "org.springframework.boot:spring-boot-starter-security-oauth2-resource-server-test",
                null);
        // The local defaults point at ZITADEL of pyahu.yaml, or at the mock identity provider of compose.yml.
        property(
                d,
                "spring.security.oauth2.resourceserver.jwt.issuer-uri",
                r.pyahu()
                        ? "${OIDC_ISSUER_URI:https://zitadel.localhost}"
                        : "${OIDC_ISSUER_URI:http://localhost:8090/default}");
        // A vertical accepts the platform's audience, so one login reaches every vertical (ADR 0004).
        String audience = d.hasValue("platform") ? d.value("platform") : r.name();
        d.add(new Value("audience", audience));
        property(d, "spring.security.oauth2.resourceserver.jwt.audiences", "${OIDC_AUDIENCE:" + audience + "}");
        property(d, "spring.security.oauth2.resourceserver.jwt.jws-algorithms", "RS256");
    }

    /** The launcher goes last, so the test section ends the same way whatever the options. */
    private static void runtimeLauncher(ProjectDescription d) {
        library(d, "junit-platform-launcher", "org.junit.platform:junit-platform-launcher", null);
        d.add(new Dependency(Section.TEST, "testRuntimeOnly", "libs.junit.platform.launcher"));
    }

    private void checklist(ProjectDescription d) {
        checklist(d, d.request().options());
    }

    private void checklist(ProjectDescription d, Map<String, Object> options) {
        for (ChecklistItem item : checklists.all()) {
            if (item.appliesTo(options)) {
                d.add(new ChecklistEntry(item));
            }
        }
    }

    private static String image(Baseline b, String component) {
        return b.required(component, Pin::image, "image") + "@" + b.required(component, Pin::digest, "digest");
    }

    /** The oldest Kubernetes minor of the baseline, such as {@code v1.36}: what the namespace label pins. */
    private static String podSecurityVersion(Baseline b) {
        return b.components().keySet().stream()
                .filter(k -> k.startsWith("kubernetes-"))
                .map(k -> k.substring("kubernetes-".length()))
                .min(Comparator.comparingInt((String v) -> Integer.parseInt(v.split("\\.", -1)[0]))
                        .thenComparingInt(v -> Integer.parseInt(v.split("\\.", -1)[1])))
                .map(v -> "v" + v)
                .orElseThrow(() -> new IllegalStateException("baseline " + b.id() + " has no Kubernetes version"));
    }

    /** Rows of the README's layout table, one per path. */
    private static String rows(String... pathsAndDescriptions) {
        List<String> rows = new ArrayList<>();
        for (int i = 0; i < pathsAndDescriptions.length; i += 2) {
            rows.add("| `" + pathsAndDescriptions[i] + "` | " + pathsAndDescriptions[i + 1] + " |");
        }
        return String.join("\n", rows);
    }

    /** The package of the generated contract, unless the recipe already placed it elsewhere. */
    private static void apiPackage(ProjectDescription d, String name) {
        if (!d.hasValue("apiPackage")) {
            d.add(new Value("apiPackage", name));
        }
    }

    private static void version(ProjectDescription d, String alias, String component) {
        d.add(new CatalogVersion(alias, d.baseline().version(component)));
    }

    private static void library(ProjectDescription d, String alias, String module, @Nullable String versionRef) {
        d.add(new CatalogLibrary(alias, module, versionRef));
    }

    private static void platform(ProjectDescription d, String configuration, String alias) {
        d.add(new Dependency(Section.PLATFORMS, configuration, "platform(libs." + alias.replace('-', '.') + ")"));
    }

    private static void implementation(ProjectDescription d, String alias, String module) {
        library(d, alias, module, null);
        d.add(new Dependency(Section.MAIN, "implementation", "libs." + alias.replace('-', '.')));
    }

    private static void test(ProjectDescription d, String alias, String module, @Nullable String versionRef) {
        library(d, alias, module, versionRef);
        d.add(new Dependency(Section.TEST, "testImplementation", "libs." + alias.replace('-', '.')));
    }

    private static void property(ProjectDescription d, String name, String value) {
        d.add(new Property(name, value));
    }
}
