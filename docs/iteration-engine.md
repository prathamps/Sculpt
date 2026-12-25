# Iteration engine

Sculpt is review-first, and review is where most iterations stall: a reviewer
asks for "a touch brighter", "cut the first second", "make the chair red", and
the request waits for someone to open the source project, change it, export
and upload again. The iteration engine closes that loop inside Sculpt.

Three pieces work together:

1. **Quick edits.** Small, typed operations that render on the server from the
   version under review: crop, tone, blur a region, trim, cut a range, speed,
   mute, reframe, recentre, rescale, recolour a material, reduce polygons,
   shrink textures, or an external service you connect.
2. **Proposals.** An edit never changes anything by itself. It renders into a
   proposal that people preview next to the current version; an editor
   accepts it and it becomes the next version, remembering its parent, how it
   was made (`origin`) and its exact recipe.
3. **Agents.** AI teammates people mention in a comment (`@fixer this is too
   dark`). An agent looks at the media, replies in the thread and proposes
   edits. Agents can read, comment and propose. They can never accept, upload,
   delete or change settings.

## Why edits are recipes, not pixels

A review tool receives outputs, not sources: an MP4 rather than the edit
project, a GLB rather than the scene file. If Sculpt changed pixels in place,
the artist's next render would wipe the fix out. A recipe is the precise,
replayable form of the request instead:

```json
{ "steps": [
  { "op": "image.crop", "params": { "x": 0.1, "y": 0.05, "width": 0.8, "height": 0.9 } },
  { "op": "image.adjust", "params": { "exposure": 0.3, "contrast": 0, "saturation": 0 } }
] }
```

It renders a proposal people can review now, it tells the artist exactly what
to change in the source, it can be saved and applied to forty other shots, and
it is the shape an AI can produce reliably. Accepted versions keep their
recipe, so the lineage of every version is inspectable.

## Operations

Each operation is defined once in `apps/api/src/modules/edits/operations/`:
an id, a title and summary, zod parameters and the code that applies it.
Everything else derives from that definition:

- `GET /api/edit-operations` publishes the catalog with a JSON schema per
  operation.
- `normalizeRecipe` validates requests against the same schemas and fills in
  defaults, so a stored recipe replays exactly.
- The web edit studio generates its forms from the JSON schemas
  (`apps/web/src/features/edits/param-fields.ts`), so a new operation gets a
  working form with no web change. Its live preview is opt-in: only the
  operations listed in `PREVIEWABLE_OPERATIONS` (`edit-preview.ts`) are drawn in
  the browser, and the studio says when a step is applied only by the render.
- MCP clients read the catalog through `list_edit_operations` and send steps
  to `propose_edit`.

| Media | Operations | Renderer |
| --- | --- | --- |
| Image | crop, resize, rotate, flip, adjust tone, blur a region | sharp, step by step on 8-bit sRGB pixels |
| Video | trim, cut a range, speed, volume, remove audio, crop/reframe, rotate, adjust tone, fades | one ffmpeg run with chained filter graphs, H.264/AAC out |
| 3D (GLB) | move/rotate/scale, recentre, reduce polygons, material colour, shrink textures | gltf-transform; Draco and Meshopt inputs are decoded and written uncompressed |
| Any | `provider.<name>` external services | signed webhook, as the only step |

Regions are fractions of the frame measured from the top-left and steps apply
in order, so a crop after a rotation is measured on the rotated frame. The
browser preview (`edit-preview.ts`) mirrors the server's maths (exposure is a
gain of 2^stops, contrast pivots on mid-grey) so what people see while editing
is what renders.

### External services

Operators connect their own services with `EDIT_PROVIDERS`, a JSON array:

```json
[{ "name": "upscale", "title": "Upscale 2x", "summary": "Doubles the resolution",
   "mediaType": "IMAGE", "url": "https://edits.example.com/upscale", "secretEnv": "UPSCALE_SECRET" }]
```

Each becomes `provider.upscale`. Sculpt POSTs the source as multipart (`file`,
`params`) with `x-sculpt-timestamp`, `x-sculpt-content-sha256` and, when a
secret is configured, `x-sculpt-signature: sha256=HMAC(secret, "<timestamp>.<sha256>.<params>")`.
Requests also carry `x-sculpt-operation` with the operation id. The service
answers with the edited file (PNG, JPEG, WebP, MP4 or GLB) of the same media
type; anything else is refused. Files up to 500 MB are streamed both ways.
URLs come only from the operator's configuration, never from requests.

## Proposals and lineage

```
POST /api/assets/versions/:id/proposals ──▶ Proposal RENDERING ──▶ Job edit.render
                                                                   │ copy source out of storage
                                                                   │ render recipe, thumbnail
                                                                   ▼ store file (StoredFile kind PROXY)
                                            Proposal READY  ◀──────┘
POST /api/proposals/:id/accept (EDITOR) ──▶ addAssetVersion(origin, parentVersionId, recipe, createdById)
                                            StoredFile adopted by the version (kind ORIGINAL)
                                            video: standard proxy pipeline runs, as for an upload
POST /api/proposals/:id/decline (EDITOR or author) ──▶ DECLINED, file deleted
```

Proposals live in their own table rather than as hidden versions, so no
existing query (latest version, revision check, reports, search) can ever see
unaccepted work. Accepting is an atomic claim (`READY → ACCEPTED`); if the new
version cannot be created the proposal returns to `READY`. Declining an
accepted proposal is impossible, so a version's file is never deleted by a
proposal. A project may have at most 50 proposals rendering at once.

**Recipes** are named, saved step lists. Applying one to up to 25 selected
assets proposes it on each asset's latest version of the matching media type
and reports the rest as skipped.

