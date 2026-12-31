package main

import (
	// Embed the timezone database so a digest zone resolves in a
	// container image that ships no zoneinfo.
	_ "time/tzdata"

	laravel "go.laravel.com"

	"app/bootstrap"
)

func main() {
	laravel.Run(bootstrap.Options())
}
