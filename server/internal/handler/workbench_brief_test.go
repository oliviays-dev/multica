package handler

import (
	"context"
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/multica-ai/multica/server/internal/testutil"
)

func requireBriefTables(t *testing.T) {
	t.Helper()
	if testHandler == nil || testPool == nil {
		t.Skip("handler test database unavailable")
	}
	var exists bool
	if err := testPool.QueryRow(context.Background(), `
		SELECT to_regclass('public.brief_run') IS NOT NULL
		   AND to_regclass('public.brief_item') IS NOT NULL
		   AND to_regclass('public.brief_item_read_receipt') IS NOT NULL
	`).Scan(&exists); err != nil {
		t.Fatalf("check Brief tables: %v", err)
	}
	if !exists {
		t.Skip("Brief migrations not applied to test database")
	}
}

func TestWorkbenchBriefDataIsIdempotentForLocalDay(t *testing.T) {
	requireBriefTables(t)
	title := "Brief idempotency " + uuid.NewString()
	projectTitle := "Brief project " + uuid.NewString()
	workbenchID := dbfx.Insert(t, "workbench", testutil.Cols{
		"workspace_id": testWorkspaceID,
		"user_id":      testUserID,
		"title":        title,
		"source":       "manual",
		"definition":   testutil.Raw(`'{"version":1,"entryPageId":"overview","pages":[{"id":"overview","layout":{}}],"dataSources":[]}'::jsonb`),
		"active_scope": testutil.Raw(`'{"mode":"allAccessible","projectIds":[],"statuses":[],"assignee":"all"}'::jsonb`),
	})
	projectID := dbfx.Project(t, projectTitle)
	dbfx.Issue(t, "Brief progress task", testutil.Cols{
		"project_id": projectID,
		"status":     "done",
	})
	t.Cleanup(func() {
		_, _ = testPool.Exec(context.Background(), `DELETE FROM brief_item_read_receipt WHERE workspace_id = $1`, testWorkspaceID)
		_, _ = testPool.Exec(context.Background(), `DELETE FROM brief_item WHERE workbench_id = $1`, parseUUID(workbenchID))
		_, _ = testPool.Exec(context.Background(), `DELETE FROM brief_project_snapshot WHERE brief_run_id IN (SELECT id FROM brief_run WHERE workbench_id = $1)`, parseUUID(workbenchID))
		_, _ = testPool.Exec(context.Background(), `DELETE FROM brief_run WHERE workbench_id = $1`, parseUUID(workbenchID))
		_, _ = testPool.Exec(context.Background(), `DELETE FROM workbench WHERE id = $1`, parseUUID(workbenchID))
	})

	type briefBody struct {
		Sources struct {
			Briefs struct {
				Run struct {
					ID string `json:"id"`
				} `json:"run"`
				Projects []struct {
					ProjectID string `json:"project_id"`
				} `json:"projects"`
			} `json:"briefs"`
		} `json:"sources"`
	}
	request := func() briefBody {
		req := withURLParam(asUser(newRequest(
			http.MethodGet,
			"/api/workbenches/"+workbenchID+"/data?sources=briefs,projects",
			nil,
		), testUserID), "id", workbenchID)
		var body briefBody
		testutil.Call(t, testHandler.GetWorkbenchData, req).Want(http.StatusOK).JSON(&body)
		return body
	}

	first := request()
	second := request()
	if first.Sources.Briefs.Run.ID == "" || first.Sources.Briefs.Run.ID != second.Sources.Briefs.Run.ID {
		t.Fatalf("brief run ids = %q and %q, want one stable run", first.Sources.Briefs.Run.ID, second.Sources.Briefs.Run.ID)
	}
	var runs int
	if err := testPool.QueryRow(context.Background(), `
		SELECT count(*) FROM brief_run WHERE workbench_id = $1
	`, parseUUID(workbenchID)).Scan(&runs); err != nil {
		t.Fatal(err)
	}
	if runs != 1 {
		t.Fatalf("brief runs = %d, want 1", runs)
	}
	var foundProject bool
	for _, project := range first.Sources.Briefs.Projects {
		if project.ProjectID == projectID {
			foundProject = true
		}
	}
	if !foundProject {
		t.Fatalf("Brief projects = %+v, want %s", first.Sources.Briefs.Projects, projectID)
	}
}

