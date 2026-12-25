import { AgentRunStatus, AgentRuntime } from "@/types"

export const AGENT_MODELS = [
	{ id: "claude-opus-5-5", label: "Claude Opus 5.5 (default)" },
	{ id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
	{ id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
	{ id: "claude-fable-5-1", label: "Claude Fable 5.1" },
] as const

export const RUNTIME_LABELS: Record<AgentRuntime, string> = {
	HOSTED: "Runs on this server with your Anthropic API key",
	LOCAL: "Runs on your computer through Claude Code",
}

export const RUN_STATUS_LABELS: Record<AgentRunStatus, string> = {
	QUEUED: "Waiting",
	RUNNING: "Working",
	SUCCEEDED: "Done",
	FAILED: "Failed",
	CANCELLED: "Cancelled",
}

export const HANDLE_PATTERN = /^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/

export const isActiveRun = (status: AgentRunStatus): boolean => status === "QUEUED" || status === "RUNNING"

export const bridgeCommand = (apiUrl: string): string =>
	`SCULPT_API_URL=${apiUrl} SCULPT_TOKEN=<your personal access token> node apps/agent-bridge/dist/index.js`

export const bridgeCommandForPowerShell = (apiUrl: string): string =>
	`$env:SCULPT_API_URL="${apiUrl}"; $env:SCULPT_TOKEN="<your personal access token>"; node apps/agent-bridge/dist/index.js`
