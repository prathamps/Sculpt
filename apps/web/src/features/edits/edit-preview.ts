import { RecipeStep } from "@/types"

export interface Region {
	x: number
	y: number
	width: number
	height: number
}

export interface Size {
	width: number
	height: number
}

export interface PreviewSurface {
	width: number
	height: number
	draw: (context: CanvasRenderingContext2D) => void
}

const number = (value: unknown, fallback: number): number =>
	typeof value === "number" && Number.isFinite(value) ? value : fallback

export const regionOf = (params: Record<string, unknown>): Region => ({
	x: number(params.x, 0),
	y: number(params.y, 0),
	width: number(params.width, 1),
	height: number(params.height, 1),
})

const REGION_PRECISION = 1000

const rounded = (value: number): number => Math.round(value * REGION_PRECISION) / REGION_PRECISION

const FLOAT_TOLERANCE = 1e-9

const roundedDown = (value: number): number => Math.floor(value * REGION_PRECISION + FLOAT_TOLERANCE) / REGION_PRECISION

export const clampRegion = (region: Region): Region => {
	const x = Math.min(Math.max(region.x, 0), 0.99)
	const y = Math.min(Math.max(region.y, 0), 0.99)
	const left = rounded(x)
	const top = rounded(y)
	return {
		x: left,
		y: top,
		width: roundedDown(Math.min(Math.max(region.width, 0.01), 1 - left)),
		height: roundedDown(Math.min(Math.max(region.height, 0.01), 1 - top)),
	}
}

export const regionFromDrag = (start: { x: number; y: number }, end: { x: number; y: number }): Region =>
	clampRegion({
		x: Math.min(start.x, end.x),
		y: Math.min(start.y, end.y),
		width: Math.abs(end.x - start.x),
		height: Math.abs(end.y - start.y),
	})

export const toneFilter = (params: Record<string, unknown>): string => {
	const exposure = number(params.exposure, 0)
	const contrast = number(params.contrast, 0)
	const saturation = number(params.saturation, 0)
	return `brightness(${2 ** exposure}) contrast(${1 + contrast}) saturate(${1 + saturation})`
}

export const sizeAfter = (step: RecipeStep, size: Size): Size => {
	const params = step.params
	if (step.op.endsWith(".crop")) {
		const region = regionOf(params)
		return { width: Math.max(1, size.width * region.width), height: Math.max(1, size.height * region.height) }
	}
	if (step.op.endsWith(".rotate") && (params.degrees === 90 || params.degrees === 270)) {
		return { width: size.height, height: size.width }
	}
	if (step.op === "image.resize") {
		const width = number(params.width, 0)
		const height = number(params.height, 0)
		if (params.fit === "fill" && width && height) return { width, height }
		if (width && height) {
			const scale = params.fit === "cover" ? Math.max(width / size.width, height / size.height) : Math.min(width / size.width, height / size.height)
			return params.fit === "cover" ? { width, height } : { width: size.width * scale, height: size.height * scale }
		}
		if (width) return { width, height: (size.height * width) / size.width }
		if (height) return { width: (size.width * height) / size.height, height }
	}
	return size
}

export const previewSizeAfter = (step: RecipeStep, size: Size): Size => {
	const next = sizeAfter(step, size)
	if (step.op !== "image.resize") return next
	const longest = Math.max(size.width, size.height)
	const fit = longest / Math.max(next.width, next.height)
	return { width: next.width * fit, height: next.height * fit }
}

