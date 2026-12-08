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

// AI updates to a manually curated memory are additive. Keeping this section
// stable makes an audit trail; keeping generated entries below it means the
// model can add facts without rewriting any sentence a person corrected.
const manualMemoryUpdateSection = "## AI 更新日志"

// promptVersion rides into the doc metadata path (and later into state rows)
// so a bad distillation can be traced to the exact prompt that produced it.
const promptVersion = "v1"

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
	// Protected is true when the update was appended after human-curated
	// content instead of replacing it.
	Protected bool
	// ContentChanged is false only for the clean no-op path.
	ContentChanged bool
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

// manualSystemPrompt switches from a full rewrite to an additive delta. The
// caller—not the model—owns appending it to the existing document, so a model
// mistake cannot erase human corrections.
func manualSystemPrompt() string {
	return fmt.Sprintf(`你是 Multica 的记忆代理。这份项目记忆包含人工修正，你只能贡献增量，不能改写既有记忆。

规则：
1. 只输出需要新增到“AI 更新日志”的事实，使用短横线列表。
2. 不输出标题、开场白、总结，也不重复既有记忆中已经稳定的事实。
3. 只使用提供的事件和决策；绝不推测或编造。
4. 与既有信息可能冲突时，在条目末尾加“（待确认）”。
5. 总长度不超过 300 字，语气客观。
[prompt_version: %s-manual]`, promptVersion)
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

// appendManualMemoryUpdate preserves the existing document byte-for-byte apart
// from the trailing newline and adds a clearly separated generated delta. This
// is intentionally not a model-driven merge: deterministic appending is the
// guarantee that a manual correction cannot be silently lost.
func appendManualMemoryUpdate(existing, update string) string {
	base := strings.TrimRight(existing, "\n")
	if strings.Contains(base, manualMemoryUpdateSection) {
		return base + "\n\n---\n\n" + update + "\n"
	}
	return base + "\n\n" + manualMemoryUpdateSection + "\n\n" + update + "\n"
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

// Distill runs one automatic pass. A human-curated memory does not pause
// updates; it switches them to protected additive mode so new facts continue
// arriving without rewriting manual corrections.
func (d *Distiller) Distill(ctx context.Context, wsID, projID pgtype.UUID) (Result, error) {
	return d.run(ctx, wsID, projID)
}

// DistillForced runs the same protected path for the GUI button. The explicit
// entry point documents that a human asked for the pass; it does not grant the
// model permission to replace curated content.
func (d *Distiller) DistillForced(ctx context.Context, wsID, projID pgtype.UUID) (Result, error) {
	return d.run(ctx, wsID, projID)
}

func (d *Distiller) run(ctx context.Context, wsID, projID pgtype.UUID) (Result, error) {
	state, err := d.Store.GetProjectMemoryState(ctx, projID)
	hasState := err == nil
	if err != nil && !isNoRows(err) {
		return Result{}, err
	}
	if hasState && state.State == "distilling" {
		return Result{}, ErrAlreadyRunning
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
	// A cursor that already covers the timeline means a manual click has no
	// new facts to consume. Leave the human-owned document untouched and let
	// the API report that clean no-op instead of spending tokens on it.
	if len(events) == 0 {
		if _, docErr := d.Store.GetProjectOverviewDoc(ctx, projID); docErr == nil {
			return Result{
				Cursor:         cursor,
				EventsConsumed: 0,
				NoNewEvents:    true,
				Protected:      false,
				ContentChanged: false,
			}, nil
		} else if !isNoRows(docErr) {
			return Result{}, docErr
		}
	}
	decisions, err := d.Store.ListProjectDecisions(ctx, db.ListProjectDecisionsParams{
		ProjectID:   projID,
		WorkspaceID: wsID,
	})
	if err != nil {
		return Result{}, err
	}

	existing, docErr := d.Store.GetProjectOverviewDoc(ctx, projID)
	hasDoc := docErr == nil
	if docErr != nil && !isNoRows(docErr) {
		return Result{}, docErr
	}
	// A member-written revision, or an explicit manual-override state, means
	// the document contains human curation. Forced generation may still run,
	// but only as an additive update below the protected content.
	// CreatedByType also catches a project memory that began as a human
	// skeleton and has since had an AI-only revision: that skeleton still
	// represents human curation, so it must remain protected.
	protected := hasDoc && (existing.CreatedByType == "member" || existing.UpdatedByType == "member" || (hasState && state.State == "manual_override"))

	system, user := systemPrompt(), userPrompt(events, decisions)
	if protected {
		system, user = manualSystemPrompt(), userPrompt(events, decisions)
	}
	raw, err := d.Chat(ctx, system, user)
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
	switch {
	case hasDoc:
		nextContent := content
		if protected {
			nextContent = appendManualMemoryUpdate(existing.Content, content)
		}
		row, updateErr := d.Store.UpdateProjectOverviewDocContent(ctx, db.UpdateProjectOverviewDocContentParams{
			ID:            existing.ID,
			ProjectID:     projID,
			Content:       nextContent,
			UpdatedByType: "agent",
			UpdatedByID:   agentID,
		})
		if updateErr != nil {
			return Result{}, updateErr
		}
		updatedDoc = row
	case isNoRows(docErr):
		doc, createErr := d.Store.CreateProjectOverviewDoc(ctx, db.CreateProjectOverviewDocParams{
			WorkspaceID:   wsID,
			ProjectID:     projID,
			Title:         "project-overview",
			Content:       content,
			CreatedByType: "agent",
			CreatedByID:   agentID,
		})
		if createErr != nil {
			return Result{}, createErr
		}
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
	default:
		return Result{}, docErr
	}

	_, err = d.Store.UpsertProjectMemoryState(ctx, db.UpsertProjectMemoryStateParams{
		ProjectID:       projID,
		WorkspaceID:     wsID,
		CursorCreatedAt: nullTime(newCursor, !newCursor.IsZero()),
		State: nullText(func() string {
			if protected {
				return "manual_override"
			}
			return "idle"
		}()),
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
		Protected:      protected,
		ContentChanged: true,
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
