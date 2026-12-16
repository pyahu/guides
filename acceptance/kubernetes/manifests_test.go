//go:build acceptance

package kubernetes

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	h "github.com/pyahu/initializer/acceptance/harness"
	"go.yaml.in/yaml/v3"
)

// Same image as the monorepo fixture workflow.
const kustomize = "registry.k8s.io/kustomize/kustomize:v5.8.3@sha256:429eda4a1c76a7de458d0c4ca3ded9b5d764899ff6bdaeccc1d98b1b6ee873e4"

func render(t *testing.T, dir, overlay string) {
	t.Helper()
	out := filepath.Join(dir, "rendered")
	if err := os.MkdirAll(out, 0755); err != nil {
		t.Fatal(err)
	}
	h.MustDocker(t, "run", "--rm", "-v", dir+":/deploy", kustomize, "build", overlay, "-o", "/deploy/rendered")
}

func readManifest(t *testing.T, dir, file string, dest any) {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(dir, "rendered", file))
	if err != nil {
		t.Fatal(err)
	}
	if err := yaml.Unmarshal(data, dest); err != nil {
		t.Fatal(err)
	}
}

const overlay = "/deploy/overlays/prod"

func orders(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	if err := os.CopyFS(dir, os.DirFS("../../fixtures/monorepo/verticals/orders/service/deploy")); err != nil {
		t.Fatal(err)
	}
	return dir
}

type deployment struct {
	Spec struct {
		Replicas *int
		Template struct {
			Spec struct {
				Containers []struct{ Name, Image string }
			}
		}
	}
}

func TestProductionImageByDigest(t *testing.T) {
	dir := orders(t)
	image := "ghcr.io/your-org/orders@sha256:" + strings.Repeat("a", 64)
	h.MustDocker(t, "run", "--rm", "-v", dir+":/deploy", "-w", overlay, kustomize, "edit", "set", "image", "orders="+image)
	render(t, dir, overlay)
	var app deployment
	readManifest(t, dir, "apps_v1_deployment_orders.yaml", &app)
	containers := app.Spec.Template.Spec.Containers
	if len(containers) != 1 || containers[0].Name != "app" || containers[0].Image != image {
		t.Fatalf("expected app with image %s, got %v", image, containers)
	}
	h.Result(t, "Orders Deployment uses %s", image)
}

func TestAutoscalerOwnsReplicas(t *testing.T) {
	dir := orders(t)
	render(t, dir, overlay)
	var app deployment
	readManifest(t, dir, "apps_v1_deployment_orders.yaml", &app)
	var hpa struct {
		Spec struct {
			Target struct{ Kind, Name string } `yaml:"scaleTargetRef"`
		}
	}
	readManifest(t, dir, "autoscaling_v2_horizontalpodautoscaler_orders.yaml", &hpa)
	if target := hpa.Spec.Target; target.Kind != "Deployment" || target.Name != "orders" {
		t.Fatalf("unexpected HPA target: %+v", target)
	}
	if app.Spec.Replicas != nil {
		t.Fatalf("Deployment sets replicas to %d while the HPA owns scaling", *app.Spec.Replicas)
	}
	h.Result(t, "HPA targets Deployment/orders and the Deployment omits spec.replicas")
}
