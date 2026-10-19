import fs from "fs/promises"
import path from "path"
import { randomUUID } from "crypto"
import { Document, NodeIO } from "@gltf-transform/core"
import { ALL_EXTENSIONS } from "@gltf-transform/extensions"
import { MeshoptDecoder } from "meshoptimizer"
import { ModelOperation, isRemoteOperation } from "../operations/operation"
import { operationById } from "../operations"
import { RecipeStep } from "../recipe"
import { RenderedFile, UnrenderableSourceError } from "./rendered-file"
import { throwIfInterrupted } from "../../../jobs/job-handler"

const GLB_MAGIC = "glTF"
const GLB_HEADER_BYTES = 12
const JSON_CHUNK_TYPE = 0x4e4f534a
const MAX_MODEL_BYTES = 512 * 1024 * 1024
export const MAX_MODEL_VERTICES = 3_000_000
const COMPRESSION_EXTENSIONS = new Set(["KHR_draco_mesh_compression", "EXT_meshopt_compression"])

interface DracoModule {
	createDecoderModule: () => Promise<unknown>
}

let modelIo: Promise<NodeIO> | null = null

const createModelIo = async (): Promise<NodeIO> => {
	const draco = (await import("draco3dgltf")) as unknown as DracoModule & { default?: DracoModule }
	const decoderFactory = draco.createDecoderModule ?? draco.default?.createDecoderModule
	await MeshoptDecoder.ready
	return new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
		"draco3d.decoder": decoderFactory ? await decoderFactory() : undefined,
		"meshopt.decoder": MeshoptDecoder,
	})
}

const ioForModels = (): Promise<NodeIO> => {
	modelIo ??= createModelIo()
	return modelIo
}

const modelOperation = (step: RecipeStep): ModelOperation => {
	const operation = operationById(step.op)
	if (!operation || operation.mediaType !== "MODEL" || isRemoteOperation(operation)) throw new Error(`${step.op} is not a model operation`)
	return operation
}

const withoutCompression = (document: Document): void => {
	for (const extension of document.getRoot().listExtensionsUsed()) {
		if (COMPRESSION_EXTENSIONS.has(extension.extensionName)) extension.dispose()
	}
}

interface GltfJson {
	buffers?: unknown
	images?: unknown
	accessors?: unknown
	meshes?: unknown
}

const listOf = (value: unknown): Record<string, unknown>[] =>
	Array.isArray(value) ? value.filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === "object") : []

const isEmbedded = (uri: unknown): boolean => uri === undefined || (typeof uri === "string" && uri.startsWith("data:"))

export const glbJsonOf = (bytes: Uint8Array): GltfJson => {
	const view = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
	if (view.length < GLB_HEADER_BYTES + 8 || view.toString("ascii", 0, 4) !== GLB_MAGIC) {
		throw new UnrenderableSourceError("Only GLB models can be edited; this version has no GLB rendition")
	}
	const chunkLength = view.readUInt32LE(GLB_HEADER_BYTES)
	const chunkType = view.readUInt32LE(GLB_HEADER_BYTES + 4)
	const start = GLB_HEADER_BYTES + 8
	if (chunkType !== JSON_CHUNK_TYPE || start + chunkLength > view.length) {
		throw new UnrenderableSourceError("The GLB has no readable JSON chunk")
	}
	try {
		const parsed: unknown = JSON.parse(view.toString("utf8", start, start + chunkLength))
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object")
		return parsed as GltfJson
	} catch {
		throw new UnrenderableSourceError("The GLB has no readable JSON chunk")
	}
}

export const externalReferencesOf = (json: GltfJson): string[] =>
	[...listOf(json.buffers), ...listOf(json.images)]
		.map((resource) => resource.uri)
		.filter((uri) => !isEmbedded(uri))
		.map((uri) => String(uri))

export const declaredVertexCountOf = (json: GltfJson): number => {
	const accessors = listOf(json.accessors)
	let total = 0
	for (const mesh of listOf(json.meshes)) {
		for (const primitive of listOf(mesh.primitives)) {
			const attributes = primitive.attributes as Record<string, unknown> | undefined
			const position = accessors[Number(attributes?.POSITION)]
			const count = Number(position?.count)
			if (Number.isFinite(count) && count > 0) total += count
		}
	}
	return total
}

const tooManyVertices = (): UnrenderableSourceError =>
	new UnrenderableSourceError(`Models with more than ${MAX_MODEL_VERTICES.toLocaleString("en")} vertices cannot be edited here`)

const readSelfContainedGlb = async (sourcePath: string): Promise<Uint8Array> => {
	const { size } = await fs.stat(sourcePath)
	if (size > MAX_MODEL_BYTES) throw new UnrenderableSourceError("The model is larger than 512 MB")
	const bytes = await fs.readFile(sourcePath)
	const json = glbJsonOf(bytes)
	if (externalReferencesOf(json).length > 0) {
		throw new UnrenderableSourceError("The model refers to files outside itself; only self-contained GLB files can be edited")
	}
	if (declaredVertexCountOf(json) > MAX_MODEL_VERTICES) throw tooManyVertices()
	return bytes
}

export const vertexCountOf = (document: Document): number =>
	document
		.getRoot()
		.listMeshes()
		.flatMap((mesh) => mesh.listPrimitives())
		.reduce((total, primitive) => total + (primitive.getAttribute("POSITION")?.getCount() ?? 0), 0)

export const renderModel = async (
	sourcePath: string,
	steps: RecipeStep[],
	outputDir: string,
	signal?: AbortSignal
): Promise<RenderedFile> => {
	const bytes = await readSelfContainedGlb(sourcePath)
	const io = await ioForModels()
	let document: Document
	try {
		document = await io.readBinary(bytes)
	} catch (error) {
		throw new UnrenderableSourceError(
			`The model could not be read: ${error instanceof Error ? error.message : String(error)}`
		)
	}
	if (vertexCountOf(document) > MAX_MODEL_VERTICES) throw tooManyVertices()
	for (const step of steps) {
		if (signal) throwIfInterrupted(signal)
		await modelOperation(step).apply(document, step.params)
	}
	withoutCompression(document)
	const outputPath = path.join(outputDir, `edit-${randomUUID()}.glb`)
	await io.write(outputPath, document)
	return { path: outputPath, mimeType: "model/gltf-binary", extension: "glb", duration: null }
}
