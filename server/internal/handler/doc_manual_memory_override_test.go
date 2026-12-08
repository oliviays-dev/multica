package handler

import (
	"context"
	"net/http"
	"testing"

	"github.com/multica-ai/multica/server/internal/testutil"
)

func TestUpdateDocMarksProjectMemoryManualOverride(t *testing.T) {
	if testHandler == nil {
		t.Skip("database not available")
	}

	projectID := dbfx.Project(t, "manual memory override project")
	var memory struct {
		ID       string `json:"id"`
		Revision int64  `json:"revision"`
	}
	req := withURLParam(newRequest(http.MethodPost, "/api/projects/"+projectID+"/memory", nil), "id", projectID)
	testutil.Call(t, testHandler.CreateProjectMemory, req).Want(http.StatusCreated).JSON(&memory)
	t.Cleanup(func() {
		testPool.Exec(context.Background(), `DELETE FROM doc_version WHERE doc_id = $1`, memory.ID)
		testPool.Exec(context.Background(), `DELETE FROM doc_revision WHERE doc_id = $1`, memory.ID)
		testPool.Exec(context.Background(), `DELETE FROM project_memory_state WHERE project_id = $1`, projectID)
		testPool.Exec(context.Background(), `DELETE FROM doc WHERE id = $1`, memory.ID)
	})

	patch := withURLParam(newRequest(http.MethodPatch, "/api/docs/"+memory.ID, map[string]any{
		"base_revision": memory.Revision,
		"content":       "# 项目记忆\n\n## 人工修正\n验证口径只能使用 Project Orion。",
	}), "id", memory.ID)
	testutil.Call(t, testHandler.UpdateDoc, patch).Want(http.StatusOK)

	var state string
	dbfx.QueryRow(t, `SELECT state FROM project_memory_state WHERE project_id = $1`, projectID).Scan(&state)
	if state != "manual_override" {
		t.Fatalf("project memory state = %q, want manual_override", state)
	}
}
