import fs from "fs/promises"
import { createReadStream, createWriteStream, openAsBlob } from "fs"
import path from "path"
import { createHash, createHmac, randomUUID } from "crypto"
import { Readable, Transform } from "stream"
import { pipeline } from "stream/promises"
import { EditableMediaType, RemoteOperation } from "../operations/operation"
import { RenderedFile, UnrenderableSourceError } from "./rendered-file"
import { probeDuration } from "../../media/ffmpeg"

export const MAX_REMOTE_BYTES = 500 * 1024 * 1024

const OUTPUT_TYPES: Record<string, { extension: string; mediaType: EditableMediaType }> = {
	"image/png": { extension: "png", mediaType: "IMAGE" },
	"image/jpeg": { extension: "jpg", mediaType: "IMAGE" },
	"image/webp": { extension: "webp", mediaType: "IMAGE" },
	"video/mp4": { extension: "mp4", mediaType: "VIDEO" },
	"model/gltf-binary": { extension: "glb", mediaType: "MODEL" },
}

export const signatureFor = (secret: string, timestamp: string, fileDigest: string, paramsJson: string): string =>
	createHmac("sha256", secret).update(`${timestamp}.${fileDigest}.${paramsJson}`).digest("hex")

const secretOf = (operation: RemoteOperation): string | null =>
	operation.provider.secretEnv ? process.env[operation.provider.secretEnv]?.trim() || null : null

const digestOf = async (filePath: string): Promise<string> => {
	const hash = createHash("sha256")
	await pipeline(createReadStream(filePath), hash)
	return hash.digest("hex")
}

const tooLarge = (operation: RemoteOperation) =>
	new UnrenderableSourceError(`${operation.title} returned a file larger than 500 MB`)

const capped = (operation: RemoteOperation): Transform => {
	let received = 0
	return new Transform({
		transform(chunk: Buffer, _encoding, callback) {
			received += chunk.length
			callback(received > MAX_REMOTE_BYTES ? tooLarge(operation) : null, chunk)
		},
	})
}

const acceptedOutputOf = (operation: RemoteOperation, response: Response) => {
	const mimeType = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase()
	const output = OUTPUT_TYPES[mimeType]
	if (!output) throw new UnrenderableSourceError(`${operation.title} returned an unsupported file type (${mimeType || "none"})`)
	if (output.mediaType !== operation.mediaType) {
		throw new UnrenderableSourceError(`${operation.title} returned a ${output.mediaType.toLowerCase()} file for a ${operation.mediaType.toLowerCase()} edit`)
	}
	if (Number(response.headers.get("content-length") ?? 0) > MAX_REMOTE_BYTES) throw tooLarge(operation)
	if (!response.body) throw new UnrenderableSourceError(`${operation.title} returned an empty response`)
	return { output, mimeType }
}

const isRetryableStatus = (status: number): boolean => status === 429 || status >= 500

export const renderRemote = async (
	operation: RemoteOperation,
	sourcePath: string,
	params: Record<string, unknown>,
	outputDir: string,
	signal?: AbortSignal
): Promise<RenderedFile> => {
	const { size } = await fs.stat(sourcePath)
	if (size > MAX_REMOTE_BYTES) throw new UnrenderableSourceError("Files larger than 500 MB cannot be sent to an external service")
	const paramsJson = JSON.stringify(params)
	const timestamp = String(Math.floor(Date.now() / 1000))
	const digest = await digestOf(sourcePath)
	const secret = secretOf(operation)
	const form = new FormData()
	form.append("file", await openAsBlob(sourcePath), path.basename(sourcePath))
	form.append("params", paramsJson)

	const response = await fetch(operation.provider.url, {
		method: "POST",
		body: form,
		redirect: "error",
		signal: signal
			? AbortSignal.any([signal, AbortSignal.timeout(operation.provider.timeoutSeconds * 1000)])
			: AbortSignal.timeout(operation.provider.timeoutSeconds * 1000),
		headers: {
			"x-sculpt-operation": operation.id,
			"x-sculpt-timestamp": timestamp,
			"x-sculpt-content-sha256": digest,
			...(secret ? { "x-sculpt-signature": `sha256=${signatureFor(secret, timestamp, digest, paramsJson)}` } : {}),
		},
	})
	if (!response.ok) {
		await response.body?.cancel().catch(() => undefined)
		const message = `${operation.title} answered ${response.status}`
		throw isRetryableStatus(response.status) ? new Error(message) : new UnrenderableSourceError(message)
	}
	let accepted: ReturnType<typeof acceptedOutputOf>
	try {
		accepted = acceptedOutputOf(operation, response)
	} catch (error) {
		await response.body?.cancel().catch(() => undefined)
		throw error
	}
	const { output, mimeType } = accepted

	const outputPath = path.join(outputDir, `edit-${randomUUID()}.${output.extension}`)
	await pipeline(Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]), capped(operation), createWriteStream(outputPath))
	return {
		path: outputPath,
		mimeType,
		extension: output.extension,
		duration: output.mediaType === "VIDEO" ? await probeDuration(outputPath) : null,
	}
}
