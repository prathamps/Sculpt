import { Scope } from "../scopes.js"
import { AccessTokenVerifier } from "./token-verifier.js"
import { Delegation, TokenRejectedError } from "./delegation.js"

export const PERSONAL_ACCESS_TOKEN_PREFIX = "sculpt_pat_"
export const AGENT_RUN_TOKEN_PREFIX = "sculpt_agt_"

const ISSUED_SECRET_BODY = /^[A-Za-z0-9_-]{43}$/

export const looksLikeIssuedToken = (token: string, prefix: string): boolean =>
	token.startsWith(prefix) && ISSUED_SECRET_BODY.test(token.slice(prefix.length))

export interface Caller {
	userId: string
	scopes: ReadonlySet<Scope>
	clientId: string | null
	via: "oauth" | "personal_access_token" | "agent_run"
	apiToken: () => Promise<string>
	forgetApiToken: () => void
}

export interface CallerResolver {
	resolve(token: string): Promise<Caller | null>
}

const exchangeSucceeds = async (delegation: Delegation, token: string): Promise<boolean> => {
	try {
		await delegation.apiTokenFor(token)
		return true
	} catch (error) {
		if (error instanceof TokenRejectedError) return false
		throw error
	}
}

export const createCallerResolver = (
	verifyAccessToken: AccessTokenVerifier,
	delegation: Delegation
): CallerResolver => ({
	async resolve(token) {
		const agentRun = token.startsWith(AGENT_RUN_TOKEN_PREFIX)
		if (agentRun || token.startsWith(PERSONAL_ACCESS_TOKEN_PREFIX)) {
			const prefix = agentRun ? AGENT_RUN_TOKEN_PREFIX : PERSONAL_ACCESS_TOKEN_PREFIX
			if (!looksLikeIssuedToken(token, prefix)) return null
			const introspection = await delegation.introspectPersonalToken(token)
			if (!introspection) return null
			return {
				userId: introspection.userId,
				scopes: introspection.scopes,
				clientId: null,
				via: agentRun ? "agent_run" : "personal_access_token",
				apiToken: async () => token,
				forgetApiToken: () => delegation.forget(token),
			}
		}
		const verified = await verifyAccessToken(token)
		if (!verified || !(await exchangeSucceeds(delegation, token))) return null
		return {
			userId: verified.subject,
			scopes: verified.scopes,
			clientId: verified.clientId,
			via: "oauth",
			apiToken: () => delegation.apiTokenFor(token),
			forgetApiToken: () => delegation.forget(token),
		}
	},
})

const BEARER_PATTERN = /^Bearer\s+([A-Za-z0-9\-._~+/]+=*)$/i

export const bearerTokenFrom = (header: string | undefined): string | null =>
	header ? (BEARER_PATTERN.exec(header.trim())?.[1] ?? null) : null
