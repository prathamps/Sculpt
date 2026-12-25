# Deployment

Sculpt ships three supported paths. All of them run the same code; pick by how much infrastructure you want to manage.

## 1. Single-host Docker Compose (simplest)

Runs Postgres, Redis, the API and the web UI on one machine:

```bash
JWT_SECRET=$(openssl rand -hex 32) docker compose -f docker-compose.selfhost.yml up -d --build
```

- Web UI: `http://localhost:3000`, API: `http://localhost:3001`
- Those ports are published on the host's loopback address only. Put a TLS reverse proxy in front (the `tls` profile does this), or set `BIND_ADDRESS=0.0.0.0` to expose them directly and accept unencrypted traffic
- Database migrations run automatically when the API container starts
- Uploads persist in the `sculpt_uploads` volume; the database in `sculpt_pgdata`

For a public deployment set `FRONTEND_URL` and `API_URL` to your real origins (e.g. behind a reverse proxy such as Caddy or nginx with TLS) and pass a strong `POSTGRES_PASSWORD`:

```bash
JWT_SECRET=... POSTGRES_PASSWORD=... \
FRONTEND_URL=https://sculpt.example.com API_URL=https://api.sculpt.example.com \
docker compose -f docker-compose.selfhost.yml up -d --build
```

Because `NEXT_PUBLIC_*` values are baked into the web bundle at build time, rebuild the `web` image after changing `API_URL`.

## 2. Managed platforms (Railway + Vercel)

The setup this repository's CI is designed around:

- **API on Railway** — `apps/api/railway.toml` configures the build (`npm install && npx prisma generate && npm run build`) and start (`npx prisma migrate deploy && npm start`). Add a Postgres and Redis service, then set the env vars below.
- **Web on Vercel** — import the repo, set the root directory to `apps/web`, and set `NEXT_PUBLIC_API_URL` / `NEXT_PUBLIC_SOCKET_URL` to the Railway API URL.
- **Database** — Railway Postgres or a hosted Postgres like Supabase/Neon. With a connection pooler, point `DATABASE_URL` at the pooled port and `DIRECT_URL` at the direct one (Prisma migrations need the direct connection).

Deploys are git-driven: pushes to `main` release automatically after CI passes.

> **Important:** platforms with ephemeral filesystems (Railway included) lose local uploads on redeploy. Configure S3 storage (below) for anything beyond a demo.

## 3. Your own infrastructure

Build both apps (`npm run build`) and run `node dist/index.js` (API, after `npx prisma migrate deploy`) and `next start` or the standalone server (web) under your process manager. The provided Dockerfiles (`apps/api/Dockerfile`, `apps/web/Dockerfile`) are production-ready if you prefer images.

## Environment variables

