package handler

import (
	"context"
	"net/http"
	"testing"

	"github.com/multica-ai/multica/server/internal/testutil"
)

func TestLinkWorkspaceOrganization(t *testing.T) {
	var created struct {
		Organization struct {
			ID string `json:"id"`
		} `json:"organization"`
		CanManage bool `json:"can_manage"`
	}
	req := withURLParam(newRequest(http.MethodPost, "/api/workspaces/"+testWorkspaceID+"/organization", map[string]any{
		"name": "Template Organization",
	}), "id", testWorkspaceID)
	testutil.Call(t, testHandler.LinkWorkspaceOrganization, req).Want(http.StatusOK).JSON(&created)

	if created.Organization.ID == "" || !created.CanManage {
		t.Fatalf("unexpected create/link response: %+v", created)
	}
	orgID := created.Organization.ID
	t.Cleanup(func() {
		testPool.Exec(context.Background(), `DELETE FROM organization WHERE id = $1`, orgID)
	})

	var role string
	if err := testPool.QueryRow(context.Background(), `
		SELECT om.role
		FROM organization_member om
		WHERE om.organization_id = $1 AND om.user_id = $2
	`, orgID, testUserID).Scan(&role); err != nil || role != "org_owner" {
		t.Fatalf("creator membership role = %q, err = %v", role, err)
	}

	var classification string
	if err := testPool.QueryRow(context.Background(), `
		SELECT classification
		FROM organization_workspace
		WHERE organization_id = $1 AND workspace_id = $2
	`, orgID, testWorkspaceID).Scan(&classification); err != nil {
		t.Fatalf("workspace link missing: %v", err)
	}

	// The editor omits every optional array except skill/member access, so
	// this exercises the real UI-to-SQL path without nil slices.
	var template struct {
		ID                    string   `json:"id"`
		WorkspaceCategories   []string `json:"workspace_categories"`
		BehaviorGuardrails    []string `json:"behavior_guardrails"`
		AllowedToolCategories []string `json:"allowed_tool_categories"`
		DeniedToolCategories  []string `json:"denied_tool_categories"`
		ComposioAllowlist     []string `json:"composio_allowlist"`
		AllowedSkillCats      []string `json:"allowed_skill_categories"`
		SkillIDs              []string `json:"skill_ids"`
		MemberIDs             []string `json:"member_ids"`
	}
	req = newRequest(http.MethodPost, "/api/agent-templates", map[string]any{
		"name":             "UI-created template",
		"description":      "Created with omitted optional arrays",
		"skill_ids":        []string{},
		"permission_scope": "private",
		"member_ids":       []string{},
	})
	testutil.Call(t, testHandler.CreateAgentTemplate, req).Want(http.StatusCreated).JSON(&template)
	t.Cleanup(func() {
		testPool.Exec(context.Background(), `DELETE FROM agent_template WHERE id = $1`, template.ID)
	})
	if len(template.WorkspaceCategories) != 1 || template.WorkspaceCategories[0] != "*" {
		t.Fatalf("workspace categories = %#v, want [\"*\"]", template.WorkspaceCategories)
	}
	for name, values := range map[string][]string{
		"behavior_guardrails":      template.BehaviorGuardrails,
		"allowed_tool_categories":  template.AllowedToolCategories,
		"denied_tool_categories":   template.DeniedToolCategories,
		"composio_allowlist":       template.ComposioAllowlist,
		"allowed_skill_categories": template.AllowedSkillCats,
		"skill_ids":                template.SkillIDs,
		"member_ids":               template.MemberIDs,
	} {
		if values == nil || len(values) != 0 {
			t.Fatalf("%s = %#v, want persisted empty array", name, values)
		}
	}

	var linked struct {
		Organization struct {
			ID string `json:"id"`
		} `json:"organization"`
	}
	req = withURLParam(newRequest(http.MethodGet, "/api/workspaces/"+testWorkspaceID+"/organization", nil), "id", testWorkspaceID)
	testutil.Call(t, testHandler.GetWorkspaceOrganization, req).Want(http.StatusOK).JSON(&linked)
	if linked.Organization.ID != orgID {
		t.Fatalf("workspace organization = %q, want %q", linked.Organization.ID, orgID)
	}

	var conflict struct {
		Error string `json:"error"`
	}
	req = withURLParam(newRequest(http.MethodPost, "/api/workspaces/"+testWorkspaceID+"/organization", map[string]any{
		"name": "Another Organization",
	}), "id", testWorkspaceID)
	testutil.Call(t, testHandler.LinkWorkspaceOrganization, req).Want(http.StatusConflict).JSON(&conflict)
	if conflict.Error == "" {
		t.Fatal("expected already-linked error")
	}
}

func TestLinkWorkspaceToManagedOrganization(t *testing.T) {
	var orgID string
	if err := testPool.QueryRow(context.Background(), `
		INSERT INTO organization (name, slug, settings)
		VALUES ($1, $2, '{}'::jsonb)
		RETURNING id
	`, "Managed Organization", "managed-organization-"+dbfx.WorkspaceID).Scan(&orgID); err != nil {
		t.Fatalf("insert organization: %v", err)
	}
	t.Cleanup(func() {
		testPool.Exec(context.Background(), `DELETE FROM organization WHERE id = $1`, orgID)
	})
	if _, err := testPool.Exec(context.Background(), `
		INSERT INTO organization_member (organization_id, user_id, role)
		VALUES ($1, $2, 'org_admin')
	`, orgID, testUserID); err != nil {
		t.Fatalf("insert organization member: %v", err)
	}

	var resp struct {
		Organization struct {
			ID string `json:"id"`
		} `json:"organization"`
	}
	req := withURLParam(newRequest(http.MethodPost, "/api/workspaces/"+testWorkspaceID+"/organization", map[string]any{
		"organization_id": orgID,
	}), "id", testWorkspaceID)
	testutil.Call(t, testHandler.LinkWorkspaceOrganization, req).Want(http.StatusOK).JSON(&resp)
	if resp.Organization.ID != orgID {
		t.Fatalf("linked organization = %q, want %q", resp.Organization.ID, orgID)
	}
}