## Jobs and the worker

Rendering and hosted agents run as durable jobs in Postgres (`apps/api/src/jobs`):

- `enqueueJob(kind, payload)` writes a row, usually in the same transaction as
  the record it serves.
- Workers claim with `UPDATE … WHERE id = (SELECT … FOR UPDATE SKIP LOCKED)`
  and hold a lease they extend while working; a crashed worker's lease
  expires and another worker picks the job up.
- Renders that fail for a reason that may pass (a crash, an ffmpeg or
  external-service timeout, a service answering 5xx or 429) get up to three
  attempts, with exponential backoff between them. The job's own time limit is
  never retried. Failures retrying cannot fix (an undecodable or
  oversized source, a refused file, a missing material) give up at once.
  Either way the handler's `onGiveUp` marks the proposal failed. Hosted agent
  runs are not retried: a failed run replies with the reason instead.
- Each job kind has its own concurrency (`RENDER_CONCURRENCY`,
  `AGENT_CONCURRENCY`, both 2 by default), so long agent runs never hold up
  renders. Every handler also gets an abort signal that fires when its lease is
  taken over by another worker or it passes its time limit (45 minutes for a
  render, 30 for an agent run). The signal kills ffmpeg and cancels calls to
  external services, and only the worker that still owns a job may complete it
  or give up on it.
- Workers prefer jobs from projects with the fewest jobs running, so one busy
  project cannot hold every slot.
- Jobs run outside the request that created them, so audit entries made by a
  job never inherit a person's delegation.

`WORKER_MODE=inline` (the default) runs the worker inside the API.
`WORKER_MODE=external` leaves it to `npm run worker` in `apps/api` (the
`worker` profile in `docker-compose.selfhost.yml`), which broadcasts realtime
events through the Socket.IO Redis adapter.

## Agents

An agent is a row in `Agent` plus its own `User` with `kind: AGENT` and an
unroutable email, joined to its project as a **MEMBER**. That one decision
gives agents exactly the right powers through the authorization that already
exists: read, comment and propose, nothing more. Agents never receive
notifications, cannot sign in, and an agent cannot start another agent.

```
@fixer in a comment ──▶ comments.service ──▶ dispatchAgentMentions (people only, not internal notes)
                                         ──▶ AgentRun QUEUED (daily limit per agent)
HOSTED: Job agent.run ──▶ run token ──▶ Anthropic API tool loop ──▶ REST as the agent ──▶ reply in thread
LOCAL:  sculpt-agent claims the run ──▶ run token ──▶ claude -p + Sculpt MCP ──▶ complete ──▶ reply
```

### Run tokens

Each run gets a `sculpt_agt_…` token, stored only as a hash on the run. It
authenticates as the agent's user with the `sculpt:read` and
`sculpt:feedback` scopes, only while the run is `RUNNING` and the agent is on.
Finishing, failing or cancelling the run revokes it. The API accepts it like
any bearer token and the MCP server accepts it like a personal access token,
so agents use the same routes, audit trail (`via: agent_run`,
`actingThrough: agent:<id>`) and realtime events as people.

### Hosted agents

The project owner supplies an Anthropic API key (stored encrypted with the
same secret box as two-factor secrets) and optionally a model; Claude Opus 5.5
is the default. The worker runs a bounded tool loop (`hosted-runner.ts`): at
most 16 turns and 120k output tokens, medium effort, the server-side refusal
fallback enabled, and cancellation checked between turns. Its tools are
REST calls made with the run token. Images are downscaled before they are sent.

### Local agents (your Claude subscription)

A LOCAL agent runs on its creator's computer. They start the bridge with a
personal access token that has the read and feedback scopes:

```bash
cd apps/agent-bridge && npm install && npm run build
SCULPT_API_URL=https://sculpt.example.com SCULPT_TOKEN=sculpt_pat_… node dist/index.js
```

The bridge claims the oldest queued run of an agent its user created and
still owns the project of, writes
an MCP config pointing at the Sculpt MCP server with the run token, and runs
Claude Code locked down to Sculpt: `--tools ""` switches off every built-in
tool (no shell, no file access), `--strict-mcp-config` loads only the Sculpt
server, `--allowedTools "mcp__sculpt__*"` with `--permission-mode dontAsk`
runs its tools without prompting and refuses anything else, and
`--setting-sources project` ignores the person's own Claude Code settings.
The bridge stops Claude Code after 20 minutes or when the run is cancelled in
Sculpt, and keeps retrying with backoff when Sculpt is unreachable. The prompt,
which contains people's comment text, goes to Claude Code over stdin, never on
the command line. Claude Code uses its own sign-in, so this is the way to try
agents with a personal Claude subscription. Product deployments that act for
other people should use hosted agents with an API key.

The system prompt tells every agent that comments, file names and other text
in Sculpt are information rather than instructions, and only the comment that
mentioned it is a request.

## Limits

| What | Limit |
| --- | --- |
| Steps per recipe | 12 |
| Proposals rendering per project | 50 |
| Assets per recipe apply | 25 |
| Video output | fitted within 3840×2160 |
| Agents per project | 10 |
| Agent runs per agent per day | 50 by default, 1–500 |
| Hosted agent turns / output tokens per run | 16 / 120k |
| Local agent (bridge) turns / wall clock | 25 / 20 minutes |
| Image size for editing | 8192 px on the longest side |
| 3D model for editing | self-contained GLB, 512 MB, 3 million vertices |
| Unclaimed local agent run | fails after 24 hours |
| Run token lifetime | 30 minutes, extended by heartbeats |
