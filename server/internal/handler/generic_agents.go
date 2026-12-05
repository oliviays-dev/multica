package handler

import (
	"encoding/json"
	"errors"
	"net/http"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/multica-ai/multica/server/internal/analytics"
	"github.com/multica-ai/multica/server/internal/logger"
	obsmetrics "github.com/multica-ai/multica/server/internal/metrics"
	"github.com/multica-ai/multica/server/internal/util"
	db "github.com/multica-ai/multica/server/pkg/db/generated"
	"github.com/multica-ai/multica/server/pkg/protocol"
	"log/slog"
)

type createGenericAgentRequest struct {
	TemplateID string `json:"template_id"`
	RuntimeID  string `json:"runtime_id"`
}

func genericAgentSystemKey(templateID string) string {
	return "generic_agent:" + templateID
}

// CreateGenericAgent provisions one workspace-local agent from a system
// template, or returns the existing generic agent. Actual Agent rows let the
// Team panel and detail page reuse the ordinary agent surfaces.
func (h *Handler) CreateGenericAgent(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireUserID(w, r)
	if !ok {
		return
	}
	workspaceID := ctxWorkspaceID(r.Context())

	var req createGenericAgentRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	templateID, ok := parseUUIDOrBadRequest(w, req.TemplateID, "template_id")
	if !ok {
		return
	}
	runtimeID, ok := parseUUIDOrBadRequest(w, req.RuntimeID, "runtime_id")
	if !ok {
		return
	}

	template, err := h.Queries.GetAgentTemplate(r.Context(), templateID)
	if err != nil {
		writeError(w, http.StatusNotFound, "agent template not found")
		return
	}
	if !template.IsSystem || template.Status != "active" {
		writeError(w, http.StatusBadRequest, "template is not an active system template")
		return
	}

	member, err := h.getWorkspaceMember(r.Context(), userID, workspaceID)
	if err != nil {
		writeError(w, http.StatusNotFound, "workspace not found")
		return
	}

	wsUUID := parseUUID(workspaceID)
	systemKey := genericAgentSystemKey(uuidToString(templateID))
	if existing, err := h.Queries.GetAgentBySystemKey(r.Context(), db.GetAgentBySystemKeyParams{
		WorkspaceID: wsUUID,
		SystemKey:   pgtype.Text{String: systemKey, Valid: true},
	}); err == nil {
		if existing.ArchivedAt.Valid {
			writeError(w, http.StatusConflict, "this generic agent is archived")
			return
		}
		resp := h.agentToResponse(existing)
		if err := h.attachAgentSkills(r.Context(), &resp, existing.ID); err != nil {
			writeError(w, http.StatusInternalServerError, "failed to load generic agent skills")
			return
		}
		if err := h.enrichAgentResponseWithTargets(r.Context(), &resp, existing.ID); err != nil {
			writeError(w, http.StatusInternalServerError, "failed to load generic agent access")
			return
		}
		writeJSON(w, http.StatusOK, resp)
		return
	} else if !errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusInternalServerError, "failed to look up the generic agent")
		return
	}

	tx, err := h.TxStarter.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to start transaction")
		return
	}
	defer tx.Rollback(r.Context())
	qtx := h.Queries.WithTx(tx)

	if _, err := tx.Exec(r.Context(),
		"SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
		"generic-agent:"+workspaceID+":"+uuidToString(templateID),
	); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to lock the generic agent")
		return
	}

	if existing, err := qtx.GetAgentBySystemKey(r.Context(), db.GetAgentBySystemKeyParams{
		WorkspaceID: wsUUID,
		SystemKey:   pgtype.Text{String: systemKey, Valid: true},
	}); err == nil {
		writeJSON(w, http.StatusOK, h.agentToResponse(existing))
		return
	} else if !errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusInternalServerError, "failed to look up the generic agent")
		return
	}

	if _, err := qtx.LockWorkspaceForChatSessionCreate(r.Context(), wsUUID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "workspace not found")
		} else {
			writeError(w, http.StatusInternalServerError, "failed to lock workspace")
		}
		return
	}
	runtime, err := qtx.LockAgentRuntimeForAccessChange(r.Context(), runtimeID)
	if err != nil || runtime.WorkspaceID != wsUUID {
		writeError(w, http.StatusBadRequest, "runtime not found in this workspace")
		return
	}
	if !canUseRuntimeForAgent(member, runtime) {
		writeError(w, http.StatusForbidden, "you cannot bind an agent to this runtime")
		return
	}

	allowlist := normaliseComposioToolkitAllowlist(template.ComposioAllowlist)
	if !h.composioMCPAppsEnabled(r.Context()) {
		allowlist = nil
	}
	created, err := qtx.CreateSystemUserAgent(r.Context(), db.CreateSystemUserAgentParams{
		WorkspaceID:              wsUUID,
		Name:                     template.Name,
		Description:              template.Description,
		AvatarUrl:                template.AvatarUrl,
		RuntimeMode:              runtime.RuntimeMode,
		RuntimeID:                runtime.ID,
		Model:                    pgtype.Text{String: template.DefaultModel, Valid: template.DefaultModel != ""},
		McpConfig:                template.McpConfigTemplate,
		ComposioToolkitAllowlist: allowlist,
		Visibility:               "workspace",
		PermissionMode:           "public_to",
		MaxConcurrentTasks:       template.MaxConcurrentTasks,
		OwnerID:                  parseUUID(userID),
		ConversationStarters:     template.ConversationStarters,
		SystemKey:                pgtype.Text{String: systemKey, Valid: true},
	})
	if err != nil {
		slog.Warn("create generic agent failed", append(logger.RequestAttrs(r), "error", err, "workspace_id", workspaceID, "template_id", uuidToString(templateID))...)
		writeError(w, http.StatusInternalServerError, "failed to create the generic agent")
		return
	}

	if err := replaceInvocationTargetsWithQueries(r.Context(), qtx, created.ID, parseUUID(userID), []targetSpec{
		{targetType: invocationTargetWorkspace, targetID: wsUUID},
	}); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to save generic agent access")
		return
	}

	if len(allowlist) > 0 {
		if err := syncAgentAppsFromAllowlist(r.Context(), qtx, created, allowlist, parseUUID(userID)); err != nil {
			writeError(w, http.StatusInternalServerError, "failed to save generic agent apps")
			return
		}
	}

	if err := createTemplateInheritance(r.Context(), qtx, created.ID, []string{uuidToString(templateID)}, ""); err != nil {
		slog.Warn("create generic agent inheritance failed", append(logger.RequestAttrs(r), "error", err, "workspace_id", workspaceID, "template_id", uuidToString(templateID))...)
		writeError(w, err.httpStatus(), err.Error())
		return
	}

	for _, skillID := range template.SkillIds {
		skillUUID, err := util.ParseUUID(skillID)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid template skill id")
			return
		}
		if err := qtx.AddAgentSkill(r.Context(), db.AddAgentSkillParams{
			AgentID: created.ID,
			SkillID: skillUUID,
		}); err != nil {
			writeError(w, http.StatusInternalServerError, "failed to attach generic agent skills")
			return
		}
	}

	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to create the generic agent")
		return
	}

	if runtime.Status == "online" {
		h.TaskService.ReconcileAgentStatus(r.Context(), created.ID)
		created, _ = h.Queries.GetAgent(r.Context(), created.ID)
	}

	resp := h.agentToResponse(created)
	if err := h.attachAgentSkills(r.Context(), &resp, created.ID); err != nil {
		slog.Warn("generic agent: load skills failed", append(logger.RequestAttrs(r), "error", err, "agent_id", uuidToString(created.ID))...)
	}
	if err := h.enrichAgentResponseWithTargets(r.Context(), &resp, created.ID); err != nil {
		slog.Warn("generic agent: load access failed", append(logger.RequestAttrs(r), "error", err, "agent_id", uuidToString(created.ID))...)
	}

	obsmetrics.RecordEvent(h.Analytics, h.Metrics, analytics.AgentCreated(
		userID,
		workspaceID,
		uuidToString(created.ID),
		runtime.Provider,
		runtime.RuntimeMode,
		"generic_agent",
		false,
	))

	actorType, actorID := h.resolveActor(r, userID, workspaceID)
	h.publish(protocol.EventAgentCreated, workspaceID, actorType, actorID, map[string]any{
		"agent": broadcastAgentResponse(resp),
	})
	writeJSON(w, http.StatusCreated, resp)
}
