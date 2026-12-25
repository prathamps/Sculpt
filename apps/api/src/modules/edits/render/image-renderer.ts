import path from "path"
import { randomUUID } from "crypto"
import sharp, { Metadata, Sharp } from "sharp"
import { ImageOperation, isRemoteOperation } from "../operations/operation"
import { MAX_IMAGE_SIDE } from "../operations/image-operations"
import { operationById } from "../operations"
import { RecipeStep } from "../recipe"
import { RenderedFile, UnrenderableSourceError } from "./rendered-file"
import { throwIfInterrupted } from "../../../jobs/job-handler"

const MAX_INPUT_PIXELS = MAX_IMAGE_SIDE * MAX_IMAGE_SIDE
const JPEG_QUALITY = 92
const WEBP_QUALITY = 92
const EDITABLE_SOURCE_FORMATS = new Set(["jpeg", "png", "webp", "gif", "tiff", "heif", "avif"])

type OutputFormat = "jpeg" | "png" | "webp"

const OUTPUT: Record<OutputFormat, { extension: string; mimeType: string }> = {
	jpeg: { extension: "jpg", mimeType: "image/jpeg" },
	png: { extension: "png", mimeType: "image/png" },
	webp: { extension: "webp", mimeType: "image/webp" },
}

export const outputFormatFor = (sourceFormat: string | undefined, channels: number): OutputFormat => {
	if (sourceFormat === "webp") return "webp"
	if (sourceFormat === "jpeg" && channels < 4) return "jpeg"
	return "png"
}

const encode = (image: Sharp, format: OutputFormat): Sharp => {
	if (format === "jpeg") return image.jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
	if (format === "webp") return image.webp({ quality: WEBP_QUALITY })
	return image.png()
}

const imageOperation = (step: RecipeStep): ImageOperation => {
	const operation = operationById(step.op)
	if (!operation || operation.mediaType !== "IMAGE" || isRemoteOperation(operation)) throw new Error(`${step.op} is not an image operation`)
	return operation
}

export const assertWithinImageLimits = (metadata: { width?: number; height?: number }): void => {
	if ((metadata.width ?? 0) > MAX_IMAGE_SIDE || (metadata.height ?? 0) > MAX_IMAGE_SIDE) {
		throw new UnrenderableSourceError(`Images larger than ${MAX_IMAGE_SIDE} pixels on a side cannot be edited here`)
	}
}

export const assertEditableImageFormat = (format: string | undefined): void => {
	if (!format || !EDITABLE_SOURCE_FORMATS.has(format)) {
		throw new UnrenderableSourceError(
			"Only JPEG, PNG, WebP, GIF, TIFF, HEIC and AVIF images can be edited here"
		)
	}
}

const decode = async (sourcePath: string) => {
	let metadata: Metadata
	try {
		metadata = await sharp(sourcePath, { limitInputPixels: false }).metadata()
	} catch (error) {
		throw new UnrenderableSourceError(`The image could not be decoded: ${error instanceof Error ? error.message : String(error)}`)
	}
	assertEditableImageFormat(metadata.format)
	assertWithinImageLimits(metadata)
	try {
		const pixels = await sharp(sourcePath, { limitInputPixels: MAX_INPUT_PIXELS })
			.rotate()
			.toColourspace("srgb")
			.raw({ depth: "uchar" })
			.toBuffer({ resolveWithObject: true })
		return { format: metadata.format, pixels }
	} catch (error) {
		throw new UnrenderableSourceError(
			`The image could not be decoded: ${error instanceof Error ? error.message : String(error)}`
		)
	}
}

export const renderImage = async (
	sourcePath: string,
	steps: RecipeStep[],
	outputDir: string,
	signal?: AbortSignal
): Promise<RenderedFile> => {
	const { format: sourceFormat, pixels } = await decode(sourcePath)
	let current = pixels
	for (const step of steps) {
		if (signal) throwIfInterrupted(signal)
		const operation = imageOperation(step)
		const frame = {
			width: current.info.width,
			height: current.info.height,
			channels: current.info.channels,
		}
		const next = await operation.apply(sharp(current.data, { raw: current.info }), step.params, frame)
		current = await next.raw({ depth: "uchar" }).toBuffer({ resolveWithObject: true })
		if (current.info.width > MAX_IMAGE_SIDE || current.info.height > MAX_IMAGE_SIDE) {
			throw new UnrenderableSourceError(`The edited image would be larger than ${MAX_IMAGE_SIDE} pixels on a side`)
		}
	}

	const format = outputFormatFor(sourceFormat, current.info.channels)
	const output = OUTPUT[format]
	const outputPath = path.join(outputDir, `edit-${randomUUID()}.${output.extension}`)
	await encode(sharp(current.data, { raw: current.info }), format).toFile(outputPath)
	return {
		path: outputPath,
		mimeType: output.mimeType,
		extension: output.extension,
		duration: null,
	}
}

export const renderImageThumbnail = async (imagePath: string, outputDir: string): Promise<string> => {
	const thumbnailPath = path.join(outputDir, `thumb-${randomUUID()}.jpg`)
	await sharp(imagePath)
		.resize({ width: 640, height: 640, fit: "inside", withoutEnlargement: true })
		.flatten({ background: "#ffffff" })
		.jpeg({ quality: 80 })
		.toFile(thumbnailPath)
	return thumbnailPath
}
