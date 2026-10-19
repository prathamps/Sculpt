import { Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { respondWithError } from "../../lib/http"
import { ForbiddenError, NotFoundError } from "../../lib/errors"
import { authorizedScope } from "../../middleware/authorize.middleware"
import { AuthenticatedUser } from "../../types"
import { recordAudit, requestIp } from "../audit/audit.service"
import { roleMeets } from "../projects/access"
import { mcpResource } from "../oauth/oauth.config"
import * as agents from "./agents.service"
import * as runs from "./agent-runs.service"
import { agentSystemPrompt } from "./hosted-runner"
import { extendAgentRunToken } from "./agent-run-tokens"

const AGENT_TARGET = "agent"

const agentInProject = async (agentId: string, projectId: string) => {
	const agent = await agents.getAgent(agentId)
	if (agent.projectId !== projectId) throw new NotFoundError("Agent not found")
	return agent
}

const assertVersionInProject = async (versionId: string, projectId: string): Promise<void> => {
	const version = await prisma.assetVersion.findFirst({
		where: { id: versionId, asset: { projectId } },
		select: { id: true },
	})
	if (!version) throw new NotFoundError("Version not found in this project")
}

const runOfToken = (req: Request): string => {
	if (req.auth?.method !== "agent_run" || req.auth.tokenId !== req.params.runId) {
		throw new ForbiddenError("Only the agent running this task can report on it")
	}
	return req.params.runId
}

export const listAgents = async (req: Request, res: Response): Promise<void> => {
	try {
		const { projectId } = authorizedScope(res)
		res.status(200).json({ agents: await agents.listAgents(projectId) })
	} catch (error) {
		respondWithError(res, error, "list agents")
	}
}

export const createAgent = async (req: Request, res: Response): Promise<void> => {
	try {
		const { projectId, userId } = authorizedScope(res)
		const agent = await agents.createAgent(projectId, req.body, userId)
		await recordAudit({
			action: "agent.created",
			targetType: AGENT_TARGET,
			targetId: agent.id,
			actorId: userId,
			metadata: { projectId, handle: agent.handle, runtime: agent.runtime },
			ipAddress: requestIp(req),
		})
		res.status(201).json(agent)
	} catch (error) {
		respondWithError(res, error, "create agent")
	}
}

export const updateAgent = async (req: Request, res: Response): Promise<void> => {
	try {
		const { projectId, userId } = authorizedScope(res)
		await agentInProject(req.params.agentId, projectId)
		const agent = await agents.updateAgent(req.params.agentId, req.body)
		await recordAudit({
			action: req.body.enabled === false ? "agent.disabled" : "agent.updated",
			targetType: AGENT_TARGET,
			targetId: agent.id,
			actorId: userId,
			metadata: {
				projectId,
				fields: Object.keys(req.body).filter((key) => key !== "apiKey"),
				apiKeyChanged: req.body.apiKey !== undefined,
			},
			ipAddress: requestIp(req),
		})
		res.status(200).json(agent)
	} catch (error) {
		respondWithError(res, error, "update agent")
	}
}

export const requestRun = async (req: Request, res: Response): Promise<void> => {
	try {
		const { projectId, userId } = authorizedScope(res)
		if ((req.user as AuthenticatedUser).kind !== "HUMAN") throw new ForbiddenError("Agents cannot start other agents")
		await agentInProject(req.params.agentId, projectId)
		if (req.body.assetVersionId) await assertVersionInProject(req.body.assetVersionId, projectId)
		const run = await runs.requestRun({
			agentId: req.params.agentId,
			requestedById: userId,
			instruction: req.body.instruction,
			assetVersionId: req.body.assetVersionId ?? null,
		})
		await recordAudit({
			action: "agent.run_requested",
			targetType: AGENT_TARGET,
			targetId: req.params.agentId,
			actorId: userId,
			metadata: { projectId, runId: run.id },
			ipAddress: requestIp(req),
		})
		res.status(202).json(run)
	} catch (error) {
		respondWithError(res, error, "start agent run")
	}
}

export const listRuns = async (req: Request, res: Response): Promise<void> => {
	try {
		const { projectId } = authorizedScope(res)
		const { agentId } = (res.locals.query ?? {}) as { agentId?: string }
		res.status(200).json({ runs: await runs.listRuns(projectId, agentId) })
	} catch (error) {
		respondWithError(res, error, "list agent runs")
	}
}

export const getRun = async (req: Request, res: Response): Promise<void> => {
	try {
		authorizedScope(res)
		res.status(200).json(await runs.getRun(req.params.runId))
	} catch (error) {
		respondWithError(res, error, "fetch agent run")
	}
}

export const cancelRun = async (req: Request, res: Response): Promise<void> => {
	try {
		const { userId, role } = authorizedScope(res)
		const run = await runs.cancelRun(req.params.runId, { userId, isOwner: roleMeets(role, "OWNER") })
		await recordAudit({
			action: "agent.run_cancelled",
			targetType: AGENT_TARGET,
			targetId: run.agentId,
			actorId: userId,
			metadata: { runId: run.id },
			ipAddress: requestIp(req),
		})
		res.status(200).json(run)
	} catch (error) {
		respondWithError(res, error, "cancel agent run")
	}
}

export const claimLocalRun = async (req: Request, res: Response): Promise<void> => {
	try {
		const user = req.user as AuthenticatedUser
		if (user.kind !== "HUMAN" || req.auth?.method === "agent_run") {
			throw new ForbiddenError("Only a person can run a local agent bridge")
		}
		const claimed = await runs.claimLocalRun(user.id, req.body.bridge)
		if (!claimed) {
			res.status(204).end()
			return
		}
		const run = await prisma.agentRun.findUniqueOrThrow({
			where: { id: claimed.run.id },
			include: {
				agent: { select: { handle: true, instructions: true } },
				requestedBy: { select: { name: true, email: true } },
				assetVersion: {
					select: { id: true, versionName: true, mediaType: true, asset: { select: { name: true } } },
				},
			},
		})
		const project = await prisma.project.findUnique({ where: { id: run.projectId }, select: { name: true } })
		res.status(200).json({
			runId: run.id,
			token: claimed.token,
			tokenExpiresAt: run.tokenExpiresAt,
			mcpUrl: mcpResource(),
			instruction: run.instruction,
			systemPrompt: agentSystemPrompt({
				handle: run.agent.handle,
				requesterName: run.requestedBy?.name || run.requestedBy?.email || "Someone",
				projectName: project?.name ?? "this project",
				assetName: run.assetVersion?.asset.name ?? null,
				version: run.assetVersion
					? { id: run.assetVersion.id, name: run.assetVersion.versionName, mediaType: run.assetVersion.mediaType }
					: null,
				triggerCommentId: run.triggerCommentId,
				customInstructions: run.agent.instructions,
			}),
		})
	} catch (error) {
		respondWithError(res, error, "claim agent run")
	}
}

export const heartbeat = async (req: Request, res: Response): Promise<void> => {
	try {
		const runId = runOfToken(req)
		const expiresAt = await extendAgentRunToken(runId)
		if (!expiresAt) throw new NotFoundError("This run is no longer running")
		res.status(200).json({ tokenExpiresAt: expiresAt })
	} catch (error) {
		respondWithError(res, error, "extend agent run")
	}
}

export const completeRun = async (req: Request, res: Response): Promise<void> => {
	try {
		const runId = runOfToken(req)
		const run = await runs.finishRun(runId, req.body)
		if (!run) throw new NotFoundError("This run is no longer running")
		res.status(200).json(run)
	} catch (error) {
		respondWithError(res, error, "complete agent run")
	}
}
