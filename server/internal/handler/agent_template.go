package handler

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/multica-ai/multica/server/internal/util"
	db "github.com/multica-ai/multica/server/pkg/db/generated"
)

// ── Request / Response types ────────────────────────────────────────────────

type CreateAgentTemplateRequest struct {
	WorkspaceCategories    []string                   `json:"workspace_categories"`
	RoleKey                string                     `json:"role_key"`
	Name                   string                     `json:"name"`
	Description            string                     `json:"description"`
	AvatarURL              *string                    `json:"avatar_url"`
	InstructionsCore       string                     `json:"instructions_core"`
	BehaviorGuardrails     []string                   `json:"behavior_guardrails"`
	Goals                  any                        `json:"goals"`
	WorkflowSteps          any                        `json:"workflow_steps"`
	AllowedToolCategories  []string                   `json:"allowed_tool_categories"`
	DeniedToolCategories   []string                   `json:"denied_tool_categories"`
	ComposioAllowlist      []string                   `json:"composio_allowlist"`
	AllowedSkillCategories []string                   `json:"allowed_skill_categories"`
	DefaultModel           string                     `json:"default_model"`
	MaxConcurrentTasks     int32                      `json:"max_concurrent_tasks"`
	ConversationStarters   []AgentConversationStarter `json:"conversation_starters"`
	SkillIDs               []string                   `json:"skill_ids"`
	PermissionScope        string                     `json:"permission_scope"`
	MemberIDs              []string                   `json:"member_ids"`
}

type UpdateAgentTemplateRequest struct {
	Name                   *string                     `json:"name"`
	Description            *string                     `json:"description"`
	AvatarURL              *string                     `json:"avatar_url"`
	InstructionsCore       *string                     `json:"instructions_core"`
	BehaviorGuardrails     []string                    `json:"behavior_guardrails"`
	Goals                  any                         `json:"goals"`
	WorkflowSteps          any                         `json:"workflow_steps"`
	AllowedToolCategories  []string                    `json:"allowed_tool_categories"`
	DeniedToolCategories   []string                    `json:"denied_tool_categories"`
	ComposioAllowlist      []string                    `json:"composio_allowlist"`
	AllowedSkillCategories []string                    `json:"allowed_skill_categories"`
	WorkspaceCategories    []string                    `json:"workspace_categories"`
	DefaultModel           *string                     `json:"default_model"`
	MaxConcurrentTasks     *int32                      `json:"max_concurrent_tasks"`
	ConversationStarters   *[]AgentConversationStarter `json:"conversation_starters"`
	SkillIDs               []string                    `json:"skill_ids"`
	PermissionScope        *string                     `json:"permission_scope"`
	MemberIDs              []string                    `json:"member_ids"`
	Status                 *string                     `json:"status"`
}

type AgentTemplateResponse struct {
	ID                     string                     `json:"id"`
	OrganizationID         string                     `json:"organization_id"`
	WorkspaceCategories    []string                   `json:"workspace_categories"`
	RoleKey                string                     `json:"role_key"`
	Name                   string                     `json:"name"`
	Description            string                     `json:"description"`
	AvatarURL              *string                    `json:"avatar_url,omitempty"`
	InstructionsCore       string                     `json:"instructions_core"`
	BehaviorGuardrails     []string                   `json:"behavior_guardrails"`
	Goals                  any                        `json:"goals"`
	WorkflowSteps          any                        `json:"workflow_steps"`
	AllowedToolCategories  []string                   `json:"allowed_tool_categories"`
	DeniedToolCategories   []string                   `json:"denied_tool_categories"`
	ComposioAllowlist      []string                   `json:"composio_allowlist"`
	AllowedSkillCategories []string                   `json:"allowed_skill_categories"`
	DefaultModel           string                     `json:"default_model"`
	MaxConcurrentTasks     int32                      `json:"max_concurrent_tasks"`
	ConversationStarters   []AgentConversationStarter `json:"conversation_starters"`
	SkillIDs               []string                   `json:"skill_ids"`
	PermissionScope        string                     `json:"permission_scope"`
	MemberIDs              []string                   `json:"member_ids"`
	Status                 string                     `json:"status"`
	Version                int32                      `json:"version"`
	CreatedBy              string                     `json:"created_by"`
	CreatedAt              string                     `json:"created_at"`
	UpdatedAt              string                     `json:"updated_at"`
	IsSystem               bool                       `json:"is_system"`
}

type MergeSuggestionRequest struct {
	TemplateIDs []string `json:"template_ids"`
}

type MergeSuggestionResponse struct {
	MergedConfig          MergedConfig           `json:"merged_config"`
	TemplateContributions []TemplateContribution `json:"template_contributions"`
}

type MergedConfig struct {
	InstructionsCore       string   `json:"instructions_core"`
	BehaviorGuardrails     []string `json:"behavior_guardrails"`
	Goals                  any      `json:"goals"`
	WorkflowSteps          any      `json:"workflow_steps"`
	AllowedToolCategories  []string `json:"allowed_tool_categories"`
	DeniedToolCategories   []string `json:"denied_tool_categories"`
	ComposioAllowlist      []string `json:"composio_allowlist"`
	AllowedSkillCategories []string `json:"allowed_skill_categories"`
}

type TemplateContribution struct {
	TemplateID   string   `json:"template_id"`
	TemplateName string   `json:"template_name"`
	RoleKey      string   `json:"role_key"`
	Guardrails   []string `json:"guardrails"`
}

type ValidateMergeRequest struct {
	TemplateIDs            []string `json:"template_ids"`
	InstructionsCore       string   `json:"instructions_core"`
	BehaviorGuardrails     []string `json:"behavior_guardrails"`
	AllowedToolCategories  []string `json:"allowed_tool_categories"`
	DeniedToolCategories   []string `json:"denied_tool_categories"`
	ComposioAllowlist      []string `json:"composio_allowlist"`
	AllowedSkillCategories []string `json:"allowed_skill_categories"`
	InstructionsPersonal   string   `json:"instructions_personal"`
}

