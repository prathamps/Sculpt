import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const outputPath = path.join(root, "docs", "codemap.md")
const MAX_EXPORTS_SHOWN = 8

const sections = [
	{
		title: "apps/api — Express API (all business logic and data)",
		groups: [
			{ base: "apps/api/src/modules", each: true },
			{ base: "apps/api/src/jobs" },
			{ base: "apps/api/src/middleware" },
			{ base: "apps/api/src/storage" },
			{ base: "apps/api/src/realtime" },
			{ base: "apps/api/src/lib" },
			{ base: "apps/api/src", shallow: true },
		],
	},
	{
		title: "apps/web — Next.js app (a client of the API)",
		groups: [
			{ base: "apps/web/src/features", each: true },
			{ base: "apps/web/src/components", shallow: true },
			{ base: "apps/web/src/context" },
			{ base: "apps/web/src/hooks" },
			{ base: "apps/web/src/lib" },
			{ base: "apps/web/src/types" },
			{ base: "apps/web/src", shallow: true },
		],
		routes: "apps/web/src/app",
	},
	{
		title: "apps/mcp — MCP server for AI assistants (a client of the API)",
		groups: [
			{ base: "apps/mcp/src", shallow: true },
			{ base: "apps/mcp/src/server" },
			{ base: "apps/mcp/src/auth" },
			{ base: "apps/mcp/src/net" },
			{ base: "apps/mcp/src/sculpt" },
		],
	},
	{
		title: "apps/agent-bridge — runs local agents through Claude Code",
		groups: [{ base: "apps/agent-bridge/src" }],
	},
]

const toPosix = (value) => value.split(path.sep).join("/")

const sourceFiles = (dir) =>
	fs
		.readdirSync(dir, { withFileTypes: true })
		.filter((entry) => entry.isFile() && /\.(ts|tsx)$/.test(entry.name) && !/\.d\.ts$/.test(entry.name))
		.map((entry) => entry.name)
		.sort()

const subdirectories = (dir) =>
	fs
		.readdirSync(dir, { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => entry.name)
		.sort()

const exportsOf = (file) => {
	const text = fs.readFileSync(file, "utf8")
	const names = new Set()
	for (const match of text.matchAll(/^export\s+(?:default\s+)?(?:async\s+)?(?:const|function|class|interface|type|enum)\s+([A-Za-z0-9_]+)/gm)) {
		names.add(match[1])
	}
	for (const match of text.matchAll(/^export\s+default\s+([A-Za-z0-9_]+)\s*$/gm)) names.add(match[1])
	for (const match of text.matchAll(/^export\s*\{([^}]+)\}/gm)) {
		for (const name of match[1].split(",")) {
			const cleaned = name.trim().split(/\s+as\s+/).pop()
			if (cleaned && !cleaned.startsWith("type ")) names.add(cleaned)
		}
	}
	return [...names]
}

const purposeOf = (dir) => {
	const readme = path.join(dir, "README.md")
	if (!fs.existsSync(readme)) return null
	const paragraph = fs
		.readFileSync(readme, "utf8")
		.replace(/\r\n/g, "\n")
		.split("\n\n")
		.map((block) => block.trim())
		.find((block) => block && !block.startsWith("#"))
	return paragraph ? paragraph.replace(/\n/g, " ") : null
}

const describeFile = (dir, name) => {
	const names = exportsOf(path.join(dir, name))
	const shown = names.slice(0, MAX_EXPORTS_SHOWN).join(", ")
	const more = names.length > MAX_EXPORTS_SHOWN ? `, +${names.length - MAX_EXPORTS_SHOWN} more` : ""
	return `- \`${name}\`${shown ? ` — ${shown}${more}` : ""}`
}

const describeFolder = (dir, depth = 0, shallow = false) => {
	const relative = toPosix(path.relative(root, dir))
	const lines = [`${"#".repeat(3 + Math.min(depth, 1))} \`${relative}\``, ""]
	const purpose = purposeOf(dir)
	if (purpose) lines.push(purpose, "")
	const files = sourceFiles(dir)
	const sources = files.filter((name) => !/\.test\.tsx?$/.test(name))
	const tests = files.length - sources.length
	lines.push(...sources.map((name) => describeFile(dir, name)))
	if (tests > 0) lines.push(`- ${tests} test file${tests === 1 ? "" : "s"}`)
	lines.push("")
	for (const child of shallow ? [] : subdirectories(dir)) {
		const childDir = path.join(dir, child)
		if (sourceFiles(childDir).length > 0) lines.push(...describeFolder(childDir, depth + 1))
	}
	return lines
}

const routesOf = (appDir) => {
	const routes = []
	const walk = (dir) => {
		for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
			const full = path.join(dir, entry.name)
			if (entry.isDirectory()) walk(full)
			else if (entry.name === "page.tsx" || entry.name === "route.ts") {
				const route = toPosix(path.relative(appDir, dir)) || ""
				routes.push(`- \`/${route}\` — ${toPosix(path.relative(root, full))}`)
			}
		}
	}
	walk(appDir)
	return routes.sort()
}

export const buildCodemap = () => {
	const lines = [
		"# Codemap",
		"",
		"Where things live, for people and AI assistants. Generated from the source and each folder's README by `node scripts/codemap.mjs`; CI fails when it is out of date, so regenerate it instead of editing it.",
		"",
	]
	for (const section of sections) {
		lines.push(`## ${section.title}`, "")
		for (const group of section.groups) {
			const base = path.join(root, group.base)
			if (!fs.existsSync(base)) continue
			const folders = group.each ? subdirectories(base).map((name) => path.join(base, name)) : [base]
			for (const folder of folders) lines.push(...describeFolder(folder, 0, !!group.shallow))
		}
		if (section.routes) {
			lines.push(`### Pages (\`${section.routes}\`)`, "", ...routesOf(path.join(root, section.routes)), "")
		}
	}
	return `${lines.join("\n").trimEnd()}\n`
}

const generated = buildCodemap()

if (process.argv.includes("--check")) {
	const current = fs.existsSync(outputPath) ? fs.readFileSync(outputPath, "utf8").replace(/\r\n/g, "\n") : ""
	if (current !== generated) {
		console.error("docs/codemap.md is out of date. Run `node scripts/codemap.mjs` and commit the result.")
		process.exit(1)
	}
	console.log("docs/codemap.md is current.")
} else {
	fs.writeFileSync(outputPath, generated)
	console.log(`Wrote ${toPosix(path.relative(root, outputPath))}`)
}
