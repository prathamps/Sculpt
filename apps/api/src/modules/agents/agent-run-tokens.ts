import { prisma } from "../../lib/prisma"
import { TtlCache } from "../../lib/ttl-cache"
import { generateSecret, hashSecret } from "../oauth/secrets"
import { Scope } from "../oauth/scopes"

export const AGENT_RUN_TOKEN_PREFIX = "sculpt_agt_"
export const AGENT_RUN_SCOPES: Scope[] = ["sculpt:read", "sculpt:feedback"]
export const DEFAULT_RUN_TOKEN_TTL_MS = 30 * 60000
const VERIFIED_TOKEN_CACHE_MS = 5000

export interface VerifiedAgentRunToken {
	runId: string
	agentId: string
	userId: string
	projectId: string
	scopes: Scope[]
	expiresAt: Date
}

const verifiedTokens = new TtlCache<VerifiedAgentRunToken>(VERIFIED_TOKEN_CACHE_MS)

export const clearAgentRunTokenCache = (): void => verifiedTokens.clear()

export const isAgentRunToken = (token: string): boolean => token.startsWith(AGENT_RUN_TOKEN_PREFIX)

export const newAgentRunToken = (ttlMs = DEFAULT_RUN_TOKEN_TTL_MS) => {
	const token = generateSecret(AGENT_RUN_TOKEN_PREFIX)
	return { token, tokenHash: hashSecret(token), expiresAt: new Date(Date.now() + ttlMs) }
}

export const extendAgentRunToken = async (runId: string, ttlMs = DEFAULT_RUN_TOKEN_TTL_MS): Promise<Date | null> => {
	const expiresAt = new Date(Date.now() + ttlMs)
	const { count } = await prisma.agentRun.updateMany({
		where: { id: runId, status: "RUNNING", tokenHash: { not: null } },
		data: { tokenExpiresAt: expiresAt },
	})
	verifiedTokens.clear()
	return count === 1 ? expiresAt : null
}

export const revokeAgentRunToken = async (runId: string): Promise<void> => {
	await prisma.agentRun.updateMany({
		where: { id: runId },
		data: { tokenHash: null, tokenExpiresAt: null },
	})
	verifiedTokens.clear()
}

export const verifyAgentRunToken = async (token: string): Promise<VerifiedAgentRunToken | null> => {
	if (!isAgentRunToken(token)) return null
	const tokenHash = hashSecret(token)
	const cached = verifiedTokens.get(tokenHash)
	if (cached) return cached.expiresAt.getTime() > Date.now() ? cached : null

	const run = await prisma.agentRun.findUnique({
		where: { tokenHash },
		select: {
			id: true,
			status: true,
			tokenExpiresAt: true,
			projectId: true,
			agent: { select: { id: true, userId: true, enabled: true } },
		},
	})
	if (!run || run.status !== "RUNNING" || !run.agent.enabled) return null
	if (!run.tokenExpiresAt || run.tokenExpiresAt.getTime() <= Date.now()) return null

	const verified: VerifiedAgentRunToken = {
		runId: run.id,
		agentId: run.agent.id,
		userId: run.agent.userId,
		projectId: run.projectId,
		scopes: AGENT_RUN_SCOPES,
		expiresAt: run.tokenExpiresAt,
	}
	verifiedTokens.set(tokenHash, verified)
	return verified
}
