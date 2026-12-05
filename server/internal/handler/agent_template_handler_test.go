package handler

import (
	"net/http"
	"testing"

	"github.com/multica-ai/multica/server/internal/testutil"
)

func TestListTemplatesReportsUnmanagedStandaloneWorkspace(t *testing.T) {
	var list struct {
		OrganizationLinked bool `json:"organization_linked"`
		CanManage          bool `json:"can_manage"`
	}
	req := newRequest(http.MethodGet, "/api/agent-templates", nil)
	testutil.Call(t, testHandler.ListAgentTemplates, req).Want(http.StatusOK).JSON(&list)
	if list.OrganizationLinked || list.CanManage {
		t.Fatal("standalone workspace must not report organization library access")
	}

	var create struct {
		Error string `json:"error"`
	}
	req = newRequest(http.MethodPost, "/api/agent-templates", map[string]any{"name": "Unmanaged"})
	testutil.Call(t, testHandler.CreateAgentTemplate, req).Want(http.StatusBadRequest).JSON(&create)
	if create.Error != "workspace is not linked to an organization" {
		t.Fatalf("unexpected standalone create error: %q", create.Error)
	}
}

func TestGetActiveSystemTemplateFromStandaloneWorkspace(t *testing.T) {
	templateID := dbfx.Insert(t, "agent_template", testutil.Cols{
		"role_key":  "system_test_" + dbfx.WorkspaceID,
		"name":      "System test template",
		"status":    "active",
		"is_system": true,
	})

	var resp struct {
		ID             string `json:"id"`
		OrganizationID string `json:"organization_id"`
		IsSystem       bool   `json:"is_system"`
	}
	req := withURLParam(newRequest(http.MethodGet, "/api/agent-templates/"+templateID, nil), "templateId", templateID)
	testutil.Call(t, testHandler.GetAgentTemplate, req).Want(http.StatusOK).JSON(&resp)

	if resp.ID != templateID || !resp.IsSystem || resp.OrganizationID != "" {
		t.Fatalf("unexpected system template response: %+v", resp)
	}
}

func TestGetAgentTemplateInheritance(t *testing.T) {
	runtimeID := dbfx.Agent(t, "Inheritance test agent", "")
	templateID := dbfx.Insert(t, "agent_template", testutil.Cols{
		"role_key": "system_inheritance_test",
		"name":     "Inheritance test template",
		"status":   "active",
	})
	dbfx.InsertNoID(t, "agent_template_inheritance", testutil.Cols{
		"agent_id":          runtimeID,
		"template_id":       templateID,
		"template_version":  3,
		"follow_updates":    true,
		"compliance_status": "compliant",
	}, "agent_id = $1 AND template_id = $2", runtimeID, templateID)

	var resp struct {
		Inheritance []struct {
			TemplateID      string `json:"template_id"`
			TemplateName    string `json:"template_name"`
			TemplateVersion int32  `json:"template_version"`
		} `json:"inheritance"`
	}
	req := withURLParam(newRequest(http.MethodGet, "/api/agents/"+runtimeID+"/inheritance", nil), "id", runtimeID)
	testutil.Call(t, testHandler.GetAgentTemplateInheritance, req).Want(http.StatusOK).JSON(&resp)

	if len(resp.Inheritance) != 1 {
		t.Fatalf("inheritance rows = %d, want 1: %+v", len(resp.Inheritance), resp.Inheritance)
	}
	inherited := resp.Inheritance[0]
	if inherited.TemplateID != templateID ||
		inherited.TemplateName != "Inheritance test template" ||
		inherited.TemplateVersion != 3 {
		t.Fatalf("unexpected inheritance row: %+v", inherited)
	}
}
