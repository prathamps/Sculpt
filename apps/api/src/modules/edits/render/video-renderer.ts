import path from "path"
import { randomUUID } from "crypto"
import { VideoOperation, VideoTimeline, isRemoteOperation } from "../operations/operation"
import { operationById } from "../operations"
import { RecipeStep } from "../recipe"
import { RenderedFile, UnrenderableSourceError } from "./rendered-file"
import { capturePosterFrame, probeDuration, probeHasAudio, runFfmpeg } from "../../media/ffmpeg"

const MIN_OUTPUT_SECONDS = 0.05
const OUTPUT_CRF = "18"
const AUDIO_BITRATE = "192k"
const FIT_WITHIN_4K =
	"scale=w='min(iw,3840)':h='min(ih,2160)':force_original_aspect_ratio=decrease:force_divisible_by=2"

export interface VideoPlan {
	videoFilters: string[]
	audioFilters: string[]
	keepAudio: boolean
	duration: number
}

const videoOperation = (step: RecipeStep): VideoOperation => {
	const operation = operationById(step.op)
	if (!operation || operation.mediaType !== "VIDEO" || isRemoteOperation(operation)) throw new Error(`${step.op} is not a video operation`)
	return operation
}

export const planVideoEdit = (steps: RecipeStep[], source: VideoTimeline): VideoPlan => {
	let timeline = source
	let dropAudio = false
	const videoFilters: string[] = []
	const audioFilters: string[] = []
	for (const step of steps) {
		const filters = videoOperation(step).filters(step.params, timeline)
		if (filters.video) videoFilters.push(filters.video)
		if (filters.audio) audioFilters.push(filters.audio)
		if (filters.dropAudio) dropAudio = true
		if (filters.duration !== undefined) timeline = { ...timeline, duration: filters.duration }
	}
	videoFilters.push(FIT_WITHIN_4K)
	return {
		videoFilters,
		audioFilters,
		keepAudio: source.hasAudio && !dropAudio,
		duration: timeline.duration,
	}
}

export const ffmpegArgsFor = (plan: VideoPlan, sourcePath: string, outputPath: string): string[] => [
	"-i",
	sourcePath,
	"-map",
	"0:v:0",
	...(plan.keepAudio ? ["-map", "0:a:0"] : []),
	"-filter:v",
	plan.videoFilters.join(","),
	...(plan.keepAudio
		? ["-filter:a", plan.audioFilters.length > 0 ? plan.audioFilters.join(",") : "anull", "-c:a", "aac", "-b:a", AUDIO_BITRATE]
		: ["-an"]),
	"-c:v",
	"libx264",
	"-preset",
	"veryfast",
	"-crf",
	OUTPUT_CRF,
	"-pix_fmt",
	"yuv420p",
	"-movflags",
	"+faststart",
	outputPath,
]

export const renderVideo = async (
	sourcePath: string,
	steps: RecipeStep[],
	outputDir: string,
	signal?: AbortSignal
): Promise<RenderedFile> => {
	const duration = await probeDuration(sourcePath)
	if (!duration) throw new UnrenderableSourceError("The video's length could not be read")
	const plan = planVideoEdit(steps, { duration, hasAudio: await probeHasAudio(sourcePath) })
	if (plan.duration < MIN_OUTPUT_SECONDS) {
		throw new UnrenderableSourceError("These edits leave nothing of the video")
	}
	const outputPath = path.join(outputDir, `edit-${randomUUID()}.mp4`)
	await runFfmpeg(ffmpegArgsFor(plan, sourcePath, outputPath), signal)
	return {
		path: outputPath,
		mimeType: "video/mp4",
		extension: "mp4",
		duration: (await probeDuration(outputPath)) ?? plan.duration,
	}
}

export const renderVideoThumbnail = async (videoPath: string, outputDir: string): Promise<string> => {
	const thumbnailPath = path.join(outputDir, `thumb-${randomUUID()}.jpg`)
	await capturePosterFrame(videoPath, thumbnailPath)
	return thumbnailPath
}
