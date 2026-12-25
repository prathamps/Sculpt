import sharp from "sharp"

const MAX_PREVIEW_SIDE = 1568
const PREVIEW_QUALITY = 85
const MAX_FETCHED_BYTES = 40 * 1024 * 1024
const REQUEST_TIMEOUT_MS = 30000

export class SculptRequestError extends Error {
	constructor(
		readonly status: number,
		message: string
	) {
		super(message)
	}
}

export const internalApiUrl = (): string =>
	(process.env.INTERNAL_API_URL || `http://127.0.0.1:${Number(process.env.PORT) || 3001}`).replace(/\/+$/, "")

export interface SculptClient {
	get: <T>(path: string) => Promise<T>
	post: <T>(path: string, body: unknown) => Promise<T>
	preview: (storedUrl: string) => Promise<{ data: string; mediaType: "image/jpeg" }>
}

const messageOf = async (response: Response): Promise<string> => {
	const body = (await response.json().catch(() => null)) as { message?: string } | null
	return body?.message ?? `Sculpt answered ${response.status}`
}

export const readCapped = async (response: Response, maxBytes: number): Promise<Buffer> => {
	if (Number(response.headers.get("content-length") ?? 0) > maxBytes) {
		throw new SculptRequestError(413, "The file is too large to preview")
	}
	if (!response.body) return Buffer.alloc(0)
	const chunks: Uint8Array[] = []
	let received = 0
	const reader = response.body.getReader()
	for (;;) {
		const { done, value } = await reader.read()
		if (done) break
		received += value.byteLength
		if (received > maxBytes) {
			await reader.cancel()
			throw new SculptRequestError(413, "The file is too large to preview")
		}
		chunks.push(value)
	}
	return Buffer.concat(chunks)
}

export const createSculptClient =(token: string, baseUrl = internalApiUrl()): SculptClient => {
	const request = async (path: string, init: RequestInit = {}): Promise<Response> => {
		const response = await fetch(`${baseUrl}${path.startsWith("/") ? path : `/${path}`}`, {
			...init,
			headers: { ...(init.headers ?? {}), authorization: `Bearer ${token}` },
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
		})
		if (!response.ok) throw new SculptRequestError(response.status, await messageOf(response))
		return response
	}

	return {
		get: async <T>(path: string) => (await (await request(path)).json()) as T,
		post: async <T>(path: string, body: unknown) =>
			(await (
				await request(path, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(body),
				})
			).json()) as T,
		preview: async (storedUrl: string) => {
			const target = /^https?:\/\//i.test(storedUrl) ? storedUrl : `/${storedUrl.replace(/^\/+/, "")}`
			const response = /^https?:\/\//i.test(target)
				? await fetch(target, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), redirect: "error" })
				: await request(target)
			if (!response.ok) throw new SculptRequestError(response.status, "The file could not be fetched for a preview")
			const bytes = await readCapped(response, MAX_FETCHED_BYTES)
			const jpeg = await sharp(bytes, { pages: 1 })
				.rotate()
				.resize({ width: MAX_PREVIEW_SIDE, height: MAX_PREVIEW_SIDE, fit: "inside", withoutEnlargement: true })
				.flatten({ background: "#ffffff" })
				.jpeg({ quality: PREVIEW_QUALITY })
				.toBuffer()
			return { data: jpeg.toString("base64"), mediaType: "image/jpeg" }
		},
	}
}
