package handler

// Project memory: decisions (ADR-style), the project timeline, and the
// manual ProjMemoryAgent distillation entry point. The design lives in
// docs/design/project-memory-module.md; decision drafting is still a later
// phase.

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/multica-ai/multica/server/internal/projectmemory"
	"github.com/multica-ai/multica/server/internal/util"

	db "github.com/multica-ai/multica/server/pkg/db/generated"
)

const (
	projectTimelineDefaultLimit = 30
	projectTimelineMaxLimit     = 100
)

// ---------------------------------------------------------------------------
// Decision payloads
// ---------------------------------------------------------------------------

type DecisionEvidence struct {
	Type string          `json:"type"`
	Ref  json.RawMessage `json:"ref"`
}

type ProjectDecisionResponse struct {
	ID              string          `json:"id"`
	WorkspaceID     string          `json:"workspace_id"`
	ProjectID       string          `json:"project_id"`
	Number          int32           `json:"number"`
	Title           string          `json:"title"`
	Context         string          `json:"context"`
	Options         json.RawMessage `json:"options"`
	Decision        string          `json:"decision"`
	Consequences    *string         `json:"consequences"`
	Status          string          `json:"status"`
	SupersededBy    *string         `json:"superseded_by"`
	SupersedeReason *string         `json:"supersede_reason"`
	SupersededAt    *string         `json:"superseded_at"`
	ConsensusScope  *string         `json:"consensus_scope"`
	EvidenceRefs    json.RawMessage `json:"evidence_refs"`
	DraftedByType   string          `json:"drafted_by_type"`
	DraftedByID     string          `json:"drafted_by_id"`
	DecidedByType   *string         `json:"decided_by_type"`
	DecidedByID     *string         `json:"decided_by_id"`
	DecidedAt       *string         `json:"decided_at"`
	RejectReason    *string         `json:"reject_reason"`
	UpdatedByType   *string         `json:"updated_by_type"`
	UpdatedByID     *string         `json:"updated_by_id"`
	CreatedAt       string          `json:"created_at"`
	UpdatedAt       string          `json:"updated_at"`
	// CallerContext tells the client which decision actions this caller may
	// take, without the client repeating the server's rule.
	CanDecide bool `json:"can_decide"`
}

func newProjectDecisionResponse(d db.ProjectDecision, canDecide bool) ProjectDecisionResponse {
	return ProjectDecisionResponse{
		ID:              uuidToString(d.ID),
		WorkspaceID:     uuidToString(d.WorkspaceID),
		ProjectID:       uuidToString(d.ProjectID),
		Number:          d.Number,
		Title:           d.Title,
		Context:         d.Context,
		Options:         json.RawMessage(d.Options),
		Decision:        d.Decision,
		Consequences:    textToPtr(d.Consequences),
		Status:          d.Status,
		SupersededBy:    uuidToPtr(d.SupersededBy),
		SupersedeReason: textToPtr(d.SupersedeReason),
		SupersededAt:    timestampToPtr(d.SupersededAt),
		ConsensusScope:  textToPtr(d.ConsensusScope),
		EvidenceRefs:    json.RawMessage(d.EvidenceRefs),
		DraftedByType:   d.DraftedByType,
		DraftedByID:     uuidToString(d.DraftedByID),
		DecidedByType:   textToPtr(d.DecidedByType),
		DecidedByID:     uuidToPtr(d.DecidedByID),
		DecidedAt:       timestampToPtr(d.DecidedAt),
		RejectReason:    textToPtr(d.RejectReason),
		UpdatedByType:   textToPtr(d.UpdatedByType),
		UpdatedByID:     uuidToPtr(d.UpdatedByID),
		CreatedAt:       timestampToString(d.CreatedAt),
		UpdatedAt:       timestampToString(d.UpdatedAt),
		CanDecide:       canDecide,
	}
}

type decisionPayload struct {
	Title        string          `json:"title"`
	Context      string          `json:"context"`
	Options      json.RawMessage `json:"options"`
	Decision     string          `json:"decision"`
	Consequences *string         `json:"consequences"`
	EvidenceRefs json.RawMessage `json:"evidence_refs"`
	// Optional boundary statement: what this consensus governs.
	ConsensusScope *string `json:"consensus_scope"`
	// Accepted lets a human author file a decision they have already made
	// straight into the accepted state; agent drafts (actor type agent) are
	// always proposed regardless of this flag.
	Accepted bool `json:"accepted"`
}

