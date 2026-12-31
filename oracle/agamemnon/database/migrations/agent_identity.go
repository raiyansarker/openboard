package migrations

import "context"

func agentIdentity(ctx context.Context) error {
	return statements(ctx,
		`ALTER TABLE mcp_clients ADD COLUMN publisher TEXT`,
		`ALTER TABLE mcp_clients ADD COLUMN publisher_key TEXT`,
		`ALTER TABLE mcp_clients ADD COLUMN bound_challenge TEXT`,
		`ALTER TABLE mcp_clients ADD COLUMN attest_until INTEGER`,
		`CREATE UNIQUE INDEX mcp_attested_attempt ON mcp_clients(bound_challenge) WHERE bound_challenge IS NOT NULL`,
		`CREATE INDEX mcp_by_client ON mcp_grants(client_id)`,
		`CREATE TRIGGER revoke_deleted_client AFTER DELETE ON mcp_clients BEGIN
			DELETE FROM mcp_grants WHERE client_id=OLD.id;
		END`,
		`CREATE TRIGGER revoke_changed_client AFTER UPDATE OF name,redirect_uri,publisher,publisher_key,bound_challenge ON mcp_clients BEGIN
			DELETE FROM mcp_grants WHERE client_id=OLD.id;
		END`)
}
