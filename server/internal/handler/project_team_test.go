package handler

import (
	"context"
	"net/http"
	"testing"

	"github.com/multica-ai/multica/server/internal/testutil"
)

func TestCreateProjectDefaultsToItsCreatorAsLead(t *testing.T) {
	var project ProjectResponse
	testutil.Call(t, testHandler.CreateProject, newRequest(http.MethodPost, "/api/projects", map[string]any{
		"title": "Project team default lead",
	})).Want(http.StatusCreated).JSON(&project)
	t.Cleanup(func() {
		_, _ = testPool.Exec(context.Background(), `DELETE FROM project WHERE id = $1`, project.ID)
	})

	if project.LeadType == nil || *project.LeadType != "member" || project.LeadID == nil || *project.LeadID != testUserID {
		t.Fatalf("lead = %v %v, want the creator", project.LeadType, project.LeadID)
	}

	for name, body := range map[string]map[string]any{
		"type only": {"title": "Project team partial lead", "lead_type": "member"},
		"id only":   {"title": "Project team partial lead", "lead_id": testUserID},
	} {
		t.Run(name, func(t *testing.T) {
			testutil.Call(t, testHandler.CreateProject, newRequest(http.MethodPost, "/api/projects", body)).
				Want(http.StatusBadRequest)
		})
	}
}

func TestUpdateProjectCannotClearOrPartiallyChangeItsLead(t *testing.T) {
	project := createProjectPermissionTestProject(t, "Project team lead invariant")

	for name, body := range map[string]map[string]any{
		"clear":     {"lead_type": nil, "lead_id": nil},
		"type only": {"lead_type": "member"},
		"id only":   {"lead_id": testUserID},
		"bad type":  {"lead_type": "team", "lead_id": testUserID},
	} {
		t.Run(name, func(t *testing.T) {
			req := withURLParam(newRequest(http.MethodPut, "/api/projects/"+project.ID, body), "id", project.ID)
			testutil.Call(t, testHandler.UpdateProject, req).Want(http.StatusBadRequest)
		})
	}

	if project.LeadType == nil || *project.LeadType != "member" || project.LeadID == nil || *project.LeadID != testUserID {
		t.Fatalf("refused updates changed the lead: %v %v", project.LeadType, project.LeadID)
	}
}

func TestWorkspaceProjectCanManageBotMembersAndAddsTheirOwner(t *testing.T) {
	project := createProjectPermissionTestProject(t, "Workspace project bot member")
	ownerID := createPlainMember(t, "workspace-project-bot-owner@multica.test")
	agentID := dbfx.Agent(t, "Workspace project bot", testRuntimeID, testutil.Cols{"owner_id": ownerID})
	t.Cleanup(func() {
		_, _ = testPool.Exec(context.Background(), `DELETE FROM project_agent_member WHERE project_id = $1`, project.ID)
		_, _ = testPool.Exec(context.Background(), `DELETE FROM project_member WHERE project_id = $1`, project.ID)
	})

	req := testutil.WithURLParams(
		newRequest(http.MethodPost, "/api/projects/"+project.ID+"/agents", map[string]any{
			"agent_ids": []string{agentID},
		}),
		"id", project.ID,
	)
	var agents struct {
		Agents []ProjectAgentMemberResponse `json:"agents"`
	}
	testutil.Call(t, testHandler.AddProjectAgentMembers, req).Want(http.StatusOK).JSON(&agents)
	if len(agents.Agents) != 1 || agents.Agents[0].AgentID != agentID {
		t.Fatalf("agents = %+v, want the added bot", agents.Agents)
	}

	memberReq := testutil.WithURLParams(
		newRequest(http.MethodGet, "/api/projects/"+project.ID+"/members", nil),
		"id", project.ID,
	)
	var members struct {
		Members []ProjectMemberResponse `json:"members"`
	}
	testutil.Call(t, testHandler.ListProjectMembers, memberReq).Want(http.StatusOK).JSON(&members)
	foundOwner := false
	for _, member := range members.Members {
		foundOwner = foundOwner || member.UserID == ownerID
	}
	if !foundOwner {
		t.Fatalf("members = %+v, want the bot owner", members.Members)
	}

	removeReq := testutil.WithURLParams(
		newRequest(http.MethodDelete, "/api/projects/"+project.ID+"/agents/"+agentID, nil),
		"id", project.ID,
		"agentId", agentID,
	)
	testutil.Call(t, testHandler.RemoveProjectAgentMember, removeReq).Want(http.StatusNoContent)
	testutil.Call(t, testHandler.ListProjectAgentMembers, memberReq).Want(http.StatusOK).JSON(&agents)
	if len(agents.Agents) != 0 {
		t.Fatalf("agents after removal = %+v, want none", agents.Agents)
	}
}
