import { z } from "zod"
import type { Sharp } from "sharp"
import type { Document } from "@gltf-transform/core"

export type EditableMediaType = "IMAGE" | "VIDEO" | "MODEL"

export const EDITABLE_MEDIA_TYPES: readonly EditableMediaType[] = ["IMAGE", "VIDEO", "MODEL"]

export const isEditableMediaType = (value: string): value is EditableMediaType =>
	(EDITABLE_MEDIA_TYPES as readonly string[]).includes(value)

interface OperationBase<TParams extends z.ZodType> {
	id: string
	title: string
	summary: string
	params: TParams
}

export interface RasterFrame {
	width: number
	height: number
	channels: 1 | 2 | 3 | 4
}

export interface ImageOperation<TParams extends z.ZodType = z.ZodType>
	extends OperationBase<TParams> {
	mediaType: "IMAGE"
	apply: (image: Sharp, params: z.infer<TParams>, frame: RasterFrame) => Promise<Sharp> | Sharp
}

export interface VideoTimeline {
	duration: number
	hasAudio: boolean
}

export interface VideoFilters {
	video?: string
	audio?: string
	dropAudio?: boolean
	duration?: number
}

export interface VideoOperation<TParams extends z.ZodType = z.ZodType>
	extends OperationBase<TParams> {
	mediaType: "VIDEO"
	filters: (params: z.infer<TParams>, timeline: VideoTimeline) => VideoFilters
}

export interface ModelOperation<TParams extends z.ZodType = z.ZodType>
	extends OperationBase<TParams> {
	mediaType: "MODEL"
	apply: (document: Document, params: z.infer<TParams>) => Promise<void>
}

export interface RemoteProvider {
	name: string
	url: string
	secretEnv?: string
	timeoutSeconds: number
}

export interface RemoteOperation<TParams extends z.ZodType = z.ZodType> extends OperationBase<TParams> {
	mediaType: EditableMediaType
	provider: RemoteProvider
}

export type LocalOperation = ImageOperation | VideoOperation | ModelOperation

export type EditOperation = LocalOperation | RemoteOperation

export const isRemoteOperation = (operation: EditOperation): operation is RemoteOperation => "provider" in operation

export const fraction = z.number().min(0).max(1)

const SMALLEST_REGION_SIDE = 0.001

export const region = z
	.object({
		x: fraction.describe("Left edge as a fraction of the width, from 0 to 1"),
		y: fraction.describe("Top edge as a fraction of the height, from 0 to 1"),
		width: z.number().min(SMALLEST_REGION_SIDE).max(1).describe("Width as a fraction of the full width"),
		height: z.number().min(SMALLEST_REGION_SIDE).max(1).describe("Height as a fraction of the full height"),
	})
	.refine((value) => value.x + value.width <= 1.0001 && value.y + value.height <= 1.0001, {
		message: "The region must stay inside the frame",
	})

export type Region = z.infer<typeof region>

export const pixelRegion = (value: Region, frame: Pick<RasterFrame, "width" | "height">) => {
	const left = Math.min(frame.width - 1, Math.max(0, Math.round(value.x * frame.width)))
	const top = Math.min(frame.height - 1, Math.max(0, Math.round(value.y * frame.height)))
	return {
		left,
		top,
		width: Math.max(1, Math.min(frame.width - left, Math.round(value.width * frame.width))),
		height: Math.max(1, Math.min(frame.height - top, Math.round(value.height * frame.height))),
	}
}

export const tonal = {
	exposure: z.number().min(-3).max(3).default(0).describe("Exposure change in stops; +1 doubles the brightness"),
	contrast: z.number().min(-1).max(1).default(0).describe("Contrast change from -1 (flat) to 1 (punchy)"),
	saturation: z.number().min(-1).max(1).default(0).describe("Saturation change from -1 (greyscale) to 1 (vivid)"),
}

export const exposureGain = (stops: number): number => 2 ** stops
