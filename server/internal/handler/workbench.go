package handler

import (
	"archive/zip"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/multica-ai/multica/server/internal/issuestatus"
	"github.com/multica-ai/multica/server/internal/logger"
	"github.com/multica-ai/multica/server/internal/util"
	db "github.com/multica-ai/multica/server/pkg/db/generated"
)

const (
	workbenchMaxBundleBytes = 10 << 20
	workbenchMaxBundleFiles = 200
	workbenchMaxAssetBytes  = 2 << 20
)

var workbenchComponents = map[string]bool{
	"MetricGrid": true, "IssueTable": true, "IssueBoard": true,
	"ProjectList": true, "ProjectProgress": true, "AgentActivity": true,
	"Chart": true, "Markdown": true, "Image": true, "Tabs": true,
	"Container": true,
}

var workbenchDataSources = map[string]bool{
	"issues": true, "projects": true, "agentRuns": true, "metrics": true,
}

var workbenchAssetExtensions = map[string]bool{
	".json": true, ".md": true, ".css": true, ".svg": true,
	".png": true, ".jpg": true, ".jpeg": true, ".webp": true, ".gif": true,
}

type WorkbenchResponse struct {
	ID              string          `json:"id"`
	WorkspaceID     string          `json:"workspace_id"`
	UserID          string          `json:"user_id"`
	Title           string          `json:"title"`
	Description     *string         `json:"description"`
	Icon            *string         `json:"icon"`
	Source          string          `json:"source"`
	TemplateID      *string         `json:"template_id"`
	TemplateVersion *string         `json:"template_version"`
	Definition      json.RawMessage `json:"definition"`
	ActiveScope     json.RawMessage `json:"active_scope"`
	CreatedAt       string          `json:"created_at"`
	UpdatedAt       string          `json:"updated_at"`
}

type CreateWorkbenchRequest struct {
	Title       string          `json:"title"`
	Description *string         `json:"description"`
	Icon        *string         `json:"icon"`
	Definition  json.RawMessage `json:"definition,omitempty"`
	ActiveScope json.RawMessage `json:"active_scope,omitempty"`
}

type UpdateWorkbenchRequest struct {
	Title       *string         `json:"title"`
	Description *string         `json:"description"`
	Icon        *string         `json:"icon"`
	Definition  json.RawMessage `json:"definition,omitempty"`
	ActiveScope json.RawMessage `json:"active_scope,omitempty"`
}

func workbenchToResponse(w db.Workbench) WorkbenchResponse {
	templateID := uuidToPtr(w.TemplateID)
	templateVersion := textToPtr(w.TemplateVersion)
	return WorkbenchResponse{
		ID:              uuidToString(w.ID),
		WorkspaceID:     uuidToString(w.WorkspaceID),
		UserID:          uuidToString(w.UserID),
		Title:           w.Title,
		Description:     textToPtr(w.Description),
		Icon:            textToPtr(w.Icon),
		Source:          w.Source,
		TemplateID:      templateID,
		TemplateVersion: templateVersion,
		Definition:      json.RawMessage(w.Definition),
		ActiveScope:     json.RawMessage(w.ActiveScope),
		CreatedAt:       timestampToString(w.CreatedAt),
		UpdatedAt:       timestampToString(w.UpdatedAt),
	}
}

func workbenchText(ptr *string) pgtype.Text {
	if ptr == nil {
		return pgtype.Text{}
	}
	return pgtype.Text{String: *ptr, Valid: true}
}

func workbenchIssueToResponse(i db.ListWorkbenchIssuesRow, issuePrefix string) IssueResponse {
	statusCategory := ""
	if issuestatus.IsBuiltIn(i.Status) {
		statusCategory = i.Status
	}
	return IssueResponse{
		ID: uuidToString(i.ID), WorkspaceID: uuidToString(i.WorkspaceID),
		Number: i.Number, Identifier: issuePrefix + "-" + strconv.Itoa(int(i.Number)),
		Title: i.Title, Description: textToPtr(i.Description),
		Status: i.Status, StatusCategory: statusCategory, Priority: i.Priority,
		AssigneeType: textToPtr(i.AssigneeType), AssigneeID: uuidToPtr(i.AssigneeID),
		CreatorType: i.CreatorType, CreatorID: uuidToString(i.CreatorID),
		RequesterID: uuidToPtr(i.RequesterUserID), ParentIssueID: uuidToPtr(i.ParentIssueID),
		BlockedBy: []IssueBlockerResponse{}, duplicateOfIssueID: duplicateOfPointer(i.Status, i.DuplicateOfIssueID),
		ProjectID: uuidToPtr(i.ProjectID), Position: i.Position, Stage: int4ToPtr(i.Stage),
		StartDate: dateToPtr(i.StartDate), DueDate: dateToPtr(i.DueDate),
		CreatedAt: timestampToString(i.CreatedAt), UpdatedAt: timestampToString(i.UpdatedAt),
		Revision: i.Revision, LastActivityAt: timestampToNanoPtr(i.LastActivityAt),
		Metadata: parseIssueMetadata(i.Metadata), Properties: parseIssueProperties(i.Properties),
	}
}