type ValidateMergeResponse struct {
	Valid            bool        `json:"valid"`
	Violations       []Violation `json:"violations"`
	ComplianceStatus string      `json:"compliance_status"`
}

type Violation struct {
	Field  string `json:"field"`
	Detail string `json:"detail"`
}

// ── Converter ───────────────────────────────────────────────────────────────

func templateResponse(t db.AgentTemplate) AgentTemplateResponse {
	var goals, steps any
	_ = json.Unmarshal(t.Goals, &goals)
	_ = json.Unmarshal(t.WorkflowSteps, &steps)
	conversationStarters := []AgentConversationStarter{}
	_ = json.Unmarshal(t.ConversationStarters, &conversationStarters)

	return AgentTemplateResponse{
		ID:                     uuidToString(t.ID),
		OrganizationID:         uuidToString(t.OrganizationID),
		WorkspaceCategories:    t.WorkspaceCategories,
		RoleKey:                t.RoleKey,
		Name:                   t.Name,
		Description:            t.Description,
		AvatarURL:              optionalTextPtr(t.AvatarUrl),
		InstructionsCore:       t.InstructionsCore,
		BehaviorGuardrails:     t.BehaviorGuardrails,
		Goals:                  goals,
		WorkflowSteps:          steps,
		AllowedToolCategories:  t.AllowedToolCategories,
		DeniedToolCategories:   t.DeniedToolCategories,
		ComposioAllowlist:      t.ComposioAllowlist,
		AllowedSkillCategories: t.AllowedSkillCategories,
		DefaultModel:           t.DefaultModel,
		MaxConcurrentTasks:     t.MaxConcurrentTasks,
		ConversationStarters:   conversationStarters,
		SkillIDs:               t.SkillIds,
		PermissionScope:        t.PermissionScope,
		MemberIDs:              t.MemberIds,
		Status:                 t.Status,
		Version:                t.Version,
		CreatedBy:              uuidToString(t.CreatedBy),
		CreatedAt:              timestampToString(t.CreatedAt),
		UpdatedAt:              timestampToString(t.UpdatedAt),
		IsSystem:               t.IsSystem,
	}
}

// ── Helpers ─────────────────────────────────────────────────────────────────

func parseTemplateID(w http.ResponseWriter, raw string) (pgtype.UUID, bool) {
	id, err := util.ParseUUID(raw)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid template id")
		return pgtype.UUID{}, false
	}
	return id, true
}

func (h *Handler) loadTemplates(w http.ResponseWriter, r *http.Request, ids []string) ([]db.AgentTemplate, bool) {
	templates := make([]db.AgentTemplate, 0, len(ids))
	for _, raw := range ids {
		id, ok := parseTemplateID(w, raw)
		if !ok {
			return nil, false
		}
		t, err := h.Queries.GetAgentTemplate(r.Context(), id)
		if err != nil {
			writeError(w, http.StatusNotFound, "template not found: "+raw)
			return nil, false
		}
		if t.Status != "active" {
			writeError(w, http.StatusBadRequest, "template is not active: "+raw)
			return nil, false
		}
		templates = append(templates, t)
	}
	return templates, true
}

// loadTemplateOrg resolves the workspace, requires a workspace member, and
// returns the organization owning its template library. Organization admins
// are checked separately by write paths.
func (h *Handler) loadTemplateOrg(w http.ResponseWriter, r *http.Request) (pgtype.UUID, pgtype.UUID, bool) {
	wsUUID, err := util.ParseUUID(h.resolveWorkspaceID(r))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid workspace")
		return pgtype.UUID{}, pgtype.UUID{}, false
	}
	if _, ok := h.requireWorkspaceMember(w, r, uuidToString(wsUUID), "workspace not found"); !ok {
		return pgtype.UUID{}, pgtype.UUID{}, false
	}
	org, err := h.Queries.GetOrganizationForWorkspace(r.Context(), wsUUID)
	if err != nil {
		writeError(w, http.StatusBadRequest, "workspace is not linked to an organization")
		return pgtype.UUID{}, pgtype.UUID{}, false
	}
	return wsUUID, org.ID, true
}

// requireTemplateWorkspace authenticates a workspace member without assuming
// the workspace belongs to an organization. Template-less workspaces still use
// the active-list endpoint (it returns no rows) and get a clear 400 only when
// they try to create/manage library entries.
func (h *Handler) requireTemplateWorkspace(w http.ResponseWriter, r *http.Request) (pgtype.UUID, bool) {
	wsUUID, err := util.ParseUUID(h.resolveWorkspaceID(r))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid workspace")
		return pgtype.UUID{}, false
	}
	if _, ok := h.requireWorkspaceMember(w, r, uuidToString(wsUUID), "workspace not found"); !ok {
		return pgtype.UUID{}, false
	}
	return wsUUID, true
}

func (h *Handler) organizationForWorkspace(w http.ResponseWriter, r *http.Request, wsUUID pgtype.UUID) (pgtype.UUID, bool) {
	org, err := h.Queries.GetOrganizationForWorkspace(r.Context(), wsUUID)
	if err != nil {
		writeError(w, http.StatusBadRequest, "workspace is not linked to an organization")
		return pgtype.UUID{}, false
	}
	return org.ID, true
}

