package projectmemory

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	db "github.com/multica-ai/multica/server/pkg/db/generated"
)

// The distiller's write paths go through db.Queries; the tests use an
// in-memory fake keyed by the queries the distiller actually calls, so the
// cursor/doc/state contract is exercised without Postgres.
type fakeDB struct {
	chat         ChatFunc
	events       []db.ActivityLog
	decisions    []db.ProjectDecision
	state        db.ProjectMemoryState
	stateExists  bool
	doc          *db.Doc
	statesUpsert []db.UpsertProjectMemoryStateParams
	chatErr      error
	chatResponse string
}

func TestDistillWritesSkeletonAndAdvancesCursor(t *testing.T) {
	// A realistic model response: fenced, all four sections, under budget.
	chat := func(_ context.Context, system, user string) (string, error) {
		if !strings.Contains(system, "记忆代理") || !strings.Contains(system, "## 风险与阻塞") {
			t.Fatalf("system prompt lost the skeleton contract:\n%s", system)
		}
		if !strings.Contains(user, "issue_created") {
			t.Fatalf("user prompt missing events:\n%s", user)
		}
		return "```markdown\n## 当前状态\n调研完成 80%。\n## 近期进展\n完成文献综述。\n## 关键决策\nDEC-001 已确认。\n## 风险与阻塞\n暂无。\n```", nil
	}
	fake := newFakeDB(t, chat, 2)
	d := &Distiller{Store: fake, Chat: fake.chat}

	res, err := d.Distill(context.Background(), wsID, projID)
	if err != nil {
		t.Fatalf("distill: %v", err)
	}
	if res.EventsConsumed != 2 {
		t.Fatalf("events consumed = %d, want 2", res.EventsConsumed)
	}
	if !strings.HasPrefix(res.Content, "## 当前状态") {
		t.Fatalf("fences not stripped:\n%s", res.Content)
	}
	if !res.Cursor.Equal(fake.events[1].CreatedAt.Time) {
		t.Fatalf("cursor = %v, want last event time %v", res.Cursor, fake.events[1].CreatedAt.Time)
	}
	if fake.doc == nil || !strings.Contains(fake.doc.Content, "调研完成 80%") {
		t.Fatalf("overview doc not written: %+v", fake.doc)
	}
	if fake.doc.UpdatedByType != "agent" {
		t.Fatalf("doc updater type = %q, want agent", fake.doc.UpdatedByType)
	}
	if got := fake.doc.UpdatedByID; got != parseUUIDOrEmpty(MemoryAgentActorID) {
		t.Fatalf("doc updater id = %v, want memory agent id", got)
	}
	if fake.statesUpsert[len(fake.statesUpsert)-1].State.String != "idle" {
		t.Fatalf("state = %q, want idle after a successful pass", fake.statesUpsert[len(fake.statesUpsert)-1].State.String)
	}
}

func TestDistillManualOverrideBlocksAutoRun(t *testing.T) {
	fake := newFakeDB(t, alwaysChat("## 当前状态\n暂无"), 1)
	fake.stateExists = true
	fake.state.State = "manual_override"
	d := &Distiller{Store: fake, Chat: fake.chat}
	if _, err := d.Distill(context.Background(), wsID, projID); err == nil {
		t.Fatal("manual_override must block an auto distillation run")
	}
}

func TestDistillForcedRecoveryOverridesManualRun(t *testing.T) {
	fake := newFakeDB(t, alwaysChat("## 当前状态\n暂无"), 1)
	fake.stateExists = true
	fake.state.State = "manual_override"
	d := &Distiller{Store: fake, Chat: fake.chat}

	res, err := d.DistillForced(context.Background(), wsID, projID)
	if err != nil {
		t.Fatalf("forced distill: %v", err)
	}
	if fake.doc == nil || !strings.Contains(fake.doc.Content, "暂无") {
		t.Fatalf("overview doc not written: %+v", fake.doc)
	}
	if fake.statesUpsert[len(fake.statesUpsert)-1].State.String != "idle" {
		t.Fatal("forced recovery must clear manual_override after writing")
	}
	if res.EventsConsumed != 1 {
		t.Fatalf("events consumed = %d, want 1", res.EventsConsumed)
	}
}

func TestDistillEmptyGenerationIsAnError(t *testing.T) {
	fake := newFakeDB(t, alwaysChat("   "), 1)
	d := &Distiller{Store: fake, Chat: fake.chat}
	if _, err := d.Distill(context.Background(), wsID, projID); err == nil || !strings.Contains(err.Error(), "empty") {
		t.Fatalf("want empty-generation error, got %v", err)
	}
}

func TestDistillFailureLeavesCursorUntouched(t *testing.T) {
	fake := newFakeDB(t, alwaysChat("ignored"), 2)
	fake.chatErr = errors.New("upstream 500")
	d := &Distiller{Store: fake, Chat: fake.chat}
	if _, err := d.Distill(context.Background(), wsID, projID); err == nil {
		t.Fatal("want the chat error to propagate")
	}
	if len(fake.statesUpsert) != 0 {
		t.Fatalf("cursor advanced on failure: %+v", fake.statesUpsert)
	}
	if fake.doc != nil {
		t.Fatal("overview doc written on failure")
	}
}

