import os from "os"
import { ClaimedRun, ClaudeOutcome, RunControl, runClaude } from "./claude-run.js"

export const HEARTBEAT_INTERVAL_MS = 5 * 60000
const DEFAULT_POLL_SECONDS = 5
const MAX_BACKOFF_MS = 5 * 60000

export interface BridgeConfig {
	apiUrl: string
	token: string
	claudeBinary: string
	pollIntervalMs: number
	bridgeName: string
	once: boolean
}

export type Runner = (run: ClaimedRun, claudeBinary: string, control: RunControl) => Promise<ClaudeOutcome>

export class BridgeError extends Error {}

export class TransientBridgeError extends Error {}

export const configFromEnv = (env: NodeJS.ProcessEnv, argv: string[]): BridgeConfig => {
	const apiUrl = (env.SCULPT_API_URL ?? "").trim().replace(/\/+$/, "")
	const token = (env.SCULPT_TOKEN ?? "").trim()
	if (!apiUrl) throw new BridgeError("Set SCULPT_API_URL to your Sculpt API, e.g. https://sculpt.example.com")
	if (!token.startsWith("sculpt_pat_")) {
		throw new BridgeError("Set SCULPT_TOKEN to a personal access token (Account → AI & integrations) with the feedback scope")
	}
	const pollSeconds = Number(env.SCULPT_POLL_SECONDS)
	return {
		apiUrl,
		token,
		claudeBinary: env.CLAUDE_BINARY?.trim() || "claude",
		pollIntervalMs: (Number.isFinite(pollSeconds) && pollSeconds > 0 ? pollSeconds : DEFAULT_POLL_SECONDS) * 1000,
		bridgeName: env.SCULPT_BRIDGE_NAME?.trim() || `${os.userInfo().username}@${os.hostname()}`,
		once: argv.includes("--once"),
	}
}

const post = (config: BridgeConfig, path: string, bearer: string, body: unknown) =>
	fetch(`${config.apiUrl}${path}`, {
		method: "POST",
		headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json" },
		body: JSON.stringify(body),
	})

const isTransientStatus = (status: number): boolean => status === 429 || status >= 500

export const claimRun = async (config: BridgeConfig): Promise<ClaimedRun | null> => {
	let response: Response
	try {
		response = await post(config, "/api/agent-runs/claim", config.token, { bridge: config.bridgeName })
	} catch (error) {
		throw new TransientBridgeError(`Could not reach Sculpt: ${error instanceof Error ? error.message : String(error)}`)
	}
	if (response.status === 204) return null
	if (!response.ok) {
		const body = (await response.json().catch(() => ({}))) as { message?: string }
		const message = `Sculpt refused to hand out work (${response.status}): ${body.message ?? "no details"}`
		throw isTransientStatus(response.status) ? new TransientBridgeError(message) : new BridgeError(message)
	}
	return (await response.json()) as ClaimedRun
}

export const runIsOver = (status: number): boolean => status === 401 || status === 403 || status === 404

export const processRun = async (
	config: BridgeConfig,
	run: ClaimedRun,
	runner: Runner = runClaude,
	log: (line: string) => void = () => undefined
): Promise<ClaudeOutcome> => {
	let stopClaude: ((reason: string) => void) | null = null
	const heartbeat = setInterval(() => {
		void post(config, `/api/agent-runs/${run.runId}/heartbeat`, run.token, {})
			.then((response) => {
				if (runIsOver(response.status)) stopClaude?.("the run was cancelled in Sculpt")
			})
			.catch(() => undefined)
	}, HEARTBEAT_INTERVAL_MS)
	try {
		const outcome = await runner(run, config.claudeBinary, { onStart: (stop) => (stopClaude = stop) })
		const completed = await post(config, `/api/agent-runs/${run.runId}/complete`, run.token, {
			status: outcome.ok ? "SUCCEEDED" : "FAILED",
			...(outcome.ok ? { summary: outcome.summary } : { failureReason: outcome.summary }),
		}).catch((error: unknown) => error)
		if (!(completed instanceof Response) || !completed.ok) {
			const status = completed instanceof Response ? String(completed.status) : "network error"
			log(`Sculpt did not record the result of run ${run.runId} (${status}); it will time out on the server`)
		}
		return outcome
	} finally {
		clearInterval(heartbeat)
	}
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export const nextBackoffMs = (previousMs: number, pollIntervalMs: number): number =>
	Math.min(MAX_BACKOFF_MS, Math.max(pollIntervalMs, previousMs * 2))

export const runBridge = async (config: BridgeConfig, log: (line: string) => void): Promise<void> => {
	log(`Sculpt agent bridge "${config.bridgeName}" is waiting for work from ${config.apiUrl}`)
	let backoffMs = 0
	for (;;) {
		let run: ClaimedRun | null = null
		try {
			run = await claimRun(config)
			backoffMs = 0
		} catch (error) {
			if (!(error instanceof TransientBridgeError)) throw error
			backoffMs = nextBackoffMs(backoffMs, config.pollIntervalMs)
			log(`${error.message}. Trying again in ${Math.round(backoffMs / 1000)}s`)
			if (config.once) throw error
			await sleep(backoffMs)
			continue
		}
		if (run) {
			log(`Working on run ${run.runId}`)
			const outcome = await processRun(config, run, runClaude, log)
			log(`${outcome.ok ? "Finished" : "Failed"} run ${run.runId}: ${outcome.summary.slice(0, 200)}`)
		}
		if (config.once) return
		if (!run) await sleep(config.pollIntervalMs)
	}
}