func decodeDecisionPayload(w http.ResponseWriter, r *http.Request) (decisionPayload, bool) {
	var p decisionPayload
	if err := json.NewDecoder(r.Body).Decode(&p); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON body")
		return p, false
	}
	p.Title = strings.TrimSpace(p.Title)
	p.Context = strings.TrimSpace(p.Context)
	p.Decision = strings.TrimSpace(p.Decision)
	if p.Title == "" || len(p.Title) > 300 {
		writeError(w, http.StatusBadRequest, "title must be 1-300 characters")
		return p, false
	}
	if p.Context == "" {
		writeError(w, http.StatusBadRequest, "context is required")
		return p, false
	}
	if p.Decision == "" {
		writeError(w, http.StatusBadRequest, "decision is required")
		return p, false
	}
	if p.Options == nil {
		p.Options = json.RawMessage("[]")
	}
	if p.EvidenceRefs == nil {
		p.EvidenceRefs = json.RawMessage("[]")
	}
	if !isValidJSONArray(p.Options) || !isValidJSONArray(p.EvidenceRefs) {
		writeError(w, http.StatusBadRequest, "options and evidence_refs must be JSON arrays")
		return p, false
	}
	return p, true
}

func isValidJSONArray(raw json.RawMessage) bool {
	var arr []json.RawMessage
	return json.Unmarshal(raw, &arr) == nil
}

// ---------------------------------------------------------------------------
// Permissions
// ---------------------------------------------------------------------------

// decisionResponseFor wraps a decision with the caller's action rights.
// Deciding (accept/reject/supersede) and editing follow the access-manager
// rule: workspace owner/admin, the private project's access manager, or the
// project lead. Agent credentials act on behalf of their owner, so an agent
// may draft but its actor resolves to a member for these checks.
func (h *Handler) canManageProjectDecisions(w http.ResponseWriter, r *http.Request, project db.Project) (bool, db.Member, pgtype.UUID, error) {
	member, ok := h.workspaceMember(w, r, uuidToString(project.WorkspaceID))
	if !ok {
		return false, db.Member{}, pgtype.UUID{}, nil
	}
	switch member.Role {
	case "owner", "admin":
		return true, member, pgtype.UUID{}, nil
	case "guest":
		return false, member, pgtype.UUID{}, nil
	}
	manager, err := h.projectAccessManager(r.Context(), project)
	if err != nil {
		return false, member, pgtype.UUID{}, err
	}
	if manager.Valid && manager == member.UserID {
		return true, member, manager, nil
	}
	if project.LeadType.String == "member" && project.LeadID.Valid && project.LeadID == member.UserID {
		return true, member, manager, nil
	}
	return false, member, manager, nil
}

// ---------------------------------------------------------------------------
// Handlers — decisions
// ---------------------------------------------------------------------------

// ListProjectDecisions — GET /api/projects/{id}/decisions?status=
func (h *Handler) ListProjectDecisions(w http.ResponseWriter, r *http.Request) {
	project, ok := h.loadVisibleProject(w, r)
	if !ok {
		return
	}
	status := strings.TrimSpace(r.URL.Query().Get("status"))
	rows, err := h.Queries.ListProjectDecisions(r.Context(), db.ListProjectDecisionsParams{
		ProjectID:   project.ID,
		WorkspaceID: project.WorkspaceID,
		Status:      status,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list decisions")
		return
	}
	canDecide, _, _, err := h.canManageProjectDecisions(w, r, project)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to resolve permissions")
		return
	}
	resp := make([]ProjectDecisionResponse, len(rows))
	for i, row := range rows {
		resp[i] = newProjectDecisionResponse(row, canDecide)
	}
	counts, err := h.Queries.CountProjectDecisions(r.Context(), db.CountProjectDecisionsParams{
		ProjectID:   project.ID,
		WorkspaceID: project.WorkspaceID,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to count decisions")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"decisions": resp,
		"total":     len(resp),
		"counts": map[string]any{
			"proposed":   counts.Proposed,
			"accepted":   counts.Accepted,
			"rejected":   counts.Rejected,
			"superseded": counts.Superseded,
			"total":      counts.Total,
		},
		"can_decide": canDecide,
	})
}

