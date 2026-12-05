package handler

import (
	"net/http"
	"strings"
	"testing"

	"github.com/multica-ai/multica/server/internal/projectmemory"
	"github.com/multica-ai/multica/server/internal/testutil"
)

func TestDistillProjectMemoryWritesAgentMemory(t *testing.T) {
	if testHandler == nil {
		t.Skip("database not available")
	}

	projectID := dbfx.Project(t, "memory distill project")
	dbfx.Insert(t, "activity_log", testutil.Cols{
		"workspace_id": testWorkspaceID,
		"project_id":   projectID,
		"actor_type":   "member",
		"actor_id":     testUserID,
		"action":       "issue_created",
		"details":      testutil.Raw("'{}'::jsonb"),
	})
	withStubLLM(t, stubLLMCompletion(t, http.StatusOK, "## 当前状态\n调研完成。\n## 近期进展\n暂无。\n## 关键决策\n暂无。\n## 风险与阻塞\n暂无。"))

	var result struct {
		Content        string `json:"content"`
		EventsConsumed int    `json:"events_consumed"`
		Cursor         string `json:"cursor"`
	}
	req := withURLParam(newRequest(http.MethodPost, "/api/projects/"+projectID+"/memory/distill", nil), "id", projectID)
	testutil.Call(t, testHandler.DistillProjectMemory, req).Want(http.StatusOK).JSON(&result)

	if result.EventsConsumed != 1 || !strings.Contains(result.Content, "调研完成") {
		t.Fatalf("unexpected distill result: %+v", result)
	}

	var docID, content, updatedByType, updatedByID string
	var revision int64
	dbfx.QueryRow(t, `
		SELECT id, content, updated_by_type, updated_by_id::text, revision
		FROM doc WHERE project_id = $1
	`, projectID).Scan(&docID, &content, &updatedByType, &updatedByID, &revision)
	t.Cleanup(func() {
		dbfx.Exec(t, `DELETE FROM doc_version WHERE doc_id = $1`, docID)
		dbfx.Exec(t, `DELETE FROM doc WHERE id = $1`, docID)
		dbfx.Exec(t, `DELETE FROM project_memory_state WHERE project_id = $1`, projectID)
	})

	if !strings.Contains(content, "调研完成") || updatedByType != "agent" || updatedByID != projectmemory.MemoryAgentActorID || revision != 1 {
		t.Fatalf("unexpected memory doc: id=%s content=%q updated=%s/%s revision=%d", docID, content, updatedByType, updatedByID, revision)
	}

	var state string
	dbfx.QueryRow(t, `SELECT state FROM project_memory_state WHERE project_id = $1`, projectID).Scan(&state)
	if state != "idle" {
		t.Fatalf("memory state = %q, want idle", state)
	}

	versionCount := dbfx.Count(t, `SELECT count(*) FROM doc_version WHERE doc_id = $1`, docID)
	if versionCount != 1 {
		t.Fatalf("AI-created memory versions = %d, want 1", versionCount)
	}
}

func TestDistillProjectMemoryRequiresLLM(t *testing.T) {
	if testHandler == nil {
		t.Skip("database not available")
	}

	projectID := dbfx.Project(t, "memory distill unavailable")
	req := withURLParam(newRequest(http.MethodPost, "/api/projects/"+projectID+"/memory/distill", nil), "id", projectID)
	testutil.Call(t, testHandler.DistillProjectMemory, req).Want(http.StatusServiceUnavailable)
}
