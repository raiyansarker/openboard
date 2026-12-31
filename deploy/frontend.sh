#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${APP_HOST:?Set APP_HOST to the frontend hostname}"
: "${API_HOST:?Set API_HOST to the tunnel hostname}"
for host in "$APP_HOST" "$API_HOST"; do
  [[ "$host" =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ ]] || exit 2
done
[[ "$APP_HOST" != "$API_HOST" ]] || exit 2
(
  cd oracle/odysseus
  bun install --frozen-lockfile
  VITE_API_URL='' bun run build
  cp dist/client/_shell.html dist/client/index.html
)
config=$(mktemp deploy/wrangler.XXXXXXXX)
trap 'rm -f "$config" "$config.json"' EXIT
cat > "$config.json" <<JSON
{
  "name": "openboard-frontend",
  "main": "worker.mjs",
  "compatibility_date": "2026-10-01",
  "workers_dev": false,
  "preview_urls": false,
  "routes": [{ "pattern": "$APP_HOST", "custom_domain": true }],
  "vars": { "API_ORIGIN": "https://$API_HOST" },
  "assets": {
    "directory": "../oracle/odysseus/dist/client",
    "binding": "ASSETS",
    "not_found_handling": "single-page-application",
    "run_worker_first": ["/api", "/api/*", "/storage/*", "/oauth/*", "/mcp", "/mcp/*", "/.well-known/*", "/up"]
  }
}
JSON
bunx wrangler@4.176.1 deploy --config "$config.json" "$@"