func defaultWorkbenchDefinition() []byte {
	return []byte(`{
		"version": 1,
		"entryPageId": "overview",
		"pages": [{
			"id": "overview",
			"title": {"en": "Overview", "zh-Hans": "总览", "zh-Hant": "總覽"},
			"layout": {
				"type": "grid", "columns": 12, "gap": 16,
				"children": [
					{"id": "metrics", "component": "MetricGrid", "area": {"column": "1 / 13", "row": "1"}},
					{"id": "projects", "component": "ProjectList", "area": {"column": "1 / 7", "row": "2"}, "dataSource": "scopedProjects"},
					{"id": "issues", "component": "IssueTable", "area": {"column": "7 / 13", "row": "2"}, "dataSource": "scopedIssues"}
				]
			}
		}],
		"dataSources": [
			{"id": "scopedIssues", "type": "issues", "scope": "activeScope"},
			{"id": "scopedProjects", "type": "projects", "scope": "activeScope"}
		]
	}`)
}

func defaultWorkbenchScope() []byte { return []byte(`{"mode":"allAccessible","projectIds":[]}`) }

func compactJSON(raw json.RawMessage, fallback []byte) []byte {
	if len(raw) == 0 {
		return fallback
	}
	var value any
	if err := json.Unmarshal(raw, &value); err != nil {
		return nil
	}
	out, err := json.Marshal(value)
	if err != nil {
		return nil
	}
	return out
}

func validateWorkbenchScope(raw json.RawMessage) ([]byte, bool) {
	if len(raw) == 0 {
		raw = defaultWorkbenchScope()
	}
	compact := compactJSON(raw, nil)
	if compact == nil {
		return nil, false
	}
	var scope struct {
		Mode       string   `json:"mode"`
		ProjectIDs []string `json:"projectIds"`
		Statuses   []string `json:"statuses"`
		Assignee   string   `json:"assignee"`
		TimeRange  string   `json:"timeRange"`
		CustomFrom *string  `json:"customRangeStart"`
		CustomTo   *string  `json:"customRangeEnd"`
	}
	if err := json.Unmarshal(compact, &scope); err != nil {
		return nil, false
	}
	if scope.Mode == "" {
		scope.Mode = "allAccessible"
	}
	if scope.Mode != "allAccessible" && scope.Mode != "selected" {
		return nil, false
	}
	if scope.Mode == "selected" && len(scope.ProjectIDs) == 0 {
		return nil, false
	}
	if len(scope.ProjectIDs) > 50 || len(scope.Statuses) > 50 {
		return nil, false
	}
	seen := map[string]bool{}
	for _, id := range scope.ProjectIDs {
		if _, err := util.ParseUUID(id); err != nil || seen[id] {
			return nil, false
		}
		seen[id] = true
	}
	switch scope.Assignee {
	case "", "all", "me":
	default:
		return nil, false
	}
	switch scope.TimeRange {
	case "", "today", "last7days", "last30days", "custom":
	default:
		return nil, false
	}
	return compact, true
}

func walkWorkbenchLayout(value any) error {
	item, ok := value.(map[string]any)
	if !ok {
		return fmt.Errorf("layout child must be an object")
	}
	if component, _ := item["component"].(string); component != "" && !workbenchComponents[component] {
		return fmt.Errorf("unknown component %q", component)
	}
	if source, _ := item["dataSource"].(string); source != "" {
		// The source registry is checked after page collection below.
		_ = source
	}
	if children, ok := item["children"].([]any); ok {
		for _, child := range children {
			if err := walkWorkbenchLayout(child); err != nil {
				return err
			}
		}
	}
	return nil
}

