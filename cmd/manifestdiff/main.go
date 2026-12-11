// Command manifestdiff proves that a project's Helm chart renders what its Kustomize overlays render (ADR 0010).
//
//	go run ./cmd/manifestdiff -allow services/start/helm-equivalence.yaml kustomize-dev.yaml helm-dev.yaml [...]
//
// Arguments come in pairs: what `kustomize build` printed for an environment, then what the project's
// deploy/render.sh printed for the same environment of the same options with deploy=helm. Both sides are normalized
// the way Kubernetes reads them: the hash Kustomize appends to a generated ConfigMap's name is dropped, and a
// container's envFrom of a ConfigMap becomes the env entries it gives, before the container's own. Every remaining
// difference must match an entry of the allow file, which says why; an entry no pair uses fails too, as a rule
// drift.yaml no longer needs does.
package main

import (
	"bytes"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"path"
	"reflect"
	"regexp"
	"sort"
	"strings"

	"go.yaml.in/yaml/v3"
)

// allowance is one difference the chart is allowed, with its reason.
type allowance struct {
	Kind string `yaml:"kind"`
	Name string `yaml:"name"`
	// Path is a field path as the report prints it; a difference at it or below it matches. Empty means the
	// whole object exists on one side only.
	Path string `yaml:"path"`
	Side string `yaml:"side"`
	Why  string `yaml:"why"`
	used bool
}

type allowFile struct {
	Differences []*allowance `yaml:"differences"`
}

// difference is one field that differs between the two sides of one object.
type difference struct {
	Kind, Name, Path string
	// Side is kustomize or helm when the object or the field exists on that side only, else both.
	Side           string
	Left, Right    any
	allowedBecause string
}

func main() {
	allowPath := flag.String("allow", "", "the differences the chart is allowed, with their reasons")
	flag.Parse()
	if *allowPath == "" || flag.NArg() == 0 || flag.NArg()%2 != 0 {
		fmt.Fprintln(os.Stderr, "usage: manifestdiff -allow FILE KUSTOMIZE.yaml HELM.yaml [KUSTOMIZE.yaml HELM.yaml ...]")
		os.Exit(2)
	}
	ok, err := run(*allowPath, flag.Args(), os.Stdout)
	if err != nil {
		fmt.Fprintln(os.Stderr, "manifestdiff:", err)
		os.Exit(2)
	}
	if !ok {
		os.Exit(1)
	}
}

func run(allowPath string, pairs []string, out io.Writer) (bool, error) {
	allow, err := readAllow(allowPath)
	if err != nil {
		return false, err
	}
	ok := true
	for i := 0; i < len(pairs); i += 2 {
		left, err := readFile(pairs[i])
		if err != nil {
			return false, err
		}
		right, err := readFile(pairs[i+1])
		if err != nil {
			return false, err
		}
		diffs := compare(normalize(left, true), normalize(right, false))
		unexplained := 0
		for i := range diffs {
			d := &diffs[i]
			if a := match(allow, d); a != nil {
				a.used = true
				d.allowedBecause = a.Why
			} else {
				unexplained++
			}
		}
		fmt.Fprintf(out, "%s vs %s: %d differences, %d unexplained\n", pairs[i], pairs[i+1], len(diffs), unexplained)
		for _, d := range diffs {
			if d.allowedBecause == "" {
				ok = false
				fmt.Fprintf(out, "  UNEXPLAINED %s/%s %s (%s)\n    kustomize: %s\n    helm:      %s\n",
					d.Kind, d.Name, display(d.Path), d.Side, short(d.Left), short(d.Right))
			}
		}
	}
	for _, a := range allow {
		if !a.used {
			ok = false
			fmt.Fprintf(out, "UNUSED allowance %s/%s %s: no pair differs there any more; remove it\n", a.Kind, a.Name, display(a.Path))
		}
	}
	return ok, nil
}

func readAllow(file string) ([]*allowance, error) {
	b, err := os.ReadFile(file)
	if err != nil {
		return nil, err
	}
	var f allowFile
	dec := yaml.NewDecoder(bytes.NewReader(b))
	dec.KnownFields(true)
	if err := dec.Decode(&f); err != nil {
		return nil, fmt.Errorf("%s: %w", file, err)
	}
	for _, a := range f.Differences {
		if a.Kind == "" || a.Name == "" || strings.TrimSpace(a.Why) == "" {
			return nil, fmt.Errorf("%s: every difference names a kind, a name and why", file)
		}
		switch a.Side {
		case "", "both", "kustomize", "helm":
		default:
			return nil, fmt.Errorf("%s: side %q is not kustomize, helm or both", file, a.Side)
		}
	}
	return f.Differences, nil
}

