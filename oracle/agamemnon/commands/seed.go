package commands

import (
	"context"
	"encoding/json"
	"errors"

	"go.laravel.com/config"
	"go.laravel.com/console"
	"go.laravel.com/db"
	"go.laravel.com/str"
)

// Seed creates the people and teams the UI suite signs in as. The specs act as
// many people at once, so this has to exist before any of them can run. It is
// local only: it writes fixture accounts with verified addresses.
type Seed struct{}

func (*Seed) Name() string { return "seed:e2e" }

func (*Seed) Description() string {
	return "Create the accounts and teams the UI suite signs in as"
}

// The slugs are part of the contract: a spec navigates to
// /organizations/one/settings, and the page resolves the handle to the team.
var seedTeams = []struct{ slug, name string }{
	{"one", "Stone"},
	{"two", "Ocean"},
	{"three", "Arc Studio"},
	{"four", "Cedar"},
	{"policy", "Policy"},
	{"sharing", "Sharing"},
}

var cover = map[string]string{"peer": "bloom", "links": "orbit", "directory": "weave"}

// Two members deliberately share a name, so presence and reaction identity are
// observable. An unverified account must never reach a team.
var seedPeople = map[string]struct {
	name     string
	verified bool
	teams    map[string]string
}{
	"sharingowner":    {"Remy", true, map[string]string{"sharing": "owner"}},
	"sharingadmin":    {"Lou", true, map[string]string{"sharing": "admin"}},
	"joiner":          {"Aubrey", true, map[string]string{}},
	"pending":         {"Kai", true, map[string]string{}},
	"late":            {"Finn", true, map[string]string{}},
	"unverifiedadmin": {"Quinn", false, map[string]string{"sharing": "admin"}},
	"visitor":         {"Nora Guest", true, map[string]string{}},
	"unverified":      {"Emery", false, map[string]string{}},
	"contributor":     {"Casey", true, map[string]string{}},
	"boardonly":       {"Rowan", true, map[string]string{}},
	"outside":         {"Mina", true, map[string]string{"sharing": "member"}},
	"policyOwner":     {"Lee", true, map[string]string{"policy": "owner"}},
	"policyAdmin":     {"Sam", true, map[string]string{"policy": "admin"}},
	"policyMember":    {"Lee", true, map[string]string{"policy": "member"}},
	"member":          {"Robin", true, map[string]string{"one": "owner"}},
	"first":           {"Taylor", true, map[string]string{}},
	"profile":         {"Robin Hillard", true, map[string]string{"one": "owner"}},
	"settings":        {"Maya Chen", true, map[string]string{"one": "owner", "two": "member"}},
	"invited":         {"Noor Ali", true, map[string]string{}},
	"directory":       {"Avery Lane", true, map[string]string{"one": "member", "three": "owner"}},
	"departing":       {"Eli Baker", true, map[string]string{"one": "member"}},
	"peer":            {"Robin", true, map[string]string{"one": "member", "three": "member"}},
	"links":           {"Noah Park", true, map[string]string{"one": "member", "four": "owner"}},
}

// Result is what the UI suite needs to know after seeding: the handle of each
// team, and the expired guest invite the invitation spec opens.
type Result struct {
	Teams   map[string]string `json:"teams"`
	Expired GuestPair         `json:"expired"`
}

type GuestPair struct {
	Board string `json:"board"`
	Key   string `json:"key"`
}

func (*Seed) Run(ctx context.Context, c *console.Console) error {
	if config.From(ctx).App.Env == config.Production {
		return errors.New("seed:e2e creates fixture accounts, so it will not run in production")
	}
	emails := make([]string, 0, len(seedPeople))
	for key := range seedPeople {
		emails = append(emails, key+"@example.com")
	}
	err := db.Transaction(ctx, func(ctx context.Context) error {
		// Deleting the team removes its boards, guests and memberships through
		// the foreign keys, and the owner guard allows it because the team is
		// already gone when the memberships follow.
		if _, err := db.Exec(ctx, `DELETE FROM organizations WHERE slug IN
            ('one','two','three','four','policy','sharing')`); err != nil {
			return err
		}
		for _, email := range emails {
			if _, err := db.Exec(ctx, `DELETE FROM users WHERE email=?`, email); err != nil {
				return err
			}
		}
		teams := map[string]string{}
		for _, team := range seedTeams {
			id := str.ULID()
			teams[team.slug] = id
			if _, err := db.Exec(ctx, `INSERT INTO organizations(id,name,slug) VALUES (?,?,?)`, id, team.name, team.slug); err != nil {
				return err
			}
		}
		for key, person := range seedPeople {
			email := key + "@example.com"
			picture := cover[key]
			if picture == "" {
				picture = "tide"
			}
			verified := "NULL"
			if person.verified {
				verified = "CURRENT_TIMESTAMP"
			}
			user := str.ULID()
			if _, err := db.Exec(ctx, `INSERT INTO users(id,name,email,email_verified_at,password,created_at,updated_at,image)
                VALUES (?,?,?,`+verified+`,'',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,?)`,
				user, person.name, email, "/covers/"+picture+".svg"); err != nil {
				return err
			}
			for slug, role := range person.teams {
				if _, err := db.Exec(ctx, `INSERT INTO memberships(id,user_id,organization_id,role) VALUES (?,?,?,?)`,
					str.ULID(), user, teams[slug], role); err != nil {
					return err
				}
			}
		}
		// An invitation that has already expired, opened by the late spec.
		board := str.ULID()
		if _, err := db.Exec(ctx, `INSERT INTO boards(id,organization_id,title,created_at,updated_at)
            VALUES (?,?,'Late invitation',0,0)`, board, teams["sharing"]); err != nil {
			return err
		}
		guest := str.ULID()
		if _, err := db.Exec(ctx, `INSERT INTO board_guests(id,board_id,email,role,inviter_id,expires_at)
            SELECT ?,?,'late@example.com','editor',m.id,1 FROM memberships m
            WHERE m.organization_id=? AND m.role='owner' LIMIT 1`, guest, board, teams["sharing"]); err != nil {
			return err
		}
		line, err := json.Marshal(Result{Teams: teams, Expired: GuestPair{Board: board, Key: guest}})
		if err != nil {
			return err
		}
		c.Line(string(line))
		return nil
	})
	return err
}