func validateWorkbenchDefinition(raw json.RawMessage) ([]byte, bool) {
	compact := compactJSON(raw, nil)
	if compact == nil {
		return nil, false
	}
	var def struct {
		Version     int              `json:"version"`
		EntryPageID string           `json:"entryPageId"`
		Pages       []map[string]any `json:"pages"`
		DataSources []map[string]any `json:"dataSources"`
	}
	if err := json.Unmarshal(compact, &def); err != nil || len(def.Pages) == 0 || len(def.Pages) > 20 {
		return nil, false
	}
	if def.Version == 0 {
		def.Version = 1
	}
	if def.Version != 1 {
		return nil, false
	}
	pageIDs := map[string]bool{}
	for _, page := range def.Pages {
		id, _ := page["id"].(string)
		if id == "" || pageIDs[id] {
			return nil, false
		}
		pageIDs[id] = true
		layout, ok := page["layout"].(map[string]any)
		if !ok {
			return nil, false
		}
		if children, _ := layout["children"].([]any); len(children) > 100 {
			return nil, false
		}
		for _, child := range childrenOrDefault(layout) {
			if err := walkWorkbenchLayout(child); err != nil {
				return nil, false
			}
		}
	}
	if def.EntryPageID == "" || !pageIDs[def.EntryPageID] {
		return nil, false
	}
	if len(def.DataSources) > 50 {
		return nil, false
	}
	sourceIDs := map[string]bool{}
	for _, source := range def.DataSources {
		id, _ := source["id"].(string)
		typ, _ := source["type"].(string)
		scope, _ := source["scope"].(string)
		if id == "" || sourceIDs[id] || !workbenchDataSources[typ] || scope != "activeScope" {
			return nil, false
		}
		sourceIDs[id] = true
	}
	usedSources := map[string]bool{}
	var collectSources func(value any)
	collectSources = func(value any) {
		if item, ok := value.(map[string]any); ok {
			if source, _ := item["dataSource"].(string); source != "" {
				usedSources[source] = true
			}
			if children, ok := item["children"].([]any); ok {
				for _, child := range children {
					collectSources(child)
				}
			}
		}
	}
	for _, page := range def.Pages {
		if layout, ok := page["layout"].(map[string]any); ok {
			for _, child := range childrenOrDefault(layout) {
				collectSources(child)
			}
		}
	}
	for id := range usedSources {
		if !sourceIDs[id] {
			return nil, false
		}
	}
	return compact, true
}

func childrenOrDefault(layout map[string]any) []any {
	children, _ := layout["children"].([]any)
	return children
}

