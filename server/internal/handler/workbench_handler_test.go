package handler

import (
	"context"
	"net/http"
	"net/http/httptest"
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
