package handler

import (
	"encoding/json"
	"testing"
)

func TestValidateWorkbenchDefinition(t *testing.T) {
	valid := json.RawMessage(`{
		"version": 1,
		"entryPageId": "overview",
		"pages": [{"id": "overview", "layout": {"children": [
			{"id": "issues", "component": "IssueTable", "dataSource": "scopedIssues"}
		]}}],
		"dataSources": [{"id": "scopedIssues", "type": "issues", "scope": "activeScope"}]
	}`)
	if _, ok := validateWorkbenchDefinition(valid); !ok {
		t.Fatal("valid definition rejected")
	}

	unknown := json.RawMessage(`{
		"version": 1, "entryPageId": "p",
		"pages": [{"id": "p", "layout": {"children": [{"id": "x", "component": "RawScript"}]}}],
		"dataSources": []
	}`)
	if _, ok := validateWorkbenchDefinition(unknown); ok {
		t.Fatal("unknown component accepted")
	}

	orphan := json.RawMessage(`{
		"version": 1, "entryPageId": "p",
		"pages": [{"id": "p", "layout": {"children": [{"id": "x", "dataSource": "missing"}]}}],
		"dataSources": []
	}`)
	if _, ok := validateWorkbenchDefinition(orphan); ok {
		t.Fatal("orphan data source accepted")
	}
}

func TestValidateWorkbenchScope(t *testing.T) {
	if _, ok := validateWorkbenchScope(json.RawMessage(`{"mode":"selected","projectIds":[]}`)); ok {
		t.Fatal("selected scope without projects accepted")
	}
	if _, ok := validateWorkbenchScope(json.RawMessage(`{"mode":"selected","projectIds":["not-a-uuid"]}`)); ok {
		t.Fatal("malformed project id accepted")
	}
	if _, ok := validateWorkbenchScope(json.RawMessage(`{"mode":"allAccessible"}`)); !ok {
		t.Fatal("default all-accessible scope rejected")
	}
}

func TestResolveWorkbenchPagesSupportsInlineAndFileReferences(t *testing.T) {
	pages, issues := resolveWorkbenchPages(
		[]json.RawMessage{
			json.RawMessage(`{"id":"overview","layout":{}}`),
			json.RawMessage(`"pages/detail.json"`),
		},
		map[string][]byte{
			"pages/detail.json": []byte(`{"id":"detail","layout":{}}`),
		},
	)
	if len(issues) != 0 {
		t.Fatalf("unexpected issues: %+v", issues)
	}
	if len(pages) != 2 {
		t.Fatalf("pages = %d, want 2", len(pages))
	}
}

func TestResolveWorkbenchPagesRejectsMissingAndUnsafeReferences(t *testing.T) {
	for _, reference := range []string{"pages/missing.json", "../secret.json", "/pages/detail.json"} {
		raw, _ := json.Marshal(reference)
		_, issues := resolveWorkbenchPages(
			[]json.RawMessage{raw},
			map[string][]byte{"pages/detail.json": []byte(`{"id":"detail","layout":{}}`)},
		)
		if len(issues) != 1 {
			t.Fatalf("%q: issues = %+v, want one path error", reference, issues)
		}
		if issues[0].Path != "manifest.pages[0]" {
			t.Fatalf("%q: path = %q", reference, issues[0].Path)
		}
	}
}
