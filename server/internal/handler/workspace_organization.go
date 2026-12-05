package handler

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/multica-ai/multica/server/internal/util"
	db "github.com/multica-ai/multica/server/pkg/db/generated"
)

type OrganizationResponse struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Slug      string `json:"slug"`
	CreatedAt string `json:"created_at"`
}

type OrganizationMembershipResponse struct {
	Organization OrganizationResponse `json:"organization"`
	Role         string               `json:"role"`
}

type WorkspaceOrganizationResponse struct {
	Organization *OrganizationResponse `json:"organization"`
	CanManage    bool                  `json:"can_manage"`
}

type ListOrganizationsResponse struct {
	Organizations []OrganizationMembershipResponse `json:"organizations"`
}

type LinkWorkspaceOrganizationRequest struct {
	Name           string `json:"name"`
	OrganizationID string `json:"organization_id"`
}

func organizationResponse(o db.Organization) OrganizationResponse {
	return OrganizationResponse{
		ID:        uuidToString(o.ID),
		Name:      o.Name,
		Slug:      o.Slug,
		CreatedAt: timestampToString(o.CreatedAt),
	}
}

func organizationRoleCanManage(role string) bool {
	return role == "org_owner" || role == "org_admin"
}

// ListOrganizations returns organizations whose managed-library actions the
// caller can use to link a workspace. Member-only memberships are omitted.
func (h *Handler) ListOrganizations(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireUserID(w, r)
	if !ok {
		return
	}
	userUUID, err := util.ParseUUID(userID)
	if err != nil {
		writeError(w, http.StatusForbidden, "unrecognized caller")
		return
	}

	orgs, err := h.Queries.ListOrganizationsForUser(r.Context(), userUUID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list organizations")
		return
	}

	managed := make([]OrganizationMembershipResponse, 0, len(orgs))
	for _, org := range orgs {
		member, err := h.Queries.GetOrganizationMember(r.Context(), db.GetOrganizationMemberParams{
			OrganizationID: org.ID,
			UserID:         userUUID,
		})
		if err == nil && organizationRoleCanManage(member.Role) {
			managed = append(managed, OrganizationMembershipResponse{
				Organization: organizationResponse(org),
				Role:         member.Role,
			})
		}
	}
	writeJSON(w, http.StatusOK, ListOrganizationsResponse{Organizations: managed})
}