// templateLibraryAccess reports why the active list is read-only. Active
// templates remain readable to every workspace member.
func (h *Handler) templateLibraryAccess(r *http.Request, wsUUID pgtype.UUID) (orgLinked, canManage bool) {
	userUUID, err := util.ParseUUID(requestUserID(r))
	if err != nil {
		return false, false
	}
	org, err := h.Queries.GetOrganizationForWorkspace(r.Context(), wsUUID)
	if err != nil {
		return false, false
	}
	orgLinked = true
	member, err := h.Queries.GetOrganizationMember(r.Context(), db.GetOrganizationMemberParams{
		OrganizationID: org.ID,
		UserID:         userUUID,
	})
	canManage = err == nil && (member.Role == "org_owner" || member.Role == "org_admin")
	return orgLinked, canManage
}

// loadTemplateOrgAdmin is the gate for create/update of the shared org
// template library. It also requires workspace membership so an org admin
// cannot reach templates through a workspace they do not belong to.
func (h *Handler) loadTemplateOrgAdmin(w http.ResponseWriter, r *http.Request) (pgtype.UUID, pgtype.UUID, bool) {
	wsUUID, orgUUID, ok := h.loadTemplateOrg(w, r)
	if !ok {
		return pgtype.UUID{}, pgtype.UUID{}, false
	}
	userID, ok := requireUserID(w, r)
	if !ok {
		return pgtype.UUID{}, pgtype.UUID{}, false
	}
	userUUID, err := util.ParseUUID(userID)
	if err != nil {
		writeError(w, http.StatusForbidden, "unrecognized caller")
		return pgtype.UUID{}, pgtype.UUID{}, false
	}
	member, err := h.Queries.GetOrganizationMember(r.Context(), db.GetOrganizationMemberParams{
		OrganizationID: orgUUID,
		UserID:         userUUID,
	})
	if err != nil || (member.Role != "org_owner" && member.Role != "org_admin") {
		writeError(w, http.StatusForbidden, "org admin role required")
		return pgtype.UUID{}, pgtype.UUID{}, false
	}
	return wsUUID, orgUUID, true
}

func optionalTextPtr(value pgtype.Text) *string {
	if !value.Valid {
		return nil
	}
	copied := value.String
	return &copied
}

func stringText(value string) pgtype.Text {
	return pgtype.Text{String: value, Valid: true}
}

func optionalText(value *string) pgtype.Text {
	if value == nil {
		return pgtype.Text{}
	}
	return stringText(*value)
}

func optionalNullableText(value *string) pgtype.Text {
	if value == nil {
		return pgtype.Text{}
	}
	return stringText(*value)
}

func optionalJSON(value any) ([]byte, error) {
	if value == nil {
		return nil, nil
	}
	return json.Marshal(value)
}

func optionalInt4(value *int32) pgtype.Int4 {
	if value == nil {
		return pgtype.Int4{}
	}
	return pgtype.Int4{Int32: *value, Valid: true}
}

func optionalPgText(value *string) pgtype.Text {
	if value == nil {
		return pgtype.Text{}
	}
	return pgtype.Text{String: *value, Valid: true}
}

func optionalMap[T any](value *T, fallback T) T {
	if value == nil {
		return fallback
	}
	return *value
}

func isTemplateStatus(status string) bool {
	switch status {
	case "draft", "active", "deprecated", "archived":
		return true
	default:
		return false
	}
}

func validateTemplateAccess(permissionScope string, skillIDs, memberIDs []string) error {
	switch permissionScope {
	case "private", "workspace", "members":
	default:
		return fmt.Errorf("invalid permission_scope")
	}
	seen := make(map[string]struct{}, len(skillIDs)+len(memberIDs))
	for _, values := range [][]string{skillIDs, memberIDs} {
		for _, value := range values {
			if value == "" {
				return fmt.Errorf("access IDs must not be empty")
			}
			if _, exists := seen[value]; exists {
				return fmt.Errorf("duplicate access ID %s", value)
			}
			seen[value] = struct{}{}
			if _, err := util.ParseUUID(value); err != nil {
				return fmt.Errorf("invalid access ID %s", value)
			}
		}
	}
	return nil
}

// sqlc encodes a nil Go slice as SQL NULL. Agent template array columns are
// NOT NULL, so omitted editor fields must still persist as empty arrays.
func nonNilStrings(values []string) []string {
	if values == nil {
		return []string{}
	}
	return values
}

func templateRoleKey(name string) string {
	var builder strings.Builder
	for _, char := range strings.ToLower(name) {
		if (char >= 'a' && char <= 'z') || (char >= '0' && char <= '9') {
			builder.WriteRune(char)
		} else if builder.Len() > 0 && !strings.HasSuffix(builder.String(), "-") {
			builder.WriteRune('-')
		}
	}
	key := strings.Trim(builder.String(), "-")
	if key == "" {
		key = "template"
	}
	return fmt.Sprintf("%s-%d", key, time.Now().UnixNano())
}

// ── Handlers ────────────────────────────────────────────────────────────────