// ---------------------------------------------------------------------------
// fake plumbing
// ---------------------------------------------------------------------------

var (
	wsID   = pgtype.UUID{Bytes: [16]byte{1}, Valid: true}
	projID = pgtype.UUID{Bytes: [16]byte{2}, Valid: true}
)

func alwaysChat(response string) ChatFunc {
	return func(_ context.Context, _, _ string) (string, error) { return response, nil }
}

func newFakeDB(t *testing.T, chat ChatFunc, eventCount int) *fakeDB {
	t.Helper()
	fake := &fakeDB{}
	fake.chat = func(ctx context.Context, system, user string) (string, error) {
		if fake.chatErr != nil {
			return "", fake.chatErr
		}
		return chat(ctx, system, user)
	}
	now := time.Now()
	for i := 0; i < eventCount; i++ {
		fake.events = append(fake.events, db.ActivityLog{
			ID:        pgtype.UUID{Bytes: [16]byte{byte(i + 1)}, Valid: true},
			ProjectID: projID,
			ActorType: pgtype.Text{String: "member", Valid: true},
			Action:    "issue_created",
			Details:   []byte("{}"),
			CreatedAt: pgtype.Timestamptz{Time: now.Add(time.Duration(i) * time.Minute), Valid: true},
		})
	}
	for i := 0; i < 2; i++ {
		fake.decisions = append(fake.decisions, db.ProjectDecision{
			ID:        pgtype.UUID{Bytes: [16]byte{byte(200 + i)}, Valid: true},
			ProjectID: projID,
			Number:    int32(i + 1),
			Title:     fmt.Sprintf("决策 %d", i+1),
			Status:    "accepted",
			Decision:  "内容",
		})
	}
	return fake
}

func (f *fakeDB) ListProjectEventsSince(_ context.Context, arg db.ListProjectEventsSinceParams) ([]db.ActivityLog, error) {
	var out []db.ActivityLog
	for _, e := range f.events {
		if !arg.CursorCreatedAt.Valid || e.CreatedAt.Time.After(arg.CursorCreatedAt.Time) {
			out = append(out, e)
			if len(out) >= int(arg.Limit) {
				break
			}
		}
	}
	return out, nil
}

func (f *fakeDB) ListProjectDecisions(_ context.Context, _ db.ListProjectDecisionsParams) ([]db.ProjectDecision, error) {
	return f.decisions, nil
}

func (f *fakeDB) GetProjectMemoryState(_ context.Context, _ pgtype.UUID) (db.ProjectMemoryState, error) {
	if !f.stateExists {
		return db.ProjectMemoryState{}, pgx.ErrNoRows
	}
	return f.state, nil
}

func (f *fakeDB) UpsertProjectMemoryState(_ context.Context, arg db.UpsertProjectMemoryStateParams) (db.ProjectMemoryState, error) {
	f.statesUpsert = append(f.statesUpsert, arg)
	f.stateExists = true
	f.state = db.ProjectMemoryState{
		ProjectID:       arg.ProjectID,
		WorkspaceID:     arg.WorkspaceID,
		CursorCreatedAt: arg.CursorCreatedAt,
		State:           textOr(arg.State, "idle"),
		LastDistilledAt: arg.LastDistilledAt,
		LastEventsCount: eventsCount(arg.LastEventsCount),
	}
	return f.state, nil
}

func (f *fakeDB) GetProjectOverviewDoc(_ context.Context, _ pgtype.UUID) (db.Doc, error) {
	if f.doc == nil {
		return db.Doc{}, pgx.ErrNoRows
	}
	return *f.doc, nil
}

func (f *fakeDB) CreateProjectOverviewDoc(_ context.Context, arg db.CreateProjectOverviewDocParams) (db.Doc, error) {
	f.doc = &db.Doc{
		ID:            pgtype.UUID{Bytes: [16]byte{9}, Valid: true},
		WorkspaceID:   arg.WorkspaceID,
		ProjectID:     arg.ProjectID,
		Title:         arg.Title,
		Content:       arg.Content,
		CreatedByType: arg.CreatedByType,
		CreatedByID:   arg.CreatedByID,
		UpdatedByType: arg.CreatedByType,
		UpdatedByID:   arg.CreatedByID,
	}
	return *f.doc, nil
}

func (f *fakeDB) CreateProjectOverviewDocVersion(_ context.Context, _ db.CreateProjectOverviewDocVersionParams) (db.DocVersion, error) {
	return db.DocVersion{}, nil
}

func (f *fakeDB) UpdateProjectOverviewDocContent(_ context.Context, arg db.UpdateProjectOverviewDocContentParams) (db.UpdateProjectOverviewDocContentRow, error) {
	f.doc.Content = arg.Content
	f.doc.UpdatedByType = arg.UpdatedByType
	f.doc.UpdatedByID = arg.UpdatedByID
	return db.UpdateProjectOverviewDocContentRow(*f.doc), nil
}

func eventsCount(i pgtype.Int4) int32 {
	if !i.Valid {
		return 0
	}
	return i.Int32
}

func textOr(t pgtype.Text, fallback string) string {
	if t.Valid {
		return t.String
	}
	return fallback
}
