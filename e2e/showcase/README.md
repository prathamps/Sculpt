# Showcase captures

Regenerates every screenshot and recording in `docs/media`, and the sales
walkthrough `docs/media/sculpt-demo.mp4`, from a running Sculpt instance.
Nothing is mocked: the scripts sign in, upload, draw, comment and approve in a
real browser.

The sample project is a fictional lighting brand's product launch. Its artwork,
teaser video, brand guidelines PDF and 3D model are all generated here, so the
captures contain no third-party material.

## Requirements

- The API and web app running (see the repository README). Set
  `SCULPT_API_URL` and `SCULPT_WEB_URL` if they are not on ports 3001 and 3000.
- Google Chrome or Microsoft Edge.
- An ffmpeg binary, passed as `FFMPEG_PATH`. The API's own dependency works:
  `apps/api/node_modules/ffmpeg-static/ffmpeg` (`ffmpeg.exe` on Windows).

## Run

Pick a working folder outside the repository, then from `e2e/`:

```bash
export FFMPEG_PATH=../apps/api/node_modules/ffmpeg-static/ffmpeg
npm run showcase:assets -- /tmp/sculpt-showcase
npm run showcase:seed -- /tmp/sculpt-showcase
npm run showcase:capture -- /tmp/sculpt-showcase
npm run showcase:assemble -- /tmp/sculpt-showcase ..
```

| Step | What it does |
| --- | --- |
| `assets` | Renders the sample artwork, teaser, PDF and 3D model. |
| `seed` | Registers three sample people, creates the projects and uploads the files. Run it again to reset; it reuses the same people. |
| `capture` | Records each review scene. Pass scene names after the folder to redo only those. |
| `assemble` | Cuts the recordings into `sculpt-demo.mp4`, exports the GIFs and copies the stills into `docs/media`. |

The seed step creates accounts, so use a development instance. Sign-up is rate
limited per address; a second fresh seed within the hour has to reuse the saved
`state.json` in the working folder.

## Files

- `designs.mjs`: the sample artwork as HTML.
- `pendant-model.mjs`: the sample 3D model, written as a GLB.
- `stage.mjs`: a recorded browser session with a visible pointer.
- `capture.mjs`: the scenes.
- `assemble.mjs`: captions, title cards and the final cut.
