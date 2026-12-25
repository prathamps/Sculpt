import { mkdirSync, renameSync, rmSync } from "node:fs"
import { join } from "node:path"
import { launchBrowser, WEB } from "./browser.mjs"

export const VIEWPORT = { width: 1440, height: 900 }

const POINTER_SCRIPT = `
	(() => {
		const install = () => {
			if (document.getElementById("showcase-pointer")) return
			const style = document.createElement("style")
			style.textContent = \`
				nextjs-portal { display: none !important; }
				#showcase-pointer {
					position: fixed; left: 0; top: 0; width: 22px; height: 22px; z-index: 2147483647;
					pointer-events: none; transform: translate(-100px, -100px);
					background: no-repeat url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='22' height='22' viewBox='0 0 22 22'><path d='M3 2 L3 18 L7.6 14 L10.6 20.4 L13.2 19.2 L10.2 13 L16.4 13 Z' fill='white' stroke='black' stroke-width='1.3' stroke-linejoin='round'/></svg>");
				}
				#showcase-pointer.pressed::after {
					content: ""; position: absolute; left: -9px; top: -9px; width: 24px; height: 24px;
					border-radius: 50%; background: rgba(255,255,255,0.28); border: 1.5px solid rgba(255,255,255,0.7);
				}
			\`
			document.head.appendChild(style)
			const pointer = document.createElement("div")
			pointer.id = "showcase-pointer"
			document.body.appendChild(pointer)
			const place = (event) => {
				pointer.style.transform = "translate(" + (event.clientX - 3) + "px," + (event.clientY - 2) + "px)"
			}
			window.addEventListener("mousemove", place, true)
			window.addEventListener("mousedown", (event) => { place(event); pointer.classList.add("pressed") }, true)
			window.addEventListener("mouseup", () => setTimeout(() => pointer.classList.remove("pressed"), 180), true)
		}
		if (document.body) install()
		document.addEventListener("DOMContentLoaded", install)
	})()
`

export const openStage = async ({ outDir, cookie, apiUrl }) => {
	mkdirSync(outDir, { recursive: true })
	const browser = await launchBrowser()
	const cookies = cookie.split("; ").map((pair) => {
		const separator = pair.indexOf("=")
		return {
			name: pair.slice(0, separator),
			value: pair.slice(separator + 1),
			url: apiUrl,
			httpOnly: true,
		}
	})

	let position = { x: 720, y: 450 }

	const scene = async (name, run, { record = true } = {}) => {
		const videoDir = join(outDir, `${name}-raw`)
		rmSync(videoDir, { recursive: true, force: true })
		const context = await browser.newContext({
			viewport: VIEWPORT,
			colorScheme: "dark",
			...(record ? { recordVideo: { dir: videoDir, size: VIEWPORT } } : {}),
		})
		await context.addCookies(cookies)
		await context.addInitScript(POINTER_SCRIPT)
		const page = await context.newPage()
		const startedAt = Date.now()
		const marks = {}

		const glide = async (x, y, duration = 650) => {
			const steps = Math.max(8, Math.round(duration / 16))
			const from = { ...position }
			for (let i = 1; i <= steps; i++) {
				const t = i / steps
				const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
				await page.mouse.move(from.x + (x - from.x) * eased, from.y + (y - from.y) * eased)
				await page.waitForTimeout(16)
			}
			position = { x, y }
		}
		const centerOf = async (target) => {
			const locator = typeof target === "string" ? page.locator(target).first() : target
			await locator.waitFor({ state: "visible", timeout: 30000 })
			const box = await locator.boundingBox()
			return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
		}
		const tools = {
			page,
			pause: (ms) => page.waitForTimeout(ms),
			mark: (label) => {
				marks[label] = (Date.now() - startedAt) / 1000
			},
			glide,
			click: async (target, pauseAfter = 350) => {
				const point = "x" in Object(target) ? target : await centerOf(target)
				await glide(point.x, point.y)
				await page.mouse.down()
				await page.waitForTimeout(70)
				await page.mouse.up()
				await page.waitForTimeout(pauseAfter)
			},
			drag: async (points, { duration = 900 } = {}) => {
				await glide(points[0].x, points[0].y)
				await page.mouse.down()
				await page.waitForTimeout(80)
				const perSegment = duration / (points.length - 1)
				for (const point of points.slice(1)) await glide(point.x, point.y, perSegment)
				await page.waitForTimeout(80)
				await page.mouse.up()
				await page.waitForTimeout(300)
			},
			type: async (selector, text, delay = 28) => {
				const point = await centerOf(selector)
				await glide(point.x, point.y)
				await page.click(selector)
				await page.keyboard.type(text, { delay })
			},
			open: async (path, settle = 2500) => {
				await page.goto(`${WEB}${path}`, { waitUntil: "domcontentloaded", timeout: 120000 })
				await page.waitForTimeout(settle)
				await page.mouse.move(position.x, position.y)
			},
			shot: async (file) => {
				await page.evaluate(() => {
					const pointer = document.getElementById("showcase-pointer")
					if (pointer) pointer.style.visibility = "hidden"
				})
				await page.screenshot({ path: join(outDir, file) })
				await page.evaluate(() => {
					const pointer = document.getElementById("showcase-pointer")
					if (pointer) pointer.style.visibility = "visible"
				})
			},
		}
		await run(tools)
		const video = page.video()
		await context.close()
		if (video) {
			const target = join(outDir, `${name}.webm`)
			rmSync(target, { force: true })
			renameSync(await video.path(), target)
			rmSync(videoDir, { recursive: true, force: true })
		}
		return { name, marks }
	}

	return { scene, close: () => browser.close() }
}
