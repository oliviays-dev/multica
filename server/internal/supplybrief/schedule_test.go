package supplybrief

import (
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
)

func TestBriefRefreshDueUsesLocal0730(t *testing.T) {
	shanghai, _ := time.LoadLocation("Asia/Shanghai")
	if briefRefreshDue(time.Date(2026, 12, 7, 23, 29, 0, 0, time.UTC), shanghai) {
		t.Fatal("07:29 Asia/Shanghai should not be due")
	}
	if !briefRefreshDue(time.Date(2026, 12, 7, 23, 30, 0, 0, time.UTC), shanghai) {
		t.Fatal("07:30 Asia/Shanghai should be due")
	}
}

func TestViewerLocationDefaultsToShanghai(t *testing.T) {
	loc, timezone := viewerLocation(pgtype.Text{})
	if timezone != DefaultTimezone || loc.String() != DefaultTimezone {
		t.Fatalf("location = %s/%s, want %s", timezone, loc, DefaultTimezone)
	}
}
