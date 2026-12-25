import { AgentRun, AgentRunStatus, Prisma } from "@prisma/client"
import { prisma } from "../../lib/prisma"
import { logger } from "../../lib/logger"
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../../lib/errors"
import { io } from "../../realtime/socket"
import { enqueueJob } from "../../jobs/job-queue"
import { createComment } from "../comments/comments.service"
import { clearAgentRunTokenCache, newAgentRunToken, revokeAgentRunToken } from "./agent-run-tokens"

export const AGENT_RUN_JOB = "agent.run"
const DAY_MS = 24 * 3600000
const RUN_LIST_LIMIT = 50
const MAX_INSTRUCTION_LENGTH = 4000
const MAX_SUMMARY_LENGTH = 4000

export const RUN_INCLUDE = {
	agent: { select: { id: true, handle: true, runtime: true } },
	requestedBy: { select: { id: true, name: true } },
	proposals: { select: { id: true, title: true, status: true } },
} satisfies Prisma.AgentRunInclude

export const RUN_OMIT = { tokenHash: true } satisfies Prisma.AgentRunOmit

export type AgentRunRecord = Omit<AgentRun, "tokenHash">

export type AgentRunView = Prisma.AgentRunGetPayload<{ include: typeof RUN_INCLUDE; omit: typeof RUN_OMIT }>

export interface RunRequest {
	agentId: string
	requestedById: string
	instruction: string
	triggerCommentId?: string | null
	assetVersionId?: string | null
}

const announceRun = (run: Pick<AgentRun, "id" | "projectId" | "status" | "agentId">): void => {
	io.to(`project:${run.projectId}`).emit("agent-run-updated", {
		runId: run.id,
		agentId: run.agentId,
		status: run.status,
	})
}

export const runsStartedToday = (agentId: string, now = Date.now()): Promise<number> =>
	prisma.agentRun.count({ where: { agentId, createdAt: { gte: new Date(now - DAY_MS) } } })

export const requestRun = async (request: RunRequest): Promise<AgentRunView> => {
	const agent = await prisma.agent.findUnique({ where: { id: request.agentId } })
	if (!agent || !agent.enabled) throw new NotFoundError("This agent is not available")
	if ((await runsStartedToday(agent.id)) >= agent.maxRunsPerDay) {
		throw new ConflictError(`@${agent.handle} has reached its limit of ${agent.maxRunsPerDay} runs a day`)
	}
	const instruction = request.instruction.trim().slice(0, MAX_INSTRUCTION_LENGTH)
	if (!instruction) throw new ValidationError("Tell the agent what to do")

	const run = await prisma.$transaction(async (tx) => {
		const created = await tx.agentRun.create({
			data: {
				agentId: agent.id,
				projectId: agent.projectId,
				requestedById: request.requestedById,
				triggerCommentId: request.triggerCommentId ?? null,
				assetVersionId: request.assetVersionId ?? null,
				instruction,
				runtime: agent.runtime,
			},
			include: RUN_INCLUDE,
			omit: RUN_OMIT,
		})
		if (agent.runtime === "HOSTED") {
			await enqueueJob(AGENT_RUN_JOB, { runId: created.id, projectId: agent.projectId }, { maxAttempts: 1 }, tx)
		}
		return created
	})
	announceRun(run)
	return run
}

export const getRun = async (runId: string): Promise<AgentRunView> => {
	const run = await prisma.agentRun.findUnique({ where: { id: runId }, include: RUN_INCLUDE, omit: RUN_OMIT })
	if (!run) throw new NotFoundError("Agent run not found")
	return run
}

export const listRuns = (projectId: string, agentId?: string): Promise<AgentRunView[]> =>
	prisma.agentRun.findMany({
		where: { projectId, ...(agentId ? { agentId } : {}) },
		include: RUN_INCLUDE,
		omit: RUN_OMIT,
		orderBy: { createdAt: "desc" },
		take: RUN_LIST_LIMIT,
	})

export const startRun = async (runId: string, claimedBy: string): Promise<{ run: AgentRunRecord; token: string } | null> => {
	const { token, tokenHash, expiresAt } = newAgentRunToken()
	const { count } = await prisma.agentRun.updateMany({
		where: { id: runId, status: "QUEUED" },
		data: { status: "RUNNING", startedAt: new Date(), claimedBy, tokenHash, tokenExpiresAt: expiresAt },
	})
	if (count === 0) return null
	const run = await prisma.agentRun.findUniqueOrThrow({ where: { id: runId }, omit: RUN_OMIT })
	announceRun(run)
	return { run, token }
}

export const claimLocalRun = async (
	callerId: string,
	bridgeName: string
): Promise<{ run: AgentRunRecord; token: string } | null> => {
	const candidates = await prisma.agentRun.findMany({
		where: {
			status: "QUEUED",
			runtime: "LOCAL",
			agent: {
				createdById: callerId,
				enabled: true,
				project: { members: { some: { userId: callerId, role: "OWNER" } } },
			},
		},
		orderBy: { createdAt: "asc" },
		select: { id: true },
		take: 5,
	})
	for (const candidate of candidates) {
		const started = await startRun(candidate.id, bridgeName)
		if (started) return started
	}
	return null
}

