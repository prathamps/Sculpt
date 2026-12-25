import { OAuthClientKind } from "@prisma/client"
import { ResolvedClient } from "./clients.service"
import { isLoopbackHttpUrl } from "./client-metadata"

const MIN_NAME_WORD_LENGTH = 3
const GENERIC_NAME_WORDS = new Set(["app", "the", "client", "mcp", "and", "for", "desktop", "code"])

export interface ClientIdentity {
	verified: boolean
	identityHost: string | null
	redirectHost: string
	runsLocally: boolean
	nameMatchesHost: boolean
	registeredAt: string | null
}

const parsedUrl = (value: string): URL | null => {
	try {
		return new URL(value)
	} catch {
		return null
	}
}

export const redirectRunsLocally = (redirectUri: string): boolean => {
	const url = parsedUrl(redirectUri)
	if (!url) return false
	return isLoopbackHttpUrl(url) || (url.protocol !== "https:" && url.protocol !== "http:")
}

export const identityHostOf = (client: Pick<ResolvedClient, "id" | "kind">): string | null =>
	client.kind === OAuthClientKind.METADATA_DOCUMENT ? (parsedUrl(client.id)?.host ?? null) : null

const distinctiveWordsOf = (name: string): string[] =>
	name
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter((word) => word.length >= MIN_NAME_WORD_LENGTH && !GENERIC_NAME_WORDS.has(word))

const REGISTRABLE_DOMAIN_LABELS = 2

const registrableNameOf = (host: string): string | null => {
	const labels = host.toLowerCase().replace(/:\d+$/, "").split(".")
	if (labels.length < REGISTRABLE_DOMAIN_LABELS) return null
	return labels[labels.length - REGISTRABLE_DOMAIN_LABELS] ?? null
}

export const nameMatchesHost = (name: string, host: string): boolean => {
	const registrableName = registrableNameOf(host)
	return !!registrableName && distinctiveWordsOf(name).includes(registrableName)
}

export const describeClientIdentity = (
	client: ResolvedClient,
	redirectUri: string,
	redirectHost: string
): ClientIdentity => {
	const identityHost = identityHostOf(client)
	const runsLocally = redirectRunsLocally(redirectUri)
	const verified = client.verified || client.kind === OAuthClientKind.FIRST_PARTY
	return {
		verified,
		identityHost,
		redirectHost,
		runsLocally,
		nameMatchesHost:
			!runsLocally && nameMatchesHost(client.name, identityHost ?? redirectHost),
		registeredAt:
			client.kind === OAuthClientKind.DYNAMIC && client.registeredAt
				? client.registeredAt.toISOString()
				: null,
	}
}
