import { z } from "zod"
import { VideoOperation, exposureGain, region, tonal } from "./operation"

const MIN_SPEED = 0.25
const MAX_SPEED = 4
const ATEMPO_MIN = 0.5
const ATEMPO_MAX = 2
const SPEED_ROUNDING_TOLERANCE = 1e-9

export const SPEED_OPERATION_ID = "video.speed"
export const MAX_COMBINED_SLOWDOWN = 1 / MIN_SPEED

export const combinedSlowdownOf = (steps: { op: string; params: Record<string, unknown> }[]): number =>
	steps
		.filter((step) => step.op === SPEED_OPERATION_ID)
		.reduce((slowdown, step) => slowdown / Number(step.params.factor), 1)

export const slowsDownTooMuch = (steps: { op: string; params: Record<string, unknown> }[]): boolean =>
	combinedSlowdownOf(steps) > MAX_COMBINED_SLOWDOWN + SPEED_ROUNDING_TOLERANCE

const seconds = z.number().min(0).max(24 * 3600)

const defineVideoOperation = <TParams extends z.ZodType>(
	operation: Omit<VideoOperation<TParams>, "mediaType">
): VideoOperation<TParams> => ({ ...operation, mediaType: "VIDEO" })

const decimal = (value: number): string => Number(value.toFixed(4)).toString()

export const atempoChain = (factor: number): string => {
	const stages: number[] = []
	let remaining = factor
	while (remaining > ATEMPO_MAX) {
		stages.push(ATEMPO_MAX)
		remaining /= ATEMPO_MAX
	}
	while (remaining < ATEMPO_MIN) {
		stages.push(ATEMPO_MIN)
		remaining /= ATEMPO_MIN
	}
	stages.push(remaining)
	return stages.map((stage) => `atempo=${decimal(stage)}`).join(",")
}

const rangeInside = <T extends { start: number; end: number }>(value: T) => value.end > value.start

export const trim = defineVideoOperation({
	id: "video.trim",
	title: "Trim",
	summary: "Keeps only the part between a start and an end time, in seconds.",
	params: z
		.object({
			start: seconds.default(0).describe("First second to keep"),
			end: seconds.describe("Second to stop at"),
		})
		.refine(rangeInside, { message: "end must be after start" }),
	filters: (params, timeline) => {
		const end = Math.min(params.end, timeline.duration)
		return {
			video: `trim=start=${decimal(params.start)}:end=${decimal(end)},setpts=PTS-STARTPTS`,
			audio: `atrim=start=${decimal(params.start)}:end=${decimal(end)},asetpts=PTS-STARTPTS`,
			duration: Math.max(0, end - params.start),
		}
	},
})

export const cut = defineVideoOperation({
	id: "video.cut",
	title: "Cut out a range",
	summary: "Removes the part between a start and an end time and joins what is left.",
	params: z
		.object({ start: seconds.describe("First second to remove"), end: seconds.describe("Second the removal ends at") })
		.refine(rangeInside, { message: "end must be after start" }),
	filters: (params, timeline) => {
		const between = `between(t,${decimal(params.start)},${decimal(params.end)})`
		const removed = Math.max(0, Math.min(params.end, timeline.duration) - params.start)
		return {
			video: `select='not(${between})',setpts=N/FRAME_RATE/TB`,
			audio: `aselect='not(${between})',asetpts=N/SR/TB`,
			duration: Math.max(0, timeline.duration - removed),
		}
	},
})

export const speed = defineVideoOperation({
	id: SPEED_OPERATION_ID,
	title: "Change speed",
	summary: "Plays the video faster or slower; audio keeps its pitch.",
	params: z.object({
		factor: z.number().min(MIN_SPEED).max(MAX_SPEED).describe("2 plays twice as fast, 0.5 at half speed"),
	}),
	filters: (params, timeline) => ({
		video: `setpts=PTS/${decimal(params.factor)}`,
		audio: atempoChain(params.factor),
		duration: timeline.duration / params.factor,
	}),
})

export const volume = defineVideoOperation({
	id: "video.volume",
	title: "Change volume",
	summary: "Raises or lowers the audio level in decibels.",
	params: z.object({ gainDb: z.number().min(-40).max(20).describe("Change in decibels; -6 roughly halves the loudness") }),
	filters: (params) => ({ audio: `volume=${decimal(params.gainDb)}dB` }),
})

export const mute = defineVideoOperation({
	id: "video.mute",
	title: "Remove audio",
	summary: "Drops the audio track.",
	params: z.object({}),
	filters: () => ({ dropAudio: true }),
})

export const cropVideo = defineVideoOperation({
	id: "video.crop",
	title: "Crop or reframe",
	summary: "Keeps only a rectangular region of the frame.",
	params: region,
	filters: (params) => ({
		video: `crop=w=iw*${decimal(params.width)}:h=ih*${decimal(params.height)}:x=iw*${decimal(params.x)}:y=ih*${decimal(params.y)}`,
	}),
})

export const rotateVideo = defineVideoOperation({
	id: "video.rotate",
	title: "Rotate",
	summary: "Rotates the picture clockwise by a quarter, half or three-quarter turn.",
	params: z.object({ degrees: z.union([z.literal(90), z.literal(180), z.literal(270)]) }),
	filters: (params) => ({
		video: params.degrees === 90 ? "transpose=1" : params.degrees === 180 ? "hflip,vflip" : "transpose=2",
	}),
})

export const adjustVideo = defineVideoOperation({
	id: "video.adjust",
	title: "Adjust tone",
	summary: "Changes exposure, contrast and saturation.",
	params: z.object(tonal),
	filters: (params) => {
		const gain = decimal(exposureGain(params.exposure))
		return {
			video: `colorchannelmixer=rr=${gain}:gg=${gain}:bb=${gain},eq=contrast=${decimal(1 + params.contrast)}:saturation=${decimal(1 + params.saturation)}`,
		}
	},
})

export const fade = defineVideoOperation({
	id: "video.fade",
	title: "Fade in or out",
	summary: "Fades picture and sound in from black at the start and/or out at the end.",
	params: z
		.object({
			fadeIn: z.number().min(0).max(30).default(0).describe("Seconds of fade-in at the start"),
			fadeOut: z.number().min(0).max(30).default(0).describe("Seconds of fade-out at the end"),
		})
		.refine((value) => value.fadeIn > 0 || value.fadeOut > 0, { message: "Give a fade-in, a fade-out or both" }),
	filters: (params, timeline) => {
		const outStart = Math.max(0, timeline.duration - params.fadeOut)
		const video = [
			params.fadeIn > 0 ? `fade=t=in:st=0:d=${decimal(params.fadeIn)}` : null,
			params.fadeOut > 0 ? `fade=t=out:st=${decimal(outStart)}:d=${decimal(params.fadeOut)}` : null,
		].filter(Boolean)
		const audio = [
			params.fadeIn > 0 ? `afade=t=in:st=0:d=${decimal(params.fadeIn)}` : null,
			params.fadeOut > 0 ? `afade=t=out:st=${decimal(outStart)}:d=${decimal(params.fadeOut)}` : null,
		].filter(Boolean)
		return { video: video.join(","), audio: audio.join(",") }
	},
})

export const VIDEO_OPERATIONS = [trim, cut, speed, volume, mute, cropVideo, rotateVideo, adjustVideo, fade]
