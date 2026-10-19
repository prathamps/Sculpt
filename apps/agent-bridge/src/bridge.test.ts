import { afterEach, describe, expect, it, vi } from "vitest"
import { BridgeError, TransientBridgeError, claimRun, configFromEnv, nextBackoffMs, processRun, runIsOver } from "./bridge.js"
import { claudeArgsFor, mcpConfigFor, outcomeFrom, promptFor, shouldRetryThroughShell, treeKillCommand } from "./claude-run.js"

const config = {
	apiUrl: "http://sculpt.test",
	token: "sculpt_pat_x",
	claudeBinary: "claude",
	pollIntervalMs: 1000,
	bridgeName: "laptop",
	once: true,
}

afterEach(() => {
	vi.unstubAllGlobals()
})

describe("bridge configuration", () => {
	it("requires the API address and a personal access token", () => {
		expect(() => configFromEnv({}, [])).toThrow(BridgeError)
		expect(() => configFromEnv({ SCULPT_API_URL: "http://x", SCULPT_TOKEN: "sculpt_agt_y" }, [])).toThrow(/personal access token/)
		expect(configFromEnv({ SCULPT_API_URL: "http://x/", SCULPT_TOKEN: "sculpt_pat_y" }, ["--once"])).toMatchObject({
			apiUrl: "http://x",
			once: true,
			claudeBinary: "claude",
		})
	})
})

describe("running Claude Code", () => {
	it("keeps people's text out of the command line so a comment can never become a shell command", () => {
		const args = claudeArgsFor("C:\\Temp\\sculpt agent\\mcp.json", true)
		expect(args).toContain('"C:\\Temp\\sculpt agent\\mcp.json"')
		expect(args.join(" ")).not.toMatch(/mentioned/)
		expect(promptFor({ systemPrompt: "You are @fixer.", instruction: "@fixer brighten it & rm -rf /" })).toContain("rm -rf /")
	})

	it("falls back to a shell only when Windows cannot start a command shim directly", () => {
		const missing = Object.assign(new Error("spawn claude ENOENT"), { code: "ENOENT" })
		expect(shouldRetryThroughShell(missing, "win32")).toBe(true)
		expect(shouldRetryThroughShell(missing, "linux")).toBe(false)
	})

	it("switches off every built-in tool and the person's own settings, so a comment can only reach Sculpt", () => {
		const args = claudeArgsFor("/tmp/m.json", false)
		const valueAfter = (flag: string) => args[args.indexOf(flag) + 1]
		expect(valueAfter("--tools")).toBe("")
		expect(valueAfter("--permission-mode")).toBe("dontAsk")
		expect(valueAfter("--setting-sources")).toBe("project")
		expect(args).toContain("--no-session-persistence")
		expect(claudeArgsFor("/tmp/m.json", true)[claudeArgsFor("/tmp/m.json", true).indexOf("--tools") + 1]).toBe("\"\"")
	})

	it("gives Claude Code only the Sculpt MCP server, authorised by the run's own token", () => {
		expect(mcpConfigFor("http://mcp.test/mcp", "sculpt_agt_1")).toEqual({
			mcpServers: { sculpt: { type: "http", url: "http://mcp.test/mcp", headers: { Authorization: "Bearer sculpt_agt_1" } } },
		})
		expect(claudeArgsFor("/tmp/m.json", false)).toEqual(expect.arrayContaining(["--strict-mcp-config", "mcp__sculpt__*"]))
	})

	it("reads the final result from Claude Code's JSON output", () => {
		expect(outcomeFrom(0, '{"type":"result","result":"Proposed a tighter crop.","is_error":false}', "")).toEqual({
			ok: true,
			summary: "Proposed a tighter crop.",
		})
		expect(outcomeFrom(1, '{"type":"result","subtype":"error_max_turns","is_error":true}', "").ok).toBe(false)
		expect(outcomeFrom(127, "", "claude: command not found")).toEqual({ ok: false, summary: "Claude Code failed: claude: command not found" })
	})
})

describe("talking to Sculpt", () => {
	it("treats outages as temporary and refusals as fatal", async () => {
		vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 502 })))
		await expect(claimRun(config)).rejects.toBeInstanceOf(TransientBridgeError)
		vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("ECONNREFUSED")))
		await expect(claimRun(config)).rejects.toBeInstanceOf(TransientBridgeError)
		vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: "no" }), { status: 403 })))
		await expect(claimRun(config)).rejects.toBeInstanceOf(BridgeError)
	})

	it("stops Claude Code once Sculpt says the run is over, including a revoked token", () => {
		expect(runIsOver(401)).toBe(true)
		expect(runIsOver(404)).toBe(true)
		expect(runIsOver(502)).toBe(false)
		expect(runIsOver(200)).toBe(false)
	})

	it("kills the whole process tree on Windows, not just the shell", () => {
		expect(treeKillCommand(42)).toEqual(["taskkill", ["/pid", "42", "/T", "/F"]])
	})

	it("backs off up to five minutes", () => {
		expect(nextBackoffMs(0, 5000)).toBe(5000)
		expect(nextBackoffMs(5000, 5000)).toBe(10000)
		expect(nextBackoffMs(400000, 5000)).toBe(300000)
	})
})

describe("processing a run", () => {
	it("logs when Sculpt does not record the result", async () => {
		vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 500 })))
		const log = vi.fn()
		const run = { runId: "r3", token: "sculpt_agt_3", mcpUrl: "http://mcp", instruction: "hi", systemPrompt: "sys" }
		await processRun(config, run, async () => ({ ok: true, summary: "x" }), log)
		expect(log).toHaveBeenCalledWith(expect.stringContaining("did not record"))
	})

	it("reports success with the summary using the run token, not the person's token", async () => {
		const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }))
		vi.stubGlobal("fetch", fetchMock)
		const run = { runId: "r1", token: "sculpt_agt_1", mcpUrl: "http://mcp", instruction: "hi", systemPrompt: "sys" }

		await processRun(config, run, async () => ({ ok: true, summary: "All done" }))

		const [url, init] = fetchMock.mock.calls[0]
		expect(url).toBe("http://sculpt.test/api/agent-runs/r1/complete")
		expect(init.headers.authorization).toBe("Bearer sculpt_agt_1")
		expect(JSON.parse(init.body)).toEqual({ status: "SUCCEEDED", summary: "All done" })
	})

	it("reports failures with the reason", async () => {
		const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }))
		vi.stubGlobal("fetch", fetchMock)
		const run = { runId: "r2", token: "sculpt_agt_2", mcpUrl: null, instruction: "hi", systemPrompt: "sys" }

		await processRun(config, run, async () => ({ ok: false, summary: "no MCP" }))

		expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ status: "FAILED", failureReason: "no MCP" })
	})
})
