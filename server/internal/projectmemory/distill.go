// Package projectmemory implements the MemoryAgent: the single writer of
// project-memory content (the distilled overview card today, decision drafts
// later). Prompts, the fixed output skeleton, and the cursor contract live
// here so memory behavior iterates in one place
// (docs/design/project-memory-module.md §5).
package projectmemory

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/multica-ai/multica/server/internal/util"
	db "github.com/multica-ai/multica/server/pkg/db/generated"
)

// MemoryAgentActorID is the deterministic actor identity stamped into doc
// updated_by_* when the agent rewrites the overview card. It is not a user
// row; the UI labels this actor with a fixed string rather than resolving it.
const MemoryAgentActorID = "b0dec1de-0000-4000-8000-dec1dea00001"

// The overview skeleton the model must follow. Fixed sections keep the card
// scannable and the prompt parseable across model versions.
const OverviewSkeleton = `## 当前状态
## 近期进展
## 关键决策
## 风险与阻塞`

// promptVersion rides into the doc metadata path (and later into state rows)
// so a bad distillation can be traced to the exact prompt that produced it.
const promptVersion = "v1"

// ErrManualOverride marks that a run was skipped because a human edited the
// overview card. Callers treat it as a clean no-op, not a failure.
var ErrManualOverride = errors.New("overview is under manual override")

// ErrAlreadyRunning prevents two concurrent passes from racing on the cursor.
var ErrAlreadyRunning = errors.New("a distillation pass is already running")

// ChatFunc is the generation seam: production wires llm.Client.GenerateText,
// tests wire a fake. projectmemory owns nothing about retries — the llm
// client owns those.
type ChatFunc func(ctx context.Context, system, user string) (string, error)

// Store is the narrow persistence surface the distiller needs — *db.Queries
// satisfies it, and tests substitute an in-memory implementation.
type Store interface {
	GetProjectMemoryState(ctx context.Context, projectID pgtype.UUID) (db.ProjectMemoryState, error)
	UpsertProjectMemoryState(ctx context.Context, arg db.UpsertProjectMemoryStateParams) (db.ProjectMemoryState, error)
	GetProjectOverviewDoc(ctx context.Context, projectID pgtype.UUID) (db.Doc, error)
	CreateProjectOverviewDoc(ctx context.Context, arg db.CreateProjectOverviewDocParams) (db.Doc, error)
	CreateProjectOverviewDocVersion(ctx context.Context, arg db.CreateProjectOverviewDocVersionParams) (db.DocVersion, error)
	UpdateProjectOverviewDocContent(ctx context.Context, arg db.UpdateProjectOverviewDocContentParams) (db.UpdateProjectOverviewDocContentRow, error)
	ListProjectEventsSince(ctx context.Context, arg db.ListProjectEventsSinceParams) ([]db.ActivityLog, error)
	ListProjectDecisions(ctx context.Context, arg db.ListProjectDecisionsParams) ([]db.ProjectDecision, error)
}

type Distiller struct {
	Store Store
	Chat  ChatFunc
	// MaxEvents caps one distillation pass; a backlog beyond this is picked
	// up by the next pass (the cursor only advances to the last consumed
	// event, never past it).
	MaxEvents int
}

type Result struct {
	Content        string
	Cursor         time.Time
	EventsConsumed int
	// NoNewEvents is true when the cursor already covers everything — the
	// card is left untouched rather than rewritten from stale input.
	NoNewEvents bool
	// Doc is the overview document row after the write (nil with NoNewEvents).
	Doc *db.UpdateProjectOverviewDocContentRow
}

