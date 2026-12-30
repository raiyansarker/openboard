package media

import (
	"context"
	"time"

	"go.laravel.com/config"
	"go.laravel.com/storage"
)

// LinkLifetime outlives a board a person leaves open, for a disk whose files
// have no permanent address.
const LinkLifetime = 12 * time.Hour

// Link is where a browser fetches a stored object. The bytes never travel
// through this process: a disk with a public base — AWS_URL for a bucket, or a
// served local mount — answers a permanent address, and a private disk answers
// a signature minted when it is read, so a row never holds an expired link.
func Link(ctx context.Context, key string) (string, error) {
	disk := storage.From(ctx)
	if publicBase(ctx) {
		return disk.URL(ctx, key)
	}
	return disk.TemporaryURL(ctx, key, LinkLifetime)
}

// publicBase reports whether the default disk can answer a permanent link.
// Ask the configuration rather than the disk: an S3 disk with no public base
// still builds a URL from its bucket, and an unsigned read of an R2 endpoint
// answers 400.
func publicBase(ctx context.Context) bool {
	files := config.From(ctx).Filesystems
	switch disk := files.Disks[files.Default].(type) {
	case config.S3Disk:
		return disk.URL != ""
	case config.CloudDisk:
		return disk.URL != ""
	case config.LocalDisk:
		return disk.Public && disk.Mount != ""
	}
	return false
}