func (h *Handler) ListWorkbenches(w http.ResponseWriter, r *http.Request) {
	userID, ok := parseUUIDOrBadRequest(w, requestUserID(r), "user id")
	if !ok {
		return
	}
	wsID, ok := parseUUIDOrBadRequest(w, h.resolveWorkspaceID(r), "workspace id")
	if !ok {
		return
	}
	rows, err := h.Queries.ListWorkbenches(r.Context(), db.ListWorkbenchesParams{
		WorkspaceID: wsID, UserID: userID,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list workbenches")
		return
	}
	resp := make([]WorkbenchResponse, len(rows))
	for i, row := range rows {
		resp[i] = workbenchToResponse(row)
	}
	writeJSON(w, http.StatusOK, map[string]any{"workbenches": resp, "total": len(resp)})
}

func (h *Handler) CreateWorkbench(w http.ResponseWriter, r *http.Request) {
	userID, ok := parseUUIDOrBadRequest(w, requestUserID(r), "user id")
	if !ok {
		return
	}
	wsID, ok := parseUUIDOrBadRequest(w, h.resolveWorkspaceID(r), "workspace id")
	if !ok {
		return
	}
	var req CreateWorkbenchRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	req.Title = sanitizeNullBytes(req.Title)
	req.Description = sanitizeNullBytesPtr(req.Description)
	req.Icon = sanitizeNullBytesPtr(req.Icon)
	if req.Title == "" {
		writeError(w, http.StatusBadRequest, "title is required")
		return
	}
	definition, ok := validateWorkbenchDefinition(req.Definition)
	if !ok && len(req.Definition) != 0 {
		writeError(w, http.StatusBadRequest, "invalid workbench definition")
		return
	}
	if definition == nil {
		definition = defaultWorkbenchDefinition()
	}
	scope, ok := validateWorkbenchScope(req.ActiveScope)
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid workbench data scope")
		return
	}
	row, err := h.Queries.CreateWorkbench(r.Context(), db.CreateWorkbenchParams{
		WorkspaceID: wsID, UserID: userID, Title: req.Title,
		Description: workbenchText(req.Description), Icon: workbenchText(req.Icon),
		Source: "manual", Definition: definition, ActiveScope: scope,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to create workbench")
		return
	}
	writeJSON(w, http.StatusCreated, workbenchToResponse(row))
}

func (h *Handler) loadOwnWorkbench(w http.ResponseWriter, r *http.Request) (db.Workbench, pgtype.UUID, bool) {
	userID, ok := parseUUIDOrBadRequest(w, requestUserID(r), "user id")
	if !ok {
		return db.Workbench{}, pgtype.UUID{}, false
	}
	wsID, ok := parseUUIDOrBadRequest(w, h.resolveWorkspaceID(r), "workspace id")
	if !ok {
		return db.Workbench{}, pgtype.UUID{}, false
	}
	id, ok := parseUUIDOrBadRequest(w, chi.URLParam(r, "id"), "workbench id")
	if !ok {
		return db.Workbench{}, pgtype.UUID{}, false
	}
	row, err := h.Queries.GetWorkbench(r.Context(), db.GetWorkbenchParams{ID: id, WorkspaceID: wsID, UserID: userID})
	if err != nil {
		writeError(w, http.StatusNotFound, "workbench not found")
		return db.Workbench{}, pgtype.UUID{}, false
	}
	return row, userID, true
}

func (h *Handler) GetWorkbench(w http.ResponseWriter, r *http.Request) {
	row, _, ok := h.loadOwnWorkbench(w, r)
	if !ok {
		return
	}
	writeJSON(w, http.StatusOK, workbenchToResponse(row))
}

func (h *Handler) UpdateWorkbench(w http.ResponseWriter, r *http.Request) {
	row, userID, ok := h.loadOwnWorkbench(w, r)
	if !ok {
		return
	}
	var req UpdateWorkbenchRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	req.Title = sanitizeNullBytesPtr(req.Title)
	req.Description = sanitizeNullBytesPtr(req.Description)
	req.Icon = sanitizeNullBytesPtr(req.Icon)
	if req.Title != nil && *req.Title == "" {
		writeError(w, http.StatusBadRequest, "title is required")
		return
	}
	var definition []byte
	if len(req.Definition) != 0 {
		definition, ok = validateWorkbenchDefinition(req.Definition)
		if !ok {
			writeError(w, http.StatusBadRequest, "invalid workbench definition")
			return
		}
	}
	var scope []byte
	if len(req.ActiveScope) != 0 {
		scope, ok = validateWorkbenchScope(req.ActiveScope)
		if !ok {
			writeError(w, http.StatusBadRequest, "invalid workbench data scope")
			return
		}
	}
	updated, err := h.Queries.UpdateWorkbench(r.Context(), db.UpdateWorkbenchParams{
		ID: row.ID, WorkspaceID: row.WorkspaceID, UserID: userID,
		Title:          workbenchText(req.Title),
		DescriptionSet: req.Description != nil, Description: workbenchText(req.Description),
		IconSet: req.Icon != nil, Icon: workbenchText(req.Icon),
		Definition: definition, ActiveScope: scope,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to update workbench")
		return
	}
	writeJSON(w, http.StatusOK, workbenchToResponse(updated))
}

func (h *Handler) DeleteWorkbench(w http.ResponseWriter, r *http.Request) {
	row, userID, ok := h.loadOwnWorkbench(w, r)
	if !ok {
		return
	}
	if err := h.Queries.DeleteWorkbench(r.Context(), db.DeleteWorkbenchParams{
		ID: row.ID, WorkspaceID: row.WorkspaceID, UserID: userID,
	}); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to delete workbench")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func workbenchBundleRoot(name string) string {
	name = path.Clean(strings.TrimPrefix(name, "/"))
	if name == "." || strings.HasPrefix(name, "..") {
		return "."
	}
	if i := strings.IndexByte(name, '/'); i > 0 {
		return name[:i]
	}
	return "."
}

func (h *Handler) ImportWorkbench(w http.ResponseWriter, r *http.Request) {
	userID, ok := parseUUIDOrBadRequest(w, requestUserID(r), "user id")
	if !ok {
		return
	}
	wsID, ok := parseUUIDOrBadRequest(w, h.resolveWorkspaceID(r), "workspace id")
	if !ok {
		return
	}
	if err := r.ParseMultipartForm(workbenchMaxBundleBytes + 1<<20); err != nil {
		writeError(w, http.StatusBadRequest, "invalid workbench bundle")
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		writeError(w, http.StatusBadRequest, "workbench bundle file is required")
		return
	}
	defer file.Close()
	if header.Size > workbenchMaxBundleBytes {
		writeError(w, http.StatusRequestEntityTooLarge, "workbench bundle is too large")
		return
	}
	title := sanitizeNullBytes(r.FormValue("title"))
	if title == "" {
		writeError(w, http.StatusBadRequest, "title is required")
		return
	}
	scope, ok := validateWorkbenchScope(json.RawMessage(r.FormValue("active_scope")))
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid workbench data scope")
		return
	}
	reader, err := zip.NewReader(file, header.Size)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid zip archive")
		return
	}
	if len(reader.File) == 0 || len(reader.File) > workbenchMaxBundleFiles {
		writeError(w, http.StatusBadRequest, "invalid zip archive")
		return
	}
	root := workbenchBundleRoot(reader.File[0].Name)
	var manifestBytes []byte
	pages := map[string][]byte{}
	totalBytes := int64(0)
	for _, entry := range reader.File {
		name := path.Clean(strings.TrimPrefix(entry.Name, "/"))
		if name == "." || name == ".." || strings.HasPrefix(name, "../") {
			writeError(w, http.StatusBadRequest, "unsafe zip entry path")
			return
		}
		if root != "." && name != root && !strings.HasPrefix(name, root+"/") {
			writeError(w, http.StatusBadRequest, "zip entries must share one root")
			return
		}
		if entry.FileInfo().Mode()&os.ModeSymlink != 0 {
			writeError(w, http.StatusBadRequest, "zip symlinks are not allowed")
			return
		}
		ext := strings.ToLower(path.Ext(name))
		if !workbenchAssetExtensions[ext] {
			writeError(w, http.StatusBadRequest, "unsupported zip entry type")
			return
		}
		if entry.UncompressedSize64 > uint64(workbenchMaxAssetBytes) {
			writeError(w, http.StatusRequestEntityTooLarge, "zip entry is too large")
			return
		}
		totalBytes += int64(entry.UncompressedSize64)
		if totalBytes > workbenchMaxBundleBytes {
			writeError(w, http.StatusRequestEntityTooLarge, "workbench bundle is too large")
			return
		}
		if path.Base(name) != "manifest.json" && !strings.HasPrefix(name, "pages/") {
			continue
		}
		rc, err := entry.Open()
		if err != nil {
			writeError(w, http.StatusBadRequest, "unreadable zip entry")
			return
		}
		data, err := io.ReadAll(io.LimitReader(rc, workbenchMaxAssetBytes+1))
		_ = rc.Close()
		if err != nil || len(data) > workbenchMaxAssetBytes {
			writeError(w, http.StatusBadRequest, "unreadable zip entry")
			return
		}
		if path.Base(name) == "manifest.json" {
			manifestBytes = data
		} else {
			pages[name] = data
		}
	}
	if len(manifestBytes) == 0 || len(pages) == 0 {
		writeError(w, http.StatusBadRequest, "manifest and page definitions are required")
		return
	}
	var manifest struct {
		ManifestVersion int              `json:"manifestVersion"`
		Type            string           `json:"type"`
		Entry           string           `json:"entry"`
		Pages           []map[string]any `json:"pages"`
		DataSources     []map[string]any `json:"dataSources"`
	}
	if err := json.Unmarshal(manifestBytes, &manifest); err != nil ||
		manifest.ManifestVersion != 1 || manifest.Type != "workbench" ||
		manifest.Entry == "" || len(manifest.Pages) == 0 {
		writeError(w, http.StatusBadRequest, "invalid workbench manifest")
		return
	}
	defMap := map[string]any{
		"version": 1, "entryPageId": manifest.Entry, "pages": manifest.Pages,
		"dataSources": manifest.DataSources,
	}
	definition, ok := validateWorkbenchDefinition(mustMarshal(defMap))
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid workbench definition")
		return
	}
	row, err := h.Queries.CreateWorkbench(r.Context(), db.CreateWorkbenchParams{
		WorkspaceID: wsID, UserID: userID, Title: title,
		Description: workbenchText(ptrOrNil(r.FormValue("description"))), Icon: pgtype.Text{},
		Source: "import", Definition: definition, ActiveScope: scope,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to import workbench")
		return
	}
	writeJSON(w, http.StatusCreated, workbenchToResponse(row))
}