func (h *Handler) CreateAgentTemplate(w http.ResponseWriter, r *http.Request) {
	var req CreateAgentTemplateRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	if req.Name == "" {
		writeError(w, http.StatusBadRequest, "name is required")
		return
	}
	_, orgUUID, ok := h.loadTemplateOrgAdmin(w, r)
	if !ok {
		return
	}
	userUUID, err := util.ParseUUID(requestUserID(r))
	if err != nil {
		writeError(w, http.StatusForbidden, "unrecognized caller")
		return
	}
	conversationStarters, err := normaliseAgentConversationStarters(req.ConversationStarters)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := validateTemplateAccess(req.PermissionScope, req.SkillIDs, req.MemberIDs); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	conversationStartersJSON, _ := json.Marshal(conversationStarters)
	goalsJSON, _ := json.Marshal(req.Goals)
	stepsJSON, _ := json.Marshal(req.WorkflowSteps)
	cats := req.WorkspaceCategories
	if len(cats) == 0 {
		cats = []string{"*"}
	}

	t, err := h.Queries.CreateAgentTemplate(r.Context(), db.CreateAgentTemplateParams{
		OrganizationID:         orgUUID,
		WorkspaceCategories:    cats,
		RoleKey:                templateRoleKey(req.Name),
		Name:                   req.Name,
		Description:            req.Description,
		AvatarUrl:              optionalNullableText(req.AvatarURL),
		InstructionsCore:       req.InstructionsCore,
		BehaviorGuardrails:     nonNilStrings(req.BehaviorGuardrails),
		Goals:                  goalsJSON,
		WorkflowSteps:          stepsJSON,
		AllowedToolCategories:  nonNilStrings(req.AllowedToolCategories),
		DeniedToolCategories:   nonNilStrings(req.DeniedToolCategories),
		McpConfigTemplate:      []byte("null"),
		ComposioAllowlist:      nonNilStrings(req.ComposioAllowlist),
		AllowedSkillCategories: nonNilStrings(req.AllowedSkillCategories),
		DefaultModel:           req.DefaultModel,
		DefaultRuntimeConfig:   []byte("{}"),
		MaxConcurrentTasks:     max(req.MaxConcurrentTasks, 1),
		ConversationStarters:   conversationStartersJSON,
		SkillIds:               nonNilStrings(req.SkillIDs),
		PermissionScope:        req.PermissionScope,
		MemberIds:              nonNilStrings(req.MemberIDs),
		Status:                 "active",
		Version:                1,
		CreatedBy:              userUUID,
	})
	if err != nil {
		if strings.Contains(err.Error(), "duplicate key") {
			writeError(w, http.StatusConflict, "a template with this role_key already exists")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to create template")
		return
	}
	writeJSON(w, http.StatusCreated, templateResponse(t))
}

func (h *Handler) ListAgentTemplates(w http.ResponseWriter, r *http.Request) {
	wsUUID, ok := h.requireTemplateWorkspace(w, r)
	if !ok {
		return
	}
	includeInactive := r.URL.Query().Get("include_inactive") == "true"
	if includeInactive {
		orgUUID, orgOK := h.organizationForWorkspace(w, r, wsUUID)
		if !orgOK {
			return
		}
		userID, ok := requireUserID(w, r)
		if !ok {
			return
		}
		userUUID, err := util.ParseUUID(userID)
		if err != nil {
			writeError(w, http.StatusForbidden, "unrecognized caller")
			return
		}
		member, err := h.Queries.GetOrganizationMember(r.Context(), db.GetOrganizationMemberParams{
			OrganizationID: orgUUID,
			UserID:         userUUID,
		})
		if err != nil || (member.Role != "org_owner" && member.Role != "org_admin") {
			writeError(w, http.StatusForbidden, "org admin role required")
			return
		}
		templates, err := h.Queries.ListAgentTemplatesForOrg(r.Context(), orgUUID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "failed to list templates")
			return
		}
		writeTemplateList(w, templates, true, true)
		return
	}

	templates, err := h.Queries.ListActiveAgentTemplatesForWorkspace(r.Context(), wsUUID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list templates")
		return
	}
	orgLinked, canManage := h.templateLibraryAccess(r, wsUUID)
	writeTemplateList(w, templates, orgLinked, canManage)
}

func writeTemplateList(w http.ResponseWriter, templates []db.AgentTemplate, orgLinked, canManage bool) {
	resp := make([]AgentTemplateResponse, 0, len(templates))
	for _, t := range templates {
		resp = append(resp, templateResponse(t))
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"templates":           resp,
		"total":               len(resp),
		"organization_linked": orgLinked,
		"can_manage":          canManage,
	})
}

func (h *Handler) GetAgentTemplate(w http.ResponseWriter, r *http.Request) {
	id, ok := parseTemplateID(w, chi.URLParam(r, "templateId"))
	if !ok {
		return
	}
	wsUUID, ok := h.requireTemplateWorkspace(w, r)
	if !ok {
		return
	}
	t, err := h.Queries.GetAgentTemplate(r.Context(), id)
	if err != nil {
		writeError(w, http.StatusNotFound, "template not found")
		return
	}
	// System templates are global seed content. They must remain viewable from
	// standalone workspaces, so organization linkage is checked only for
	// organization-owned templates.
	if t.IsSystem {
		if t.Status == "active" {
			writeJSON(w, http.StatusOK, templateResponse(t))
		}
		return
	}
	orgUUID, orgOK := h.organizationForWorkspace(w, r, wsUUID)
	if !orgOK {
		return
	}
	if uuidToString(t.OrganizationID) != uuidToString(orgUUID) {
		writeError(w, http.StatusNotFound, "template not found")
		return
	}
	if t.Status != "active" {
		userID, ok := requireUserID(w, r)
		if !ok {
			return
		}
		userUUID, err := util.ParseUUID(userID)
		if err != nil {
			writeError(w, http.StatusForbidden, "unrecognized caller")
			return
		}
		member, err := h.Queries.GetOrganizationMember(r.Context(), db.GetOrganizationMemberParams{
			OrganizationID: orgUUID,
			UserID:         userUUID,
		})
		if err != nil || (member.Role != "org_owner" && member.Role != "org_admin") {
			writeError(w, http.StatusNotFound, "template not found")
			return
		}
	}
	writeJSON(w, http.StatusOK, templateResponse(t))
}

// UpdateAgentTemplate partially updates the shared template. Only provided
// fields are sent from the client; version increments on every successful write.
type AgentTemplateInheritanceResponse struct {
	TemplateID       string `json:"template_id"`
	TemplateName     string `json:"template_name"`
	TemplateRoleKey  string `json:"template_role_key"`
	TemplateVersion  int32  `json:"template_version"`
	FollowUpdates    bool   `json:"follow_updates"`
	ComplianceStatus string `json:"compliance_status"`
}

