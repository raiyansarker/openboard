package seeders

import (
	"context"
	"errors"
	laravel "go.laravel.com"
	"go.laravel.com/db"
	"go.laravel.com/hash"
	"os"
)

var All = []laravel.Seeder{{Name: "database", Run: database}}

func database(ctx context.Context) error {
	email, password := os.Getenv("AGAMEMNON_EMAIL"), os.Getenv("AGAMEMNON_PASSWORD")
	if email == "" || len(password) < 12 {
		return errors.New("set AGAMEMNON_EMAIL and AGAMEMNON_PASSWORD (at least 12 characters)")
	}
	digest, err := hash.Make(ctx, password)
	if err != nil {
		return err
	}
	return db.Transaction(ctx, func(ctx context.Context) error {
		user, err := db.SelectOne[int64](ctx, `INSERT INTO users(name,email,password,created_at,updated_at)
 VALUES ('Developer',?,?,now(),now()) RETURNING id`, email, digest)
		if err != nil {
			return err
		}
		_, err = db.Exec(ctx, `WITH team AS (INSERT INTO organizations(name) VALUES ('OpenBoard') RETURNING id)
 INSERT INTO memberships(user_id,organization_id,role,active) SELECT ?,id,'owner',true FROM team`, user)
		return err
	})
}
