// Package migrations builds the SQLite database for Open Board.
package migrations

import (
	"context"

	"go.laravel.com/db"
)

// SQLite ignores length limits on varchar. Enforce the lowercase Crockford
// alphabet used by str.ULID and its 48-bit timestamp at the storage boundary.
const primaryID = `id TEXT NOT NULL PRIMARY KEY CHECK(
    length(id)=26 AND substr(id,1,1) GLOB '[0-7]'
    AND id NOT GLOB '*[^0123456789abcdefghjkmnpqrstvwxyz]*'
)`

func statements(ctx context.Context, sql ...string) error {
	for _, statement := range sql {
		if _, err := db.Exec(ctx, statement); err != nil {
			return err
		}
	}
	return nil
}

var All = []db.Migration{
	{Name: "0001_01_01_000000_create_users_table", Run: createUsersTable},
	{Name: "0001_01_01_000001_create_sessions_table", Run: createSessionsTable},
	{Name: "0001_01_01_000002_create_cache_table", Run: createCacheTable},
	{Name: "0001_01_01_000003_create_jobs_table", Run: createJobsTable},
	{Name: "2026_12_30_000001_create_accounts", Run: createAccounts},
	{Name: "2026_12_30_000002_create_memberships", Run: createMemberships},
	{Name: "2026_12_30_000003_protect_roster", Run: protectRoster},
	{Name: "2026_12_30_000004_create_workspace", Run: createWorkspace},
	{Name: "2026_12_30_000005_live_boards", Run: liveBoards},
	{Name: "2026_12_30_000006_card_details", Run: cardDetails},
	{Name: "2026_12_30_000007_card_documents", Run: cardDocuments},
	{Name: "2026_12_30_000008_card_discussions", Run: cardDiscussions},
	{Name: "2026_12_30_000009_board_publications", Run: publishing},
	{Name: "2026_12_30_000010_board_guests", Run: guestAccess},
	{Name: "2026_12_30_000011_profiles", Run: profiles},
	{Name: "2026_12_30_000012_board_chat", Run: boardChat},
	{Name: "2026_12_30_000013_notifications", Run: notifications},
	{Name: "2026_12_30_000014_board_photos", Run: boardPhotos},
	{Name: "2026_12_30_000015_mail", Run: mail},
	{Name: "2026_12_31_000001_detach_sessions", Run: detachSessions},
	{Name: "2026_12_31_000002_former_assignments", Run: formerAssignments},
	{Name: "2026_12_31_000003_media_disk", Run: mediaDisk},
	{Name: "2026_12_31_000004_mcp", Run: agents},
	{Name: "2026_12_31_000005_agent_sessions", Run: agentSessions},
	{Name: "2026_12_31_000006_agent_comments", Run: agentComments},
	{Name: "2026_12_31_000007_agent_blockers", Run: agentBlockers},
	{Name: "2026_12_31_000008_agent_activity", Run: agentActivity},
	{Name: "2026_12_31_000009_agent_identity", Run: agentIdentity},
	{Name: "2026_12_31_000010_agent_pending", Run: agentPending},
	{Name: "2026_12_31_000011_agent_assignments", Run: agentAssignments},
	{Name: "2026_12_31_000012_card_archive", Run: cardArchive},
	{Name: "2026_12_31_000013_agent_access", Run: agentAccess},
	{Name: "2026_12_31_000014_individual_archive", Run: individualArchive},
	{Name: "2026_12_31_000015_card_assignees", Run: cardAssignees},
	{Name: "2026_12_31_000016_agent_boards", Run: agentBoards},
	{Name: "2027_01_01_000001_provider_avatars", Run: providerAvatars},
}
