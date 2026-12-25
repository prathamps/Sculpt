# edits

The quick-edit engine. Edits are recipes of typed operations that render on the server into proposals; an editor accepts a proposal to make it the next version, with its parent and recipe recorded.

Operations live in `operations/` (one definition per op: zod params, JSON schema in the catalog); renderers in `render/` (sharp for images, ffmpeg filter graphs for video, gltf-transform for GLB, signed webhooks for `provider.*` services).

Flow: `edits.routes.ts` → `proposals.service.ts` → job `edit.render` (`edit-render.job.ts`) → `acceptProposal`. Saved recipes and batch apply are in `recipes.service.ts`.
