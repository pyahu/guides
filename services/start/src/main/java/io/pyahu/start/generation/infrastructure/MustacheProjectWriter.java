package io.pyahu.start.generation.infrastructure;

import com.samskivert.mustache.Mustache;
import com.samskivert.mustache.Template;
import io.pyahu.start.generation.domain.Auth;
import io.pyahu.start.generation.domain.ChecklistItem;
import io.pyahu.start.generation.domain.Contribution;
import io.pyahu.start.generation.domain.Contribution.CatalogLibrary;
import io.pyahu.start.generation.domain.Contribution.CatalogPlugin;
import io.pyahu.start.generation.domain.Contribution.CatalogVersion;
import io.pyahu.start.generation.domain.Contribution.ChecklistEntry;
import io.pyahu.start.generation.domain.Contribution.Dependency;
import io.pyahu.start.generation.domain.Contribution.PlatformVertical;
import io.pyahu.start.generation.domain.Contribution.Property;
import io.pyahu.start.generation.domain.Contribution.Section;
import io.pyahu.start.generation.domain.Contribution.Value;
import io.pyahu.start.generation.domain.Database;
import io.pyahu.start.generation.domain.Frontend;
import io.pyahu.start.generation.domain.MonorepoDescription;
import io.pyahu.start.generation.domain.ProjectArchive;
import io.pyahu.start.generation.domain.ProjectDescription;
import io.pyahu.start.generation.domain.ProjectFile;
import io.pyahu.start.generation.domain.ProjectRequest;
import io.pyahu.start.generation.domain.ProjectWriter;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Component;

/**
 * Renders every file with JMustache and packs them into a zip under a folder named after the project.
 *
 * <p>Templates use {@code [[ ]]} as delimiters, so the {@code ${{ }}} of GitHub Actions and the {@code {{ }}} of
 * other tools pass through untouched. A missing value fails the generation instead of writing an empty string.
 * Sections test the flag of one option, such as {@code [[#postgres]]}; anything more belongs in the recipe.
 */
@Component
class MustacheProjectWriter implements ProjectWriter {

    /** Copied as they are: binaries and the wrapper scripts, which are not templates, and the agents set (the skill). */
    private static final Set<String> VERBATIM = Set.of("gradlew", "gradlew.bat", "gradle/wrapper/gradle-wrapper.jar");

    private final ClasspathTemplates templates;
    private final Mustache.Compiler compiler =
            Mustache.compiler().withDelims("[[ ]]").escapeHTML(false).strictSections(false);
    private final Map<String, Template> compiled = new ConcurrentHashMap<>();

    MustacheProjectWriter(ClasspathTemplates templates) {
        this.templates = templates;
    }

    @Override
    public List<ProjectFile> files(ProjectDescription description) {
        Map<String, Object> model = model(description);
        if (Boolean.TRUE.equals(model.get("portalEnabled"))) {
            model.put(
                    "portalCliVersion",
                    new String(templates.read("portal-kit/.pyahu-version"), StandardCharsets.UTF_8).trim());
        }
        return description.all(Contribution.File.class).stream()
                .map(file -> new ProjectFile(file.path(), render(file, model), file.executable()))
                .sorted(Comparator.comparing(ProjectFile::path))
                .toList();
    }

    @Override
    public ProjectArchive write(ProjectDescription description) {
        return zip(description.request().name(), files(description));
    }

    @Override
    public List<ProjectFile> files(MonorepoDescription description) {
        List<ProjectFile> files = new ArrayList<>(files(description.platform()));
        for (ProjectDescription vertical : description.verticals()) {
            files.addAll(files(vertical));
        }
        if (!description.request().webVerticals().isEmpty()) {
            files.addAll(new PortalWorkspace(templates).files(description.request()));
        }
        files.sort(Comparator.comparing(ProjectFile::path));
        return files;
    }

    @Override
    public ProjectArchive write(MonorepoDescription description) {
        return zip(description.request().name(), files(description));
    }

    private static ProjectArchive zip(String name, List<ProjectFile> files) {
        ZipArchive zip = new ZipArchive();
        for (ProjectFile file : files) {
            zip.add(name + "/" + file.path(), file.content(), file.executable());
        }
        return new ProjectArchive(name + ".zip", zip.toByteArray());
    }

