package handler

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/multica-ai/multica/server/internal/testutil"
)

func TestWorkbenchOwnerBoundary(t *testing.T) {
	if testHandler == nil || testPool == nil {
		t.Skip("handler test database unavailable")
	}
	ctx := context.Background()
	var hasTable bool
	if err := testPool.QueryRow(ctx, `SELECT to_regclass('public.workbench') IS NOT NULL`).Scan(&hasTable); err != nil {
		t.Fatalf("check workbench table: %v", err)
	}
	if !hasTable {
		t.Skip("workbench migration not applied to test database")
	}
	var otherID string
	if err := testPool.QueryRow(ctx, `
		INSERT INTO "user" (name, email)
		VALUES ($1, $2)
		RETURNING id
	`, "Workbench Other", "workbench-other-"+uuid.NewString()+"@multica.ai").Scan(&otherID); err != nil {
		t.Fatalf("create other user: %v", err)
	}
	if _, err := testPool.Exec(ctx, `
		INSERT INTO member (workspace_id, user_id, role)
		VALUES ($1, $2, 'member')
	`, testWorkspaceID, otherID); err != nil {
		t.Fatalf("add other member: %v", err)
	}
	t.Cleanup(func() {
		testPool.Exec(ctx, `DELETE FROM workbench WHERE user_id = $1`, otherID)
		testPool.Exec(ctx, `DELETE FROM member WHERE user_id = $1`, otherID)
		testPool.Exec(ctx, `DELETE FROM "user" WHERE id = $1`, otherID)
	})

	title := "Owner boundary " + uuid.NewString()
	create := testutil.Call(t, testHandler.CreateWorkbench, asUser(newRequest(
		http.MethodPost, "/api/workbenches", map[string]any{"title": title},
	), testUserID)).Want(http.StatusCreated)
	var created WorkbenchResponse
	create.JSON(&created)
	t.Cleanup(func() {
		testPool.Exec(ctx, `DELETE FROM workbench WHERE id = $1`, created.ID)
	})

	get := func(userID, workbenchID string) int {
		req := withURLParam(asUser(newRequest(http.MethodGet, "/api/workbenches/"+workbenchID, nil), userID), "id", workbenchID)
		rec := httptest.NewRecorder()
		testHandler.GetWorkbench(rec, req)
		return rec.Code
	}
	if code := get(testUserID, created.ID); code != http.StatusOK {
		t.Fatalf("owner GET = %d, want 200", code)
	}
	if code := get(otherID, created.ID); code != http.StatusNotFound {
		t.Fatalf("other member GET = %d, want 404", code)
	}

	list := testutil.Call(t, testHandler.ListWorkbenches, asUser(newRequest(
		http.MethodGet, "/api/workbenches", nil,
	), otherID)).Want(http.StatusOK)
	var listed struct {
		Workbenches []WorkbenchResponse `json:"workbenches"`
	}
	list.JSON(&listed)
	for _, workbench := range listed.Workbenches {
		if workbench.ID == created.ID {
			t.Fatalf("other member can list owner workbench %s", created.ID)
		}
	}

	deleteReq := withURLParam(asUser(newRequest(http.MethodDelete, "/api/workbenches/"+created.ID, nil), testUserID), "id", created.ID)
	testutil.Call(t, testHandler.DeleteWorkbench, deleteReq).Want(http.StatusNoContent)
	if strings.TrimSpace(created.ID) == "" {
		t.Fatal("create response omitted workbench id")
	}
}

func TestWorkbenchDataAllAccessible(t *testing.T) {
	if testHandler == nil || testPool == nil {
		t.Skip("handler test database unavailable")
	}
	var hasTable bool
	if err := testPool.QueryRow(context.Background(), `SELECT to_regclass('public.workbench') IS NOT NULL`).Scan(&hasTable); err != nil {
		t.Fatalf("check workbench table: %v", err)
	}
	if !hasTable {
		t.Skip("workbench migration not applied to test database")
	}

	title := "Data all " + uuid.NewString()
	projectTitle := "Data project " + uuid.NewString()
	workbenchID := dbfx.Insert(t, "workbench", testutil.Cols{
		"workspace_id": testWorkspaceID,
		"user_id":      testUserID,
		"title":        title,
		"source":       "manual",
		"definition":   testutil.Raw(`'{"version":1,"entryPageId":"overview","pages":[{"id":"overview","layout":{}}],"dataSources":[{"id":"issues","type":"issues","scope":"activeScope"},{"id":"projects","type":"projects","scope":"activeScope"}]}'::jsonb`),
		"active_scope": testutil.Raw(`'{"mode":"allAccessible","projectIds":[],"statuses":[],"assignee":"all"}'::jsonb`),
	})
	projectID := dbfx.Project(t, projectTitle)
	dbfx.Issue(t, "Visible workbench issue", testutil.Cols{"project_id": projectID})

	req := withURLParam(asUser(newRequest(http.MethodGet, "/api/workbenches/"+workbenchID+"/data?sources=issues,projects", nil), testUserID), "id", workbenchID)
	resp := testutil.Call(t, testHandler.GetWorkbenchData, req).Want(http.StatusOK)
	var body struct {
		Sources struct {
			Issues struct {
				Items []IssueResponse `json:"items"`
			} `json:"issues"`
			Projects struct {
				Items []ProjectResponse `json:"items"`
			} `json:"projects"`
		} `json:"sources"`
		Scope struct {
			RequestedProjectIds      []string `json:"requestedProjectIds"`
			AccessibleProjectIds     []string `json:"accessibleProjectIds"`
			InaccessibleProjectCount int      `json:"inaccessibleProjectCount"`
		} `json:"scope"`
	}
	resp.JSON(&body)
	var issue IssueResponse
	for _, item := range body.Sources.Issues.Items {
		if item.Title == "Visible workbench issue" {
			issue = item
			break
		}
	}
	if issue.ID == "" {
		t.Fatalf("issues = %+v, want visible fixture issue", body.Sources.Issues.Items)
	}
	prefix := testHandler.getIssuePrefix(t.Context(), parseUUID(testWorkspaceID))
	if issue.Identifier != prefix+"-"+strconv.Itoa(int(issue.Number)) {
		t.Fatalf("identifier = %q, want %q", issue.Identifier, prefix+"-"+strconv.Itoa(int(issue.Number)))
	}
	if issue.StatusCategory != "todo" {
		t.Fatalf("status category = %q, want legacy todo wire category for fixture issue", issue.StatusCategory)
	}
	var found bool
	for _, project := range body.Sources.Projects.Items {
		if project.Title == projectTitle {
			found = true
			break
		}
	}
	if !found {
		t.Fatalf("projects = %+v, want fixture project", body.Sources.Projects.Items)
	}
	if body.Scope.InaccessibleProjectCount != 0 {
		t.Fatalf("inaccessible count = %d, want 0", body.Scope.InaccessibleProjectCount)
	}
}
