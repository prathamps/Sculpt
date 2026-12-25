import { chromium } from "playwright-core"
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { spawnSync } from "node:child_process"

const workDir = resolve(process.argv[2] || "out")
const repoRoot = resolve(process.argv[3] || "../..")
const ffmpeg = process.env.FFMPEG_PATH
if (!ffmpeg) {
	console.error("Set FFMPEG_PATH to an ffmpeg binary.")
	process.exit(1)
}

const captures = join(workDir, "captures")
const build = join(workDir, "video-build")
const mediaDir = join(repoRoot, "docs", "media")
const timeline = JSON.parse(readFileSync(join(captures, "timeline.json"), "utf8"))
const logo = readFileSync(join(repoRoot, "apps", "web", "public", "logo.png")).toString("base64")

rmSync(build, { recursive: true, force: true })
mkdirSync(build, { recursive: true })

const FRAME = { width: 1920, height: 1080 }
const SLOT = { x: 240, y: 48, width: 1440, height: 900 }
const FPS = 30
const CARD_SECONDS = 3.6
const TAIL_SECONDS = 1.2

const SEGMENTS = [
	{ scene: "upload-model", seconds: 7, step: "Collect", caption: "Bring images, video, PDFs and 3D models into one project." },
	{ scene: "image-annotation", seconds: 15, step: "Annotate", caption: "Draw on the work. Every note stays attached to its mark." },
	{ scene: "video-annotation", seconds: 15, step: "Video", caption: "Pause on a frame, mark it up, and the comment lands on the timeline." },
	{ scene: "model-annotation", seconds: 18, step: "3D", caption: "Pin feedback to a 3D surface. The camera view is saved with it." },
	{ scene: "pdf-review", seconds: 11, step: "Documents", caption: "Mark up PDFs page by page." },
	{ scene: "compare", seconds: 11, step: "Versions", caption: "See exactly what changed: side by side, swipe or difference." },
	{ scene: "approve", seconds: 9, step: "Sign-off", caption: "Confirm earlier feedback was fixed, then approve." },
	{ scene: "quick-edit", seconds: 11, step: "Quick edits", caption: "Small fixes arrive as proposals. Nothing is overwritten." },
]

const STYLE = `
	* { box-sizing: border-box; margin: 0; padding: 0; }
	html, body { width: ${FRAME.width}px; height: ${FRAME.height}px; background: transparent; }
	body { font-family: "Segoe UI", "Helvetica Neue", Arial, sans-serif; color: #f4f1ec; -webkit-font-smoothing: antialiased; }
	.brand { display: flex; align-items: center; gap: 18px; font-size: 40px; font-weight: 600; letter-spacing: -0.01em; }
	.brand img { height: 64px; }
`

const frameHtml = ({ step, caption }) => `<!doctype html><html><head><meta charset="utf-8"><style>${STYLE}
	svg { position: absolute; inset: 0; }
	.bar { position: absolute; left: ${SLOT.x}px; right: ${SLOT.x}px; top: ${SLOT.y + SLOT.height + 22}px; display: flex; align-items: center; gap: 22px; }
	.step { font-size: 17px; letter-spacing: 0.2em; text-transform: uppercase; color: #d98a6a; border: 1px solid rgba(217,138,106,0.45); border-radius: 999px; padding: 9px 18px; white-space: nowrap; }
	.caption { font-size: 31px; line-height: 1.25; letter-spacing: -0.005em; }
</style></head><body>
	<svg width="${FRAME.width}" height="${FRAME.height}" xmlns="http://www.w3.org/2000/svg">
		<path fill="#0b0b0c" fill-rule="evenodd" d="M0 0H${FRAME.width}V${FRAME.height}H0Z M${SLOT.x + 14} ${SLOT.y}H${SLOT.x + SLOT.width - 14}a14 14 0 0 1 14 14V${SLOT.y + SLOT.height - 14}a14 14 0 0 1 -14 14H${SLOT.x + 14}a14 14 0 0 1 -14 -14V${SLOT.y + 14}a14 14 0 0 1 14 -14Z"/>
		<rect x="${SLOT.x}" y="${SLOT.y}" width="${SLOT.width}" height="${SLOT.height}" rx="14" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="1.5"/>
	</svg>
	<div class="bar"><span class="step">${step}</span><span class="caption">${caption}</span></div>
</body></html>`

const cardHtml = (inner) => `<!doctype html><html><head><meta charset="utf-8"><style>${STYLE}
	body { background: #0b0b0c; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
	h1 { font-size: 84px; line-height: 1.06; letter-spacing: -0.025em; font-weight: 600; max-width: 1400px; margin-top: 54px; }
	p { font-size: 34px; line-height: 1.4; color: #b9b3aa; margin-top: 30px; max-width: 1200px; }
	.points { display: flex; gap: 18px; margin-top: 54px; }
	.points span { font-size: 26px; border: 1px solid rgba(255,255,255,0.18); border-radius: 999px; padding: 14px 28px; }
	.link { margin-top: 48px; font-size: 28px; color: #d98a6a; }
</style></head><body>${inner}</body></html>`