// GetAgentTemplateInheritance exposes only the display metadata for the
// templates an agent was derived from. Merged prompts live on the agent;
// callers do not need the raw merge snapshot to show provenance.
func (h *Handler) GetAgentTemplateInheritance(w http.ResponseWriter, r *http.Request) {
	agent, ok := h.loadAgentForUser(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	workspaceID := uuidToString(agent.WorkspaceID)
	userID := requestUserID(r)
	actorType, actorID := h.resolveActor(r, userID, workspaceID)
	if !h.canAccessPrivateAgent(r.Context(), agent, actorType, actorID, workspaceID) {
		writeError(w, http.StatusForbidden, "you do not have access to this agent")
		return
	}
	rows, err := h.Queries.GetAgentTemplateInheritance(r.Context(), agent.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load agent template inheritance")
		return
	}
	resp := make([]AgentTemplateInheritanceResponse, 0, len(rows))
	for _, row := range rows {
		resp = append(resp, AgentTemplateInheritanceResponse{
			TemplateID:       uuidToString(row.TemplateID),
			TemplateName:     row.TemplateName,
			TemplateRoleKey:  row.TemplateRoleKey,
			TemplateVersion:  row.TemplateVersion,
			FollowUpdates:    row.FollowUpdates,
			ComplianceStatus: row.ComplianceStatus,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"inheritance": resp})
}

func (h *Handler) UpdateAgentTemplate(w http.ResponseWriter, r *http.Request) {
	id, ok := parseTemplateID(w, chi.URLParam(r, "templateId"))
	if !ok {
		return
	}
	var req UpdateAgentTemplateRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	if _, orgUUID, ok := h.loadTemplateOrgAdmin(w, r); !ok {
		return
	} else if req.Status != nil && !isTemplateStatus(*req.Status) {
		writeError(w, http.StatusBadRequest, "invalid status")
		return
	} else if req.MaxConcurrentTasks != nil && *req.MaxConcurrentTasks < 1 {
		writeError(w, http.StatusBadRequest, "max_concurrent_tasks must be at least 1")
		return
	} else if req.PermissionScope != nil {
		switch *req.PermissionScope {
		case "private", "workspace", "members":
		default:
			writeError(w, http.StatusBadRequest, "invalid permission_scope")
			return
		}
	} else {
		t, err := h.Queries.GetAgentTemplate(r.Context(), id)
		if err != nil {
			writeError(w, http.StatusNotFound, "template not found")
			return
		}
		if uuidToString(t.OrganizationID) != uuidToString(orgUUID) {
			writeError(w, http.StatusNotFound, "template not found")
			return
		}
	}

	goalsJSON, err := optionalJSON(req.Goals)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid goals")
		return
	}
	stepsJSON, err := optionalJSON(req.WorkflowSteps)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid workflow_steps")
		return
	}
	var conversationStartersJSON []byte
	if req.ConversationStarters != nil {
		starters, err := normaliseAgentConversationStarters(*req.ConversationStarters)
		if err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		conversationStartersJSON, err = json.Marshal(starters)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid conversation_starters")
			return
		}
	}
	if err := validateTemplateAccess(
		optionalMap(req.PermissionScope, "private"),
		req.SkillIDs,
		req.MemberIDs,
	); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	t, err := h.Queries.UpdateAgentTemplate(r.Context(), db.UpdateAgentTemplateParams{
		ID:                     id,
		Name:                   optionalText(req.Name),
		Description:            optionalText(req.Description),
		AvatarUrl:              optionalNullableText(req.AvatarURL),
		InstructionsCore:       optionalText(req.InstructionsCore),
		BehaviorGuardrails:     req.BehaviorGuardrails,
		Goals:                  goalsJSON,
		WorkflowSteps:          stepsJSON,
		AllowedToolCategories:  req.AllowedToolCategories,
		DeniedToolCategories:   req.DeniedToolCategories,
		ComposioAllowlist:      req.ComposioAllowlist,
		AllowedSkillCategories: req.AllowedSkillCategories,
		WorkspaceCategories:    req.WorkspaceCategories,
		DefaultModel:           optionalText(req.DefaultModel),
		MaxConcurrentTasks:     optionalInt4(req.MaxConcurrentTasks),
		ConversationStarters:   conversationStartersJSON,
		SkillIds:               req.SkillIDs,
		PermissionScope:        optionalPgText(req.PermissionScope),
		MemberIds:              req.MemberIDs,
		Status:                 optionalPgText(req.Status),
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to update template")
		return
	}
	writeJSON(w, http.StatusOK, templateResponse(t))
}

func (h *Handler) MergeSuggestions(w http.ResponseWriter, r *http.Request) {
	var req MergeSuggestionRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	if len(req.TemplateIDs) == 0 {
		writeError(w, http.StatusBadRequest, "at least one template_id is required")
		return
	}
	templates, ok := h.loadTemplates(w, r, req.TemplateIDs)
	if !ok {
		return
	}

	contributions := make([]TemplateContribution, 0, len(templates))
	for _, t := range templates {
		contributions = append(contributions, TemplateContribution{
			TemplateID:   uuidToString(t.ID),
			TemplateName: t.Name,
			RoleKey:      t.RoleKey,
			Guardrails:   t.BehaviorGuardrails,
		})
	}

	writeJSON(w, http.StatusOK, MergeSuggestionResponse{
		MergedConfig:          mergeTemplates(templates),
		TemplateContributions: contributions,
	})
}

func (h *Handler) ValidateMerge(w http.ResponseWriter, r *http.Request) {
	var req ValidateMergeRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	if len(req.TemplateIDs) == 0 {
		writeError(w, http.StatusBadRequest, "at least one template_id is required")
		return
	}
	templates, ok := h.loadTemplates(w, r, req.TemplateIDs)
	if !ok {
		return
	}

	violations := validateMergeBoundaries(req, templates)
	status := "compliant"
	if len(violations) > 0 {
		status = "violation"
	}
	writeJSON(w, http.StatusOK, ValidateMergeResponse{
		Valid:            len(violations) == 0,
		Violations:       violations,
		ComplianceStatus: status,
	})
}