### API (`apps/api/.env.example` has the full annotated list)

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL`, `DIRECT_URL` | ✅ | Postgres connection (pooled / direct) |
| `NODE_ENV` | ✅ | set to `production` on every deployment; the Docker images do this, Railway and bare `node dist/index.js` need it set |
| `JWT_SECRET` | ✅ | signing key for auth cookies — use a long random value. Without it the API starts only when `NODE_ENV` is `development` or `test` and `FRONTEND_URL` is on localhost |
| `FRONTEND_URL`, `API_URL` | ✅ in prod | CORS + OAuth redirect construction |
| `REDIS_URL` | optional (required for >1 instance and for an external worker) | Socket.IO fan-out, cross-instance presence (both online status and per-file viewers), shared rate limits |
| `WORKER_MODE` | optional | `inline` (default) runs quick-edit renders and hosted agents inside the API; `external` leaves them to `npm run worker` / the `worker` compose profile. Use `external` in production so heavy renders never share the API's event loop |
| `RENDER_CONCURRENCY`, `AGENT_CONCURRENCY` | optional | parallel quick-edit renders and hosted agent runs per worker (default 2 each) |
| `INTERNAL_API_URL` | optional | where hosted agents reach the API from the worker (default `http://127.0.0.1:$PORT`, right for inline mode) |
| `EDIT_PROVIDERS` | optional | JSON array of external edit services, see [iteration-engine.md](iteration-engine.md) |
| `CORS_ALLOWED_HOST_SUFFIXES` | optional | apex domains whose subdomains may call the API (e.g. preview deploys) |
| `LOG_LEVEL` | optional | `debug`/`info`/`warn`/`error`; JSON lines in production |
| `TRUST_PROXY` | behind a proxy | number of trusted proxy hops so `req.ip`, rate limits and audit IPs use `X-Forwarded-For` (leave unset when direct-facing). The API logs a warning if forwarded headers arrive while this is unset |
| `GOOGLE_*`, `GITHUB_*` | optional | OAuth login buttons appear only when set |
| `SMTP_*` | optional | email notifications for offline members |
| `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_PUBLIC_URL` | optional | switch file storage to any S3-compatible store |
| `S3_PRIVATE` | optional | keep the bucket private and serve presigned redirects |
| `MAX_UPLOAD_MB` | optional | upload size limit (default 2048) |
| `SESSION_ABSOLUTE_LIFETIME_DAYS` | optional | how long an active session may keep renewing before re-login (default 7) |
| `NOTIFICATION_WORKER_CONCURRENCY` | optional | parallel notification emails per instance (default 4) |
| `NOTIFICATION_QUEUE_MAX_DEPTH` | optional | queued notification deliveries before shedding (default 10000) |
| `VIDEO_WORKER_CONCURRENCY`, `IMAGE_WORKER_CONCURRENCY` | optional | parallel ffmpeg jobs per instance |
| `SCULPT_INSTANCE_ID` | multi-instance | stable id per replica so each resumes only its own transcodes after a restart (single instances persist a generated id in `uploads/.instance-id`) |
| `NOTIFICATION_RETENTION_DAYS` | optional | delete in-app notifications older than this (default 90) |
| `AUDIT_RETENTION_DAYS` | optional | delete audit entries older than this (default: keep forever) |
| `METRICS_TOKEN` | optional | enables `GET /metrics` for Prometheus, guarded by this bearer token |
| `MFA_ENCRYPTION_KEY` | ✅ in prod | 32-byte base64 key that encrypts two-factor secrets at rest |
| `ADMIN_MFA_REQUIRED` | optional | admins must use two-factor to open the console (default `true`) |
| `MFA_REQUIRED` | optional | require two-factor of every user (default `false`) |
| `LOGIN_MAX_FAILED_ATTEMPTS`, `LOGIN_LOCKOUT_MINUTES` | optional | per-account lockout after repeated failures (default 10 attempts, 15 minutes) |
| `SESSION_IDLE_TIMEOUT_MINUTES` | optional | inactivity timeout, 5 to 1440 (default 60) |
| `SHARE_LINK_DEFAULT_EXPIRY_DAYS`, `SHARE_LINK_MAX_DAYS` | optional | default and maximum share-link lifetime (default 7 days, no maximum) |
| `ALLOW_INSECURE_HTTP` | optional | accept a plain-HTTP `FRONTEND_URL` on a network address (default refused) |
| `S3_SERVER_SIDE_ENCRYPTION`, `S3_SSE_KMS_KEY_ID` | optional | request SSE-S3 (`AES256`) or SSE-KMS (`aws:kms`) for stored objects |

### Web

| Variable | Required | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | ✅ | API origin (baked at build time) |
| `NEXT_PUBLIC_SOCKET_URL` | ✅ | Socket.IO origin (usually the same) |

## S3-compatible storage

Set `S3_BUCKET` (plus credentials via the standard `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`) and the API stores media in object storage instead of local disk:

- **AWS S3** — set `S3_BUCKET` and `S3_REGION`; public URL defaults to the bucket's virtual-hosted style URL
- **Cloudflare R2 / MinIO** — additionally set `S3_ENDPOINT` (path-style addressing is used automatically)
- **CDN in front** — set `S3_PUBLIC_URL` to the CDN origin

Set `S3_PRIVATE=true` to keep the bucket private. Media then resolves through
the API's authenticated route, which checks project membership and redirects to
a short-lived presigned URL. Leave it off only if you accept that anyone holding
an object URL can read your clients' media — including people you later removed
from the project.

## HTTPS

Run Sculpt over HTTPS in production — the `tls` profile in
`docker-compose.selfhost.yml` does it with automatic certificates. Session
cookies are only marked `Secure` when `FRONTEND_URL` starts with `https://`.
With `NODE_ENV=production` the API refuses to start on a plain-HTTP network
address (for example `FRONTEND_URL=http://192.168.1.20:3000`) unless you set
`ALLOW_INSECURE_HTTP=true`, which accepts that sessions travel in clear text;
`http://localhost` is always allowed. `FRONTEND_URL` and `API_URL` must use
the address people actually type, or the browser's origin is rejected.

## Two-factor authentication

