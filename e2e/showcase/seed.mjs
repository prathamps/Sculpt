import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"

const API = process.env.SCULPT_API_URL || "http://localhost:3001"
const assetsDir = resolve(process.argv[2] || "out")
const statePath = resolve(process.argv[3] || join(assetsDir, "state.json"))

const earlier = existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : null
const stamp = Date.now()
const PASSWORD = earlier?.password ?? `Showcase-${stamp}-pw`
const PEOPLE = earlier
	? Object.values(earlier.users)
	: [
		{ key: "lead", name: "Maya Chen", email: `maya.${stamp}@example.com` },
		{ key: "designer", name: "Jonas Weber", email: `jonas.${stamp}@example.com` },
		{ key: "client", name: "Priya Nair", email: `priya.${stamp}@example.com` },
	]

const FILES = [
	["campaign-hero.png", "image/png"],
	["packaging-sleeve.png", "image/png"],
	["catalogue-spread.png", "image/png"],
	["launch-teaser.mp4", "video/mp4"],
	["brand-guidelines.pdf", "application/pdf"],
]

const session = () => {
	const jar = new Map()
	const call = async (path, options = {}) => {
		const cookie = Array.from(jar, ([name, value]) => `${name}=${value}`).join("; ")
		const res = await fetch(`${API}${path}`, {
			...options,
			headers: { ...(options.headers || {}), ...(cookie ? { cookie } : {}) },
		})
		for (const entry of res.headers.getSetCookie?.() ?? []) {
			const [pair] = entry.split(";")
			const separator = pair.indexOf("=")
			jar.set(pair.slice(0, separator).trim(), pair.slice(separator + 1).trim())
		}
		return res
	}
	const json = async (method, path, body) => {
		const res = await call(path, {
			method,
			headers: { "content-type": "application/json" },
			body: body === undefined ? undefined : JSON.stringify(body),
		})
		const text = await res.text()
		if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 300)}`)
		return text ? JSON.parse(text) : null
	}
	return { call, json }
}

const sessions = {}
const users = {}
for (const person of PEOPLE) {
	const client = session()
	if (!earlier) {
		await client.json("POST", "/api/auth/register", {
			email: person.email,
			password: PASSWORD,
			name: person.name,
		})
	}
	const login = await client.json("POST", "/api/auth/login", {
		email: person.email,
		password: PASSWORD,
	})
	sessions[person.key] = client
	users[person.key] = { ...person, id: login?.user?.id ?? login?.id ?? null }
}

const lead = sessions.lead
const existing = await lead.json("GET", "/api/projects")
for (const stale of existing.items ?? existing.projects ?? existing) {
	await lead.json("DELETE", `/api/projects/${stale.id}`)
}
const project = await lead.json("POST", "/api/projects", { name: "Arc pendant launch" })
const SIDE_PROJECTS = [
	["Halden rebrand", ["catalogue-spread.png"]],
	["Spring lookbook", ["campaign-hero-v2.png"]],
	["Showroom signage", ["packaging-sleeve.png"]],
]
for (const [name, fileNames] of SIDE_PROJECTS) {
	const side = await lead.json("POST", "/api/projects", { name })
	const sideForm = new FormData()
	for (const fileName of fileNames) {
		sideForm.append("images", new Blob([readFileSync(join(assetsDir, fileName))], {
			type: fileName.endsWith(".pdf") ? "application/pdf" : "image/png",
		}), fileName)
	}
	const sideUpload = await lead.call(`/api/projects/${side.id}/assets`, { method: "POST", body: sideForm })
	if (!sideUpload.ok) throw new Error(`side upload -> ${sideUpload.status}`)
}

const link = await lead.json("POST", `/api/projects/${project.id}/share-links`, { role: "EDITOR" })
const token = link.token ?? link.url?.split("/").pop()
for (const key of ["designer", "client"]) {
	await sessions[key].json("POST", `/api/share/${token}`)
}

const form = new FormData()
for (const [name, mime] of FILES) {
	form.append("images", new Blob([readFileSync(join(assetsDir, name))], { type: mime }), name)
}
const uploadRes = await sessions.designer.call(`/api/projects/${project.id}/assets`, {
	method: "POST",
	body: form,
})
if (!uploadRes.ok) throw new Error(`upload -> ${uploadRes.status} ${await uploadRes.text()}`)
const uploaded = await uploadRes.json()
const assets = Object.fromEntries(
	uploaded.map((asset) => [asset.name, { id: asset.id, versionId: asset.latestVersion.id }])
)

const comment = (who, versionId, body) =>
	sessions[who].json("POST", `/api/assets/versions/${versionId}/comments`, body)

const packaging = assets["packaging-sleeve.png"].versionId
const first = await comment("client", packaging, {
	content: "Love the spine. Can we see the sage glaze on the front panel as an option?",
})
await comment("designer", packaging, {
	content: "Yes, I'll add it as a second artboard tomorrow.",
	parentId: first.id,
})

const catalogue = assets["catalogue-spread.png"].versionId
await comment("client", catalogue, { content: "Approved from our side. The dark page works beautifully." })
await sessions.client.json("POST", `/api/assets/versions/${catalogue}/reviews`, {
	decision: "APPROVED",
	note: "Ready for print.",
})
await sessions.client.json("POST", `/api/assets/versions/${packaging}/reviews`, {
	decision: "CHANGES_REQUESTED",
	note: "One more glaze option, then good to go.",
})

writeFileSync(
	statePath,
	JSON.stringify({ password: PASSWORD, users, project: { id: project.id }, assets, assetsDir }, null, "\t")
)
console.log(`seeded project ${project.id}`)
console.log(Object.keys(assets).join(", "))
