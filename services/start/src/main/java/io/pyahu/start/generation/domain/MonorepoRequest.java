package io.pyahu.start.generation.domain;

import static java.util.Objects.requireNonNull;

import java.util.ArrayList;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * A monorepo of verticals in one Gradle build (monorepo guide, ADR 0004): the platform's name, group and
 * description, one identity provider for all, and each vertical with its own architecture and database. Its local
 * dependencies always start with the Pyahu CLI.
 */
public record MonorepoRequest(
        String name, String group, String description, Auth auth, List<Vertical> verticals, Set<String> webVerticals)
        implements GenerationRequest {

    /** More would make one zip a platform nobody reviews; add the rest as folders later. */
    static final int MAX_VERTICALS = 8;

    /** Vertical names that would clash with the platform's own packages and project names. */
    private static final Set<String> RESERVED = Set.of("api", "lib", "platform", "build-logic");

    /** The first vertical's local port; each next one takes the next ten (8110, 8120, ...). */
    private static final int FIRST_PORT = 8110;

    public MonorepoRequest {
        requireNonNull(name, "name");
        requireNonNull(group, "group");
        requireNonNull(description, "description");
        requireNonNull(auth, "auth");
        verticals = List.copyOf(verticals);
        webVerticals = Set.copyOf(webVerticals);
    }

    /**
     * Validates the fields of a monorepo. The architecture, database, frontend and API belong to each vertical, so the
     * fields of one service are refused.
     *
     * @throws InvalidProjectRequest with every rejected field
     */
    public static MonorepoRequest of(Map<String, String> fields) {
        List<FieldError> errors = new ArrayList<>();
        String n = ProjectRequest.check(ProjectField.NAME, fields, errors);
        String g = ProjectRequest.check(ProjectField.GROUP, fields, errors);
        ProjectRequest.keywords(ProjectField.GROUP, g, errors);
        String d = ProjectRequest.check(ProjectField.DESCRIPTION, fields, errors);
        String auth = ProjectRequest.check(ProjectField.AUTH, fields, errors);
        for (ProjectField single : List.of(
                ProjectField.PACKAGE,
                ProjectField.ARCHITECTURE,
                ProjectField.DATABASE,
                ProjectField.FRONTEND,
                ProjectField.API)) {
            String value = fields.get(single.id());
            if (value != null && !value.isBlank()) {
                errors.add(new FieldError(
                        single.id(),
                        single.equals(ProjectField.FRONTEND)
                                ? "use webVerticals with auth=oidc when layout=monorepo"
                                : "set per vertical in verticals when layout=monorepo"));
            }
        }
        // The delivery options are for a project of one service until a monorepo team needs them (ADR 0010).
        for (ProjectField delivery : List.of(ProjectField.DEPLOY, ProjectField.CI)) {
            String value = fields.get(delivery.id());
            if (value != null && !value.isBlank()) {
                errors.add(new FieldError(delivery.id(), "only for a project of one service (layout=single)"));
            }
        }
        // One pyahu.yaml starts every vertical's dependencies; a Compose file per vertical is what it replaced
        // (local development guide, step 3; ADR 0007).
        String local = ProjectRequest.check(ProjectField.LOCAL, fields, errors);
        if (local.equals(LocalStack.COMPOSE.id())) {
            errors.add(new FieldError(ProjectField.LOCAL.id(), "a monorepo starts its dependencies with pyahu"));
        }
        if (n.length() > LocalStack.MAX_STACK_NAME && n.length() <= ProjectField.NAME.maxLength()) {
            errors.add(new FieldError(
                    ProjectField.NAME.id(),
                    "at most " + LocalStack.MAX_STACK_NAME + " characters: pyahu.yaml names the local cluster after"
                            + " the platform"));
        }
        String list = fields.get(ProjectField.VERTICALS.id());
        List<Vertical> verticals = new ArrayList<>();
        if (list == null || list.isBlank()) {
            errors.add(new FieldError(ProjectField.VERTICALS.id(), "list at least one vertical"));
        } else {
            String checked = ProjectRequest.check(ProjectField.VERTICALS, list, "", errors);
            if (errors.stream().noneMatch(e -> e.field().equals(ProjectField.VERTICALS.id()))) {
                verticals = verticals(checked, errors);
            }
        }
        Set<String> web = webVerticals(fields, verticals, auth, errors);
        if (!errors.isEmpty()) {
            throw new InvalidProjectRequest(errors);
        }
        return new MonorepoRequest(n, g, d, Choice.of(Auth.class, auth).orElseThrow(), verticals, web);
    }

    private static Set<String> webVerticals(
            Map<String, String> fields, List<Vertical> verticals, String auth, List<FieldError> errors) {
        String field = ProjectField.WEB_VERTICALS.id();
        String value = fields.getOrDefault(field, "").strip();
        if (value.isEmpty()) {
            return Set.of();
        }
        if (!Auth.OIDC.id().equals(auth)) {
            errors.add(new FieldError(field, "select OpenID Connect (auth=oidc) to enable the portal"));
        }
        if (verticals.stream().anyMatch(v -> v.name().equals("portal-sessions") && v.database() == Database.POSTGRES)) {
            errors.add(new FieldError(field, "portal-sessions conflicts with the portal database"));
        }
        var names = verticals.stream().map(Vertical::name).toList();
        var reserved =
                Set.of("portal", "api", "login", "logout", "account", "public", "assets", "auth", "favicon", "static");
        Set<String> selected = new HashSet<>();
        if (value.length() > ProjectField.WEB_VERTICALS.maxLength()
                || !ProjectField.WEB_VERTICALS.pattern().matcher(value).matches()) {
            errors.add(new FieldError(field, "list vertical names separated by commas"));
            return selected;
        }
        for (String name : value.split(",", -1)) {
            if (!names.contains(name)) {
                errors.add(new FieldError(field, name + " is not a declared vertical"));
            } else if (reserved.contains(name)) {
                errors.add(new FieldError(field, name + " is reserved by the portal"));
            } else if (!selected.add(name)) {
                errors.add(new FieldError(field, name + " is listed twice"));
            }
        }
        return selected;
    }

    private static List<Vertical> verticals(String list, List<FieldError> errors) {
        String field = ProjectField.VERTICALS.id();
        List<Vertical> verticals = new ArrayList<>();
        Set<String> names = new HashSet<>();
        String[] entries = list.split(",", -1);
        if (entries.length > MAX_VERTICALS) {
            errors.add(new FieldError(field, "at most " + MAX_VERTICALS + " verticals; add more later as folders"));
            return verticals;
        }
        for (String entry : entries) {
            String[] parts = entry.split(":", -1);
            String name = parts[0];
            String architecture = parts.length > 1 ? parts[1] : Architecture.DEFAULT.id();
            String database = parts.length > 2 ? parts[2] : Database.NONE.id();
            String exposed = parts.length > 3 ? parts[3] : String.join("+", Api.ids(Api.DEFAULT));
            var a = Choice.of(Architecture.class, architecture);
            var db = Choice.of(Database.class, database);
            var api = Api.parse(exposed);
            String pkg = name.replace("-", "");
            if (!name.matches(ProjectField.NAME.pattern().pattern()) || name.length() > ProjectField.NAME.maxLength()) {
                errors.add(new FieldError(
                        field,
                        name + ": a name is lowercase words joined by hyphens, at most " + ProjectField.NAME.maxLength()
                                + " characters"));
            } else if (RESERVED.contains(name) || name.endsWith("-api") || name.startsWith("lib-")) {
                // The build names a contract <name>-api and a library lib-<name>: a vertical cannot take those.
                errors.add(new FieldError(field, name + ": a reserved name"));
            } else if (!names.add(pkg)) {
                // order-history and orderhistory would share one Java package.
                errors.add(new FieldError(field, name + ": listed twice, or the same package as another"));
            } else if (a.isEmpty()) {
                errors.add(new FieldError(field, name + ": architecture must be one of hexagonal, ddd-layered"));
            } else if (db.isEmpty()) {
                errors.add(new FieldError(field, name + ": database must be one of none, postgres"));
            } else if (api.isEmpty()) {
                errors.add(new FieldError(field, name + ": api must be grpc, rest or grpc+rest"));
            } else {
                ProjectRequest.keywords(ProjectField.VERTICALS, name.replace("-", ""), errors);
                verticals.add(new Vertical(
                        name,
                        a.orElseThrow(),
                        db.orElseThrow(),
                        api.orElseThrow(),
                        FIRST_PORT + 10 * verticals.size()));
            }
        }
        return verticals;
    }

    /** A vertical as one service of the platform: its package is the group followed by its name. */
    public ProjectRequest service(Vertical vertical) {
        return new ProjectRequest(
                vertical.name(),
                group,
                group + "." + vertical.name().replace("-", ""),
                "The " + vertical.name() + " vertical of " + name,
                vertical.architecture(),
                vertical.database(),
                auth,
                Frontend.NONE,
                vertical.api(),
                LocalStack.PYAHU,
                Deploy.DEFAULT,
                Ci.DEFAULT);
    }

    /** Whether any vertical keeps a database: the platform's CI then needs PostgreSQL for its smoke tests. */
    public boolean anyPostgres() {
        return verticals.stream().anyMatch(v -> v.database() == Database.POSTGRES);
    }

    /** Each option lists the values of its verticals, so an item applies when it applies to one of them. */
    @Override
    public Map<String, Object> options() {
        Map<String, Object> options = new LinkedHashMap<>();
        options.put("layout", Layout.MONOREPO.id());
        options.put(
                "architecture",
                verticals.stream().map(v -> v.architecture().id()).distinct().toList());
        Set<Api> apis = EnumSet.noneOf(Api.class);
        verticals.forEach(v -> apis.addAll(v.api()));
        options.put("api", Api.ids(apis));
        options.put(
                "database",
                verticals.stream().map(v -> v.database().id()).distinct().toList());
        if (anyPostgres()) {
            options.put("persistence", "jdbc");
        }
        options.put("kafka.enabled", false);
        options.put("kafka.outbox", false);
        options.put("rabbitmq", false);
        options.put("cache", false);
        options.put("auth", auth == Auth.OIDC);
        options.put("frontend", webVerticals.isEmpty() ? Frontend.NONE.id() : Frontend.NEXTJS.id());
        options.put("pyahuCli", true);
        options.put("deploy", Deploy.DEFAULT.id());
        options.put("ci", Ci.DEFAULT.id());
        options.put("sample", true);
        return options;
    }
}