const applyStep = (source: HTMLCanvasElement, step: RecipeStep, pixelScale: number): HTMLCanvasElement => {
	const target = document.createElement("canvas")
	const next = previewSizeAfter(step, { width: source.width, height: source.height })
	target.width = Math.max(1, Math.round(next.width))
	target.height = Math.max(1, Math.round(next.height))
	const context = target.getContext("2d")
	if (!context) return source
	const params = step.params

	if (step.op.endsWith(".crop")) {
		const region = regionOf(params)
		context.drawImage(
			source,
			region.x * source.width,
			region.y * source.height,
			region.width * source.width,
			region.height * source.height,
			0,
			0,
			target.width,
			target.height
		)
		return target
	}
	if (step.op.endsWith(".rotate")) {
		context.translate(target.width / 2, target.height / 2)
		context.rotate((number(params.degrees, 0) * Math.PI) / 180)
		context.drawImage(source, -source.width / 2, -source.height / 2)
		return target
	}
	if (step.op === "image.flip") {
		if (params.direction === "vertical") {
			context.translate(0, target.height)
			context.scale(1, -1)
		} else {
			context.translate(target.width, 0)
			context.scale(-1, 1)
		}
		context.drawImage(source, 0, 0)
		return target
	}
	if (step.op.endsWith(".adjust")) {
		context.filter = toneFilter(params)
		context.drawImage(source, 0, 0)
		return target
	}
	if (step.op === "image.blur_region") {
		const region = regionOf(params)
		context.drawImage(source, 0, 0)
		context.save()
		context.beginPath()
		context.rect(region.x * target.width, region.y * target.height, region.width * target.width, region.height * target.height)
		context.clip()
		context.filter = `blur(${(number(params.strength, 40) / 100) * SERVER_MAX_BLUR_SIGMA * pixelScale}px)`
		context.drawImage(source, 0, 0)
		context.restore()
		return target
	}
	if (step.op === "image.resize" && params.fit === "cover") {
		const targetAspect = target.width / target.height
		const sourceAspect = source.width / source.height
		const cropWidth = sourceAspect > targetAspect ? source.height * targetAspect : source.width
		const cropHeight = sourceAspect > targetAspect ? source.height : source.width / targetAspect
		context.drawImage(source, (source.width - cropWidth) / 2, (source.height - cropHeight) / 2, cropWidth, cropHeight, 0, 0, target.width, target.height)
		return target
	}
	context.drawImage(source, 0, 0, target.width, target.height)
	return target
}

export const PREVIEWABLE_OPERATIONS = new Set([
	"image.crop",
	"image.resize",
	"image.rotate",
	"image.flip",
	"image.adjust",
	"image.blur_region",
	"video.crop",
	"video.rotate",
	"video.adjust",
])

const FILTER_OPERATIONS = new Set(["image.adjust", "video.adjust", "image.blur_region"])

let canvasFilters: boolean | null = null

export const supportsCanvasFilters = (): boolean => {
	if (canvasFilters !== null) return canvasFilters
	if (typeof document === "undefined") return false
	const probe = document.createElement("canvas").getContext("2d")
	canvasFilters = !!probe && "filter" in probe
	return canvasFilters
}

export const isPreviewable = (step: RecipeStep): boolean =>
	PREVIEWABLE_OPERATIONS.has(step.op) && (!FILTER_OPERATIONS.has(step.op) || supportsCanvasFilters())

const SERVER_MAX_BLUR_SIGMA = 60

export const renderPreview = (
	image: CanvasImageSource & { naturalWidth?: number; naturalHeight?: number; width: number; height: number },
	steps: RecipeStep[],
	maxSide = 900
): HTMLCanvasElement => {
	const naturalWidth = image.naturalWidth || image.width
	const naturalHeight = image.naturalHeight || image.height
	const scale = Math.min(1, maxSide / Math.max(naturalWidth, naturalHeight))
	let canvas = document.createElement("canvas")
	canvas.width = Math.max(1, Math.round(naturalWidth * scale))
	canvas.height = Math.max(1, Math.round(naturalHeight * scale))
	canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height)
	let fullSize: Size = { width: naturalWidth, height: naturalHeight }
	for (const step of steps.filter(isPreviewable)) {
		canvas = applyStep(canvas, step, canvas.width / fullSize.width)
		fullSize = sizeAfter(step, fullSize)
	}
	return canvas
}

export const timelineSummary = (steps: RecipeStep[], duration: number | null): string | null => {
	let length = duration ?? 0
	const notes: string[] = []
	for (const step of steps) {
		const params = step.params
		if (step.op === "video.trim") {
			const end = Math.min(number(params.end, length), length || Infinity)
			length = Math.max(0, end - number(params.start, 0))
			notes.push(`keep ${number(params.start, 0).toFixed(1)}s–${end.toFixed(1)}s`)
		} else if (step.op === "video.cut") {
			const removed = Math.max(0, number(params.end, 0) - number(params.start, 0))
			length = Math.max(0, length - removed)
			notes.push(`cut ${removed.toFixed(1)}s`)
		} else if (step.op === "video.speed") {
			length = length / number(params.factor, 1)
			notes.push(`${number(params.factor, 1)}× speed`)
		} else if (step.op === "video.mute") {
			notes.push("no audio")
		} else if (step.op === "video.volume") {
			notes.push(`${number(params.gainDb, 0) > 0 ? "+" : ""}${number(params.gainDb, 0)} dB`)
		} else if (step.op === "video.fade") {
			notes.push("fades")
		}
	}
	if (notes.length === 0) return null
	return duration ? `${notes.join(" · ")} → about ${length.toFixed(1)}s` : notes.join(" · ")
}