func mustMarshal(v any) json.RawMessage {
	out, _ := json.Marshal(v)
	return out
}

func ptrOrNil(v string) *string {
	if v == "" {
		return nil
	}
	return &v
}

func (h *Handler) GetWorkbenchData(w http.ResponseWriter, r *http.Request) {
	row, userID, ok := h.loadOwnWorkbench(w, r)
	if !ok {
		return
	}
	wsID, ok := parseUUIDOrBadRequest(w, uuidToString(row.WorkspaceID), "workspace id")
	if !ok {
		return
	}
	var scope struct {
		Mode       string   `json:"mode"`
		ProjectIDs []string `json:"projectIds"`
		Statuses   []string `json:"statuses"`
		Assignee   string   `json:"assignee"`
	}
	if err := json.Unmarshal(row.ActiveScope, &scope); err != nil {
		writeError(w, http.StatusBadRequest, "invalid workbench data scope")
		return
	}
	hidden, ok := h.requestHiddenProjects(w, r, uuidToString(row.WorkspaceID))
	if !ok {
		return
	}
	requested := map[string]bool{}
	for _, id := range strings.Split(r.URL.Query().Get("sources"), ",") {
		requested[strings.TrimSpace(id)] = true
	}
	projectIDs := make([]pgtype.UUID, 0, len(scope.ProjectIDs))
	projectIDSet := map[[16]byte]struct{}{}
	for _, raw := range scope.ProjectIDs {
		id, err := parseUUID(raw), error(nil)
		if err != nil || !hidden.CanSeeProject(id) {
			continue
		}
		if _, seen := projectIDSet[id.Bytes]; seen {
			continue
		}
		projectIDSet[id.Bytes] = struct{}{}
		projectIDs = append(projectIDs, id)
	}
	var requestedProjectIDs []pgtype.UUID
	if scope.Mode == "selected" {
		requestedProjectIDs = projectIDs
	}
	response := map[string]any{"sources": map[string]any{}}
	sources := response["sources"].(map[string]any)
	if requested["projects"] {
		projects, err := h.Queries.ListProjects(r.Context(), db.ListProjectsParams{
			WorkspaceID: wsID, IncludeArchived: false,
		})
		if err != nil {
			writeError(w, http.StatusInternalServerError, "failed to load workbench data")
			return
		}
		selected := map[[16]byte]struct{}{}
		for _, id := range projectIDs {
			selected[id.Bytes] = struct{}{}
		}
		resp := make([]ProjectResponse, 0)
		for _, project := range projects {
			if _, want := selected[project.ID.Bytes]; scope.Mode == "selected" && !want {
				continue
			}
			if !hidden.CanSeeProject(project.ID) {
				continue
			}
			item := projectToResponse(project)
			h.fillProjectIssueStats(r.Context(), &item, project)
			resp = append(resp, item)
		}
		sources["projects"] = map[string]any{"items": resp}
	}
	if requested["issues"] {
		var assignee pgtype.UUID
		if scope.Assignee == "me" {
			assignee = userID
		}
		var statuses []string
		if len(scope.Statuses) > 0 {
			statuses = scope.Statuses
		}
		issues, err := h.Queries.ListWorkbenchIssues(r.Context(), db.ListWorkbenchIssuesParams{
			WorkspaceID: wsID, ProjectIds: requestedProjectIDs, Statuses: statuses,
			AssigneeUserID: assignee, HiddenProjectIds: hidden.Param(),
		})
		if err != nil {
			writeError(w, http.StatusInternalServerError, "failed to load workbench data")
			return
		}
		resp := make([]IssueResponse, len(issues))
		for i, issue := range issues {
			resp[i] = workbenchIssueToResponse(issue, uuidToString(wsID)+"-")
		}
		sources["issues"] = map[string]any{"items": resp}
	}
	inaccessible := len(scope.ProjectIDs) - len(projectIDs)
	if inaccessible < 0 {
		inaccessible = 0
	}
	response["scope"] = map[string]any{
		"requestedProjectIds":      scope.ProjectIDs,
		"accessibleProjectIds":     uuidsToStrings(projectIDs),
		"inaccessibleProjectCount": inaccessible,
	}
	writeMeasuredJSON(w, http.StatusOK, response)
	slog.Debug("loaded workbench data", append(logger.RequestAttrs(r), "workbench_id", uuidToString(row.ID))...)
}
