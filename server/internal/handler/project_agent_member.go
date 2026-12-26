package handler

import (
	"encoding/json"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/multica-ai/multica/server/internal/projectaccess"
	db "github.com/multica-ai/multica/server/pkg/db/generated"
)

// ProjectAgentMemberResponse names an explicit agent membership and enough
// owner state for the client to explain a dormant row. Older clients ignore
// the additive owner fields.
type ProjectAgentMemberResponse struct {
	ProjectID     string  `json:"project_id"`
	AgentID       string  `json:"agent_id"`
	Name          string  `json:"name"`
	AvatarURL     *string `json:"avatar_url"`
	OwnerID       *string `json:"owner_id"`
	OwnerName     string  `json:"owner_name"`
	OwnerEmail    string  `json:"owner_email"`
	OwnerIsMember bool    `json:"owner_is_project_member"`
	ArchivedAt    *string `json:"archived_at"`
	AddedBy       *string `json:"added_by"`
	CreatedAt     string  `json:"created_at"`
}

// ProjectEligibleAgentResponse is picker metadata only. It bypasses the agent
// invocation directory because authorizing an agent requires naming it; it
// deliberately carries no configuration or credentials.
type ProjectEligibleAgentResponse struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	AvatarURL  *string `json:"avatar_url"`
	OwnerID    string  `json:"owner_id"`
	OwnerName  string  `json:"owner_name"`
	OwnerEmail string  `json:"owner_email"`
	IsMember   bool    `json:"is_member"`
}

type AddProjectAgentMembersRequest struct {
	AgentIDs []string `json:"agent_ids"`
}

func projectAgentMemberResponse(row db.ListProjectAgentMembersRow) ProjectAgentMemberResponse {
	return ProjectAgentMemberResponse{
		ProjectID:     uuidToString(row.ProjectID),
		AgentID:       uuidToString(row.AgentID),
		Name:          row.AgentName,
		AvatarURL:     textToPtr(row.AgentAvatarUrl),
		OwnerID:       uuidToPtr(row.OwnerID),
		OwnerName:     row.OwnerName.String,
		OwnerEmail:    row.OwnerEmail.String,
		OwnerIsMember: row.OwnerIsProjectMember.Bool,
		ArchivedAt:    timestampToPtr(row.AgentArchivedAt),
		AddedBy:       uuidToPtr(row.AddedByID),
		CreatedAt:     timestampToString(row.CreatedAt),
	}
}

func projectEligibleAgentResponse(row db.ListProjectEligibleAgentsRow) ProjectEligibleAgentResponse {
	return ProjectEligibleAgentResponse{
		ID:         uuidToString(row.ID),
		Name:       row.Name,
		AvatarURL:  textToPtr(row.AvatarUrl),
		OwnerID:    uuidToString(row.OwnerID),
		OwnerName:  row.OwnerName,
		OwnerEmail: row.OwnerEmail,
		IsMember:   row.IsMember,
	}
}

func (h *Handler) requireProjectAgentAccessEditor(w http.ResponseWriter, r *http.Request, project db.Project) (db.Member, bool) {
	workspaceID := uuidToString(project.WorkspaceID)
	if !h.requireHumanProjectAccessActor(w, r, workspaceID) {
		return db.Member{}, false
	}
	member, ok := h.workspaceMember(w, r, workspaceID)
	if !ok {
		return db.Member{}, false
	}
	if !h.requireProjectAccessManager(w, r, member, project, "only workspace admins and the member who manages this project's access can change agent members") {
		return db.Member{}, false
	}
	return member, true
}