// CreateProjectDecision — POST /api/projects/{id}/decisions
func (h *Handler) CreateProjectDecision(w http.ResponseWriter, r *http.Request) {
	project, ok := h.loadVisibleProject(w, r)
	if !ok {
		return
	}
	payload, ok := decodeDecisionPayload(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	actorType, actorIDStr := h.resolveActor(r, requestUserID(r), uuidToString(project.WorkspaceID))
	actorID, err := util.ParseUUID(actorIDStr)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to resolve caller")
		return
	}
	// Agents may draft but never self-accept: the human-confirmation rule.
	status := sqlcStatusFor(actorType, payload.Accepted)

	number, err := h.Queries.NextProjectDecisionNumber(ctx, project.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to allocate decision number")
		return
	}
	row, err := h.Queries.CreateProjectDecision(ctx, db.CreateProjectDecisionParams{
		WorkspaceID:    project.WorkspaceID,
		ProjectID:      project.ID,
		Number:         number,
		Title:          payload.Title,
		Context:        payload.Context,
		Options:        payload.Options,
		Decision:       payload.Decision,
		Consequences:   textFromPtr(payload.Consequences),
		Status:         status,
		EvidenceRefs:   payload.EvidenceRefs,
		ConsensusScope: textFromPtr(payload.ConsensusScope),
		DraftedByType:  actorType,
		DraftedByID:    actorID,
		DecidedByType:  decidedTypeFor(status, actorType),
		DecidedByID:    decidedIDFor(status, actorID),
		DecidedAt:      decidedAtFor(status),
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to create decision")
		return
	}
	h.recordDecisionActivity(ctx, project, &row, actorType, actorID, decisionActivityAction(row.Status))
	writeJSON(w, http.StatusCreated, newProjectDecisionResponse(row, false))
}

// GetProjectDecision — GET /api/projects/{id}/decisions/{decisionId}
func (h *Handler) GetProjectDecision(w http.ResponseWriter, r *http.Request) {
	project, ok := h.loadVisibleProject(w, r)
	if !ok {
		return
	}
	decision, ok := h.loadProjectDecision(w, r, project)
	if !ok {
		return
	}
	canDecide, _, _, err := h.canManageProjectDecisions(w, r, project)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to resolve permissions")
		return
	}
	writeJSON(w, http.StatusOK, newProjectDecisionResponse(decision, canDecide))
}

