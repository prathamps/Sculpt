import { randomUUID } from "crypto"
import { Agent, AgentRuntime, Prisma } from "@prisma/client"
import { prisma } from "../../lib/prisma"
import { ConflictError, NotFoundError, ValidationError } from "../../lib/errors"
import { openSecret, sealSecret } from "../../lib/secret-box"
import { forgetMembership } from "../projects/access"

export const AGENT_EMAIL_DOMAIN = "agents.sculpt.invalid"
export const AGENT_PROJECT_ROLE = "MEMBER" as const
export const HANDLE_PATTERN = /^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/
export const MAX_AGENTS_PER_PROJECT = 10

export interface AgentView {
	id: string
	projectId: string
	userId: string
	handle: string
	runtime: AgentRuntime
	model: string | null
	instructions: string | null
	maxRunsPerDay: number
	enabled: boolean
	hasApiKey: boolean
	createdAt: Date
	updatedAt: Date
}

export interface AgentInput {
	handle: string
	runtime: AgentRuntime
	model?: string | null
	instructions?: string | null
	apiKey?: string | null
	maxRunsPerDay?: number
}

export type AgentPatch = Partial<Omit<AgentInput, "handle">> & { enabled?: boolean }

export const toAgentView = (agent: Agent): AgentView => ({
	id: agent.id,
	projectId: agent.projectId,
	userId: agent.userId,
	handle: agent.handle,
	runtime: agent.runtime,
	model: agent.model,
	instructions: agent.instructions,
	maxRunsPerDay: agent.maxRunsPerDay,
	enabled: agent.enabled,
	hasApiKey: !!agent.apiKeyCiphertext,
	createdAt: agent.createdAt,
	updatedAt: agent.updatedAt,
})

export const agentEmailFor = (handle: string): string =>
	`${handle}+${randomUUID().slice(0, 8)}@${AGENT_EMAIL_DOMAIN}`

const sealedKey = (apiKey: string | null | undefined): string | null | undefined => {
	if (apiKey === undefined) return undefined
	if (apiKey === null || apiKey.trim() === "") return null
	return sealSecret(apiKey.trim())
}

const assertHostedHasKey = (runtime: AgentRuntime, sealed: string | null | undefined, existing?: string | null) => {
	if (runtime === "HOSTED" && !(sealed ?? existing)) {
		throw new ValidationError("A hosted agent needs an Anthropic API key")
	}
}

const isUniqueViolation = (error: unknown): boolean =>
	error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"

export const listAgents = async (projectId: string): Promise<AgentView[]> =>
	(await prisma.agent.findMany({ where: { projectId }, orderBy: { createdAt: "asc" } })).map(toAgentView)

export const getAgent = async (agentId: string): Promise<Agent> => {
	const agent = await prisma.agent.findUnique({ where: { id: agentId } })
	if (!agent) throw new NotFoundError("Agent not found")
	return agent
}

export const createAgent = async (
	projectId: string,
	input: AgentInput,
	createdById: string
): Promise<AgentView> => {
	if (!HANDLE_PATTERN.test(input.handle)) {
		throw new ValidationError("Handles use 3 to 32 lowercase letters, digits and dashes")
	}
	const sealed = sealedKey(input.apiKey)
	assertHostedHasKey(input.runtime, sealed)
	const existing = await prisma.agent.count({ where: { projectId } })
	if (existing >= MAX_AGENTS_PER_PROJECT) {
		throw new ValidationError(`A project can have at most ${MAX_AGENTS_PER_PROJECT} agents`)
	}

	try {
		const agent = await prisma.$transaction(async (tx) => {
			const user = await tx.user.create({
				data: { email: agentEmailFor(input.handle), name: input.handle, kind: "AGENT", emailNotifications: false },
			})
			await tx.projectMember.create({ data: { projectId, userId: user.id, role: AGENT_PROJECT_ROLE } })
			return tx.agent.create({
				data: {
					projectId,
					userId: user.id,
					handle: input.handle,
					runtime: input.runtime,
					model: input.model ?? null,
					instructions: input.instructions ?? null,
					apiKeyCiphertext: sealed ?? null,
					maxRunsPerDay: input.maxRunsPerDay ?? 50,
					createdById,
				},
			})
		})
		return toAgentView(agent)
	} catch (error) {
		if (isUniqueViolation(error)) throw new ConflictError(`@${input.handle} already exists in this project`)
		throw error
	}
}

const setMembership = async (agent: Agent, enabled: boolean): Promise<void> => {
	if (enabled) {
		await prisma.projectMember.upsert({
			where: { projectId_userId: { projectId: agent.projectId, userId: agent.userId } },
			create: { projectId: agent.projectId, userId: agent.userId, role: AGENT_PROJECT_ROLE },
			update: { role: AGENT_PROJECT_ROLE },
		})
	} else {
		await prisma.projectMember.deleteMany({ where: { projectId: agent.projectId, userId: agent.userId } })
		await prisma.agentRun.updateMany({
			where: { agentId: agent.id, status: "QUEUED" },
			data: { status: "CANCELLED", finishedAt: new Date(), failureReason: "The agent was turned off" },
		})
	}
	forgetMembership(agent.projectId, agent.userId)
}

export const updateAgent = async (agentId: string, patch: AgentPatch): Promise<AgentView> => {
	const agent = await getAgent(agentId)
	const sealed = sealedKey(patch.apiKey)
	const runtime = patch.runtime ?? agent.runtime
	assertHostedHasKey(runtime, sealed, sealed === null ? null : agent.apiKeyCiphertext)

	const updated = await prisma.agent.update({
		where: { id: agentId },
		data: {
			runtime,
			...(patch.model !== undefined ? { model: patch.model } : {}),
			...(patch.instructions !== undefined ? { instructions: patch.instructions } : {}),
			...(patch.maxRunsPerDay !== undefined ? { maxRunsPerDay: patch.maxRunsPerDay } : {}),
			...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
			...(sealed !== undefined ? { apiKeyCiphertext: sealed } : {}),
		},
	})
	if (patch.enabled !== undefined && patch.enabled !== agent.enabled) await setMembership(updated, patch.enabled)
	return toAgentView(updated)
}

export const agentApiKey = (agent: Pick<Agent, "apiKeyCiphertext">): string | null =>
	agent.apiKeyCiphertext ? openSecret(agent.apiKeyCiphertext) : null

export const agentsForUsers = (userIds: string[]) =>
	prisma.agent.findMany({ where: { userId: { in: userIds }, enabled: true } })