// systemPrompt states the role, the skeleton contract, and the honesty rules.
func systemPrompt() string {
	return fmt.Sprintf(`你是 Multica 的记忆代理（MemoryAgent）。你的唯一任务：把项目的事件流与结构化记录蒸馏成一张简洁、诚实的「项目概览」卡。

规则：
1. 严格按以下小节输出 Markdown，不增删小节、不写小节之外的寒暄或总结：
%s
2. 只使用提供的事实；绝不推测、绝不编造。某小节没有事实就写"暂无"。
3. 语言：跟随输入材料的主要语言（默认中文）。
4. 总长度不超过 500 字。用最短的句子陈述事实。
5. 语气：客观陈述，不使用感叹号。
[prompt_version: %s]`, OverviewSkeleton, promptVersion)
}

// userPrompt packs the material: the event window since the cursor, then the
// structured records (decisions) that give the events meaning.
func userPrompt(events []db.ActivityLog, decisions []db.ProjectDecision) string {
	var b strings.Builder
	b.WriteString("## 事件流（时间升序）\n")
	if len(events) == 0 {
		b.WriteString("（无新事件）\n")
	}
	for _, e := range events {
		action := e.Action
		when := e.CreatedAt.Time.Format("2006-01-02 15:04")
		actor := "member"
		if e.ActorType.Valid && e.ActorType.String != "" {
			actor = e.ActorType.String
		}
		b.WriteString(fmt.Sprintf("- %s [%s] %s\n", when, actor, action))
	}
	b.WriteString("\n## 决策记录\n")
	if len(decisions) == 0 {
		b.WriteString("（无）\n")
	}
	for _, d := range decisions {
		b.WriteString(fmt.Sprintf("- DEC-%03d [%s] %s（决定：%s）\n", d.Number, d.Status, d.Title, d.Decision))
		if d.SupersedeReason.Valid && d.SupersedeReason.String != "" {
			b.WriteString(fmt.Sprintf("  失效原因：%s\n", d.SupersedeReason.String))
		}
	}
	b.WriteString("\n请输出「项目概览」卡。")
	return b.String()
}

// sanitize strips code fences and surrounding whitespace the model may add.
func sanitize(raw string) string {
	out := strings.TrimSpace(raw)
	out = strings.TrimPrefix(out, "```markdown")
	out = strings.TrimPrefix(out, "```md")
	out = strings.TrimPrefix(out, "```")
	out = strings.TrimSuffix(out, "```")
	return strings.TrimSpace(out)
}

// Distill runs one automatic pass. It respects the manual-override pause: a
// human who edited the overview card wins over the machine until they
// explicitly press re-distill (DistillForced).
func (d *Distiller) Distill(ctx context.Context, wsID, projID pgtype.UUID) (Result, error) {
	return d.run(ctx, wsID, projID, false)
}

// DistillForced runs a pass even under manual_override — it is the ↻ button's
// explicit recovery path, so the human is asking the agent to write again.
func (d *Distiller) DistillForced(ctx context.Context, wsID, projID pgtype.UUID) (Result, error) {
	return d.run(ctx, wsID, projID, true)
}

