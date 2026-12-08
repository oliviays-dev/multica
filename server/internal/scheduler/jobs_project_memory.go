package scheduler

import (
	"context"
	"log/slog"
	"time"

	"github.com/multica-ai/multica/server/internal/projectmemory"
	db "github.com/multica-ai/multica/server/pkg/db/generated"
)

// JobNameProjectMemoryDistill is the canonical name used in audit rows.
const JobNameProjectMemoryDistill = "project_memory_distill"

const (
	// The daily fallback complements the GUI button and future event-driven
	// triggers. Batching keeps an active workspace from producing an LLM call
	// on every small timeline change.
	projectMemoryDistillBatchSize = 10
	projectMemoryDistillMinEvents = 5
)

// ProjectMemoryDistillJob distills projects whose cursor has fallen behind
// their timeline. Human-curated memories are safe here: the distiller appends
// an additive delta instead of replacing manual corrections.
func ProjectMemoryDistillJob(queries *db.Queries, chat projectmemory.ChatFunc) JobSpec {
	return JobSpec{
		Name:              JobNameProjectMemoryDistill,
		Cadence:           24 * time.Hour,
		CatchUpMode:       CatchUpLatestOnly,
		CatchUpWindow:     7 * 24 * time.Hour,
		RunTimeout:        10 * time.Minute,
		StaleTimeout:      15 * time.Minute,
		HeartbeatInterval: 30 * time.Second,
		AllowStaleReentry: true,
		MaxAttempts:       3,
		RetryBackoff:      []time.Duration{time.Minute, 5 * time.Minute},
		Scopes:            StaticScopes(ScopeGlobal),
		Handler:           makeProjectMemoryDistillHandler(queries, chat),
	}
}

func makeProjectMemoryDistillHandler(queries *db.Queries, chat projectmemory.ChatFunc) Handler {
	return func(ctx context.Context, in HandlerInput) (HandlerResult, error) {
		if chat == nil {
			return HandlerResult{Result: map[string]any{"status": "llm_disabled"}}, nil
		}
		candidates, err := queries.ListProjectMemoryDistillCandidates(ctx, db.ListProjectMemoryDistillCandidatesParams{
			Limit:     projectMemoryDistillBatchSize,
			MinEvents: projectMemoryDistillMinEvents,
		})
		if err != nil {
			return HandlerResult{}, err
		}

		distiller := &projectmemory.Distiller{Store: queries, Chat: chat, MaxEvents: 200}
		updated := int64(0)
		var failures []string
		for _, candidate := range candidates {
			_, err := distiller.Distill(ctx, candidate.WorkspaceID, candidate.ProjectID)
			if err != nil {
				// A single unavailable model response must not prevent the
				// other projects from reaching the same daily fallback.
				slog.Warn("project memory scheduled distill failed",
					"project_id", candidate.ProjectID.String(),
					"error", err)
				failures = append(failures, candidate.ProjectID.String())
				continue
			}
			updated++
			if in.Heartbeat != nil {
				if err := in.Heartbeat(ctx); err != nil {
					return HandlerResult{RowsAffected: updated}, err
				}
			}
		}
		return HandlerResult{
			RowsAffected: updated,
			Result: map[string]any{
				"candidates": len(candidates),
				"updated":    updated,
				"failed":     failures,
			},
		}, nil
	}
}