// ListProjectAgentMembers — GET /api/projects/{id}/agents
func (h *Handler) ListProjectAgentMembers(w http.ResponseWriter, r *http.Request) {
	project, ok := h.loadVisibleProject(w, r)
	if !ok {
		return
	}
	if !h.requireHumanProjectAccessActor(w, r, uuidToString(project.WorkspaceID)) {
		return
	}
	rows, err := h.Queries.ListProjectAgentMembers(r.Context(), db.ListProjectAgentMembersParams{
		ProjectID:   project.ID,
		WorkspaceID: project.WorkspaceID,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list project agent members")
		return
	}
	resp := make([]ProjectAgentMemberResponse, len(rows))
	for i, row := range rows {
		resp[i] = projectAgentMemberResponse(row)
	}
	// Keep this available while a workspace-visible project is being switched
	// to private in a draft: its dormant member rows define the eligible owners.
	eligibleRows, err := h.Queries.ListProjectEligibleAgents(r.Context(), db.ListProjectEligibleAgentsParams{
		ProjectID:   project.ID,
		WorkspaceID: project.WorkspaceID,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list eligible project agents")
		return
	}
	eligible := make([]ProjectEligibleAgentResponse, len(eligibleRows))
	for i, row := range eligibleRows {
		eligible[i] = projectEligibleAgentResponse(row)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"agents":          resp,
		"total":           len(resp),
		"eligible_agents": eligible,
	})
}

// AddProjectAgentMembers — POST /api/projects/{id}/agents
func (h *Handler) AddProjectAgentMembers(w http.ResponseWriter, r *http.Request) {
	project, ok := h.loadVisibleProject(w, r)
	if !ok {
		return
	}
	member, ok := h.requireProjectAgentAccessEditor(w, r, project)
	if !ok {
		return
	}
	var req AddProjectAgentMembersRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	ids, ok := parseProjectMemberIDs(w, req.AgentIDs, "agent_ids")
	if !ok {
		return
	}
	if len(ids) == 0 {
		writeError(w, http.StatusBadRequest, "agent_ids is required")
		return
	}
	if projectVisibilityOrDefault(project.Visibility) == projectaccess.VisibilityWorkspace {
		agents, err := h.Queries.ListAgents(r.Context(), project.WorkspaceID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "failed to list agents")
			return
		}
		agentsByID := make(map[pgtype.UUID]db.Agent, len(agents))
		for _, agent := range agents {
			agentsByID[agent.ID] = agent
		}
		ownerIDs := make([]pgtype.UUID, 0, len(ids))
		seenOwners := map[pgtype.UUID]struct{}{}
		for _, id := range ids {
			agent, exists := agentsByID[id]
			if !exists || agent.ArchivedAt.Valid || !agent.OwnerID.Valid || agent.Kind != "user" {
				writeError(w, http.StatusBadRequest, "agent "+uuidToString(id)+" is not an active user agent")
				return
			}
			if _, seen := seenOwners[agent.OwnerID]; !seen {
				seenOwners[agent.OwnerID] = struct{}{}
				ownerIDs = append(ownerIDs, agent.OwnerID)
			}
		}
		inserted, err := h.Queries.AddProjectMembers(r.Context(), db.AddProjectMembersParams{
			ProjectID:   project.ID,
			WorkspaceID: project.WorkspaceID,
			UserIds:     ownerIDs,
			AddedBy:     member.UserID,
		})
		if err != nil {
			writeError(w, http.StatusInternalServerError, "failed to add agent owners to project members")
			return
		}
		if !h.allProjectMembersExist(w, r, h.Queries, project, ownerIDs, inserted) {
			return
		}
	}
	eligible, err := h.Queries.ListProjectEligibleAgents(r.Context(), db.ListProjectEligibleAgentsParams{
		ProjectID:   project.ID,
		WorkspaceID: project.WorkspaceID,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list eligible project agents")
		return
	}
	eligibleByID := make(map[pgtype.UUID]struct{}, len(eligible))
	for _, row := range eligible {
		eligibleByID[row.ID] = struct{}{}
	}
	for _, id := range ids {
		if _, ok := eligibleByID[id]; !ok {
			writeError(w, http.StatusBadRequest, "agent "+uuidToString(id)+" is not eligible: its owner must be a project member")
			return
		}
	}
	inserted, err := h.Queries.AddProjectAgentMembers(r.Context(), db.AddProjectAgentMembersParams{
		ProjectID:   project.ID,
		WorkspaceID: project.WorkspaceID,
		AgentIds:    ids,
		AddedByType: "member",
		AddedByID:   member.UserID,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to add project agent members")
		return
	}
	_ = inserted
	h.ListProjectAgentMembers(w, r)
}

// RemoveProjectAgentMember — DELETE /api/projects/{id}/agents/{agentId}
func (h *Handler) RemoveProjectAgentMember(w http.ResponseWriter, r *http.Request) {
	project, ok := h.loadVisibleProject(w, r)
	if !ok {
		return
	}
	if _, ok := h.requireProjectAgentAccessEditor(w, r, project); !ok {
		return
	}
	agentID, ok := parseUUIDOrBadRequest(w, chi.URLParam(r, "agentId"), "agent id")
	if !ok {
		return
	}
	if project.LeadType.Valid && project.LeadType.String == "agent" && project.LeadID == agentID {
		writeError(w, http.StatusConflict, "change the project lead before removing the current lead")
		return
	}
	if _, err := h.Queries.DeleteProjectAgentMember(r.Context(), db.DeleteProjectAgentMemberParams{
		ProjectID:   project.ID,
		WorkspaceID: project.WorkspaceID,
		AgentID:     agentID,
	}); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to remove project agent member")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// addAgentProjectLeadMembership inserts an agent lead's authorization in the
// same transaction as project creation/update. An ineligible owner leaves the
// row unwritten; later ownership transfer can add it only through the API.
func addAgentProjectLeadMembership(w http.ResponseWriter, r *http.Request, q *db.Queries, project db.Project, agentID, actorUserID pgtype.UUID) bool {
	if !agentID.Valid {
		return true
	}
	if _, err := q.AddProjectAgentMembers(r.Context(), db.AddProjectAgentMembersParams{
		ProjectID:   project.ID,
		WorkspaceID: project.WorkspaceID,
		AgentIds:    []pgtype.UUID{agentID},
		AddedByType: "member",
		AddedByID:   actorUserID,
	}); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to add project agent members")
		return false
	}
	return true
}
