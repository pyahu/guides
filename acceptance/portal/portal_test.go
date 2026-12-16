//go:build acceptance

package portal

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"testing"
)

func run(t *testing.T, name string, args ...string) {
	t.Helper()
	cmd := exec.Command(name, args...)
	cmd.Dir = "../../examples/portal"
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("%s: %v\n%s", name, err, out)
	}
}

// A skipped or renamed Vitest case must not count as evidence.
func vitest(t *testing.T, file, title string) {
	t.Helper()
	report := filepath.Join(t.TempDir(), "results.json")
	run(t, "node_modules/.bin/vitest", "run", "tests/"+file+".test.ts", "-t", "^"+regexp.QuoteMeta(title)+"$", "--reporter=json", "--outputFile="+report)
	b, err := os.ReadFile(report)
	if err != nil {
		t.Fatal(err)
	}
	var result struct{ NumPassedTests int }
	if err := json.Unmarshal(b, &result); err != nil {
		t.Fatal(err)
	}
	if result.NumPassedTests != 1 {
		t.Fatalf("%q: expected one passing test, got %d", title, result.NumPassedTests)
	}
	t.Logf("RESULT: %s", title)
}

func TestNextHeaders(t *testing.T) {
	vitest(t, "headers", "sets response headers for every path in all three zones")
}

func TestBillingCodeGeneration(t *testing.T) {
	run(t, "npm", "run", "api:check")
}

func TestSharedTheme(t *testing.T) {
	vitest(t, "theme", "renders the same initial theme on the root of every zone")
}

func TestZoneRouting(t *testing.T) {
	vitest(t, "edge", "keeps bearer and session credentials at the portal boundary and routes old assets only")
}

func TestLoginReturnPath(t *testing.T) {
	vitest(t, "policy", "accepts only registered pages and no extra parameters")
}

func TestRoleRevocation(t *testing.T) {
	vitest(t, "provider", "rechecks the same grant and never reuses a stale role")
}
