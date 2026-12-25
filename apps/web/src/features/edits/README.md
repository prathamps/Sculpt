# edits

Quick edit is a mode of the asset page, not a dialog: `useEditDraft` holds the steps, `EditPanel` takes the comment sidebar's place with the tools and step settings, and `EditPreview` replaces the image viewer with a live canvas preview that mirrors the server maths (`edit-preview.ts`). Videos and 3D models keep their player, so the playhead stays usable for trims. `ProposalsPanel` lists rendered proposals to preview, accept or decline.

Forms are generated from each operation's JSON schema (`param-fields.ts`), so new server operations appear without web changes.