const threadRootOf = async (commentId: string): Promise<{ id: string; assetVersionId: string } | null> => {
	const comment = await prisma.comment.findUnique({
		where: { id: commentId },
		select: { id: true, parentId: true, assetVersionId: true },
	})
	if (!comment) return null
	return { id: comment.parentId ?? comment.id, assetVersionId: comment.assetVersionId }
}

export const replyAsAgent = async (run: Pick<AgentRun, "triggerCommentId" | "agentId">, content: string): Promise<void> => {
	if (!run.triggerCommentId) return
	const root = await threadRootOf(run.triggerCommentId)
	const agent = await prisma.agent.findUnique({ where: { id: run.agentId }, select: { userId: true, enabled: true } })
	if (!root || !agent?.enabled) return
	try {
		await createComment({
			content: content.slice(0, MAX_SUMMARY_LENGTH),
			assetVersionId: root.assetVersionId,
			userId: agent.userId,
			parentId: root.id,
			authorRole: "MEMBER",
		})
	} catch (error) {
		logger.error("Could not post the agent's reply", error, { triggerCommentId: run.triggerCommentId })
	}
}

const failureReply = (reason: string | null | undefined): string =>
	`I couldn't finish this: ${reason ?? "something went wrong"}.`

export const failRunBeforeStart = async (runId: string, reason: string): Promise<AgentRunRecord | null> => {
	const { count } = await prisma.agentRun.updateMany({
		where: { id: runId, status: "QUEUED" },
		data: { status: "FAILED", failureReason: reason.slice(0, 1000), finishedAt: new Date() },
	})
	if (count === 0) return null
	const run = await prisma.agentRun.findUniqueOrThrow({ where: { id: runId }, omit: RUN_OMIT })
	await replyAsAgent(run, failureReply(reason))
	announceRun(run)
	return run
}

export interface RunOutcome {
	status: Extract<AgentRunStatus, "SUCCEEDED" | "FAILED">
	summary?: string | null
	failureReason?: string | null
	inputTokens?: number
	outputTokens?: number
	steps?: Prisma.InputJsonValue
}

export const finishRun = async (runId: string, outcome: RunOutcome): Promise<AgentRunRecord | null> => {
	const { count } = await prisma.agentRun.updateMany({
		where: { id: runId, status: "RUNNING" },
		data: {
			status: outcome.status,
			summary: outcome.summary?.slice(0, MAX_SUMMARY_LENGTH) ?? null,
			failureReason: outcome.failureReason?.slice(0, 1000) ?? null,
			inputTokens: outcome.inputTokens ?? 0,
			outputTokens: outcome.outputTokens ?? 0,
			...(outcome.steps !== undefined ? { steps: outcome.steps } : {}),
			finishedAt: new Date(),
		},
	})
	await revokeAgentRunToken(runId)
	if (count === 0) return null
	const run = await prisma.agentRun.findUniqueOrThrow({ where: { id: runId }, omit: RUN_OMIT })
	const reply =
		outcome.status === "SUCCEEDED"
			? outcome.summary || "Done."
			: failureReply(outcome.failureReason)
	await replyAsAgent(run, reply)
	announceRun(run)
	return run
}

export const cancelRun = async (runId: string, actor: { userId: string; isOwner: boolean }): Promise<AgentRunView> => {
	const run = await getRun(runId)
	if (run.requestedById !== actor.userId && !actor.isOwner) {
		throw new ForbiddenError("Only the person who asked, or a project owner, can cancel this run")
	}
	const { count } = await prisma.agentRun.updateMany({
		where: { id: runId, status: { in: ["QUEUED", "RUNNING"] } },
		data: { status: "CANCELLED", finishedAt: new Date(), failureReason: "Cancelled" },
	})
	if (count === 0) throw new ConflictError("This run has already finished")
	await revokeAgentRunToken(runId)
	const cancelled = await getRun(runId)
	announceRun(cancelled)
	return cancelled
}

export const cancelRunsOfAgent = async (agentId: string, reason: string): Promise<number> => {
	const unfinished = await prisma.agentRun.findMany({
		where: { agentId, status: { in: ["QUEUED", "RUNNING"] } },
		select: { id: true, projectId: true, agentId: true },
	})
	if (unfinished.length === 0) return 0
	await prisma.agentRun.updateMany({
		where: { id: { in: unfinished.map((run) => run.id) }, status: { in: ["QUEUED", "RUNNING"] } },
		data: {
			status: "CANCELLED",
			finishedAt: new Date(),
			failureReason: reason,
			tokenHash: null,
			tokenExpiresAt: null,
		},
	})
	clearAgentRunTokenCache()
	for (const run of unfinished) announceRun({ ...run, status: "CANCELLED" })
	return unfinished.length
}

export const isRunCancelled = async (runId: string): Promise<boolean> => {
	const run = await prisma.agentRun.findUnique({ where: { id: runId }, select: { status: true } })
	return !run || run.status === "CANCELLED"
}