// GetProjectDecisionThread — GET /api/projects/{id}/decisions/{decisionId}/thread
//
// The supersede chain the entry decision belongs to, walked both ways
// (successor via superseded_by, predecessors via the reverse lookup) and
// returned in evolution order (number ASC). Every node of a chain sees the
// same thread: the chain is the subject, the node is just the entry point.
func (h *Handler) GetProjectDecisionThread(w http.ResponseWriter, r *http.Request) {
	project, ok := h.loadVisibleProject(w, r)
	if !ok {
		return
	}
	entry, ok := h.loadProjectDecision(w, r, project)
	if !ok {
		return
	}
	rows, err := h.Queries.ListProjectDecisions(r.Context(), db.ListProjectDecisionsParams{
		ProjectID:   project.ID,
		WorkspaceID: project.WorkspaceID,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list decisions")
		return
	}
	byID := make(map[pgtype.UUID]db.ProjectDecision, len(rows))
	for _, row := range rows {
		byID[row.ID] = row
	}

	// Walk forward: entry → successor → successor's successor…
	forward := []*db.ProjectDecision{}
	cursor := &entry
	for {
		if !cursor.SupersededBy.Valid {
			break
		}
		next, ok := byID[cursor.SupersededBy]
		if !ok {
			break
		}
		forward = append(forward, &next)
		cursor = &next
		if len(forward) > 64 {
			break
		}
	}
	// Walk backward: entry ← the decision it superseded ← …
	backward := []*db.ProjectDecision{}
	cursor = &entry
	for {
		var prev *db.ProjectDecision
		for i := range rows {
			if rows[i].SupersededBy.Valid && rows[i].SupersededBy == cursor.ID {
				prev = &rows[i]
				break
			}
		}
		if prev == nil {
			break
		}
		backward = append(backward, prev)
		cursor = prev
		if len(backward) > 64 {
			break
		}
	}

	// Assemble evolution order (oldest first), marking the entry point.
	thread := make([]ProjectDecisionResponse, 0, len(backward)+1+len(forward))
	for i := len(backward) - 1; i >= 0; i-- {
		thread = append(thread, newProjectDecisionResponse(*backward[i], false))
	}
	thread = append(thread, newProjectDecisionResponse(entry, false))
	for _, node := range forward {
		thread = append(thread, newProjectDecisionResponse(*node, false))
	}
	writeJSON(w, http.StatusOK, map[string]any{"thread": thread})
}

// UpdateProjectDecision — PATCH /api/projects/{id}/decisions/{decisionId}
// Content-only edits; the state machine has its own endpoints.
func (h *Handler) UpdateProjectDecision(w http.ResponseWriter, r *http.Request) {
	project, ok := h.loadVisibleProject(w, r)
	if !ok {
		return
	}
	decision, ok := h.loadProjectDecision(w, r, project)
	if !ok {
		return
	}
	canDecide, _, _, err := h.canManageProjectDecisions(w, r, project)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to resolve permissions")
		return
	}
	if !canDecide {
		writeError(w, http.StatusForbidden, "only the project lead, access manager or workspace admins can edit decisions")
		return
	}
	var payload struct {
		Title          *string         `json:"title"`
		Context        *string         `json:"context"`
		Options        json.RawMessage `json:"options"`
		Decision       *string         `json:"decision"`
		Consequences   *string         `json:"consequences"`
		EvidenceRefs   json.RawMessage `json:"evidence_refs"`
		ConsensusScope *string         `json:"consensus_scope"`
	}
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if payload.Title != nil {
		t := strings.TrimSpace(*payload.Title)
		if t == "" || len(t) > 300 {
			writeError(w, http.StatusBadRequest, "title must be 1-300 characters")
			return
		}
		payload.Title = &t
	}
	if payload.Options != nil && !isValidJSONArray(payload.Options) {
		writeError(w, http.StatusBadRequest, "options must be a JSON array")
		return
	}
	if payload.EvidenceRefs != nil && !isValidJSONArray(payload.EvidenceRefs) {
		writeError(w, http.StatusBadRequest, "evidence_refs must be a JSON array")
		return
	}
	actorType, actorIDStr := h.resolveActor(r, requestUserID(r), uuidToString(project.WorkspaceID))
	actorID, err := util.ParseUUID(actorIDStr)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to resolve caller")
		return
	}
	row, err := h.Queries.UpdateProjectDecisionDraft(r.Context(), db.UpdateProjectDecisionDraftParams{
		ID:             decision.ID,
		ProjectID:      project.ID,
		WorkspaceID:    project.WorkspaceID,
		Title:          textFromPtr(payload.Title),
		Context:        textFromPtr(payload.Context),
		Options:        payload.Options,
		Decision:       textFromPtr(payload.Decision),
		Consequences:   textFromPtr(payload.Consequences),
		EvidenceRefs:   payload.EvidenceRefs,
		ConsensusScope: textFromPtr(payload.ConsensusScope),
		UpdatedByType:  pgtype.Text{String: actorType, Valid: true},
		UpdatedByID:    actorID,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to update decision")
		return
	}
	writeJSON(w, http.StatusOK, newProjectDecisionResponse(row, true))
}

// AcceptProjectDecision — POST /api/projects/{id}/decisions/{decisionId}/accept
func (h *Handler) AcceptProjectDecision(w http.ResponseWriter, r *http.Request) {
	h.decideDecision(w, r, "accept")
}

// RejectProjectDecision — POST /api/projects/{id}/decisions/{decisionId}/reject
func (h *Handler) RejectProjectDecision(w http.ResponseWriter, r *http.Request) {
	h.decideDecision(w, r, "reject")
}

