package scheduler

import (
	"testing"
	"time"

	"github.com/multica-ai/multica/server/internal/supplybrief"
)

func TestSupplyBriefRefreshJobUsesQuarterHourGlobalLease(t *testing.T) {
	job := SupplyBriefRefreshJob(&supplybrief.Service{})
	if job.Name != JobNameSupplyBriefRefresh {
		t.Fatalf("name = %q", job.Name)
	}
	if job.Cadence != 15*time.Minute {
		t.Fatalf("cadence = %s, want 15m", job.Cadence)
	}
	scopes, err := job.Scopes(t.Context(), time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if len(scopes) != 1 || scopes[0] != ScopeGlobal {
		t.Fatalf("scopes = %+v, want global", scopes)
	}
	if err := job.validate(); err != nil {
		t.Fatalf("invalid job spec: %v", err)
	}
}