func TestBriefItemReadReceiptIsOwnerScoped(t *testing.T) {
	requireBriefTables(t)
	workbenchID := dbfx.Insert(t, "workbench", testutil.Cols{
		"workspace_id": testWorkspaceID,
		"user_id":      testUserID,
		"title":        "Brief read " + uuid.NewString(),
		"source":       "manual",
		"definition":   testutil.Raw(`'{}'::jsonb`),
		"active_scope": testutil.Raw(`'{"mode":"allAccessible","projectIds":[],"statuses":[],"assignee":"all"}'::jsonb`),
	})
	runID := dbfx.Insert(t, "brief_run", testutil.Cols{
		"workspace_id": testWorkspaceID,
		"workbench_id": workbenchID,
		"user_id":      testUserID,
		"brief_date":   testutil.Raw("CURRENT_DATE"),
		"timezone":     "Asia/Shanghai",
		"status":       "ready",
	})
	itemID := dbfx.Insert(t, "brief_item", testutil.Cols{
		"brief_run_id": runID,
		"workspace_id": testWorkspaceID,
		"workbench_id": workbenchID,
		"kind":         "exception",
		"priority":     "P1",
		"rule_id":      "test_rule",
		"source_type":  "metric",
		"source_id":    "otif",
		"title":        "OTIF below target",
		"summary":      "A test fact.",
		"dedupe_key":   "exception||otif|test_rule",
		"content_hash": "hash",
	})
	t.Cleanup(func() {
		_, _ = testPool.Exec(context.Background(), `DELETE FROM brief_item_read_receipt WHERE brief_item_id = $1`, parseUUID(itemID))
		_, _ = testPool.Exec(context.Background(), `DELETE FROM brief_item WHERE id = $1`, parseUUID(itemID))
		_, _ = testPool.Exec(context.Background(), `DELETE FROM brief_run WHERE id = $1`, parseUUID(runID))
		_, _ = testPool.Exec(context.Background(), `DELETE FROM workbench WHERE id = $1`, parseUUID(workbenchID))
	})

	req := withURLParam(asUser(newRequest(
		http.MethodPost,
		"/api/brief-items/"+itemID+"/read",
		nil,
	), testUserID), "id", itemID)
	testutil.Call(t, testHandler.MarkBriefItemRead, req).Want(http.StatusOK)

	var version int32
	if err := testPool.QueryRow(context.Background(), `
		SELECT content_version
		FROM brief_item_read_receipt
		WHERE brief_item_id = $1 AND user_id = $2
	`, parseUUID(itemID), parseUUID(testUserID)).Scan(&version); err != nil {
		t.Fatal(err)
	}
	if version != 1 {
		t.Fatalf("receipt version = %d, want 1", version)
	}

	unreadReq := withURLParam(asUser(newRequest(
		http.MethodPost,
		"/api/brief-items/"+itemID+"/unread",
		nil,
	), testUserID), "id", itemID)
	testutil.Call(t, testHandler.MarkBriefItemUnread, unreadReq).Want(http.StatusOK)
	var count int
	if err := testPool.QueryRow(context.Background(), `
		SELECT count(*) FROM brief_item_read_receipt
		WHERE brief_item_id = $1 AND user_id = $2
	`, parseUUID(itemID), parseUUID(testUserID)).Scan(&count); err != nil {
		t.Fatal(err)
	}
	if count != 0 {
		t.Fatalf("receipt rows after unread = %d, want 0", count)
	}
}

func TestWorkbenchBriefExcludesPrivateProjectWithoutMembership(t *testing.T) {
	requireBriefTables(t)
	projectID := dbfx.Project(t, "Private supply "+uuid.NewString(), testutil.Cols{
		"visibility":   "private",
		"creator_id":   testUserID,
		"creator_type": "member",
	})
	dbfx.Issue(t, "Private supply task", testutil.Cols{
		"project_id": projectID,
		"status":     "blocked",
	})
	workbenchID := dbfx.Insert(t, "workbench", testutil.Cols{
		"workspace_id": testWorkspaceID,
		"user_id":      testUserID,
		"title":        "Private Brief " + uuid.NewString(),
		"source":       "manual",
		"definition":   testutil.Raw(`'{}'::jsonb`),
		"active_scope": testutil.Raw(`'{"mode":"selected","projectIds":["` + projectID + `"],"statuses":[],"assignee":"all"}'::jsonb`),
	})
	t.Cleanup(func() {
		_, _ = testPool.Exec(context.Background(), `DELETE FROM brief_item WHERE workbench_id = $1`, parseUUID(workbenchID))
		_, _ = testPool.Exec(context.Background(), `DELETE FROM brief_project_snapshot WHERE brief_run_id IN (SELECT id FROM brief_run WHERE workbench_id = $1)`, parseUUID(workbenchID))
		_, _ = testPool.Exec(context.Background(), `DELETE FROM brief_run WHERE workbench_id = $1`, parseUUID(workbenchID))
		_, _ = testPool.Exec(context.Background(), `DELETE FROM workbench WHERE id = $1`, parseUUID(workbenchID))
	})

	req := withURLParam(asUser(newRequest(
		http.MethodGet,
		"/api/workbenches/"+workbenchID+"/data?sources=briefs,issues",
		nil,
	), testUserID), "id", workbenchID)
	var body struct {
		Sources struct {
			Briefs struct {
				Projects []struct {
					ProjectID string `json:"project_id"`
				} `json:"projects"`
			} `json:"briefs"`
			Issues struct {
				Items []struct {
					ProjectID string `json:"project_id"`
				} `json:"items"`
			} `json:"issues"`
		} `json:"sources"`
	}
	testutil.Call(t, testHandler.GetWorkbenchData, req).Want(http.StatusOK).JSON(&body)
	if len(body.Sources.Briefs.Projects) != 0 {
		t.Fatalf("private Brief projects = %+v, want none", body.Sources.Briefs.Projects)
	}
	if len(body.Sources.Issues.Items) != 0 {
		t.Fatalf("private Brief issues = %+v, want none", body.Sources.Issues.Items)
	}
}