func (h *Handler) decideDecision(w http.ResponseWriter, r *http.Request, action string) {
	project, ok := h.loadVisibleProject(w, r)
	if !ok {
		return
	}
	decision, ok := h.loadProjectDecision(w, r, project)
	if !ok {
		return
	}
	canDecide, member, _, err := h.canManageProjectDecisions(w, r, project)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to resolve permissions")
		return
	}
	if !canDecide {
		writeError(w, http.StatusForbidden, "only the project lead, access manager or workspace admins can decide decisions")
		return
	}
	var payload struct {
		Reason *string `json:"reason"`
	}
	if action == "reject" {
		// An optional body: a reject without a stated reason is allowed.
		_ = json.NewDecoder(r.Body).Decode(&payload)
	}
	decidedType := "member"
	decidedID := member.UserID
	if action == "accept" {
		row, err := h.Queries.AcceptProjectDecision(r.Context(), db.AcceptProjectDecisionParams{
			ID:            decision.ID,
			ProjectID:     project.ID,
			WorkspaceID:   project.WorkspaceID,
			DecidedByType: pgtype.Text{String: decidedType, Valid: true},
			DecidedByID:   decidedID,
		})
		if err != nil {
			writeDecisionActionError(w, err)
			return
		}
		h.recordDecisionActivity(r.Context(), project, &row, decidedType, decidedID, "decision_accepted")
		writeJSON(w, http.StatusOK, newProjectDecisionResponse(row, true))
		return
	}
	reason := textFromPtr(payload.Reason)
	row, err := h.Queries.RejectProjectDecision(r.Context(), db.RejectProjectDecisionParams{
		ID:            decision.ID,
		ProjectID:     project.ID,
		WorkspaceID:   project.WorkspaceID,
		RejectReason:  reason,
		DecidedByType: pgtype.Text{String: decidedType, Valid: true},
		DecidedByID:   decidedID,
	})
	if err != nil {
		writeDecisionActionError(w, err)
		return
	}
	h.recordDecisionActivity(r.Context(), project, &row, decidedType, decidedID, "decision_rejected")
	writeJSON(w, http.StatusOK, newProjectDecisionResponse(row, true))
}

// SupersedeProjectDecision — POST /api/projects/{id}/decisions/{decisionId}/supersede
// Body: { "successor_id": "..." }. The successor must already be accepted;
// the old decision flips to superseded pointing at it, in one statement.
func (h *Handler) SupersedeProjectDecision(w http.ResponseWriter, r *http.Request) {
	project, ok := h.loadVisibleProject(w, r)
	if !ok {
		return
	}
	decision, ok := h.loadProjectDecision(w, r, project)
	if !ok {
		return
	}
	canDecide, member, _, err := h.canManageProjectDecisions(w, r, project)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to resolve permissions")
		return
	}
	if !canDecide {
		writeError(w, http.StatusForbidden, "only the project lead, access manager or workspace admins can supersede decisions")
		return
	}
	// Voiding a decision is itself a decision: the change reason is the core
	// value of the thread (why did this stop holding), so it is required.
	var payload struct {
		SuccessorID  string `json:"successor_id"`
		ChangeReason string `json:"change_reason"`
	}
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil || payload.SuccessorID == "" {
		writeError(w, http.StatusBadRequest, "successor_id is required")
		return
	}
	payload.ChangeReason = strings.TrimSpace(payload.ChangeReason)
	if payload.ChangeReason == "" || len(payload.ChangeReason) > 500 {
		writeError(w, http.StatusBadRequest, "change_reason is required (1-500 characters)")
		return
	}
	successorUUID, ok := parseUUIDOrBadRequest(w, payload.SuccessorID, "successor_id")
	if !ok {
		return
	}
	if successorUUID == decision.ID {
		writeError(w, http.StatusBadRequest, "a decision cannot supersede itself")
		return
	}
	row, err := h.Queries.SupersedeProjectDecision(r.Context(), db.SupersedeProjectDecisionParams{
		ID:              decision.ID,
		ProjectID:       project.ID,
		WorkspaceID:     project.WorkspaceID,
		SuccessorID:     successorUUID,
		SupersedeReason: pgtype.Text{String: payload.ChangeReason, Valid: true},
	})
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusConflict, "both decisions must exist and the successor must be accepted")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to supersede decision")
		return
	}
	h.recordDecisionActivity(r.Context(), project, &row, "member", member.UserID, "decision_superseded")
	writeJSON(w, http.StatusOK, newProjectDecisionResponse(row, true))
}

