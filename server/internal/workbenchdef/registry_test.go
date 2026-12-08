package workbenchdef

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestValidateRegistryComponentsAndProps(t *testing.T) {
	raw := json.RawMessage(`{
		"version": 1,
		"entryPageId": "overview",
		"pages": [{
			"id": "overview",
			"layout": {"children": [
				{"id": "brief", "component": "SupplyBrief", "dataSource": "briefs", "props": {"defaultKind": "exception", "showCounts": true}},
				{"id": "todos", "component": "IssueTable", "dataSource": "issues", "props": {"variant": "todo"}}
			]}
		}],
		"dataSources": [
			{"id": "briefs", "type": "briefs", "scope": "activeScope"},
			{"id": "issues", "type": "issues", "scope": "activeScope"}
		]
	}`)
	def, err := Parse(raw)
	if err != nil {
		t.Fatal(err)
	}
	if errs := Validate(def); len(errs) != 0 {
		t.Fatalf("valid registry definition rejected: %+v", errs)
	}
}

func TestValidateReportsFieldPaths(t *testing.T) {
	raw := json.RawMessage(`{
		"version": 1,
		"entryPageId": "overview",
		"pages": [{
			"id": "overview",
			"layout": {"children": [
				{"id": "brief", "component": "SupplyBrief", "dataSource": "issues", "props": {"defaultKind": "later", "unknown": true}}
			]}
		}],
		"dataSources": [
			{"id": "issues", "type": "issues", "scope": "activeScope"}
		]
	}`)
	def, err := Parse(raw)
	if err != nil {
		t.Fatal(err)
	}
	errs := Validate(def)
	if len(errs) != 3 {
		t.Fatalf("errors = %+v, want enum, unknown-prop, and data-source errors", errs)
	}
	paths := errs[0].Path + " " + errs[1].Path
	for _, want := range []string{"pages[0].layout.children[0].props.defaultKind", "pages[0].layout.children[0].dataSource"} {
		if !strings.Contains(paths, want) {
			t.Fatalf("paths = %q, want %s", paths, want)
		}
	}
}

func TestRegistryIncludesSupplyContracts(t *testing.T) {
	registry := Components()
	keys := map[string]bool{}
	for _, component := range registry.Components {
		keys[component.Key] = true
	}
	for _, key := range []string{"SupplyBrief", "IssueTable", "Watchlist", "SupplyExceptionList", "MetricGrid"} {
		if !keys[key] {
			t.Fatalf("registry is missing %s", key)
		}
	}
}
