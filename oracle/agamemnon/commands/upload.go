package commands

import (
	"context"
	"strconv"

	"go.laravel.com/console"
	"go.laravel.com/db"
	"go.laravel.com/storage"
)

// Upload moves images that were stored in the database onto the storage disk,
// so a deployment that predates the disk keeps its pictures and stops carrying
// them in every backup. Running it again only picks up rows it has not moved.
type Upload struct{}

func (*Upload) Name() string        { return "media:upload" }
func (*Upload) Description() string { return "Move stored images onto the storage disk" }

func (*Upload) Run(ctx context.Context, c *console.Console) error {
	disk := storage.From(ctx)
	type image struct {
		ID   string
		Data []byte
	}
	moved := 0
	for _, table := range []string{"photos", "board_covers"} {
		rows, err := db.Select[image](ctx, `SELECT id,data FROM `+table+`
            WHERE data IS NOT NULL AND url IS NULL ORDER BY id`)
		if err != nil {
			return err
		}
		for _, entry := range rows {
			key := table + "/" + entry.ID
			if err := disk.Put(ctx, key, entry.Data); err != nil {
				return err
			}
			link, err := disk.URL(ctx, key)
			if err != nil {
				return err
			}
			if _, err := db.Exec(ctx, `UPDATE `+table+` SET key=?,url=?,data=NULL WHERE id=?`,
				key, link, entry.ID); err != nil {
				return err
			}
			moved++
		}
	}
	c.Line("Moved " + strconv.Itoa(moved) + " images onto the disk.")
	return nil
}