// DeleteProjectDecision — DELETE /api/projects/{id}/decisions/{decisionId}
// Proposals only; accepted history leaves via supersede.
func (h *Handler) DeleteProjectDecision(w http.ResponseWriter, r *http.Request) {
	project, ok := h.loadVisibleProject(w, r)
	if !ok {
		return
	}
	decision, ok := h.loadProjectDecision(w, r, project)
	if !ok {
		return
	}
	canDecide, _, _, err := h.canManageProjectDecisions(w, r, project)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to resolve permissions")
		return
	}
	if !canDecide {
		writeError(w, http.StatusForbidden, "only the project lead, access manager or workspace admins can delete decisions")
		return
	}
	if _, err := h.Queries.DeleteProjectDecisionDraft(r.Context(), db.DeleteProjectDecisionDraftParams{
		ID:          decision.ID,
		ProjectID:   project.ID,
		WorkspaceID: project.WorkspaceID,
	}); err != nil {
		writeError(w, http.StatusConflict, "only a proposed decision can be deleted")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

// ---------------------------------------------------------------------------
// Handlers — project overview card (MemoryAgent territory, P2)
// ---------------------------------------------------------------------------

// MemoryAgentActorType marks writes performed by the memory agent.
const memoryAgentActorType = "agent"

// ---------------------------------------------------------------------------
// Handlers — project memory doc (pure Markdown, M1/M2)
// ---------------------------------------------------------------------------

// GetProjectMemory — GET /api/projects/{id}/memory
// Returns the project memory doc (content + audit metadata). 404 when the
// project has none yet: the client shows the skeleton empty state.
func (h *Handler) GetProjectMemory(w http.ResponseWriter, r *http.Request) {
	project, ok := h.loadVisibleProject(w, r)
	if !ok {
		return
	}
	doc, err := h.Queries.GetProjectOverviewDoc(r.Context(), project.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "project memory not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load project memory")
		return
	}
	writeJSON(w, http.StatusOK, doc)
}

// CreateProjectMemory — POST /api/projects/{id}/memory
// Creates the project memory doc with the recommended skeleton
// (project-memory-markdown.md §3.2); author = caller. One doc per project:
// an existing memory doc is a 409, never a silent duplicate.
func (h *Handler) CreateProjectMemory(w http.ResponseWriter, r *http.Request) {
	project, ok := h.loadVisibleProject(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	if _, err := h.Queries.GetProjectOverviewDoc(ctx, project.ID); err == nil {
		writeError(w, http.StatusConflict, "project memory already exists")
		return
	} else if !errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusInternalServerError, "failed to load project memory")
		return
	}
	actorType, actorIDStr := h.resolveActor(r, requestUserID(r), uuidToString(project.WorkspaceID))
	actorID, err := util.ParseUUID(actorIDStr)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to resolve caller")
		return
	}
	doc, err := h.Queries.CreateProjectOverviewDoc(ctx, db.CreateProjectOverviewDocParams{
		WorkspaceID:   project.WorkspaceID,
		ProjectID:     project.ID,
		Title:         "Project Memory",
		Content:       projectMemorySkeleton,
		CreatedByType: actorType,
		CreatedByID:   actorID,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to create project memory")
		return
	}
	// Snapshot the skeleton as version 1: the starting state is restorable,
	// not just the edits that follow.
	if _, err := h.Queries.CreateProjectOverviewDocVersion(ctx, db.CreateProjectOverviewDocVersionParams{
		DocID:       doc.ID,
		WorkspaceID: project.WorkspaceID,
		Title:       doc.Title,
		Content:     doc.Content,
		AuthorType:  actorType,
		AuthorID:    actorID,
	}); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to snapshot project memory")
		return
	}
	writeJSON(w, http.StatusCreated, doc)
}

