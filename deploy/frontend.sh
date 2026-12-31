#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../oracle/odysseus"
bun install --frozen-lockfile
# The Worker handles /api on the page origin, including OAuth callbacks.
VITE_API_URL='' bun run build
cp dist/client/_shell.html dist/client/index.html
