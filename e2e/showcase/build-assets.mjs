import { chromium } from "playwright-core"
import { mkdirSync, writeFileSync, rmSync } from "node:fs"
import { join, resolve } from "node:path"
import { spawnSync } from "node:child_process"
import {
	brandGuidelines,
	campaignHero,
	catalogueSpread,
	packagingSleeve,
	teaserFrame,
} from "./designs.mjs"
import { buildPendantGlb } from "./pendant-model.mjs"

const TEASER_SECONDS = 8
const TEASER_FPS = 24

const outDir = resolve(process.argv[2] || "out")
const ffmpeg = process.env.FFMPEG_PATH
if (!ffmpeg) {
	console.error("Set FFMPEG_PATH to an ffmpeg binary.")
	process.exit(1)
}
mkdirSync(outDir, { recursive: true })

const launch = async () => {
	const options = { headless: true, args: ["--no-sandbox", "--force-color-profile=srgb"] }
	try {
		return await chromium.launch({ ...options, channel: "chrome" })
	} catch {
		return chromium.launch({ ...options, channel: "msedge" })
	}
}

const browser = await launch()

const renderPng = async (design, name) => {
	const page = await browser.newPage({ viewport: { width: design.width, height: design.height } })
	await page.setContent(design.html, { waitUntil: "load" })
	await page.screenshot({ path: join(outDir, name) })
	await page.close()
	console.log(`wrote ${name}`)
}

const firstRound = campaignHero()
const secondRound = {
	...firstRound,
	html: firstRound.html
		.replace("Light, shaped<br>by hand.", "Light, shaped<br>by&nbsp;hand.")
		.replace("background: #23211e; color: #f3eee6; font-size: 22px", "background: #b8623c; color: #f3eee6; font-size: 22px")
		.replace("right: 230px; top: 0;", "right: 230px; top: -60px;"),
}

await renderPng(firstRound, "campaign-hero.png")
await renderPng(secondRound, "campaign-hero-v2.png")
await renderPng(packagingSleeve(), "packaging-sleeve.png")
await renderPng(catalogueSpread(), "catalogue-spread.png")

const guidelines = brandGuidelines()
const pdfPage = await browser.newPage({ viewport: { width: guidelines.width, height: guidelines.height } })
await pdfPage.setContent(guidelines.html, { waitUntil: "load" })
await pdfPage.pdf({
	path: join(outDir, "brand-guidelines.pdf"),
	width: `${guidelines.width}px`,
	height: `${guidelines.height}px`,
	printBackground: true,
})
await pdfPage.close()
console.log("wrote brand-guidelines.pdf")

const teaser = teaserFrame()
const framesDir = join(outDir, "teaser-frames")
rmSync(framesDir, { recursive: true, force: true })
mkdirSync(framesDir, { recursive: true })
const teaserPage = await browser.newPage({ viewport: { width: teaser.width, height: teaser.height } })
await teaserPage.setContent(teaser.html, { waitUntil: "load" })
const frameCount = TEASER_SECONDS * TEASER_FPS
for (let frame = 0; frame < frameCount; frame++) {
	await teaserPage.evaluate((t) => window.setTime(t), frame / TEASER_FPS)
	await teaserPage.screenshot({
		path: join(framesDir, `f${String(frame).padStart(4, "0")}.png`),
	})
}
await teaserPage.close()
await browser.close()

const encoded = spawnSync(
	ffmpeg,
	[
		"-y",
		"-framerate", String(TEASER_FPS),
		"-i", join(framesDir, "f%04d.png"),
		"-c:v", "libx264",
		"-pix_fmt", "yuv420p",
		"-crf", "18",
		"-movflags", "+faststart",
		join(outDir, "launch-teaser.mp4"),
	],
	{ stdio: ["ignore", "ignore", "pipe"] }
)
if (encoded.status !== 0) {
	console.error(encoded.stderr.toString().slice(-800))
	process.exit(1)
}
rmSync(framesDir, { recursive: true, force: true })
console.log("wrote launch-teaser.mp4")

writeFileSync(join(outDir, "arc-pendant.glb"), buildPendantGlb())
console.log("wrote arc-pendant.glb")