// DistillProjectMemory — POST /api/projects/{id}/memory/distill
// The GUI entry asks ProjMemoryAgent for one incremental pass. Human-curated
// memory remains protected: the distiller appends a delta instead of replacing
// the document.
func (h *Handler) DistillProjectMemory(w http.ResponseWriter, r *http.Request) {
	project, ok := h.loadVisibleProject(w, r)
	if !ok {
		return
	}
	if h.LLM == nil || !h.LLM.Enabled() {
		writeError(w, http.StatusServiceUnavailable, "LLM is not configured")
		return
	}

	distiller := &projectmemory.Distiller{
		Store: h.Queries,
		Chat: func(ctx context.Context, system, user string) (string, error) {
			return h.LLM.GenerateText(ctx, "", system, user)
		},
	}
	result, err := distiller.DistillForced(r.Context(), project.WorkspaceID, project.ID)
	if errors.Is(err, projectmemory.ErrAlreadyRunning) {
		writeError(w, http.StatusConflict, "a distillation pass is already running")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to distill project memory")
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"content":         result.Content,
		"events_consumed": result.EventsConsumed,
		"cursor":          result.Cursor.UTC().Format(time.RFC3339Nano),
		"updated":         !result.NoNewEvents,
		"protected":       result.Protected,
	})
}

// projectMemorySkeleton is the recommended starting content
// (project-memory-markdown.md §3.2). Free-form by design: users may rewrite,
// delete, or restructure any part of it.
const projectMemorySkeleton = `# 项目记忆

## 项目背景
（这个项目是什么、为谁做、成功标准）

## 现状
（当前进展到哪、正在做什么、卡在哪）

## 约定与偏好
（团队/干系人的工作方式、术语、沟通习惯）

## 关键结论与原因
（重要判断及其依据；与「关键决策」条目互相引用，如：见 DEC-004）
`

// ---------------------------------------------------------------------------
// Handler — project timeline
// ---------------------------------------------------------------------------

// ListProjectTimeline — GET /api/projects/{id}/memory/timeline?cursor=&limit=
// Cursor is the previous page's last created_at (RFC 3339); the id tiebreaker
// is derived server-side from the cursor row so the client carries one opaque
// value.
func (h *Handler) ListProjectTimeline(w http.ResponseWriter, r *http.Request) {
	project, ok := h.loadVisibleProject(w, r)
	if !ok {
		return
	}
	limit := projectTimelineDefaultLimit
	if raw := strings.TrimSpace(r.URL.Query().Get("limit")); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 {
			writeError(w, http.StatusBadRequest, "limit must be a positive integer")
			return
		}
		limit = min(n, projectTimelineMaxLimit)
	}
	params := db.ListProjectTimelineParams{
		ProjectID: project.ID,
		Limit:     int32(limit + 1), // one extra to detect has_more
	}
	if raw := strings.TrimSpace(r.URL.Query().Get("cursor")); raw != "" {
		cursorTime, err := time.Parse(time.RFC3339, raw)
		if err != nil {
			writeError(w, http.StatusBadRequest, "cursor must be RFC 3339 timestamp")
			return
		}
		cursorRow, err := h.projectTimelineCursorRow(r.Context(), project.ID, cursorTime)
		if err != nil {
			writeError(w, http.StatusBadRequest, "cursor does not match a timeline entry")
			return
		}
		params.CursorCreatedAt = pgtype.Timestamptz{Time: cursorTime, Valid: true}
		params.CursorID = cursorRow
	}
	rows, err := h.Queries.ListProjectTimeline(r.Context(), params)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list timeline")
		return
	}
	hasMore := len(rows) > limit
	if hasMore {
		rows = rows[:limit]
	}
	nextCursor := ""
	if hasMore && len(rows) > 0 {
		nextCursor = rows[len(rows)-1].CreatedAt.Time.UTC().Format(time.RFC3339Nano)
	}
	items := make([]map[string]any, len(rows))
	for i, row := range rows {
		items[i] = map[string]any{
			"id":         uuidToString(row.ID),
			"issue_id":   uuidToPtr(row.IssueID),
			"actor_type": row.ActorType,
			"actor_id":   uuidToPtr(row.ActorID),
			"action":     row.Action,
			"details":    json.RawMessage(row.Details),
			"created_at": timestampToString(row.CreatedAt),
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"events":      items,
		"has_more":    hasMore,
		"next_cursor": nextCursor,
	})
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

