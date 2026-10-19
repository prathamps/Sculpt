import os from "os"
import Anthropic from "@anthropic-ai/sdk"
import { z } from "zod"
import { prisma } from "../../lib/prisma"
import { logger } from "../../lib/logger"
import { AppError } from "../../lib/errors"
import { JobHandler, LEASE_LOST, RAN_TOO_LONG } from "../../jobs/job-handler"
import { agentApiKey } from "./agents.service"
import { AGENT_RUN_JOB, finishRun, isRunCancelled, startRun } from "./agent-runs.service"
import { extendAgentRunToken } from "./agent-run-tokens"
import { createSculptClient } from "./sculpt-client"
import { AgentStoppedError, DEFAULT_AGENT_MODEL, agentSystemPrompt, runHostedAgent } from "./hosted-runner"

const RUN_LEASE_MS = 5 * 60000
const RUN_MAX_RUNTIME_MS = 30 * 60000
const DEFAULT_AGENT_CONCURRENCY = 2

const agentConcurrency = (): number => Math.max(1, Number(process.env.AGENT_CONCURRENCY) || DEFAULT_AGENT_CONCURRENCY)
const payloadSchema = z.object({ runId: z.string().min(1) })

export const describeAgentFailure = (error: unknown): string => {
	if (error instanceof AgentStoppedError) return error.message
	if (error instanceof Anthropic.AuthenticationError) return "the Anthropic API key was rejected"
	if (error instanceof Anthropic.PermissionDeniedError) return "the Anthropic API key may not use this model"
	if (error instanceof Anthropic.RateLimitError) return "the Anthropic API is rate limiting this key; try again shortly"
	if (error instanceof Anthropic.APIError) return `the Anthropic API returned an error (${error.status ?? "no status"})`
	if (error instanceof AppError) return error.message
	logger.error("Hosted agent run failed", error)
	return "something went wrong on the server"
}

const SHAREABLE_GIVE_UP_REASONS = new Set([LEASE_LOST, RAN_TOO_LONG])

export const publicGiveUpReason = (reason: string): string =>
	SHAREABLE_GIVE_UP_REASONS.has(reason) ? reason.toLowerCase() : "something went wrong on the server"

const loadRun = (runId: string) =>
	prisma.agentRun.findUnique({
		where: { id: runId },
		include: {
			agent: true,
			requestedBy: { select: { name: true, email: true } },
			assetVersion: {
				select: {
					id: true,
					versionName: true,
					mediaType: true,
					asset: { select: { name: true, project: { select: { name: true } } } },
				},
			},
		},
	})

const failQueuedRun = async (runId: string, reason: string): Promise<void> => {
	await prisma.agentRun.updateMany({
		where: { id: runId, status: "QUEUED" },
		data: { status: "FAILED", failureReason: reason, finishedAt: new Date() },
	})
}

export const agentRunJob: JobHandler<z.infer<typeof payloadSchema>> = {
	kind: AGENT_RUN_JOB,
	parse: (payload) => payloadSchema.parse(payload),
	leaseMs: RUN_LEASE_MS,
	maxRuntimeMs: RUN_MAX_RUNTIME_MS,
	concurrency: agentConcurrency(),
	run: async ({ runId }, context) => {
		const run = await loadRun(runId)
		if (!run || run.status !== "QUEUED") return
		const apiKey = agentApiKey(run.agent)
		const started = await startRun(runId, `worker:${os.hostname()}`)
		if (!started) return
		if (!apiKey) {
			await finishRun(runId, { status: "FAILED", failureReason: "this agent has no Anthropic API key" })
			return
		}

		const project = run.assetVersion?.asset.project.name
			?? (await prisma.project.findUnique({ where: { id: run.projectId }, select: { name: true } }))?.name
			?? "this project"
		const system = agentSystemPrompt({
			handle: run.agent.handle,
			requesterName: run.requestedBy?.name || run.requestedBy?.email || "Someone",
			projectName: project,
			assetName: run.assetVersion?.asset.name ?? null,
			version: run.assetVersion
				? { id: run.assetVersion.id, name: run.assetVersion.versionName, mediaType: run.assetVersion.mediaType }
				: null,
			triggerCommentId: run.triggerCommentId,
			customInstructions: run.agent.instructions,
		})

		try {
			const result = await runHostedAgent(
				{
					model: run.agent.model ?? DEFAULT_AGENT_MODEL,
					system,
					instruction: run.instruction,
					sculpt: createSculptClient(started.token),
					isCancelled: async () => context.signal.aborted || (await isRunCancelled(runId)),
					heartbeat: async () => {
						await context.heartbeat()
						await extendAgentRunToken(runId)
					},
				},
				new Anthropic({ apiKey })
			)
			await finishRun(runId, {
				status: "SUCCEEDED",
				summary: result.summary,
				inputTokens: result.inputTokens,
				outputTokens: result.outputTokens,
				steps: result.steps as unknown as object[],
			})
		} catch (error) {
			if (await isRunCancelled(runId)) return
			await finishRun(runId, { status: "FAILED", failureReason: describeAgentFailure(error) })
		}
	},
	onGiveUp: async ({ runId }, reason) => {
		const shown = publicGiveUpReason(reason)
		if (!SHAREABLE_GIVE_UP_REASONS.has(reason)) logger.error("Hosted agent run gave up", undefined, { runId, reason })
		await failQueuedRun(runId, shown)
		await finishRun(runId, { status: "FAILED", failureReason: shown })
	},
}
