package io.pyahu.start.generation.domain;

/**
 * What renders a project's manifests for each environment (Kubernetes manifests guide, step 1; ADR 0010): Kustomize
 * overlays by default, or a Helm chart with a values file per environment.
 */
public enum Deploy implements Choice {
    KUSTOMIZE("kustomize", "Kustomize"),
    HELM("helm", "Helm");

    public static final Deploy DEFAULT = KUSTOMIZE;

    private final String id;
    private final String title;

    Deploy(String id, String title) {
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