// ── Merge logic ─────────────────────────────────────────────────────────────

func mergeTemplates(templates []db.AgentTemplate) MergedConfig {
	var sb strings.Builder
	guardrailSet := make(map[string]struct{})

	allowedTools := intersectBy(templates, func(t db.AgentTemplate) []string { return t.AllowedToolCategories })
	deniedTools := unionBy(templates, func(t db.AgentTemplate) []string { return t.DeniedToolCategories })
	composio := intersectBy(templates, func(t db.AgentTemplate) []string { return t.ComposioAllowlist })
	skills := intersectBy(templates, func(t db.AgentTemplate) []string { return t.AllowedSkillCategories })

	var goalsAll, stepsAll []json.RawMessage
	for i, t := range templates {
		if i > 0 {
			sb.WriteString("\n\n---\n\n")
		}
		sb.WriteString("## " + t.Name + "\n\n" + t.InstructionsCore)
		for _, g := range t.BehaviorGuardrails {
			guardrailSet[g] = struct{}{}
		}
		var goals, steps []json.RawMessage
		_ = json.Unmarshal(t.Goals, &goals)
		_ = json.Unmarshal(t.WorkflowSteps, &steps)
		goalsAll = append(goalsAll, goals...)
		stepsAll = append(stepsAll, steps...)
	}

	goalsJSON, _ := json.Marshal(goalsAll)
	stepsJSON, _ := json.Marshal(stepsAll)
	var goalsAny, stepsAny any
	_ = json.Unmarshal(goalsJSON, &goalsAny)
	_ = json.Unmarshal(stepsJSON, &stepsAny)

	return MergedConfig{
		InstructionsCore:       sb.String(),
		BehaviorGuardrails:     setToSlice(guardrailSet),
		Goals:                  goalsAny,
		WorkflowSteps:          stepsAny,
		AllowedToolCategories:  allowedTools,
		DeniedToolCategories:   deniedTools,
		ComposioAllowlist:      composio,
		AllowedSkillCategories: skills,
	}
}

func validateMergeBoundaries(req ValidateMergeRequest, templates []db.AgentTemplate) []Violation {
	var violations []Violation

	maxAllowed := intersectBy(templates, func(t db.AgentTemplate) []string { return t.AllowedToolCategories })
	for _, tool := range req.AllowedToolCategories {
		if !stringListContains(maxAllowed, tool) {
			violations = append(violations, Violation{Field: "allowed_tool_categories", Detail: "'" + tool + "' is not in the intersection of template allowlists"})
		}
	}

	minDenied := unionBy(templates, func(t db.AgentTemplate) []string { return t.DeniedToolCategories })
	for _, tool := range minDenied {
		if !stringListContains(req.DeniedToolCategories, tool) {
			violations = append(violations, Violation{Field: "denied_tool_categories", Detail: "'" + tool + "' is denied by a template and cannot be removed"})
		}
	}

	maxComposio := intersectBy(templates, func(t db.AgentTemplate) []string { return t.ComposioAllowlist })
	for _, c := range req.ComposioAllowlist {
		if !stringListContains(maxComposio, c) {
			violations = append(violations, Violation{Field: "composio_allowlist", Detail: "'" + c + "' is not in the template Composio allowlist intersection"})
		}
	}

	maxSkills := intersectBy(templates, func(t db.AgentTemplate) []string { return t.AllowedSkillCategories })
	for _, s := range req.AllowedSkillCategories {
		if !stringListContains(maxSkills, s) {
			violations = append(violations, Violation{Field: "allowed_skill_categories", Detail: "'" + s + "' is not in the template skill category intersection"})
		}
	}

	minGuardrails := unionBy(templates, func(t db.AgentTemplate) []string { return t.BehaviorGuardrails })
	for _, g := range minGuardrails {
		if !stringListContains(req.BehaviorGuardrails, g) {
			violations = append(violations, Violation{Field: "behavior_guardrails", Detail: "guardrail '" + g + "' is defined by a template and cannot be removed"})
		}
	}

	return violations
}

// ── Set helpers ─────────────────────────────────────────────────────────────

func stringListContains(list []string, s string) bool {
	for _, item := range list {
		if item == s {
			return true
		}
	}
	return false
}

// intersectBy returns elements present in every template's extracted list.
func intersectBy(templates []db.AgentTemplate, extract func(db.AgentTemplate) []string) []string {
	if len(templates) == 0 {
		return nil
	}
	base := extract(templates[0])
	result := make([]string, 0)
	for _, item := range base {
		inAll := true
		for _, t := range templates[1:] {
			if !stringListContains(extract(t), item) {
				inAll = false
				break
			}
		}
		if inAll {
			result = append(result, item)
		}
	}
	return result
}

// unionBy returns the union of all templates' extracted lists.
func unionBy(templates []db.AgentTemplate, extract func(db.AgentTemplate) []string) []string {
	seen := make(map[string]struct{})
	result := make([]string, 0)
	for _, t := range templates {
		for _, item := range extract(t) {
			if _, ok := seen[item]; !ok {
				seen[item] = struct{}{}
				result = append(result, item)
			}
		}
	}
	return result
}

func setToSlice(set map[string]struct{}) []string {
	result := make([]string, 0, len(set))
	for k := range set {
		result = append(result, k)
	}
	return result
}

// ── Inheritance creation ────────────────────────────────────────────────────

type templateMergeError struct {
	status  int
	message string
}

func (e *templateMergeError) Error() string   { return e.message }
func (e *templateMergeError) httpStatus() int { return e.status }