func (h *Handler) GetWorkspaceOrganization(w http.ResponseWriter, r *http.Request) {
	wsUUID, err := util.ParseUUID(chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid workspace")
		return
	}
	if _, ok := h.requireWorkspaceMember(w, r, uuidToString(wsUUID), "workspace not found"); !ok {
		return
	}

	resp := WorkspaceOrganizationResponse{}
	org, err := h.Queries.GetOrganizationForWorkspace(r.Context(), wsUUID)
	if err == nil {
		orgResp := organizationResponse(org)
		resp.Organization = &orgResp
		if userID, ok := requireUserID(w, r); ok {
			if userUUID, err := util.ParseUUID(userID); err == nil {
				if member, err := h.Queries.GetOrganizationMember(r.Context(), db.GetOrganizationMemberParams{
					OrganizationID: org.ID,
					UserID:         userUUID,
				}); err == nil {
					resp.CanManage = organizationRoleCanManage(member.Role)
				}
			}
		}
	} else if err != pgx.ErrNoRows {
		writeError(w, http.StatusInternalServerError, "failed to load workspace organization")
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func organizationSlug(name string) string {
	var builder strings.Builder
	for _, char := range strings.ToLower(name) {
		if (char >= 'a' && char <= 'z') || (char >= '0' && char <= '9') {
			builder.WriteRune(char)
		} else if builder.Len() > 0 && !strings.HasSuffix(builder.String(), "-") {
			builder.WriteRune('-')
		}
		if builder.Len() >= 40 {
			break
		}
	}
	base := strings.Trim(builder.String(), "-")
	if base == "" {
		base = "org"
	}
	return base + "-" + randomID()[:8]
}

// LinkWorkspaceOrganization either creates a new organization or links one the
// caller already administers. Workspace admins decide which workspaces belong
// to an organization; creating one makes that caller its first owner.
func (h *Handler) LinkWorkspaceOrganization(w http.ResponseWriter, r *http.Request) {
	wsUUID, err := util.ParseUUID(chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid workspace")
		return
	}
	member, ok := h.requireWorkspaceRole(w, r, uuidToString(wsUUID), "workspace not found", "owner", "admin")
	if !ok {
		return
	}
	userUUID, err := util.ParseUUID(uuidToString(member.UserID))
	if err != nil {
		writeError(w, http.StatusForbidden, "unrecognized caller")
		return
	}

	var req LinkWorkspaceOrganizationRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	name := strings.TrimSpace(req.Name)
	if (name == "") == (req.OrganizationID == "") {
		writeError(w, http.StatusBadRequest, "provide either name or organization_id")
		return
	}
	if len(name) > 80 {
		writeError(w, http.StatusBadRequest, "organization name must be at most 80 characters")
		return
	}
	orgUUID := pgtype.UUID{}
	if req.OrganizationID != "" {
		orgUUID, err = util.ParseUUID(req.OrganizationID)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid organization_id")
			return
		}
	}

	if h.TxStarter == nil {
		writeError(w, http.StatusInternalServerError, "organization linking is unavailable")
		return
	}
	tx, err := h.TxStarter.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to link organization")
		return
	}
	defer func() {
		if err := tx.Rollback(r.Context()); err != nil && err != pgx.ErrTxClosed {
			slog.Warn("rollback workspace organization link", "error", err)
		}
	}()
	txQueries := h.Queries.WithTx(tx)

	// Serialize concurrent links for this workspace so its single-organization
	// invariant cannot be bypassed by two admins submitting at once.
	var lockedID pgtype.UUID
	if err := tx.QueryRow(r.Context(),
		`SELECT id FROM workspace WHERE id = $1 FOR UPDATE`, wsUUID,
	).Scan(&lockedID); err != nil {
		if err == pgx.ErrNoRows {
			writeError(w, http.StatusNotFound, "workspace not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to link organization")
		return
	}
	if _, err := txQueries.GetOrganizationForWorkspace(r.Context(), wsUUID); err == nil {
		writeError(w, http.StatusConflict, "workspace is already linked to an organization")
		return
	} else if err != pgx.ErrNoRows {
		writeError(w, http.StatusInternalServerError, "failed to link organization")
		return
	}

	var org db.Organization
	if name != "" {
		org, err = txQueries.CreateOrganization(r.Context(), db.CreateOrganizationParams{
			Name:     name,
			Slug:     organizationSlug(name),
			Settings: []byte("{}"),
		})
		if err != nil {
			writeError(w, http.StatusInternalServerError, "failed to create organization")
			return
		}
		if _, err := txQueries.CreateOrganizationMember(r.Context(), db.CreateOrganizationMemberParams{
			OrganizationID: org.ID,
			UserID:         userUUID,
			Role:           "org_owner",
		}); err != nil {
			writeError(w, http.StatusInternalServerError, "failed to create organization")
			return
		}
	} else {
		org, err = txQueries.GetOrganization(r.Context(), orgUUID)
		if err != nil {
			writeError(w, http.StatusNotFound, "organization not found")
			return
		}
		orgMember, err := txQueries.GetOrganizationMember(r.Context(), db.GetOrganizationMemberParams{
			OrganizationID: org.ID,
			UserID:         userUUID,
		})
		if err != nil || !organizationRoleCanManage(orgMember.Role) {
			writeError(w, http.StatusForbidden, "org admin role required")
			return
		}
	}

	if _, err := txQueries.LinkWorkspaceToOrganization(r.Context(), db.LinkWorkspaceToOrganizationParams{
		OrganizationID: org.ID,
		WorkspaceID:    wsUUID,
		Classification: "",
	}); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to link organization")
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to link organization")
		return
	}
	orgResp := organizationResponse(org)
	writeJSON(w, http.StatusOK, WorkspaceOrganizationResponse{
		Organization: &orgResp,
		CanManage:    true,
	})
}