func (h *Handler) loadProjectDecision(w http.ResponseWriter, r *http.Request, project db.Project) (db.ProjectDecision, bool) {
	idUUID, ok := parseUUIDOrBadRequest(w, chi.URLParam(r, "decisionId"), "decision id")
	if !ok {
		return db.ProjectDecision{}, false
	}
	decision, err := h.Queries.GetProjectDecision(r.Context(), db.GetProjectDecisionParams{
		ID:          idUUID,
		ProjectID:   project.ID,
		WorkspaceID: project.WorkspaceID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "decision not found")
		return db.ProjectDecision{}, false
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load decision")
		return db.ProjectDecision{}, false
	}
	return decision, true
}

func (h *Handler) recordDecisionActivity(ctx context.Context, project db.Project, decision *db.ProjectDecision, actorType string, actorID pgtype.UUID, action string) {
	payload := map[string]any{
		"decision_id": uuidToString(decision.ID),
		"number":      decision.Number,
		"title":       decision.Title,
		"status":      decision.Status,
	}
	if action == "decision_superseded" {
		payload["change_reason"] = decision.SupersedeReason.String
		payload["superseded_at"] = timestampToString(decision.SupersededAt)
	}
	details, err := json.Marshal(payload)
	if err != nil {
		return
	}
	// Project-level event: no issue, explicit project_id.
	_, _ = h.Queries.CreateActivity(ctx, db.CreateActivityParams{
		WorkspaceID: project.WorkspaceID,
		IssueID:     pgtype.UUID{},
		ProjectID:   project.ID,
		ActorType:   pgtype.Text{String: actorType, Valid: true},
		ActorID:     actorID,
		Action:      action,
		Details:     details,
	})
}

func (h *Handler) projectTimelineCursorRow(ctx context.Context, projectID pgtype.UUID, at time.Time) (pgtype.UUID, error) {
	rows, err := h.Queries.ListProjectTimeline(ctx, db.ListProjectTimelineParams{
		ProjectID:       projectID,
		Limit:           projectTimelineMaxLimit,
		CursorCreatedAt: pgtype.Timestamptz{Time: at, Valid: true},
	})
	if err != nil {
		return pgtype.UUID{}, err
	}
	for _, row := range rows {
		if row.CreatedAt.Time.Equal(at) {
			return row.ID, nil
		}
	}
	return pgtype.UUID{}, pgx.ErrNoRows
}

func sqlcStatusFor(actorType string, accepted bool) pgtype.Text {
	if actorType == "agent" {
		return pgtype.Text{}
	}
	if accepted {
		return pgtype.Text{String: "accepted", Valid: true}
	}
	return pgtype.Text{}
}

func decidedTypeFor(status pgtype.Text, actorType string) pgtype.Text {
	if status.String == "accepted" {
		return pgtype.Text{String: actorType, Valid: true}
	}
	return pgtype.Text{}
}

func decidedIDFor(status pgtype.Text, actorID pgtype.UUID) pgtype.UUID {
	if status.String == "accepted" {
		return actorID
	}
	return pgtype.UUID{}
}

func decidedAtFor(status pgtype.Text) pgtype.Timestamptz {
	if status.String == "accepted" {
		return pgtype.Timestamptz{Time: time.Now(), Valid: true}
	}
	return pgtype.Timestamptz{}
}

func decisionActivityAction(status string) string {
	switch status {
	case "accepted":
		return "decision_accepted"
	case "rejected":
		return "decision_rejected"
	default:
		return "decision_proposed"
	}
}

func textFromPtr(s *string) pgtype.Text {
	if s == nil {
		return pgtype.Text{}
	}
	return pgtype.Text{String: *s, Valid: true}
}

func writeDecisionActionError(w http.ResponseWriter, err error) {
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusConflict, "decision is not in a state that allows this action")
		return
	}
	writeError(w, http.StatusInternalServerError, "failed to update decision")
}