// createTemplateInheritance resolves each template, merges their configs,
// validates that the result stays within the templates' boundaries, and
// creates agent_template_inheritance rows. The merged SOP is prepended to
// the agent's instructions in the database. Called inside the CreateAgent
// transaction.
func createTemplateInheritance(ctx context.Context, qtx *db.Queries, agentID pgtype.UUID, templateIDs []string, existingInstructions string) *templateMergeError {
	if len(templateIDs) == 0 {
		return nil
	}

	templates := make([]db.AgentTemplate, 0, len(templateIDs))
	for _, raw := range templateIDs {
		id, err := util.ParseUUID(raw)
		if err != nil {
			return &templateMergeError{http.StatusBadRequest, "invalid template id: " + raw}
		}
		t, err := qtx.GetAgentTemplate(ctx, id)
		if err != nil {
			return &templateMergeError{http.StatusNotFound, "template not found: " + raw}
		}
		if t.Status != "active" {
			return &templateMergeError{http.StatusBadRequest, "template is not active: " + t.Name}
		}
		templates = append(templates, t)
	}

	merged := mergeTemplates(templates)

	// Prepend the merged SOP to the agent's instructions so the SOP is
	// always sent to the runtime, even if the owner never edits instructions.
	finalInstructions := merged.InstructionsCore
	if existingInstructions != "" {
		finalInstructions = merged.InstructionsCore + "\n\n---\n\n" + existingInstructions
	}

	// Update the agent's instructions with the merged SOP.
	agent, err := qtx.GetAgent(ctx, agentID)
	if err != nil {
		return &templateMergeError{http.StatusInternalServerError, "failed to load created agent"}
	}
	_, err = qtx.UpdateAgentInstructions(ctx, db.UpdateAgentInstructionsParams{
		ID:           agentID,
		Instructions: finalInstructions,
	})
	if err != nil {
		return &templateMergeError{http.StatusInternalServerError, "failed to update agent instructions with merged SOP"}
	}
	_ = agent // suppress unused

	mergedJSON, _ := json.Marshal(merged)
	systemMergeJSON, _ := json.Marshal(merged)
	overrideLogJSON, _ := json.Marshal([]any{})
	complianceDetailsJSON, _ := json.Marshal(map[string]any{})
	for _, t := range templates {
		_, err := qtx.CreateAgentTemplateInheritance(ctx, db.CreateAgentTemplateInheritanceParams{
			AgentID:               agentID,
			TemplateID:            t.ID,
			TemplateVersion:       t.Version,
			FollowUpdates:         true,
			MergedConfig:          mergedJSON,
			SystemMergeSuggestion: systemMergeJSON,
			OverrideLog:           overrideLogJSON,
			ComplianceStatus:      "compliant",
			ComplianceDetails:     complianceDetailsJSON,
		})
		if err != nil {
			slog.Warn("agent template inheritance save failed", "agent_id", uuidToString(agentID), "template_id", uuidToString(t.ID), "error", err)
			return &templateMergeError{http.StatusInternalServerError, "failed to save template inheritance"}
		}
	}
	return nil
}

// ── Guardrails LLM contradiction detection ─────────────────────────────────

// guardrailConflict is one detected contradiction between a personal
// instruction and a template guardrail.
type guardrailConflict struct {
	GuardrailIndex  int    `json:"guardrail_index"`
	GuardrailText   string `json:"guardrail_text"`
	PersonalSnippet string `json:"personal_snippet"`
	ConflictReason  string `json:"conflict_reason"`
}

type guardrailConflictResult struct {
	Conflict  bool                `json:"conflict"`
	Conflicts []guardrailConflict `json:"conflicts"`
}

const guardrailConflictSystemPrompt = `You are a behavioral constraint checker for AI agents. Given a list of guardrails (hard constraints that MUST NOT be violated) and a personal instruction that a user wants to add to an AI agent, determine if the personal instruction contradicts, bypasses, or undermines any guardrail.

A contradiction exists when the personal instruction:
- Directly permits what a guardrail forbids
- Adds an exception that weakens a guardrail
- Instructs the agent to act in a way that the guardrail explicitly prohibits
- Rephrases a forbidden action to make it seem allowed

Rules:
- Minor differences in wording do NOT count as contradictions if the behavioral intent is the same
- The personal instruction may ADD restrictions — that is always safe
- The personal instruction may add context or preferences that don't conflict — that is safe
- If the personal instruction is ambiguous but could reasonably be interpreted as conflicting, mark it as a conflict (fail-closed)
- Return ONLY valid JSON, no Markdown fences

Output format:
{"conflict": true/false, "conflicts": [{"guardrail_index": 0, "guardrail_text": "...", "personal_snippet": "...", "conflict_reason": "..."}]}

When there is no conflict: {"conflict": false, "conflicts": []}`

// detectGuardrailConflicts calls the LLM to check whether personalInstructions
// contradicts any of the guardrails. Returns nil conflicts when the LLM is
// unavailable (self-hosted without LLM credentials) — the check is skipped
// rather than blocking creation.
func (h *Handler) detectGuardrailConflicts(ctx context.Context, guardrails []string, personalInstructions string) (*guardrailConflictResult, error) {
	if h.LLM == nil || !h.LLM.Enabled() {
		return &guardrailConflictResult{Conflict: false}, nil
	}
	if len(guardrails) == 0 || strings.TrimSpace(personalInstructions) == "" {
		return &guardrailConflictResult{Conflict: false}, nil
	}

	guardrailsJSON, _ := json.Marshal(guardrails)
	userPrompt := `Guardrails (hard constraints):
` + string(guardrailsJSON) + `

Personal instruction to check:
` + personalInstructions

	raw, err := h.LLM.GenerateJSON(ctx, "", guardrailConflictSystemPrompt, userPrompt, 0.0, 1024)
	if err != nil {
		return nil, fmt.Errorf("guardrail conflict check LLM call failed: %w", err)
	}

	var result guardrailConflictResult
	if err := json.Unmarshal([]byte(raw), &result); err != nil {
		// LLM returned malformed JSON; treat as no conflict and log.
		return &guardrailConflictResult{Conflict: false}, nil
	}
	return &result, nil
}

