# CLAUDE.md

Guidance for AI assistants (and humans) working in this repository. Follow these conventions so contributions stay consistent with the existing codebase.

## What Sculpt is

An open-source (MIT), self-hostable, review-first visual collaboration platform built for fast iteration: projects → assets (images, videos, PDFs, 3D models) → versions → location-anchored threaded comments → drawn annotations, plus server-rendered quick edits that arrive as proposals and AI agents people @mention in comments. Socket.IO realtime, JWT + OAuth auth, share links, an admin panel, audit logging and pluggable storage. There is **no paid tier** — never reintroduce billing, plan limits, or feature gating by payment.

Monorepo: `apps/api` (Express + Prisma + TypeScript), `apps/web` (Next.js 15 App Router + React 19), `apps/mcp` (the MCP server AI assistants use; a client of the REST API) and `apps/agent-bridge` (`sculpt-agent`, runs local agents through Claude Code). See `docs/architecture.md`, `docs/ai-integration.md` and `docs/iteration-engine.md`.

**Finding your way:** start at `docs/codemap.md` (every feature folder, its purpose and its files with their exports) and the `README.md` inside each feature folder. After adding, renaming or exporting things, run `node scripts/codemap.mjs`; CI fails when the codemap is stale.

**Vocabulary:** an *asset* is a reviewable file with numbered *versions* (`Asset`, `AssetVersion`; the database tables are still `Image` and `ImageVersion` through `@@map`). A *stored file* (`StoredFile`) is bytes in storage. A *proposal* is a rendered, not-yet-accepted edit of a version; a *recipe* is a list of edit steps; an *agent* is an AI project member with its own non-human user.

## Golden rules

1. **No comments — the code itself must be readable.** This codebase carries zero comments by policy. Express intent through small, well-named functions, named constants, and precise variable names; encode invariants in tests whose names state the rule. If you feel a comment is needed, refactor until it isn't. This applies to `//`, `/* */`, JSDoc, JSX comments, and Prisma schema comments alike.
2. **Every mutation is authorized.** No endpoint that reads or changes project data may rely on authentication alone. Check project membership and role (below). New endpoints without an access check are bugs.
3. **Audit security-relevant actions.** Anything that changes who can see or do what — auth events, role/membership changes, sharing, destructive actions, exports — must call `recordAudit(...)` (`apps/api/src/modules/audit/audit.service.ts`). Audit writes are best-effort and must never fail the request.
4. **Every route decides whether tokens may call it.** AI assistants and scripts call the same routes as the browser. `requireProjectRole` already demands the scope matching its role; any other route needs `requireScope(...)`, or `sessionOnly` for account security and token management. `route-scopes.test.ts` fails otherwise. When you add a capability, add the matching MCP tool in `apps/mcp/src/server/tools` so assistants can use it too.
5. **Match the surrounding style.** Tabs for indentation, no semicolons in new TS where the file omits them, double quotes. Don't reformat untouched code.

## Backend conventions (`apps/api`)

- **Feature modules.** Code lives in `src/modules/<feature>/` as `*.routes.ts` → `*.controller.ts` → `*.service.ts`. Add new endpoints to the module that owns the domain concept; create a new module only for a genuinely new domain. Cross-cutting code is in `src/lib` (prisma, redis, presence, errors, cors), `src/storage` (storage port + adapters), `src/realtime` (Socket.IO), `src/jobs` (durable job queue and worker).
- **Errors.** Throw `AppError` subclasses (`NotFoundError`, `ForbiddenError`, `ValidationError`) from services; map them at the controller boundary (`if (error instanceof AppError) res.status(error.statusCode)...`). Never map arbitrary `Error`s to 4xx — unknown failures are 500s.
- **Authorization helpers** live in `src/modules/projects/access.ts`: `getMemberRole`, `roleMeets`, `getAssetProjectId`, `getVersionProjectId`, `getProposalProjectId`, `getAgentRunProjectId`. Role capability order is **VIEWER < MEMBER < EDITOR < OWNER**:
  - VIEWER: read projects/media/comments.
  - MEMBER: + create comments, likes, replies.
  - EDITOR: + upload media, add/delete versions, rename/delete media.
  - OWNER: + invite/remove members, manage share links, update/delete the project.
  Enforce with `roleMeets(role, "EDITOR")` etc. Declare the check on the route with `requireProjectRole(minRole, projectIdFrom…Param())` and read the caller with `authorizedScope(res)` in the handler.