Administrators need two-factor authentication to open the admin console
(`ADMIN_MFA_REQUIRED=true` by default). After upgrading, each admin signs in
to the normal app, opens **Account → Two-factor authentication**, scans the QR
code with an authenticator app and saves the recovery codes; the console then
asks for a code at sign-in. Set `MFA_REQUIRED=true` to require the same of
every user — anyone without it can still reach their account page to enrol,
and nothing else. Set `MFA_ENCRYPTION_KEY` before anyone enrols: secrets
encrypted with a key derived from `JWT_SECRET` stop working if that secret is
rotated.

## Operations notes

- **Migrations** — always `npx prisma migrate deploy` on release (both the Docker CMD and railway.toml already do this)
- **Health check** — `GET /health` reports per-component status and returns
  `503` when the database is unreachable, so load balancers drain the instance:
  `{"status":"ok","components":{"database":"ok","redis":"ok"}}`
- **Metrics** — with `METRICS_TOKEN` set, `GET /metrics` serves Prometheus
  text: request latency by route template and status class, open realtime
  connections, rendition and notification queue depths, and Node process
  metrics (event-loop lag, heap, CPU).
- **Media processing across restarts** — transcodes and image renditions
  resume after a restart or deploy. A replica that stops heartbeating for ten
  minutes has its pending jobs marked failed (the viewer falls back to the
  original file), and its scratch space is cleaned up.
- **Backups** — see [backup-and-restore.md](backup-and-restore.md). Both the
  database and the uploads volume must be captured together.
- **Audit trail** — security-relevant actions, every view or download of an
  original, proxy or attachment, comment changes, permission denials and admin
  reads land in the `AuditLog` table, each with request id, IP and user agent.
  Entries are hash-chained and the table rejects updates; **Verify integrity**
  and **Export CSV** at `/admin/audit` recompute the chain and hand auditors a
  copy. Every entry is also written to the log stream as an `audit` line, so a
  SIEM keeps an independent copy. IP addresses are retained indefinitely by
  default; set `AUDIT_RETENTION_DAYS` to prune them automatically. See
  [compliance.md](compliance.md).
- **Admin bootstrap** — register through the UI, then promote that account. This
  works inside the production image, which ships only compiled output:

  ```bash
  docker compose -f docker-compose.selfhost.yml exec api     npm run promote-admin -- you@example.com
  ```

- **Logs** — production logs are one JSON object per line (`level`, `message`,
  `time`, plus context). Pipe them into whatever you already run.
- **Resumable uploads** — large uploads are assembled under
  `uploads/.staging/resumable` before they become media, so leave headroom on
  that volume: each person may hold 20 unfinished uploads, together no larger
  than `RESUMABLE_QUOTA_MB` (four times `MAX_UPLOAD_MB` unless set). Sessions
  idle for a day are deleted. With several API replicas, share the uploads
  volume between them, or use sticky sessions for every API route per user —
  the chunks *and* the final `POST /api/projects/:id/images` or
  `POST /api/assets/:id/versions` that names the upload must reach the same
  disk.
- **Scaling out** — set `REDIS_URL` and a distinct `SCULPT_INSTANCE_ID` per
  replica. Without Redis, realtime events stay local to the instance that
  emitted them and only half your users see new comments.

## AI assistants (MCP)

To let people connect Claude, ChatGPT, Cursor, VS Code and other MCP clients,
deploy `apps/mcp` alongside the API (the `ai` profile in
`docker-compose.selfhost.yml`) and set, on **both** services:

- `MCP_RESOURCE_URL` — the MCP server's public `/mcp` URL, e.g. `https://sculpt.example.com/mcp`
- `MCP_CLIENT_SECRET` — the same random string, at least 32 characters (`openssl rand -base64 48`)
- `OAUTH_ISSUER` — the public origin AI clients use for OAuth; behind the bundled
  Caddy profile this is `https://sculpt.example.com`, which routes `/oauth/*`,
  `/.well-known/*` and `/mcp` to the right service

The MCP service also needs `SCULPT_API_URL` (its route to the API, e.g.
`http://api:3001`) and `FRONTEND_URL`. It refuses browser requests from web
origins other than the web app and its own; add trusted browser-based MCP
clients to `MCP_ALLOWED_ORIGINS`. OAuth maintenance (pruning and key rotation)
runs on one API instance at a time, so scaling the API out needs no extra
setup. Full design and every option: [ai-integration.md](ai-integration.md).
