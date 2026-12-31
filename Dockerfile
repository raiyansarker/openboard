# syntax=docker/dockerfile:1

# The client is a static build; the API serves it from its public directory.
FROM oven/bun:1.5.0 AS bun
FROM node:24-bookworm-slim AS client
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
COPY oracle/odysseus/package.json oracle/odysseus/bun.lock ./
RUN bun install --frozen-lockfile
COPY oracle/odysseus/ ./
# Keep the prerender server and its localhost fetch on the same address family.
RUN NODE_OPTIONS=--dns-result-order=ipv4first bun run build

FROM golang:1.27 AS api
WORKDIR /src
COPY oracle/agamemnon/go.mod oracle/agamemnon/go.sum ./
RUN go mod download
COPY oracle/agamemnon/ ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/agamemnon .

FROM debian:12-slim AS api-only
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --create-home --uid 10001 app \
    && mkdir -p /app/storage /app/public \
    && chown -R app:app /app
COPY --from=api /out/agamemnon /app/agamemnon

USER app
WORKDIR /app
ENV SERVER_HOST=0.0.0.0 \
    APP_ENV=production \
    APP_URL=http://localhost:8000 \
    DATABASE_URL=sqlite:storage/database.sqlite \
    SESSION_DRIVER=cookie
EXPOSE 8000
VOLUME ["/app/storage"]
HEALTHCHECK --interval=20s --timeout=5s --start-period=15s --retries=5 \
    CMD curl -fsS http://localhost:8000/up || exit 1
# Both images run the same migrations and API.
CMD ["sh", "-c", "/app/agamemnon migrate --force && exec /app/agamemnon serve"]

# Keep the combined image as the default for self-hosting.
FROM api-only AS full
COPY --from=client /app/dist/client/ /app/public/