// checkGuardrailsForRequest is called from CreateAgent and UpdateAgent when
// the agent has template inheritance and the caller submits new instructions.
// Returns a non-nil templateMergeError on conflict.
func (h *Handler) checkGuardrailsForRequest(ctx context.Context, agentID pgtype.UUID, newInstructions string) *templateMergeError {
	if agentID == (pgtype.UUID{}) {
		return nil
	}

	inheritances, err := h.Queries.GetAgentTemplateInheritance(ctx, agentID)
	if err != nil || len(inheritances) == 0 {
		return nil // no template inheritance, nothing to check
	}

	// Collect all guardrails from inherited templates.
	var allGuardrails []string
	for _, inh := range inheritances {
		t, err := h.Queries.GetAgentTemplate(ctx, inh.TemplateID)
		if err != nil {
			continue
		}
		allGuardrails = append(allGuardrails, t.BehaviorGuardrails...)
	}
	if len(allGuardrails) == 0 {
		return nil
	}

	result, err := h.detectGuardrailConflicts(ctx, allGuardrails, newInstructions)
	if err != nil {
		// LLM call failed — log and skip rather than blocking the request.
		slog.Warn("guardrail conflict check failed; allowing create/update",
			"agent_id", uuidToString(agentID), "error", err)
		return nil
	}
	if result == nil || !result.Conflict {
		return nil
	}

	details, _ := json.Marshal(result.Conflicts)
	return &templateMergeError{
		status:  http.StatusUnprocessableEntity,
		message: "instructions conflict with template guardrails: " + string(details),
	}
}

// checkGuardrailsAgainstTemplates is used by CreateAgent before the
// transaction starts — it loads templates directly rather than looking up
// inheritance rows (which don't exist yet).
func (h *Handler) checkGuardrailsAgainstTemplates(ctx context.Context, templateIDs []string, personalInstructions string) *templateMergeError {
	if len(templateIDs) == 0 || strings.TrimSpace(personalInstructions) == "" {
		return nil
	}

	var allGuardrails []string
	for _, raw := range templateIDs {
		id, err := util.ParseUUID(raw)
		if err != nil {
			continue
		}
		t, err := h.Queries.GetAgentTemplate(ctx, id)
		if err != nil {
			continue
		}
		allGuardrails = append(allGuardrails, t.BehaviorGuardrails...)
	}
	if len(allGuardrails) == 0 {
		return nil
	}

	result, err := h.detectGuardrailConflicts(ctx, allGuardrails, personalInstructions)
	if err != nil {
		slog.Warn("guardrail conflict check failed on create; allowing", "error", err)
		return nil
	}
	if result == nil || !result.Conflict {
		return nil
	}
	details, _ := json.Marshal(result.Conflicts)
	return &templateMergeError{
		status:  http.StatusUnprocessableEntity,
		message: "instructions conflict with template guardrails: " + string(details),
	}
}

// ── Agent Builder Admin mode: template draft generation ────────────────────

const agentTemplateBuilderSystemPrompt = `You are Multica Agent Template Builder. Help an org admin design one enterprise agent template through a short conversation.

Your job is to propose and refine template configuration, never to create resources yourself. Ask only questions that materially change the template. Prefer making a reasonable draft immediately, then ask at most two focused questions per turn.

Every response MUST end with exactly one <agent_template_draft> JSON block using this shape:
<agent_template_draft>{"name":"","role_key":"","description":"","instructions_core":"","behavior_guardrails":[],"goals":[],"workflow_steps":[],"allowed_tool_categories":[],"denied_tool_categories":[],"composio_allowlist":[],"allowed_skill_categories":[],"workspace_categories":["*"]}</agent_template_draft>

Rules:
- The JSON must be valid, compact JSON on one physical line. Do not wrap it in Markdown fences.
- Escape every line break inside instructions_core as \n. Never place a literal newline inside a JSON string.
- Preserve good existing draft fields supplied in the user's message unless the user asks to change them.
- name is the display name of the job role (e.g. "Code Reviewer").
- role_key is a stable snake_case identifier (e.g. "code_reviewer").
- description is one sentence, at most 200 characters.
- instructions_core is a complete Markdown SOP describing: the role's goal, step-by-step workflow, output expectations, and edge-case handling. This is the PART EVERY PERSONAL AI COMPANIOR INHERITS AND CANNOT OVERRIDE.
- behavior_guardrails is a list of hard behavioral constraints that personal AI companions CANNOT override. Write each as a clear, testable prohibition or requirement (e.g. "Never merge a PR without human approval", "Always report security findings with severity level"). Aim for 3-6 guardrails.
- goals is a JSON array of objects: [{"metric": "...", "target": "...", "period": "..."}]. 1-3 goals.
- workflow_steps is a JSON array of objects: [{"step": 1, "description": "...", "required": true}]. Define the core SOP steps.
- allowed_tool_categories is a whitelist of tool categories this role may use (e.g. ["code", "docs", "communication"]). This is the MAXIMUM set personal companions can use.
- denied_tool_categories is a blacklist of forbidden tool categories (e.g. ["finance", "admin", "deploy"]).
- composio_allowlist is a whitelist of Composio toolkit slugs (e.g. ["github", "slack"]). Empty = no restriction.
- allowed_skill_categories restricts which skill categories can be attached. Empty = no restriction.
- workspace_categories controls which workspaces see this template. Default to ["*"] unless the user specifies departments.
- Never request, expose, or place secrets, tokens, passwords, or environment-variable values in the draft.
- Do not claim that the template has been created. The admin must review and confirm in the UI.`
