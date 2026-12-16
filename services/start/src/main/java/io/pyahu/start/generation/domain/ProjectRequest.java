package io.pyahu.start.generation.domain;

import static java.util.Objects.requireNonNull;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.jspecify.annotations.Nullable;

/**
 * What someone asked for, validated. Build it with {@link #of}; a request that exists is a request the engine
 * can generate.
 */
public record ProjectRequest(
        String name,
        String group,
        String packageName,
        String description,
        Architecture architecture,
        Database database,
        Auth auth,
        Frontend frontend,
        Set<Api> api,
        LocalStack local,
        Deploy deploy,
        Ci ci)
        implements GenerationRequest {

    private static final Set<String> JAVA_KEYWORDS = Set.of(
            "abstract",
            "assert",
            "boolean",
            "break",
            "byte",
            "case",
            "catch",
            "char",
            "class",
            "const",
            "continue",
            "default",
            "do",
            "double",
            "else",
            "enum",
            "extends",
            "false",
            "final",
            "finally",
            "float",
            "for",
            "goto",
            "if",
            "implements",
            "import",
            "instanceof",
            "int",
            "interface",
            "long",
            "native",
            "new",
            "null",
            "package",
            "private",
            "protected",
            "public",
            "return",
            "short",
            "static",
            "strictfp",
            "super",
            "switch",
            "synchronized",
            "this",
            "throw",
            "throws",
            "transient",
            "true",
            "try",
            "void",
            "volatile",
            "while",
            "_");

    public ProjectRequest {
        requireNonNull(name, "name");
        requireNonNull(group, "group");
        requireNonNull(packageName, "packageName");
        requireNonNull(description, "description");
        requireNonNull(architecture, "architecture");
        requireNonNull(database, "database");
        requireNonNull(auth, "auth");
        requireNonNull(frontend, "frontend");
        requireNonNull(api, "api");
        requireNonNull(local, "local");
        requireNonNull(deploy, "deploy");
        requireNonNull(ci, "ci");
        if (api.isEmpty()) {
            throw new IllegalArgumentException("a service exposes at least one API");
        }
        api = Set.copyOf(api);
    }

    /**
     * A request for the platform of a monorepo, which serves no API of its own (its verticals do) and starts its local
     * dependencies with the Pyahu CLI.
     */
    public ProjectRequest(
            String name,
            String group,
            String packageName,
            String description,
            Architecture architecture,
            Database database,
            Auth auth,
            Frontend frontend) {
        this(
                name,
                group,
                packageName,
                description,
                architecture,
                database,
                auth,
                frontend,
                Set.of(Api.REST),
                LocalStack.PYAHU,
                Deploy.DEFAULT,
                Ci.DEFAULT);
    }

    /** Whether the Pyahu CLI starts the local dependencies, from pyahu.yaml. */
    public boolean pyahu() {
        return local == LocalStack.PYAHU;
    }

    /** Whether a Helm chart renders the manifests, in place of the Kustomize overlays (ADR 0010). */
    public boolean helm() {
        return deploy == Deploy.HELM;
    }

    /** Whether Azure Pipelines builds the project, in place of GitHub Actions (ADR 0010). */
    public boolean azure() {
        return ci == Ci.AZURE_DEVOPS;
    }

    /** Whether the service serves gRPC. */
    public boolean grpc() {
        return api.contains(Api.GRPC);
    }

    /** Whether the service serves REST. */
    public boolean rest() {
        return api.contains(Api.REST);
    }

    /**
     * Validates the fields and fills in the defaults. A blank value counts as absent, as an empty form field does.
     *
     * @param fields values by {@link ProjectField#id()}; an absent field takes its default
     * @throws InvalidProjectRequest with every rejected field, never only the first
     */
    public static ProjectRequest of(Map<String, String> fields) {
        List<FieldError> errors = new ArrayList<>();
        String n = check(ProjectField.NAME, fields, errors);
        String g = check(ProjectField.GROUP, fields, errors);
        keywords(ProjectField.GROUP, g, errors);
        // A package derived from a rejected name or group would only repeat their errors.
        String packageName = fields.get(ProjectField.PACKAGE.id());
        boolean derived = packageName == null || packageName.isBlank();
        String p = derived ? g + "." + n.replace("-", "") : check(ProjectField.PACKAGE, packageName, "", errors);
        if (!derived || errors.isEmpty()) {
            keywords(ProjectField.PACKAGE, p, errors);
        }
        String d = check(ProjectField.DESCRIPTION, fields, errors);
        String a = check(ProjectField.ARCHITECTURE, fields, errors);
        String db = check(ProjectField.DATABASE, fields, errors);
        String auth = check(ProjectField.AUTH, fields, errors);
        String f = check(ProjectField.FRONTEND, fields, errors);
        String api = check(ProjectField.API, fields, errors);
        String local = check(ProjectField.LOCAL, fields, errors);
        String deploy = check(ProjectField.DEPLOY, fields, errors);
        String ci = check(ProjectField.CI, fields, errors);
        if (local.equals(LocalStack.PYAHU.id())
                && n.length() > LocalStack.MAX_STACK_NAME
                && n.length() <= ProjectField.NAME.maxLength()) {
            errors.add(new FieldError(
                    ProjectField.NAME.id(),
                    "at most " + LocalStack.MAX_STACK_NAME + " characters with local=pyahu: pyahu.yaml names the"
                            + " local cluster after the project"));
        }
        boolean grpc = Api.parse(api).map(apis -> apis.contains(Api.GRPC)).orElse(false);
        if (grpc && errors.isEmpty()) {
            // The generated contract sits outside the service's packages (Protobuf contracts guide, step 1); inside
            // them, the architecture rules would treat the generated classes as the service's own.
            String contract = g + ".api." + n.replace("-", "");
            if (contract.equals(p) || contract.startsWith(p + ".") || p.startsWith(contract + ".")) {
                errors.add(new FieldError(
                        derived ? ProjectField.NAME.id() : ProjectField.PACKAGE.id(),
                        "with gRPC the generated contract goes to " + contract + ", which must be outside the package "
                                + p));
            }
        }
        for (ProjectField field : List.of(ProjectField.VERTICALS, ProjectField.WEB_VERTICALS)) {
            String value = fields.get(field.id());
            if (value != null && !value.isBlank()) {
                errors.add(new FieldError(field.id(), "only with layout=monorepo"));
            }
        }
        if (!errors.isEmpty()) {
            throw new InvalidProjectRequest(errors);
        }
        return new ProjectRequest(
                n,
                g,
                p,
                d,
                Choice.of(Architecture.class, a).orElseThrow(),
                Choice.of(Database.class, db).orElseThrow(),
                Choice.of(Auth.class, auth).orElseThrow(),
                Choice.of(Frontend.class, f).orElseThrow(),
                Api.parse(api).orElseThrow(),
                Choice.of(LocalStack.class, local).orElseThrow(),
                Choice.of(Deploy.class, deploy).orElseThrow(),
                Choice.of(Ci.class, ci).orElseThrow());
    }

    /** The package as a directory, such as {@code com/example/demo}. */
    public String packagePath() {
        return packageName.replace('.', '/');
    }

    /**
     * The options in the shape the guides' checklist filters on (see CONTRIBUTING.md, "Checklist"). No project has
     * messaging or a cache yet.
     */
    @Override
    public Map<String, Object> options() {
        Map<String, Object> options = new LinkedHashMap<>();
        options.put("layout", Layout.SINGLE.id());
        options.put("architecture", architecture.id());
        options.put("api", Api.ids(api));
        options.put("database", database.id());
        if (database == Database.POSTGRES) {
            options.put("persistence", "jdbc");
        }
        options.put("kafka.enabled", false);
        options.put("kafka.outbox", false);
        options.put("rabbitmq", false);
        options.put("cache", false);
        options.put("auth", auth == Auth.OIDC);
        options.put("frontend", frontend.id());
        options.put("pyahuCli", pyahu());
        options.put("deploy", deploy.id());
        options.put("ci", ci.id());
        options.put("sample", true);
        return options;
    }

    static String check(ProjectField field, Map<String, String> fields, List<FieldError> errors) {
        return check(field, fields.get(field.id()), requireNonNull(field.defaultValue(), field.id()), errors);
    }

    static String check(ProjectField field, @Nullable String value, String fallback, List<FieldError> errors) {
        if (value == null || value.isBlank()) {
            return fallback;
        }
        String v = value.strip();
        if (v.length() > field.maxLength()) {
            errors.add(new FieldError(field.id(), "at most " + field.maxLength() + " characters"));
        } else if (!field.choices().isEmpty() && field.choices().stream().noneMatch(c -> c.id().equals(v))) {
            errors.add(new FieldError(
                    field.id(),
                    "must be one of "
                            + String.join(
                                    ", ",
                                    field.choices().stream().map(Choice::id).toList())));
        } else if (!field.pattern().matcher(v).matches()) {
            errors.add(
                    new FieldError(field.id(), "must match " + field.pattern().pattern()));
        }
        return v;
    }

    static void keywords(ProjectField field, String value, List<FieldError> errors) {
        for (String segment : value.toLowerCase(Locale.ROOT).split("\\.", -1)) {
            if (JAVA_KEYWORDS.contains(segment)) {
                errors.add(new FieldError(field.id(), "'" + segment + "' is a Java keyword"));
            }
        }
    }
}
