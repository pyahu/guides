//go:build acceptance

package kubernetes

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"

	h "github.com/pyahu/initializer/acceptance/harness"
)

func TestNamespaceDoesNotIsolateClusterRole(t *testing.T) {
	write := func(dir, file, content string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(dir, file), []byte(content), 0644); err != nil {
			t.Fatal(err)
		}
	}
	const roles = `apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: reader
rules: []
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: reader
rules: []
`
	for _, ns := range []string{"platform", "orders"} {
		dir := t.TempDir()
		write(dir, "roles.yaml", roles)
		write(dir, "kustomization.yaml", fmt.Sprintf("namespace: %s\nresources: [roles.yaml]\n", ns))
		render(t, dir, "/deploy")
		for kind, want := range map[string]string{"role": ns, "clusterrole": ""} {
			var obj struct {
				Metadata struct{ Name, Namespace string }
			}
			readManifest(t, dir, "rbac.authorization.k8s.io_v1_"+kind+"_reader.yaml", &obj)
			if obj.Metadata.Name != "reader" || obj.Metadata.Namespace != want {
				t.Fatalf("overlay %s: %s got %+v, want reader in namespace %q", ns, kind, obj.Metadata, want)
			}
		}
	}
	h.Result(t, "Role reader has two namespaces; ClusterRole reader has none in either render")
}
