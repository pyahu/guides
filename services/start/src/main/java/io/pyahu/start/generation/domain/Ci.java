package io.pyahu.start.generation.domain;

/**
 * Where a project builds, tests and publishes its image (CI pipelines guide; ADR 0010): GitHub Actions by default, or
 * Azure Pipelines with the same steps.
 */
public enum Ci implements Choice {
    GITHUB("github", "GitHub Actions"),
    AZURE_DEVOPS("azure-devops", "Azure Pipelines");

    public static final Ci DEFAULT = GITHUB;

    private final String id;
    private final String title;

    Ci(String id, String title) {
        this.id = id;
        this.title = title;
    }

    @Override
    public String id() {
        return id;
    }

    @Override
    public String title() {
        return title;
    }
}
