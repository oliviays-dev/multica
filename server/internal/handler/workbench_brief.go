package handler

import (
	"errors"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	db "github.com/multica-ai/multica/server/pkg/db/generated"
	"github.com/multica-ai/multica/server/pkg/protocol"
)

func (h *Handler) RefreshWorkbenchBrief(w http.ResponseWriter, r *http.Request) {
	row, _, ok := h.loadOwnWorkbench(w, r)
	if !ok {
		return
	}
	if h.SupplyBrief == nil {
		writeError(w, http.StatusServiceUnavailable, "supply Brief service is unavailable")
		return
	}
	brief, err := h.SupplyBrief.Ensure(r.Context(), row, true, true)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to refresh workbench Brief")
		return
	}
	wsID := uuidToString(row.WorkspaceID)
	userID := uuidToString(row.UserID)
	h.publish(protocol.EventWorkbenchBriefUpdated, wsID, "member", userID, map[string]any{
		"workspace_id": wsID,
		"recipient_id": userID,
		"workbench_id": uuidToString(row.ID),
		"brief_run_id": brief.Run.ID,
	})
	writeJSON(w, http.StatusOK, brief)
}

func (h *Handler) MarkBriefItemRead(w http.ResponseWriter, r *http.Request) {
	h.setBriefItemRead(w, r, true)
}

func (h *Handler) MarkBriefItemUnread(w http.ResponseWriter, r *http.Request) {
	h.setBriefItemRead(w, r, false)
}

func (h *Handler) setBriefItemRead(w http.ResponseWriter, r *http.Request, read bool) {
	userID, ok := requireUserID(w, r)
	if !ok {
		return
	}
	wsID, ok := parseUUIDOrBadRequest(w, h.resolveWorkspaceID(r), "workspace id")
	if !ok {
		return
	}
	itemID, ok := parseUUIDOrBadRequest(w, chi.URLParam(r, "id"), "brief item id")
	if !ok {
		return
	}
	item, err := h.Queries.GetBriefItemForOwner(r.Context(), db.GetBriefItemForOwnerParams{
		ID: itemID, WorkspaceID: wsID, UserID: parseUUID(userID),
	})
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Brief item not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load Brief item")
		return
	}
	if item.IssueID.Valid {
		writeError(w, http.StatusBadRequest, "task Brief items use issue read state")
		return
	}
	if item.ProjectID.Valid {
		hidden, ok := h.requestHiddenProjects(w, r, uuidToString(wsID))
		if !ok {
			return
		}
		if !hidden.CanSeeProject(item.ProjectID) {
			writeError(w, http.StatusNotFound, "Brief item not found")
			return
		}
	}
	if h.SupplyBrief == nil {
		writeError(w, http.StatusServiceUnavailable, "supply Brief service is unavailable")
		return
	}
	if err := h.SupplyBrief.MarkRead(r.Context(), item, parseUUID(userID), read); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to update Brief item read state")
		return
	}
	h.publish(protocol.EventBriefItemRead, uuidToString(wsID), "member", userID, map[string]any{
		"workspace_id": uuidToString(wsID),
		"recipient_id": userID,
		"item_id":      uuidToString(item.ID),
		"workbench_id": uuidToString(item.WorkbenchID),
		"read":         read,
	})
	writeJSON(w, http.StatusOK, map[string]bool{"unread": !read})
}
