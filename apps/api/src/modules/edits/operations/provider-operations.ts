import { z } from "zod"
import { logger } from "../../../lib/logger"
import { EDITABLE_MEDIA_TYPES, EditableMediaType, RemoteOperation } from "./operation"

const DEFAULT_TIMEOUT_SECONDS = 300

const providerSchema = z.object({
	name: z.string().regex(/^[a-z0-9][a-z0-9-]{1,31}$/),
	title: z.string().min(1).max(60),
	summary: z.string().min(1).max(300),
	mediaType: z.enum(EDITABLE_MEDIA_TYPES as [EditableMediaType, ...EditableMediaType[]]),
	url: z.url(),
	secretEnv: z.string().regex(/^[A-Z][A-Z0-9_]*$/).optional(),
	timeoutSeconds: z.number().int().min(5).max(3600).default(DEFAULT_TIMEOUT_SECONDS),
})

export type ProviderDefinition = z.infer<typeof providerSchema>

export const PROVIDER_PREFIX = "provider."

const providerParams = z
	.object({
		prompt: z.string().trim().max(2000).optional().describe("What the service should do, in words"),
	})
	.catchall(z.union([z.string().max(500), z.number(), z.boolean()]))

export const providersFrom = (raw: string | undefined): ProviderDefinition[] => {
	if (!raw?.trim()) return []
	try {
		const parsed = z.array(providerSchema).max(20).parse(JSON.parse(raw))
		return parsed
	} catch (error) {
		logger.error("EDIT_PROVIDERS is not valid; no external edit services are available", error)
		return []
	}
}

export const providerOperation = (provider: ProviderDefinition): RemoteOperation => ({
	id: `${PROVIDER_PREFIX}${provider.name}`,
	title: provider.title,
	summary: `${provider.summary} (runs on an external service, as the only step)`,
	mediaType: provider.mediaType,
	params: providerParams,
	provider,
})

export const PROVIDER_OPERATIONS: RemoteOperation[] = providersFrom(process.env.EDIT_PROVIDERS).map(providerOperation)