const brand = `<div class="brand"><img src="data:image/png;base64,${logo}" alt=""><span>Sculpt</span></div>`
const CARDS = {
	intro: cardHtml(`${brand}<h1>Review everything your team makes, in one place.</h1><p>Images, video, PDFs and 3D models, with feedback pinned to the exact spot.</p>`),
	outro: cardHtml(`${brand}<h1>Open source. Yours to host.</h1><div class="points"><span>MIT licensed</span><span>Self-hosted</span><span>No paid tiers</span></div><div class="link">github.com/prathamps/Sculpt</div>`),
}

const launch = async () => {
	const options = { headless: true, args: ["--no-sandbox", "--force-color-profile=srgb"] }
	try {
		return await chromium.launch({ ...options, channel: "chrome" })
	} catch {
		return chromium.launch({ ...options, channel: "msedge" })
	}
}

const run = (args, label) => {
	const result = spawnSync(ffmpeg, ["-y", "-hide_banner", "-loglevel", "error", ...args], {
		stdio: ["ignore", "ignore", "pipe"],
	})
	if (result.status !== 0) {
		console.error(`${label} failed\n${result.stderr.toString().slice(-1200)}`)
		process.exit(1)
	}
}

const browser = await launch()
const page = await browser.newPage({ viewport: FRAME })
const renderPng = async (html, file, transparent) => {
	await page.setContent(html, { waitUntil: "load" })
	await page.screenshot({ path: join(build, file), omitBackground: transparent })
}
for (const [name, html] of Object.entries(CARDS)) await renderPng(html, `${name}.png`, false)
for (const segment of SEGMENTS) await renderPng(frameHtml(segment), `${segment.scene}-frame.png`, true)
await browser.close()

const ENCODE = ["-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p", "-r", String(FPS)]
const fades = (seconds) =>
	`fade=t=in:st=0:d=0.35,fade=t=out:st=${(seconds - 0.35).toFixed(2)}:d=0.35`

const parts = []
const card = (name) => {
	const file = join(build, `${name}.mp4`)
	run(
		["-loop", "1", "-t", String(CARD_SECONDS), "-i", join(build, `${name}.png`), "-vf", `${fades(CARD_SECONDS)},format=yuv420p`, ...ENCODE, file],
		name
	)
	parts.push(file)
}

const window = (scene) => {
	const marks = timeline[scene]
	const start = Math.max(0, marks.ready - 0.4)
	return { start, length: marks.done + TAIL_SECONDS - start }
}

card("intro")
for (const segment of SEGMENTS) {
	const { start, length } = window(segment.scene)
	const speed = Math.max(1, length / segment.seconds)
	const seconds = length / speed
	const file = join(build, `${segment.scene}.mp4`)
	run(
		[
			"-ss", start.toFixed(2), "-t", length.toFixed(2), "-i", join(captures, `${segment.scene}.webm`),
			"-loop", "1", "-i", join(build, `${segment.scene}-frame.png`),
			"-f", "lavfi", "-i", `color=c=0x0b0b0c:s=${FRAME.width}x${FRAME.height}:r=${FPS}`,
			"-filter_complex",
			`[0:v]setpts=PTS/${speed.toFixed(3)},fps=${FPS},scale=${SLOT.width}:${SLOT.height}:flags=lanczos[shot];` +
				`[2:v][shot]overlay=${SLOT.x}:${SLOT.y}[under];[under][1:v]overlay=0:0,${fades(seconds)}[out]`,
			"-map", "[out]", "-t", seconds.toFixed(2), ...ENCODE, file,
		],
		segment.scene
	)
	parts.push(file)
	console.log(`${segment.scene}: ${length.toFixed(1)}s at ${speed.toFixed(2)}x`)
}
card("outro")

const list = join(build, "parts.txt")
writeFileSync(list, parts.map((file) => `file '${file.replace(/\\/g, "/")}'`).join("\n"))
const demo = join(build, "sculpt-demo.mp4")
run(["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", "-movflags", "+faststart", demo], "concat")

const GIFS = [
	{ scene: "image-annotation", speed: 1.5 },
	{ scene: "video-annotation", speed: 1.6 },
	{ scene: "model-annotation", speed: 2 },
]
for (const { scene, speed } of GIFS) {
	const { start, length } = window(scene)
	run(
		[
			"-ss", start.toFixed(2), "-t", length.toFixed(2), "-i", join(captures, `${scene}.webm`),
			"-filter_complex",
			`[0:v]setpts=PTS/${speed},fps=10,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
			join(mediaDir, `${scene}.gif`),
		],
		`${scene}.gif`
	)
}

const STILLS = [
	"dashboard.png",
	"project.png",
	"image-annotation.png",
	"video-annotation.png",
	"model-annotation.png",
	"pdf-review.png",
	"compare.png",
	"quick-edit.png",
]
for (const still of STILLS) copyFileSync(join(captures, still), join(mediaDir, still))
copyFileSync(demo, join(mediaDir, "sculpt-demo.mp4"))
console.log(`wrote ${STILLS.length} stills, ${GIFS.length} recordings and sculpt-demo.mp4 to ${mediaDir}`)
