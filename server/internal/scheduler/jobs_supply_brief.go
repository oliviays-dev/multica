package scheduler

import (
	"context"
	"time"

	"github.com/multica-ai/multica/server/internal/supplybrief"
)

const JobNameSupplyBriefRefresh = "supply_brief_refresh"

// SupplyBriefRefreshJob prepares one deterministic Brief per workbench and
// local day after 07:30. The unique brief_run index makes repeated scans and
// overlapping scheduler leases harmless.
func SupplyBriefRefreshJob(service *supplybrief.Service) JobSpec {
	return JobSpec{
		Name:              JobNameSupplyBriefRefresh,
		Cadence:           15 * time.Minute,
		CatchUpMode:       CatchUpLatestOnly,
		CatchUpWindow:     time.Hour,
		RunTimeout:        10 * time.Minute,
		StaleTimeout:      15 * time.Minute,
		HeartbeatInterval: 30 * time.Second,
		AllowStaleReentry: true,
		MaxAttempts:       3,
		RetryBackoff:      []time.Duration{time.Minute, 5 * time.Minute},
		Scopes:            StaticScopes(ScopeGlobal),
		Handler: func(ctx context.Context, in HandlerInput) (HandlerResult, error) {
			generated, err := service.RefreshDue(ctx, in.PlanTime)
			if err != nil {
				return HandlerResult{}, err
			}
			return HandlerResult{
				RowsAffected: int64(generated),
				Result:       map[string]any{"generated": generated},
			}, nil
		},
	}
}
