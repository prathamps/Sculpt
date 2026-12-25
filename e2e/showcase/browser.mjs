import { chromium } from "playwright-core"

export const WEB = process.env.SCULPT_WEB_URL || "http://localhost:3000"

export const launchBrowser = async () => {
	const options = {
		headless: true,
		args: [
			"--use-angle=swiftshader",
			"--enable-unsafe-swiftshader",
			"--no-sandbox",
			"--disable-dev-shm-usage",
			"--force-color-profile=srgb",
		],
	}
	try {
		return await chromium.launch({ ...options, channel: "chrome" })
	} catch {
		return chromium.launch({ ...options, channel: "msedge" })
	}
}

export const signIn = async (page, email, password) => {
	await page.goto(`${WEB}/login`, { waitUntil: "networkidle", timeout: 120000 })
	await page.fill("#email", email)
	await page.fill("#password", password)
	for (let attempt = 0; attempt < 3; attempt++) {
		const fired = page
			.waitForResponse((r) => r.url().includes("/api/auth/login"), { timeout: 8000 })
			.catch(() => null)
		await page.click('button[type="submit"]')
		if (await fired) {
			const arrived = await page
				.waitForURL("**/dashboard**", { timeout: 60000 })
				.then(() => true, () => false)
			if (arrived) return
		}
	}
	throw new Error("Sign-in did not reach the dashboard")
}
