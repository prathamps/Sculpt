import { readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { openStage } from "./stage.mjs"

const API = process.env.SCULPT_API_URL || "http://localhost:3001"
const workDir = resolve(process.argv[2] || "out")
const wanted = process.argv.slice(3)
const statePath = join(workDir, "state.json")
const state = JSON.parse(readFileSync(statePath, "utf8"))
const outDir = join(workDir, "captures")
const projectPath = `/project/${state.project.id}`
const assetPath = (name) => `${projectPath}/asset/${state.assets[name].id}`

const saveState = () => writeFileSync(statePath, JSON.stringify(state, null, "\t"))

const sessionCookie = async (who) => {
	if (state.cookies?.[who]) return state.cookies[who]
	const login = await fetch(`${API}/api/auth/login`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ email: state.users[who].email, password: state.password }),
	})
	if (!login.ok) throw new Error(`Sign-in as ${who} failed with ${login.status}`)
	const cookie = login.headers
		.getSetCookie()
		.map((entry) => entry.split(";")[0])
		.join("; ")
	state.cookies = { ...(state.cookies || {}), [who]: cookie }
	saveState()
	return cookie
}

const apiAs = async (who) => {
	const cookie = await sessionCookie(who)
	return (path, options = {}) =>
		fetch(`${API}${path}`, { ...options, headers: { ...(options.headers || {}), cookie } })
}

const clearOwnComments = async (name) => {
	const asLead = await apiAs("lead")
	const versionId = state.assets[name].versionId
	const listed = await (await asLead(`/api/assets/versions/${versionId}/comments`)).json()
	for (const comment of listed.items ?? []) {
		if (comment.user?.id === state.users.lead.id || comment.userId === state.users.lead.id || !state.users.lead.id) {
			await asLead(`/api/assets/comments/${comment.id}`, { method: "DELETE" })
		}
	}
}

const canvasBox = async (page, selector = "canvas") => {
	await page.waitForSelector(selector, { timeout: 90000 })
	return page.locator(selector).first().boundingBox()
}
const within = (box, fx, fy) => ({ x: box.x + box.width * fx, y: box.y + box.height * fy })

