package commands

import (
	"context"
	"errors"

	"app/services"
	laravel "go.laravel.com"
	"go.laravel.com/console"
	"go.laravel.com/db"
)

// MCPAccess applies to every API process using this database.
type MCPAccess struct{}

func (*MCPAccess) Name() string        { return "mcp:access" }
func (*MCPAccess) Description() string { return "Show, disable and revoke, or re-enable MCP access" }
func (*MCPAccess) Arguments() []laravel.Argument {
	return []laravel.Argument{{Name: "mode", Description: "status, disable or enable"}}
}

func (*MCPAccess) Run(ctx context.Context, c *console.Console) error {
	mode := "status"
	if len(c.Args) > 0 {
		mode = c.Args[0]
	}
	switch mode {
	case "status":
		enabled, err := db.SelectOne[bool](ctx, "SELECT enabled FROM mcp_access WHERE id=1")
		if err != nil {
			return err
		}
		c.Infof("MCP enabled in this database: %t. API origin configured: %t.", enabled, services.From(ctx).MCPOrigin != "")
		return nil
	case "disable", "enable":
	default:
		return errors.New("choose status, disable or enable")
	}
	err := db.Transaction(ctx, func(ctx context.Context) error {
		if _, err := db.SelectOne[int](ctx, "UPDATE mcp_access SET enabled=? WHERE id=1 RETURNING id", mode == "enable"); err != nil {
			return err
		}
		if mode == "disable" {
			_, err := db.Exec(ctx, "DELETE FROM mcp_grants")
			return err
		}
		return nil
	})
	if err != nil {
		return err
	}
	services.From(ctx).Live.Reauthorize()
	if mode == "disable" {
		c.Successf("MCP disabled. All grant credentials, sessions and pending requests were revoked.")
	} else {
		c.Successf("MCP enabled for configured servers. Revoked grants stay revoked.")
	}
	return nil
}
