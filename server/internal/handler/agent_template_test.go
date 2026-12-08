package handler

import (
	"encoding/json"
	"testing"

	db "github.com/multica-ai/multica/server/pkg/db/generated"
)

func TestValidateTemplateAccess(t *testing.T) {
	valid := "11111111-1111-1111-1111-111111111111"
	if err := validateTemplateAccess("members", []string{valid}, []string{"22222222-2222-2222-2222-222222222222"}); err != nil {
		t.Fatalf("valid access rejected: %v", err)
	}
	for _, scope := range []string{"", "everyone"} {
		if err := validateTemplateAccess(scope, nil, nil); err == nil {
			t.Fatalf("invalid scope %q accepted", scope)
		}
	}
	if err := validateTemplateAccess("private", []string{"not-a-uuid"}, nil); err == nil {
		t.Fatal("invalid skill id accepted")
	}
	if err := validateTemplateAccess("members", []string{valid}, []string{valid}); err == nil {
		t.Fatal("duplicate ID accepted")
	}
}

func TestTemplateRoleKey(t *testing.T) {
	first := templateRoleKey("深度研究 智能体!")
	second := templateRoleKey("深度研究 智能体!")
	if first == "" || first == second {
		t.Fatalf("role keys must be non-empty and unique: %s / %s", first, second)
	}
}

func makeTemplate(id, roleKey, name string, guardrails, allowed, denied []string) db.AgentTemplate {
	return db.AgentTemplate{
		ID:                     db.AgentTemplate{}.ID, // zero UUID for tests
		RoleKey:                roleKey,
		Name:                   name,
		BehaviorGuardrails:     guardrails,
		AllowedToolCategories:  allowed,
		DeniedToolCategories:   denied,
		ComposioAllowlist:      []string{},
		AllowedSkillCategories: []string{},
		Goals:                  []byte("[]"),
		WorkflowSteps:          []byte("[]"),
	}
}

func TestMergeTemplatesSingle(t *testing.T) {
	t1 := makeTemplate("id1", "code_reviewer", "Code Reviewer",
		[]string{"no force push", "must review tests"},
		[]string{"code", "docs"},
		[]string{"finance"},
	)

	merged := mergeTemplates([]db.AgentTemplate{t1})

	if merged.AllowedToolCategories == nil || len(merged.AllowedToolCategories) != 2 {
		t.Fatalf("expected 2 allowed tools, got %v", merged.AllowedToolCategories)
	}
	if len(merged.BehaviorGuardrails) != 2 {
		t.Fatalf("expected 2 guardrails, got %v", merged.BehaviorGuardrails)
	}
	if !contains(merged.DeniedToolCategories, "finance") {
		t.Fatalf("expected finance in denied tools, got %v", merged.DeniedToolCategories)
	}
}

func TestMergeTemplatesMulti(t *testing.T) {
	t1 := makeTemplate("id1", "code_reviewer", "Code Reviewer",
		[]string{"no force push"},
		[]string{"code", "docs"},
		[]string{"finance"},
	)
	t2 := makeTemplate("id2", "security_auditor", "Security Auditor",
		[]string{"no deploy to prod", "report vulnerabilities"},
		[]string{"code", "security"},
		[]string{"deploy"},
	)

	merged := mergeTemplates([]db.AgentTemplate{t1, t2})

	// Guardrails: union
	if len(merged.BehaviorGuardrails) != 3 {
		t.Fatalf("expected 3 guardrails (union), got %v", merged.BehaviorGuardrails)
	}

	// Allowed tools: intersection = {"code"}
	if len(merged.AllowedToolCategories) != 1 || merged.AllowedToolCategories[0] != "code" {
		t.Fatalf("expected allowed=[code] (intersection), got %v", merged.AllowedToolCategories)
	}

	// Denied tools: union = {"finance", "deploy"}
	if len(merged.DeniedToolCategories) != 2 {
		t.Fatalf("expected 2 denied tools (union), got %v", merged.DeniedToolCategories)
	}

	// Instructions: concatenated with separator
	if !containsSubstr(merged.InstructionsCore, "Code Reviewer") || !containsSubstr(merged.InstructionsCore, "Security Auditor") {
		t.Fatal("expected both template names in merged instructions")
	}
}

func TestValidateMergeNoViolation(t *testing.T) {
	t1 := makeTemplate("id1", "code_reviewer", "Code Reviewer",
		[]string{"no force push"},
		[]string{"code", "docs"},
		[]string{"finance"},
	)
	t2 := makeTemplate("id2", "security_auditor", "Security Auditor",
		[]string{"no deploy"},
		[]string{"code", "security"},
		[]string{"deploy"},
	)

	req := ValidateMergeRequest{
		TemplateIDs:           []string{"id1", "id2"},
		BehaviorGuardrails:    []string{"no force push", "no deploy"},
		AllowedToolCategories: []string{"code"},              // intersection
		DeniedToolCategories:  []string{"finance", "deploy"}, // union
	}

	violations := validateMergeBoundaries(req, []db.AgentTemplate{t1, t2})
	if len(violations) != 0 {
		t.Fatalf("expected no violations, got %v", violations)
	}
}

func TestValidateMergeAllowlistViolation(t *testing.T) {
	t1 := makeTemplate("id1", "code_reviewer", "Code Reviewer",
		nil,
		[]string{"code", "docs"},
		nil,
	)

	req := ValidateMergeRequest{
		TemplateIDs:           []string{"id1"},
		AllowedToolCategories: []string{"code", "finance"}, // finance not in template
		DeniedToolCategories:  []string{},
	}

	violations := validateMergeBoundaries(req, []db.AgentTemplate{t1})
	if len(violations) != 1 {
		t.Fatalf("expected 1 violation, got %v", violations)
	}
	if violations[0].Field != "allowed_tool_categories" {
		t.Fatalf("expected field=allowed_tool_categories, got %s", violations[0].Field)
	}
}

