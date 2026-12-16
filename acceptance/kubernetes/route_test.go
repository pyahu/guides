//go:build acceptance

package kubernetes

import (
	"os/exec"
	"strings"
	"testing"
)

func TestRouteStatus(t *testing.T) {
	const parent = `{
        "controllerName":"example.org/controller",
        "parentRef":{"name":"public-gateway","namespace":"platform-system","sectionName":"http"},
        "conditions":[
            {"type":"Accepted","status":"True","observedGeneration":3},
            {"type":"ResolvedRefs","status":"True","observedGeneration":3}
        ]
    }`
	other := strings.Replace(parent, "public-gateway", "private-gateway", 1)
	for _, tc := range []struct {
		parents string
		want    bool
	}{
		{other + "," + parent, true},
		{"", false},
		{strings.Replace(parent, "platform-system", "other", 1), false},
		{strings.Replace(parent, "Accepted", "Programmed", 1), false},
		{other, false},
		{strings.Replace(parent, "http", "https", 1), false},
		{strings.Replace(parent, "example.org", "another.org", 1), false},
		{strings.Replace(parent, `"observedGeneration":3`, `"observedGeneration":2`, 1), false},
		{other + "," + strings.Replace(parent, `"ResolvedRefs","status":"True"`, `"ResolvedRefs","status":"False"`, 1), false},
	} {
		cmd := exec.Command("jq", "-e", "--arg", "controller", "example.org/controller", "-f", "../../fixtures/single-hexagonal/checks/route.jq")
		cmd.Stdin = strings.NewReader(`{"metadata":{"generation":3},"status":{"parents":[` + tc.parents + `]}}`)
		out, err := cmd.CombinedOutput()
		if tc.want && err == nil && string(out) == "true\n" {
			continue
		}
		if !tc.want && cmd.ProcessState != nil && cmd.ProcessState.ExitCode() == 1 && string(out) == "false\n" {
			continue
		}
		t.Errorf("parents %s: expected %t, got %s (%v)", tc.parents, tc.want, out, err)
	}
}
