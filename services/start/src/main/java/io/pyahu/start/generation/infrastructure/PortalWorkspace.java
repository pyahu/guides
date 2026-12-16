package io.pyahu.start.generation.infrastructure;

import io.pyahu.start.generation.domain.MonorepoRequest;
import io.pyahu.start.generation.domain.ProjectFile;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** Materialize only selected workspaces. Keep npm's exact versions and integrity hashes from the reference build. */
final class PortalWorkspace {
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private final ClasspathTemplates templates;

    PortalWorkspace(ClasspathTemplates templates) {
        this.templates = templates;
    }

    List<ProjectFile> files(MonorepoRequest request) {
        List<ProjectFile> result = new ArrayList<>();
        for (String path : templates.files("portal-kit")) {
            switch (path) {
                case "package.json", "package-lock.json" -> {
                    /* adapted below */
                }
                case ".dockerignore" -> result.add(copy(path, "Dockerfile.dockerignore"));
                case "packages/platform-ui/package.json", "packages/session-client/package.json" -> {
                    var library = object(path);
                    library.withObjectProperty("exports").remove("./records");
                    if (path.startsWith("packages/platform-ui/")) {
                        library.withObjectProperty("exports").put("./service", "./service.tsx");
                    }
                    result.add(file(path, library));
                }
                default -> result.add(copy(path, path));
            }
        }
        var root = object("package.json");
        root.put("name", request.name());
        var scripts = root.withObjectProperty("scripts");
        scripts.remove("test:images");
        scripts.put("api", "node scripts/contracts.mjs");
        scripts.put("api:check", "node scripts/contracts.mjs --check");
        scripts.put("format", "prettier --write portal packages scripts verticals/*/web tests e2e");
        scripts.put("format:check", "prettier --check portal packages scripts verticals/*/web tests e2e");
        result.add(file("package.json", root));

        var lock = object("package-lock.json");
        lock.put("name", request.name());
        var packages = lock.withObjectProperty("packages");
        packages.withObjectProperty("").put("name", request.name());
        for (String key : List.copyOf(packages.propertyNames())) {
            if (key.startsWith("verticals/")
                    || packages.path(key).path("resolved").asString("").startsWith("verticals/")) {
                packages.remove(key);
            }
        }
        var zones = JSON.createArrayNode();
        for (String name : request.webVerticals().stream().sorted().toList()) {
            String dir = "verticals/" + name + "/web";
            String module = "@example/web-" + name;
            String label = name.substring(0, 1).toUpperCase(Locale.ROOT)
                    + name.substring(1).replace('-', ' ');
            var app = object("portal/package.json");
            app.put("name", module);
            var zone = app.putObject("zone");
            zone.put("en", label).put("pt", label).putArray("pages");
            result.add(file(dir + "/package.json", app));
            zones.addObject().put("id", name).put("href", "/" + name).setAll(zone);
            result.add(copy("portal/AGENTS.md", dir + "/AGENTS.md"));
            result.add(copy("portal/src/app/layout.tsx", dir + "/src/app/layout.tsx"));
            packages.putObject("node_modules/" + module).put("resolved", dir).put("link", true);
            var entry = packages.withObjectProperty("portal").deepCopy();
            entry.put("name", module);
            packages.set(dir, entry);
        }
        result.add(file("packages/session-client/zones.json", zones));
        result.add(file("package-lock.json", lock));
        return result;
    }

    private ObjectNode object(String path) {
        return (ObjectNode) JSON.readTree(templates.read("portal-kit/" + path));
    }

    private ProjectFile copy(String from, String to) {
        return new ProjectFile(to, templates.read("portal-kit/" + from), false);
    }

    private static ProjectFile file(String path, Object node) {
        return new ProjectFile(path, JSON.writerWithDefaultPrettyPrinter().writeValueAsBytes(node), false);
    }
}
