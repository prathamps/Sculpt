import sharp from "sharp"
import { z } from "zod"
import {
	ImageOperation,
	RasterFrame,
	exposureGain,
	pixelRegion,
	region,
	tonal,
} from "./operation"

export const MAX_IMAGE_SIDE = 8192
const MAX_BLUR_SIGMA = 60

const side = z.number().int().min(1).max(MAX_IMAGE_SIDE)

const defineImageOperation = <TParams extends z.ZodType>(
	operation: Omit<ImageOperation<TParams>, "mediaType">
): ImageOperation<TParams> => ({ ...operation, mediaType: "IMAGE" })

const perChannel = (frame: RasterFrame, colour: number, alpha: number): number[] =>
	Array.from({ length: frame.channels }, (_, index) =>
		frame.channels === 4 && index === 3 ? alpha : frame.channels === 2 && index === 1 ? alpha : colour
	)

export const tonalLinear = (
	params: { exposure: number; contrast: number },
	frame: RasterFrame
): { multiply: number[]; offset: number[] } => {
	const contrastGain = 1 + params.contrast
	const gain = exposureGain(params.exposure) * contrastGain
	const offset = 128 * (1 - contrastGain)
	return { multiply: perChannel(frame, gain, 1), offset: perChannel(frame, offset, 0) }
}

export const crop = defineImageOperation({
	id: "image.crop",
	title: "Crop",
	summary: "Keeps only a rectangular region of the image.",
	params: region,
	apply: (image, params, frame) => image.extract(pixelRegion(params, frame)),
})

export const resize = defineImageOperation({
	id: "image.resize",
	title: "Resize",
	summary: "Scales the image to a new width and/or height in pixels.",
	params: z
		.object({
			width: side.optional().describe("Target width in pixels"),
			height: side.optional().describe("Target height in pixels"),
			fit: z
				.enum(["inside", "cover", "fill"])
				.default("inside")
				.describe("inside keeps the whole image, cover fills and crops, fill stretches"),
		})
		.refine((value) => value.width !== undefined || value.height !== undefined, {
			message: "Give a width, a height or both",
		}),
	apply: (image, params) => image.resize({ width: params.width, height: params.height, fit: params.fit }),
})

export const rotate = defineImageOperation({
	id: "image.rotate",
	title: "Rotate",
	summary: "Rotates the image clockwise by a quarter, half or three-quarter turn.",
	params: z.object({ degrees: z.union([z.literal(90), z.literal(180), z.literal(270)]) }),
	apply: (image, params) => image.rotate(params.degrees),
})

export const flip = defineImageOperation({
	id: "image.flip",
	title: "Flip",
	summary: "Mirrors the image horizontally or vertically.",
	params: z.object({ direction: z.enum(["horizontal", "vertical"]) }),
	apply: (image, params) => (params.direction === "horizontal" ? image.flop() : image.flip()),
})

export const adjust = defineImageOperation({
	id: "image.adjust",
	title: "Adjust tone",
	summary: "Changes exposure, contrast and saturation.",
	params: z.object(tonal),
	apply: (image, params, frame) => {
		const { multiply, offset } = tonalLinear(params, frame)
		const adjusted = image.linear(multiply, offset)
		return params.saturation === 0 ? adjusted : adjusted.modulate({ saturation: 1 + params.saturation })
	},
})

export const blurRegion = defineImageOperation({
	id: "image.blur_region",
	title: "Blur a region",
	summary: "Blurs a rectangle, for example to hide a face, plate or placeholder text.",
	params: z.intersection(
		region,
		z.object({ strength: z.number().min(1).max(100).default(40).describe("Blur strength from 1 to 100") })
	),
	apply: async (image, params, frame) => {
		const area = pixelRegion(params, frame)
		const raw = await image.clone().raw().toBuffer({ resolveWithObject: true })
		const blurred = await sharp(raw.data, { raw: raw.info })
			.extract(area)
			.blur(Math.max(0.3, (params.strength / 100) * MAX_BLUR_SIGMA))
			.raw()
			.toBuffer()
		return sharp(raw.data, { raw: raw.info }).composite([
			{
				input: blurred,
				raw: { width: area.width, height: area.height, channels: raw.info.channels },
				left: area.left,
				top: area.top,
			},
		])
	},
})

export const IMAGE_OPERATIONS = [crop, resize, rotate, flip, adjust, blurRegion]
