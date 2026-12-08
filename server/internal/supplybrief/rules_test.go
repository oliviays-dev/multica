package supplybrief

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	db "github.com/multica-ai/multica/server/pkg/db/generated"
)

func TestIssueRulesCoverOverdueAssignedAndFollowWeighting(t *testing.T) {
	now := time.Date(2026, 12, 8, 10, 0, 0, 0, time.UTC)
	loc, _ := time.LoadLocation("Asia/Shanghai")
	projectID := mustUUID(uuid.NewString())
	issueID := mustUUID(uuid.NewString())
	userID := uuid.NewString()
	facts := []projectFacts{{
		Project:     db.Project{ID: projectID, Title: "Supply launch", Status: "in_progress"},
		Subscribed:  true,
		IssuePrefix: "SUP",
		Issues: []db.ListSupplyBriefIssuesRow{{
			ID: issueID, ProjectID: projectID, Title: "Secure capacity", Status: "todo",
			Priority: "urgent", Number: 42,
			DueDate:      pgtype.Date{Time: time.Date(2026, 12, 7, 0, 0, 0, 0, time.UTC), Valid: true},
			UpdatedAt:    pgtype.Timestamptz{Time: now.Add(-time.Hour), Valid: true},
			AssignedToMe: pgtype.Bool{Bool: true, Valid: true},
			Subscribed:   pgtype.Bool{Bool: true, Valid: true},
		}},
	}}
	items := buildCandidates(facts, MetricSnapshot{}, userID, now, loc, "en")
	var due, todo bool
	for _, item := range items {
		if item.RuleID == "issue_due_soon" {
			due = item.Priority == "P0" && item.RuleScore >= 100
		}
		if item.RuleID == "issue_my_work" {
			todo = item.Kind == "todo" && item.RuleScore >= 80
		}
	}
	if !due {
		t.Fatalf("overdue urgent task missing P0 follow-weighted exception: %+v", items)
	}
	if !todo {
		t.Fatalf("assigned task missing follow-weighted todo: %+v", items)
	}
}

func TestGoalExtractionDoesNotInventAGoal(t *testing.T) {
	if got := goalFrom("# Background\nNo target here."); got != "" {
		t.Fatalf("goal = %q, want empty", got)
	}
	if got := goalFrom("## Goal\nReach 95% OTIF."); got != "Reach 95% OTIF." {
		t.Fatalf("goal = %q", got)
	}
}

func TestContentChangesIncreaseVersion(t *testing.T) {
	first := makeRuleItem(nil, nil, "progress", "P2", "memory", "doc", "1", "Title", "Original", nil, nil, nil, 1, nil)
	second := makeRuleItem(nil, nil, "progress", "P2", "memory", "doc", "1", "Title", "Changed", nil, nil, nil, 1, nil)
	if first.ContentHash == second.ContentHash {
		t.Fatal("content hash did not change")
	}
}

func TestLLMRewriteNumbersMustComeFromFacts(t *testing.T) {
	facts := `{"summary":"OTIF is 92.5% against a target of 95%."}`
	if !numbersTraceable("OTIF is 92.5% and the target is 95%.", facts) {
		t.Fatal("traceable numbers were rejected")
	}
	if numbersTraceable("OTIF is 83% and the target is 95%.", facts) {
		t.Fatal("fabricated number was accepted")
	}
}

func TestLLMRewriteIdentifiersMustComeFromFacts(t *testing.T) {
	facts := `{"identifier":"SUP-42","project_id":"11111111-1111-4111-8111-111111111111"}`
	if !referencesTraceable("SUP-42 uses project 11111111-1111-4111-8111-111111111111.", facts) {
		t.Fatal("traceable identifiers were rejected")
	}
	if referencesTraceable("SUP-99 belongs to 22222222-2222-4222-8222-222222222222.", facts) {
		t.Fatal("fabricated identifiers were accepted")
	}
}

func mustUUID(value string) pgtype.UUID {
	var id pgtype.UUID
	if err := id.Scan(value); err != nil {
		panic(err)
	}
	return id
}
