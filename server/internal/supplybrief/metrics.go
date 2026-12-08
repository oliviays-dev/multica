package supplybrief

import (
	"context"
	"time"
)

type MetricInput struct {
	WorkspaceID  string
	ViewerID     string
	ProjectIDs   []string
	WindowStart  time.Time
	WindowEnd    time.Time
	ViewerLocale string
}

type SupplyMetricProvider interface {
	Snapshot(context.Context, MetricInput) (MetricSnapshot, error)
}

type unavailableMetricProvider struct{}

func (unavailableMetricProvider) Snapshot(context.Context, MetricInput) (MetricSnapshot, error) {
	message := "No supply metric provider is configured."
	return MetricSnapshot{
		Available: false,
		Provider:  "unavailable",
		Message:   &message,
		Items:     []Metric{},
	}, nil
}

// FixtureProvider is available only to tests and explicit local demos. It is
// never selected by the production provider defaults.
type FixtureProvider struct {
	Items []Metric
}

func (p FixtureProvider) Snapshot(context.Context, MetricInput) (MetricSnapshot, error) {
	now := time.Now().UTC()
	return MetricSnapshot{
		Available: true,
		Provider:  "fixture",
		FetchedAt: &now,
		Items:     append([]Metric(nil), p.Items...),
	}, nil
}
