package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const kustomizeSide = `apiVersion: v1
kind: ConfigMap
metadata:
  name: app-config-7g2b4mk8t9
  namespace: dev
data:
  B: "2"
  A: "1"
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: app
  namespace: dev
  labels:
    app.kubernetes.io/managed-by: kustomize
spec:
  template:
    spec:
      containers:
        - name: app
          envFrom:
            - configMapRef:
                name: app-config-7g2b4mk8t9
          env:
            - name: JAVA_TOOL_OPTIONS
              value: -Xss1m
          readinessProbe:
            periodSeconds: 5
`

const helmSide = `apiVersion: v1
kind: ConfigMap
metadata:
  name: app-config
  namespace: dev
data:
  A: "1"
  B: "2"
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: app
  namespace: dev
  labels:
    app.kubernetes.io/managed-by: Helm
spec:
  template:
    spec:
      containers:
        - name: app
          env:
            - name: A
              value: "1"
            - name: B
              value: "2"
            - name: JAVA_TOOL_OPTIONS
              value: -Xss1m
          readinessProbe:
            periodSeconds: 5
`

const managedBy = `differences:
  - kind: "*"
    name: "*"
    path: metadata.labels["app.kubernetes.io/managed-by"]
    why: the tool that applied it
`

func write(t *testing.T, dir, name, text string) string {
	t.Helper()
	file := filepath.Join(dir, name)
	if err := os.WriteFile(file, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
	return file
}

func check(t *testing.T, allow, left, right string) (bool, string) {
	t.Helper()
	dir := t.TempDir()
	var out strings.Builder
	ok, err := run(write(t, dir, "allow.yaml", allow),
		[]string{write(t, dir, "k.yaml", left), write(t, dir, "h.yaml", right)}, &out)
	if err != nil {
		t.Fatal(err)
	}
	return ok, out.String()
}

// A hashed ConfigMap read through envFrom is the same as a plain one whose values a hook takes inline.
func TestReadsBothSidesAsKubernetesDoes(t *testing.T) {
	ok, out := check(t, managedBy, kustomizeSide, helmSide)
	if !ok {
		t.Fatalf("expected equal, got:\n%s", out)
	}
	if !strings.Contains(out, "1 differences, 0 unexplained") {
		t.Fatalf("expected the one allowed label, got:\n%s", out)
	}
}

func TestAFieldThatDiffersWithoutAReasonFails(t *testing.T) {
	ok, out := check(t, managedBy, kustomizeSide, strings.Replace(helmSide, "periodSeconds: 5", "periodSeconds: 6", 1))
	if ok || !strings.Contains(out, "UNEXPLAINED Deployment/app spec.template.spec.containers[0].readinessProbe.periodSeconds") {
		t.Fatalf("expected the probe to fail, got:\n%s", out)
	}
}

func TestAValueTheConfigMapGivesIsCompared(t *testing.T) {
	ok, out := check(t, managedBy, kustomizeSide, strings.Replace(helmSide, "value: \"2\"", "value: \"3\"", 1))
	if ok || !strings.Contains(out, "env[1].value") {
		t.Fatalf("expected the env entry to fail, got:\n%s", out)
	}
}

func TestAnObjectOnOneSideNeedsAReason(t *testing.T) {
	extra := helmSide + "---\napiVersion: v1\nkind: ServiceAccount\nmetadata:\n  name: app-migration\n  namespace: dev\n"
	ok, out := check(t, managedBy, kustomizeSide, extra)
	if ok || !strings.Contains(out, "UNEXPLAINED ServiceAccount/app-migration (the whole object) (helm)") {
		t.Fatalf("expected the extra object to fail, got:\n%s", out)
	}
	allowed := managedBy + "  - kind: ServiceAccount\n    name: \"*-migration\"\n    side: helm\n    why: the hook's own\n"
	if ok, out := check(t, allowed, kustomizeSide, extra); !ok {
		t.Fatalf("expected the listed object to pass, got:\n%s", out)
	}
}

func TestAReasonNothingNeedsFails(t *testing.T) {
	stale := managedBy + "  - kind: Job\n    name: \"*\"\n    why: nothing differs here\n"
	ok, out := check(t, stale, kustomizeSide, helmSide)
	if ok || !strings.Contains(out, "UNUSED allowance Job/*") {
		t.Fatalf("expected the stale entry to fail, got:\n%s", out)
	}
}

func TestEveryReasonIsWritten(t *testing.T) {
	dir := t.TempDir()
	_, err := run(write(t, dir, "allow.yaml", "differences:\n  - kind: \"*\"\n    name: \"*\"\n"),
		[]string{write(t, dir, "k.yaml", kustomizeSide), write(t, dir, "h.yaml", helmSide)}, &strings.Builder{})
	if err == nil {
		t.Fatal("expected an entry without why to be refused")
	}
}