- **Storage.** Never touch the filesystem or S3 SDK directly from a service. Go through `storage` (`src/storage`), whose `store`/`remove`/`copyToFile` are the only file operations. `remove` is best-effort. Media URLs may be relative (local disk) or absolute (S3) — don't assume.
- **Background work** goes through the Postgres job queue in `src/jobs` (`enqueueJob(kind, payload)`, a `JobHandler` registered in `jobs/registry.ts`), never an in-memory promise that dies with the process. Jobs run outside any request context.
- **Edit operations** are defined once in `src/modules/edits/operations/` (zod params + an apply/filters function). The catalog, request validation, the web form and the MCP tools all come from that definition — add an operation there and nothing else needs to know about it.
- **Agents** act only through REST with their run token (`sculpt_agt_…`, read + feedback scopes, valid while the run is RUNNING). They may comment and propose; never give them a content or manage scope, and never let an agent start another agent.
- **Prisma** is the data layer; services call it directly (no repository layer). The password column is globally omitted — opt back in with `omit: { password: false }` only where needed. Schema changes require a migration (`npx prisma migrate dev --name <change>`).

## Frontend conventions (`apps/web`)

- **Feature folders.** Domain code lives in `src/features/<feature>/` (viewer, video, model, pdf, compare, comments, review, edits, agents, media, projects, account, auth, admin, shell) with its components, hooks and logic side by side. `src/components` holds only shared components and the shadcn/ui primitives in `src/components/ui` (build on these, don't hand-roll buttons/dialogs/inputs). App-wide context (`AuthContext`, `SocketContext`) is in `src/context`; `src/lib` keeps the API client, errors and `utils.ts`. Import across features with `@/features/...`.
- **Media URLs:** always resolve stored URLs with `mediaUrl()` — it passes absolute (S3) URLs through and roots relative ones at `/`, which the Next rewrite in `next.config.ts` proxies to the API's membership-checked `/uploads` route.
- **Roles on the client:** derive the caller's role from `GET /api/projects/:id/my-role` and gate UI with `roleAtLeast(role, "EDITOR")` (`src/lib/utils.ts`). Server-side checks are the source of truth; client gating is UX only.
- **Theme:** light and dark are both supported. Use semantic Tailwind tokens (`bg-background`, `text-muted-foreground`, `border-border`, `text-primary`, `text-destructive`), never hardcoded colors like `bg-gray-900` or `text-white`. Both themes must remain legible.
- **Accessibility is required, not optional:**
  - Every icon-only button needs an `aria-label`; decorative icons get `aria-hidden="true"`.
  - Toggles use `aria-pressed`/`aria-expanded`.
  - Inputs need an associated `<label>` or `aria-label` (placeholder is not a label).
  - Non-`<button>` click targets need `role="button"`, `tabIndex={0}`, and an Enter/Space `onKeyDown`.
  - Preserve visible focus (`focus-visible:ring-2 focus-visible:ring-ring`).
- **Responsiveness:** mobile-first, no horizontal page overflow. Wide content (tables, timelines) scrolls inside its own container. Test layouts at sm/md/lg.
- Prefer `sonner` toasts and the Radix `ConfirmationModal` over native `alert()`/`confirm()`.

## Commands

```bash
# API (apps/api)
npm run build        # tsc typecheck + build
npm test             # vitest
npx prisma migrate dev

# Web (apps/web)
npm run build        # next build (also typechecks)
npx tsc --noEmit     # fast typecheck
npm run lint

# Agent bridge (apps/agent-bridge)
npm run build && npm test
SCULPT_API_URL=… SCULPT_TOKEN=sculpt_pat_… node dist/index.js --once

# API background worker (when WORKER_MODE=external)
npm run worker       # apps/api, after npm run build

# Codemap (repo root)
node scripts/codemap.mjs           # regenerate docs/codemap.md
node scripts/codemap.mjs --check   # what CI runs

# MCP server (apps/mcp)
npm run build && npm test
npm run smoke        # OAuth + MCP walkthrough against running API and MCP servers

# Browser smoke suite (e2e/, needs both dev servers + system Chrome/Edge)
cd e2e && npm install && npm run smoke
npm run oauth        # OAuth security checks against a running API
```

## Before finishing a change

- API: `npm run build && npm test`. Web: `npx tsc --noEmit && npm run build`. MCP and agent bridge: `npm run build && npm test`. Then `node scripts/codemap.mjs`.
- For changes touching upload, playback, viewers, or auth flows, also run the browser smoke suite (`cd e2e && npm run smoke` with both dev servers up).
- Add tests for logic that can regress — authorization rules, data transforms, anything security-relevant. Tests live beside the code as `*.test.ts` and mock Prisma / the socket at module boundaries.
- If you changed the Prisma schema, include the migration.
- Never weaken an authorization check or remove an audit call to make something "work".
