import { isProduction } from "./config"

const parsed = (origin: string): URL | null => {
	try {
		return new URL(origin)
	} catch {
		return null
	}
}

const configuredOrigins = (): Set<string> =>
	new Set(
		[process.env.FRONTEND_URL, process.env.API_URL]
			.map((url) => (url ? parsed(url)?.origin : null))
			.filter((origin): origin is string => !!origin && origin !== "null")
	)

const previewHostSuffixes = (): string[] =>
	(process.env.CORS_ALLOWED_HOST_SUFFIXES || "")
		.split(",")
		.map((suffix) => suffix.trim().toLowerCase().replace(/^\./, ""))
		.filter(Boolean)

const matchesSuffix = (host: string, suffix: string): boolean =>
	host === suffix || host.endsWith(`.${suffix}`)

interface CorsRequest {
	method?: string
	headers: Record<string, string | string[] | undefined>
}

const requestedHeadersOf = (req: CorsRequest): string[] =>
	String(req.headers["access-control-request-headers"] ?? "")
		.toLowerCase()
		.split(",")
		.map((header) => header.trim())

export const seeksBearerAccess = (req: CorsRequest): boolean => {
	const authorization = req.headers.authorization
	if (typeof authorization === "string" && authorization.length > 0) return true
	return req.method === "OPTIONS" && requestedHeadersOf(req).includes("authorization")
}

export const isAllowedOrigin = (origin: string | undefined): boolean => {
	if (!origin) return true
	const url = parsed(origin)
	if (!url) return false
	const host = url.hostname.toLowerCase()
	if (!isProduction() && (host === "localhost" || host === "127.0.0.1")) {
		return true
	}
	if (configuredOrigins().has(url.origin)) return true
	if (isProduction() && url.protocol !== "https:") return false
	return previewHostSuffixes().some((suffix) => matchesSuffix(host, suffix))
}