func match(allow []*allowance, d *difference) *allowance {
	for _, a := range allow {
		if a.Kind != "*" && a.Kind != d.Kind {
			continue
		}
		if ok, _ := path.Match(a.Name, d.Name); !ok {
			continue
		}
		if a.Side != "" && a.Side != d.Side {
			continue
		}
		if a.Path == "" && d.Path == "" || a.Path != "" && (d.Path == a.Path || strings.HasPrefix(d.Path, a.Path+".") ||
			strings.HasPrefix(d.Path, a.Path+"[")) {
			return a
		}
	}
	return nil
}

// object is one Kubernetes object as YAML decodes it.
type object = map[string]any

func readFile(file string) ([]object, error) {
	b, err := os.ReadFile(file)
	if err != nil {
		return nil, err
	}
	return parse(b, file)
}

func parse(b []byte, name string) ([]object, error) {
	var objects []object
	dec := yaml.NewDecoder(bytes.NewReader(b))
	for {
		var o object
		err := dec.Decode(&o)
		if errors.Is(err, io.EOF) {
			return objects, nil
		}
		if err != nil {
			return nil, fmt.Errorf("%s: %w", name, err)
		}
		if len(o) > 0 {
			objects = append(objects, o)
		}
	}
}

// generatedSuffix is the hash Kustomize appends to the name of a ConfigMap it generates.
var generatedSuffix = regexp.MustCompile(`-[a-z0-9]{10}$`)

// normalize brings one side to what Kubernetes reads: plain ConfigMap names and env entries in place of envFrom.
func normalize(objects []object, kustomize bool) map[string]object {
	renamed := map[string]string{}
	configMaps := map[string]map[string]any{}
	for _, o := range objects {
		if o["kind"] != "ConfigMap" {
			continue
		}
		meta := asMap(o["metadata"])
		name, _ := meta["name"].(string)
		if kustomize && generatedSuffix.MatchString(name) {
			plain := generatedSuffix.ReplaceAllString(name, "")
			renamed[name] = plain
			meta["name"] = plain
			name = plain
		}
		configMaps[name] = asMap(o["data"])
	}
	byKey := map[string]object{}
	for _, o := range objects {
		rename(o, renamed)
		if spec := podSpec(o); spec != nil {
			for _, field := range []string{"initContainers", "containers"} {
				for _, c := range asList(spec[field]) {
					expandEnvFrom(asMap(c), configMaps)
				}
			}
		}
		byKey[key(o)] = o
	}
	return byKey
}

// rename replaces references to a generated ConfigMap's hashed name, wherever a name field holds one.
func rename(v any, renamed map[string]string) {
	switch t := v.(type) {
	case map[string]any:
		for k, child := range t {
			if s, ok := child.(string); ok && k == "name" {
				if plain, ok := renamed[s]; ok {
					t[k] = plain
				}
				continue
			}
			rename(child, renamed)
		}
	case []any:
		for _, child := range t {
			rename(child, renamed)
		}
	}
}

func podSpec(o object) map[string]any {
	spec := asMap(o["spec"])
	if o["kind"] == "CronJob" {
		spec = asMap(asMap(spec["jobTemplate"])["spec"])
	}
	template := asMap(spec["template"])
	if template == nil {
		return nil
	}
	return asMap(template["spec"])
}

