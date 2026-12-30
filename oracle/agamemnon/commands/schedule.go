package commands

import (
	"context"

	"go.laravel.com/schedule"
)

func Schedule(ctx context.Context, s *schedule.Schedule) {
	s.Command("inspire").Hourly()
	// Digests are due at 09:00 in each recipient's own zone, so a minute is
	// the finest granularity that matters.
	s.Command("digests:send").EveryMinute()
}
