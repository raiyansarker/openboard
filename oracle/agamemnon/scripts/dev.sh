#!/usr/bin/env sh
# Runs everything a request cannot start: the HTTP server, the queue worker that
# sends email, and the scheduler that sends the digests. Ctrl+C stops all three.
#
# Vite is not started here: the client lives in odysseus and runs `npm run dev`
# there. Run one process on its own with `npm run dev:server`, `dev:queue` or
# `dev:schedule`.
set -eu

cd "$(dirname "$0")/.."

# One build serves all three processes. The binary answers a signal itself,
# which `go run` does not pass on to the program it started, so a stopped script
# would leave workers running.
tmp="${TMPDIR:-/tmp}"
binary="${tmp%/}/openboard-dev-$$"
go build -o "$binary" .

pids=""
start() {
	"$binary" "$@" &
	pids="$pids $!"
}

stop() {
	trap - EXIT INT TERM
	for pid in $pids; do
		kill -TERM "$pid" 2>/dev/null || true
	done
	wait 2>/dev/null || true
	rm -f "$binary"
}

trap stop EXIT INT TERM

start serve
start queue:work
start schedule:work

# Stop the rest as soon as one process ends, so a server that cannot bind its
# port does not leave a worker running in a terminal that looks healthy.
while :; do
	for pid in $pids; do
		kill -0 "$pid" 2>/dev/null || exit 1
	done
	sleep 1
done