// expandEnvFrom turns envFrom ConfigMap references into the env entries they give, sorted by key as the kubelet
// reads a ConfigMap, before the container's own env, which wins on a clash.
func expandEnvFrom(container map[string]any, configMaps map[string]map[string]any) {
	sources := asList(container["envFrom"])
	if len(sources) == 0 {
		return
	}
	var expanded, kept []any
	for _, s := range sources {
		ref := asMap(asMap(s)["configMapRef"])
		data, found := configMaps[str(ref["name"])]
		if ref == nil || !found || asMap(s)["prefix"] != nil {
			kept = append(kept, s)
			continue
		}
		keys := make([]string, 0, len(data))
		for k := range data {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		for _, k := range keys {
			expanded = append(expanded, map[string]any{"name": k, "value": str(data[k])})
		}
	}
	container["env"] = append(expanded, asList(container["env"])...)
	if len(kept) == 0 {
		delete(container, "envFrom")
	} else {
		container["envFrom"] = kept
	}
}

func key(o object) string {
	meta := asMap(o["metadata"])
	return fmt.Sprintf("%s/%s/%s", o["kind"], str(meta["namespace"]), str(meta["name"]))
}

func compare(left, right map[string]object) []difference {
	keys := map[string]bool{}
	for k := range left {
		keys[k] = true
	}
	for k := range right {
		keys[k] = true
	}
	sorted := make([]string, 0, len(keys))
	for k := range keys {
		sorted = append(sorted, k)
	}
	sort.Strings(sorted)
	var diffs []difference
	for _, k := range sorted {
		l, r := left[k], right[k]
		o := l
		if o == nil {
			o = r
		}
		kind, name := str(o["kind"]), str(asMap(o["metadata"])["name"])
		switch {
		case l == nil:
			diffs = append(diffs, difference{Kind: kind, Name: name, Side: "helm", Right: "the whole object"})
		case r == nil:
			diffs = append(diffs, difference{Kind: kind, Name: name, Side: "kustomize", Left: "the whole object"})
		default:
			walk(kind, name, "", map[string]any(l), map[string]any(r), &diffs)
		}
	}
	return diffs
}

func walk(kind, name, at string, l, r any, diffs *[]difference) {
	lm, lIsMap := l.(map[string]any)
	rm, rIsMap := r.(map[string]any)
	if lIsMap && rIsMap {
		keys := map[string]bool{}
		for k := range lm {
			keys[k] = true
		}
		for k := range rm {
			keys[k] = true
		}
		sorted := make([]string, 0, len(keys))
		for k := range keys {
			sorted = append(sorted, k)
		}
		sort.Strings(sorted)
		for _, k := range sorted {
			child := field(at, k)
			lv, lok := lm[k]
			rv, rok := rm[k]
			switch {
			case !lok:
				*diffs = append(*diffs, difference{Kind: kind, Name: name, Path: child, Side: "helm", Right: rv})
			case !rok:
				*diffs = append(*diffs, difference{Kind: kind, Name: name, Path: child, Side: "kustomize", Left: lv})
			default:
				walk(kind, name, child, lv, rv, diffs)
			}
		}
		return
	}
	ll, lIsList := l.([]any)
	rl, rIsList := r.([]any)
	if lIsList && rIsList && len(ll) == len(rl) {
		for i := range ll {
			walk(kind, name, fmt.Sprintf("%s[%d]", at, i), ll[i], rl[i], diffs)
		}
		return
	}
	if !reflect.DeepEqual(scalar(l), scalar(r)) {
		*diffs = append(*diffs, difference{Kind: kind, Name: name, Path: at, Side: "both", Left: l, Right: r})
	}
}

// scalar compares numbers by value, as the API server does: YAML may read 1 as an int on one side and 1.0 as a
// float on the other only when the text differs, which is a real difference, so only ints are widened.
func scalar(v any) any {
	if i, ok := v.(int); ok {
		return int64(i)
	}
	return v
}

var plainKey = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_-]*$`)

// field appends a key to a path: spec.template, or labels["app.kubernetes.io/name"] for keys with dots or slashes.
func field(at, k string) string {
	if plainKey.MatchString(k) {
		if at == "" {
			return k
		}
		return at + "." + k
	}
	return fmt.Sprintf("%s[%q]", at, k)
}

func display(p string) string {
	if p == "" {
		return "(the whole object)"
	}
	return p
}

func short(v any) string {
	if v == nil {
		return "(absent)"
	}
	b, err := yaml.Marshal(v)
	s := strings.TrimSpace(string(b))
	if err != nil {
		s = fmt.Sprint(v)
	}
	s = strings.ReplaceAll(s, "\n", " | ")
	if len(s) > 160 {
		s = s[:160] + "..."
	}
	return s
}

func asMap(v any) map[string]any {
	m, _ := v.(map[string]any)
	return m
}

func asList(v any) []any {
	l, _ := v.([]any)
	return l
}

func str(v any) string {
	s, _ := v.(string)
	return s
}