const scenes = {
	"upload-model": async ({ page, open, click, pause, mark }) => {
		const asLead = await apiAs("lead")
		const before = await (await asLead(`/api/projects/${state.project.id}/assets`)).json()
		for (const stale of before.filter((asset) => asset.name === "arc-pendant.glb")) {
			await asLead(`/api/assets/${stale.id}`, { method: "DELETE" })
		}
		await open(projectPath, 3500)
		mark("ready")
		await click('button:has-text("Upload")', 900)
		await page.setInputFiles("#dropzone-file", join(state.assetsDir, "arc-pendant.glb"))
		await pause(1200)
		await click('button:has-text("Upload 1 file")', 500)
		await page.waitForSelector("text=arc-pendant.glb", { timeout: 90000 })
		await pause(3500)
		mark("done")
		const list = await (await apiAs("lead"))(`/api/projects/${state.project.id}/assets`)
		const model = (await list.json()).find((asset) => asset.name === "arc-pendant.glb")
		state.assets["arc-pendant.glb"] = { id: model.id, versionId: model.latestVersion.id }
		saveState()
	},

	"image-annotation": async ({ page, open, click, drag, type, pause, shot, mark }) => {
		await clearOwnComments("campaign-hero.png")
		await open(assetPath("campaign-hero.png"), 4500)
		const box = await canvasBox(page)
		mark("ready")
		await click('button[aria-label="Rectangle Tool"]')
		await drag([within(box, 0.062, 0.672), within(box, 0.258, 0.768)])
		await click('button[aria-label="Pencil Tool"]')
		await drag(
			[
				within(box, 0.08, 0.5),
				within(box, 0.16, 0.508),
				within(box, 0.24, 0.498),
				within(box, 0.32, 0.507),
				within(box, 0.4, 0.5),
			],
			{ duration: 1000 }
		)
		await type("#comment-input", "The button feels heavy next to the headline. Try the clay accent?")
		await pause(400)
		await click('button[aria-label="Send comment"]', 1600)
		await click("text=The button feels heavy", 1800)
		mark("done")
		await shot("image-annotation.png")
	},

	"video-annotation": async ({ page, open, click, drag, type, pause, shot, mark }) => {
		await clearOwnComments("launch-teaser.mp4")
		await open(assetPath("launch-teaser.mp4"), 5000)
		await page.waitForSelector("video", { timeout: 60000 })
		mark("ready")
		await click('button[aria-label="Play"]', 4300)
		await click('button[aria-label="Pause"]', 700)
		const box = await page.locator("video").boundingBox()
		await click('button[aria-label="Rectangle Tool"]')
		await drag([within(box, 0.06, 0.38), within(box, 0.545, 0.635)])
		await type("#comment-input", "Hold on this line half a second longer before the cut.")
		await pause(400)
		await click('button[aria-label="Send comment"]', 1600)
		await click("text=Hold on this line", 1800)
		mark("done")
		await shot("video-annotation.png")
	},

	"model-annotation": async ({ page, open, click, drag, type, pause, shot, mark }) => {
		await clearOwnComments("arc-pendant.glb")
		await open(assetPath("arc-pendant.glb"), 6000)
		const box = await canvasBox(page)
		mark("ready")
		await drag([within(box, 0.64, 0.5), within(box, 0.44, 0.46)], { duration: 1400 })
		await pause(500)
		await click(within(box, 0.53, 0.73), 900)
		await page.waitForSelector("text=Pin placed on model", { timeout: 10000 })
		await type("#comment-input", "The glaze seam shows from this side. Can we turn the join to the back?")
		await pause(400)
		await click('button[aria-label="Send comment"]', 1600)
		await drag([within(box, 0.3, 0.4), within(box, 0.72, 0.3)], { duration: 1500 })
		await pause(600)
		await click('button[aria-label^="Go to comment 1"]', 2600)
		mark("done")
		await shot("model-annotation.png")
	},

	"pdf-review": async ({ page, open, click, drag, type, pause, shot, mark }) => {
		await clearOwnComments("brand-guidelines.pdf")
		await open(assetPath("brand-guidelines.pdf"), 5000)
		await canvasBox(page)
		mark("ready")
		await click('button[aria-label="Next page"]', 1800)
		await click('button[aria-label="Rectangle Tool"]')
		await drag([{ x: 466, y: 294 }, { x: 655, y: 602 }])
		await type("#comment-input", "Clay reads too orange on screen. Check it against the printed swatch.")
		await pause(400)
		await click('button[aria-label="Send comment"]', 1600)
		await click("text=Clay reads too orange", 1800)
		mark("done")
		await shot("pdf-review.png")
	},

	compare: async ({ open, click, pause, shot, mark }) => {
		await open(assetPath("campaign-hero.png"), 4500)
		mark("ready")
		await click('button:has-text("Compare")', 3200)
		await shot("compare.png")
		await click('button:has-text("Swipe")', 2600)
		await click('button:has-text("Difference")', 3000)
		await click('button:has-text("Side by side")', 1600)
		mark("done")
	},

	approve: async ({ page, open, click, type, pause, shot, mark }) => {
		const asLead = await apiAs("lead")
		await asLead(`/api/assets/versions/${state.heroV2}/reviews`, { method: "DELETE" })
		await open(assetPath("campaign-hero.png"), 4500)
		mark("ready")
		await click(page.getByRole("button", { name: "Fixed", exact: true }), 2000)
		await type('textarea[placeholder^="Add an optional note"]', "Signed off for launch.")
		await pause(400)
		await click('button:has-text("Approve")', 2600)
		mark("done")
		await shot("approved.png")
	},

	"quick-edit": async ({ page, open, click, type, pause, shot, mark }) => {
		const asLead = await apiAs("lead")
		const versionId = state.assets["packaging-sleeve.png"].versionId
		const pending = await (await asLead(`/api/assets/versions/${versionId}/proposals`)).json()
		for (const proposal of pending.proposals ?? []) {
			await asLead(`/api/proposals/${proposal.id}/decline`, { method: "POST" })
		}
		await open(assetPath("packaging-sleeve.png"), 4500)
		mark("ready")
		await click('button:has-text("Quick edit")', 1500)
		await click('button:has-text("Adjust tone")', 1200)
		await click('input[aria-label="Contrast slider"]', 300)
		for (let i = 0; i < 6; i++) {
			await page.keyboard.press("ArrowRight")
			await pause(120)
		}
		await page.fill("#edit-title", "")
		await type("#edit-title", "A touch more contrast for print")
		await pause(400)
		await click('button:has-text("Render proposal")', 1000)
		await page.waitForSelector("text=Ready to review", { timeout: 60000 })
		await pause(1500)
		mark("done")
		await pause(6000)
		await shot("quick-edit.png")
	},

	stills: async ({ open, shot }) => {
		await open("/dashboard", 5000)
		await shot("dashboard.png")
		await open(projectPath, 6000)
		await shot("project.png")
	},
}

const stage = await openStage({ outDir, cookie: await sessionCookie("lead"), apiUrl: API })
const timeline = {}
for (const name of wanted.length ? wanted : Object.keys(scenes)) {
	if (!scenes[name]) throw new Error(`Unknown scene ${name}`)
	const result = await stage.scene(name, scenes[name], { record: name !== "stills" && !name.startsWith("explore") })
	timeline[name] = result.marks
	console.log(`captured ${name} ${JSON.stringify(result.marks)}`)
}
await stage.close()
const timelinePath = join(outDir, "timeline.json")
let earlier = {}
try {
	earlier = JSON.parse(readFileSync(timelinePath, "utf8"))
} catch {
	earlier = {}
}
writeFileSync(timelinePath, JSON.stringify({ ...earlier, ...timeline }, null, "\t"))