func TestValidateMergeDenylistViolation(t *testing.T) {
	t1 := makeTemplate("id1", "code_reviewer", "Code Reviewer",
		nil,
		[]string{"code"},
		[]string{"finance"},
	)

	req := ValidateMergeRequest{
		TemplateIDs:           []string{"id1"},
		AllowedToolCategories: []string{"code"},
		DeniedToolCategories:  []string{}, // missing finance
	}

	violations := validateMergeBoundaries(req, []db.AgentTemplate{t1})
	if len(violations) != 1 {
		t.Fatalf("expected 1 violation, got %v", violations)
	}
	if violations[0].Field != "denied_tool_categories" {
		t.Fatalf("expected field=denied_tool_categories, got %s", violations[0].Field)
	}
}

func TestValidateMergeGuardrailViolation(t *testing.T) {
	t1 := makeTemplate("id1", "code_reviewer", "Code Reviewer",
		[]string{"no force push", "no delete"},
		nil,
		nil,
	)

	req := ValidateMergeRequest{
		TemplateIDs:        []string{"id1"},
		BehaviorGuardrails: []string{"no force push"}, // missing "no delete"
	}

	violations := validateMergeBoundaries(req, []db.AgentTemplate{t1})
	if len(violations) != 1 {
		t.Fatalf("expected 1 violation, got %v", violations)
	}
	if violations[0].Field != "behavior_guardrails" {
		t.Fatalf("expected field=behavior_guardrails, got %s", violations[0].Field)
	}
}

func containsSubstr(s, substr string) bool {
	return len(s) >= len(substr) && (s == substr || len(substr) == 0 ||
		(func() bool {
			for i := 0; i <= len(s)-len(substr); i++ {
				if s[i:i+len(substr)] == substr {
					return true
				}
			}
			return false
		})())
}

func TestIntersectBy(t *testing.T) {
	t1 := makeTemplate("id1", "a", "A", nil, []string{"x", "y", "z"}, nil)
	t2 := makeTemplate("id2", "b", "B", nil, []string{"x", "y"}, nil)
	t3 := makeTemplate("id3", "c", "C", nil, []string{"x"}, nil)

	result := intersectBy([]db.AgentTemplate{t1, t2, t3}, func(t db.AgentTemplate) []string {
		return t.AllowedToolCategories
	})
	if len(result) != 1 || result[0] != "x" {
		t.Fatalf("expected [x], got %v", result)
	}
}

func TestUnionBy(t *testing.T) {
	t1 := makeTemplate("id1", "a", "A", nil, nil, []string{"p"})
	t2 := makeTemplate("id2", "b", "B", nil, nil, []string{"p", "q"})

	result := unionBy([]db.AgentTemplate{t1, t2}, func(t db.AgentTemplate) []string {
		return t.DeniedToolCategories
	})
	if len(result) != 2 {
		t.Fatalf("expected 2 elements, got %v", result)
	}
}

func TestMarshalGoals(t *testing.T) {
	t1 := makeTemplate("id1", "a", "A", nil, nil, nil)
	t1.Goals = []byte(`[{"metric":"coverage","target":"100%"}]`)

	merged := mergeTemplates([]db.AgentTemplate{t1})
	goalsJSON, _ := json.Marshal(merged.Goals)
	if string(goalsJSON) == "null" {
		t.Fatal("goals should not be null")
	}
}

func TestDetectGuardrailConflictsNoLLM(t *testing.T) {
	// When h.LLM is nil (self-hosted without LLM credentials), the check
	// should be skipped and return no conflict — not block the request.
	h := &Handler{}
	result, err := h.detectGuardrailConflicts(nil, []string{"no force push"}, "always force push")
	if err != nil {
		t.Fatalf("expected no error when LLM is nil, got %v", err)
	}
	if result.Conflict {
		t.Fatal("expected no conflict when LLM is nil")
	}
}

func TestDetectGuardrailConflictsEmptyInputs(t *testing.T) {
	h := &Handler{LLM: nil}

	// Empty guardrails → no conflict.
	result, err := h.detectGuardrailConflicts(nil, nil, "some instructions")
	if err != nil || result.Conflict {
		t.Fatal("expected no conflict with empty guardrails")
	}

	// Empty instructions → no conflict.
	result, err = h.detectGuardrailConflicts(nil, []string{"rule"}, "")
	if err != nil || result.Conflict {
		t.Fatal("expected no conflict with empty instructions")
	}
}

func TestGuardrailConflictResultParsing(t *testing.T) {
	raw := `{"conflict": true, "conflicts": [{"guardrail_index": 0, "guardrail_text": "no delete", "personal_snippet": "delete when asked", "conflict_reason": "permits deletion"}]}`
	var result guardrailConflictResult
	if err := json.Unmarshal([]byte(raw), &result); err != nil {
		t.Fatalf("failed to parse: %v", err)
	}
	if !result.Conflict || len(result.Conflicts) != 1 {
		t.Fatalf("expected 1 conflict, got %+v", result)
	}
	if result.Conflicts[0].GuardrailIndex != 0 {
		t.Fatalf("expected guardrail_index=0, got %d", result.Conflicts[0].GuardrailIndex)
	}
}