    private byte[] render(Contribution.File file, Map<String, Object> model) {
        byte[] raw = templates.read(file.template());
        if (VERBATIM.contains(file.path()) || file.template().startsWith("agents/")) {
            return raw;
        }
        Template template = compiled.computeIfAbsent(
                file.template(), t -> compiler.compile(new String(raw, StandardCharsets.UTF_8)));
        String text = template.execute(model);
        if (file.path().endsWith(".java")) {
            text = JavaImports.sort(text);
        }
        return text.getBytes(StandardCharsets.UTF_8);
    }

    static Map<String, Object> model(ProjectDescription d) {
        ProjectRequest r = d.request();
        Map<String, Object> model = new LinkedHashMap<>();
        model.put("name", r.name());
        model.put("group", r.group());
        model.put("packageName", r.packageName());
        model.put("description", r.description());
        model.put("architecture", r.architecture().id());
        // One flag per option, for the sections of files that differ by option.
        model.put("postgres", r.database() == Database.POSTGRES);
        model.put("oidc", r.auth() == Auth.OIDC);
        model.put("nextjs", r.frontend() == Frontend.NEXTJS);
        model.put("grpc", r.grpc());
        model.put("rest", r.rest());
        // The local dependencies: pyahu.yaml for the Pyahu CLI, or compose.yml (local development guide, steps 2, 3).
        model.put("pyahu", r.pyahu());
        // The manifests: a Helm chart, or the Kustomize base and overlays (ADR 0010).
        model.put("helm", r.helm());
        // Where the project builds: Azure Pipelines, or GitHub Actions (ADR 0010).
        model.put("azure", r.azure());
        // The frontend's login: OIDC with Next.js.
        model.put("webAuth", r.auth() == Auth.OIDC && r.frontend() == Frontend.NEXTJS);
        // A vertical of a monorepo knows its platform; the platform lists its verticals (ADR 0004).
        boolean vertical = d.hasValue("platform");
        List<PlatformVertical> verticals = d.all(PlatformVertical.class);
        model.put("vertical", vertical);
        model.put("monorepo", vertical || !verticals.isEmpty());
        model.put("verticals", verticals);
        boolean portalEnabled = verticals.stream().anyMatch(PlatformVertical::web);
        model.put("portalEnabled", portalEnabled);
        model.put("webService", d.hasValue("serviceEnv"));
        for (Value v : d.all(Value.class)) {
            model.put(v.name(), v.value());
        }
        model.put("versions", d.all(CatalogVersion.class));
        model.put("libraries", d.all(CatalogLibrary.class));
        model.put("plugins", d.all(CatalogPlugin.class));
        model.put("dependencySections", sections(d.all(Dependency.class)));
        model.put("applicationYaml", ApplicationYaml.write(d.all(Property.class)));
        model.put("parts", checklist(d.all(ChecklistEntry.class)));
        return model;
    }

    private static List<Map<String, Object>> sections(List<Dependency> dependencies) {
        List<Map<String, Object>> sections = new ArrayList<>();
        for (Section section : Section.values()) {
            List<Dependency> in =
                    dependencies.stream().filter(x -> x.section() == section).toList();
            if (!in.isEmpty()) {
                sections.add(Map.of("first", sections.isEmpty(), "dependencies", in));
            }
        }
        return sections;
    }

    record ChecklistPart(String title, List<ChecklistGuide> guides) {}

    record ChecklistGuide(String title, String url, List<ChecklistLine> items) {}

    record ChecklistLine(String id, String text, String url) {}

    private static List<ChecklistPart> checklist(List<ChecklistEntry> entries) {
        Map<String, ChecklistPart> parts = new LinkedHashMap<>();
        Map<String, ChecklistGuide> guides = new LinkedHashMap<>();
        for (ChecklistEntry entry : entries) {
            ChecklistItem item = entry.item();
            String guideUrl = "https://initializer.pyahu.io/guides/" + item.guide() + "/";
            ChecklistPart part = parts.computeIfAbsent(
                    item.part(), p -> new ChecklistPart("Part " + item.partNumber() + ": " + p, new ArrayList<>()));
            ChecklistGuide guide = guides.computeIfAbsent(item.guide(), g -> {
                ChecklistGuide created = new ChecklistGuide(item.guideTitle(), guideUrl, new ArrayList<>());
                part.guides().add(created);
                return created;
            });
            guide.items().add(new ChecklistLine(item.id(), item.text(), guideUrl + "#" + item.card()));
        }
        return List.copyOf(parts.values());
    }
}
