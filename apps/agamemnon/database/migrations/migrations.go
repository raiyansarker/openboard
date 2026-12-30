package migrations

import "go.laravel.com/db"

var All = []db.Migration{
	{Name: "0001_01_01_000000_create_users_table", Run: createUsersTable},
	{Name: "0001_01_01_000001_create_sessions_table", Run: createSessionsTable},
	{Name: "0001_01_01_000002_create_cache_table", Run: createCacheTable},
	{Name: "0001_01_01_000003_create_jobs_table", Run: createJobsTable},
	{Name: "2026_12_30_000001_create_workspace", Run: createWorkspace},
	{Name: "2026_12_30_000002_create_accounts", Run: createAccounts},
	{Name: "2026_12_30_000003_identify_memberships", Run: identifyMemberships},
	{Name: "2026_12_30_000004_protect_roster", Run: protectRoster},
	{Name: "2026_12_30_000005_live_boards", Run: liveBoards},
}