func (d *Distiller) run(ctx context.Context, wsID, projID pgtype.UUID, allowOverride bool) (Result, error) {
	state, err := d.Store.GetProjectMemoryState(ctx, projID)
	hasState := err == nil
	if err != nil && !isNoRows(err) {
		return Result{}, err
	}
	if hasState && state.State == "distilling" {
		return Result{}, ErrAlreadyRunning
	}
	// The human-override pause applies to automatic runs only; a forced run
	// IS the recovery action, so it goes through.
	if !allowOverride && hasState && state.State == "manual_override" {
		return Result{}, ErrManualOverride
	}

	var cursor time.Time
	if hasState && state.CursorCreatedAt.Valid {
		cursor = state.CursorCreatedAt.Time
	}
	events, err := d.Store.ListProjectEventsSince(ctx, db.ListProjectEventsSinceParams{
		ProjectID:       projID,
		CursorCreatedAt: nullTime(cursor, !cursor.IsZero()),
		Limit:           int32(d.maxEvents()),
	})
	if err != nil {
		return Result{}, err
	}
	decisions, err := d.Store.ListProjectDecisions(ctx, db.ListProjectDecisionsParams{
		ProjectID:   projID,
		WorkspaceID: wsID,
	})
	if err != nil {
		return Result{}, err
	}

	raw, err := d.Chat(ctx, systemPrompt(), userPrompt(events, decisions))
	if err != nil {
		return Result{}, err
	}
	content := sanitize(raw)
	if content == "" {
		return Result{}, fmt.Errorf("model returned an empty overview")
	}

	// The cursor advances to the NEWEST consumed event, never past it: a
	// cap-truncated backlog survives for the next pass.
	var newCursor time.Time
	if len(events) > 0 {
		newCursor = events[len(events)-1].CreatedAt.Time
	} else if hasState && state.CursorCreatedAt.Valid {
		newCursor = state.CursorCreatedAt.Time
	}

	agentID := parseUUIDOrEmpty(MemoryAgentActorID)
	now := time.Now()
	var updatedDoc db.UpdateProjectOverviewDocContentRow
	doc, err := d.Store.CreateProjectOverviewDoc(ctx, db.CreateProjectOverviewDocParams{
		WorkspaceID:   wsID,
		ProjectID:     projID,
		Title:         "project-overview",
		Content:       content,
		CreatedByType: "agent",
		CreatedByID:   agentID,
	})
	if err == nil {
		// The first AI-created memory is restorable too; later edits are
		// snapshotted by UpdateProjectOverviewDocContent.
		_, versionErr := d.Store.CreateProjectOverviewDocVersion(ctx, db.CreateProjectOverviewDocVersionParams{
			DocID:       doc.ID,
			WorkspaceID: wsID,
			Title:       doc.Title,
			Content:     doc.Content,
			AuthorType:  "agent",
			AuthorID:    agentID,
		})
		if versionErr != nil {
			return Result{}, versionErr
		}
		updatedDoc = db.UpdateProjectOverviewDocContentRow(doc)
	} else {
		// Doc already exists (a prior pass created it) — update its content.
		existing, getErr := d.Store.GetProjectOverviewDoc(ctx, projID)
		if getErr != nil {
			return Result{}, getErr
		}
		row, updateErr := d.Store.UpdateProjectOverviewDocContent(ctx, db.UpdateProjectOverviewDocContentParams{
			ID:            existing.ID,
			ProjectID:     projID,
			Content:       content,
			UpdatedByType: "agent",
			UpdatedByID:   agentID,
		})
		if updateErr != nil {
			return Result{}, updateErr
		}
		updatedDoc = row
	}

	_, err = d.Store.UpsertProjectMemoryState(ctx, db.UpsertProjectMemoryStateParams{
		ProjectID:       projID,
		WorkspaceID:     wsID,
		CursorCreatedAt: nullTime(newCursor, !newCursor.IsZero()),
		State:           nullText("idle"),
		LastDistilledAt: nullTime(now, true),
		LastEventsCount: nullInt(len(events)),
	})
	if err != nil {
		return Result{}, err
	}
	return Result{
		Content:        content,
		Cursor:         newCursor,
		EventsConsumed: len(events),
		Doc:            &updatedDoc,
	}, nil
}

func (d *Distiller) maxEvents() int {
	if d.MaxEvents > 0 {
		return d.MaxEvents
	}
	return 200
}

func isNoRows(err error) bool {
	return errors.Is(err, pgx.ErrNoRows)
}

func nullTime(t time.Time, valid bool) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: t, Valid: valid}
}

func nullText(s string) pgtype.Text {
	return pgtype.Text{String: s, Valid: s != ""}
}

func nullInt(i int) pgtype.Int4 {
	return pgtype.Int4{Int32: int32(i), Valid: true}
}

func parseUUIDOrEmpty(s string) pgtype.UUID {
	u, err := util.ParseUUID(s)
	if err != nil {
		return pgtype.UUID{}
	}
	return u
}
