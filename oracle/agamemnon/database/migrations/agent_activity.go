package migrations

import "context"

func agentActivity(ctx context.Context) error {
	return statements(ctx, `ALTER TABLE mcp_sessions ADD COLUMN activity_tool TEXT
        CHECK(activity_tool IN ('find_available_work','create_card','update_card','claim_card','move_card','report_blocker','post_handoff','post_comment','list_assignees','request_assignment','assign_card'))`)
}
