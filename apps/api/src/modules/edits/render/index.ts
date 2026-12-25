import { EditableMediaType } from "../operations/operation"
import { RecipeStep } from "../recipe"
import { RenderedFile } from "./rendered-file"
import { renderImage, renderImageThumbnail } from "./image-renderer"
import { renderVideo, renderVideoThumbnail } from "./video-renderer"
import { renderModel } from "./model-renderer"
import { renderRemote } from "./remote-renderer"
import { operationById } from "../operations"
import { isRemoteOperation } from "../operations/operation"

type Renderer = (sourcePath: string, steps: RecipeStep[], outputDir: string, signal?: AbortSignal) => Promise<RenderedFile>
type ThumbnailRenderer = (renderedPath: string, outputDir: string) => Promise<string>

const RENDERERS: Record<EditableMediaType, Renderer> = {
	IMAGE: renderImage,
	VIDEO: renderVideo,
	MODEL: renderModel,
}

const THUMBNAIL_RENDERERS: Partial<Record<EditableMediaType, ThumbnailRenderer>> = {
	IMAGE: renderImageThumbnail,
	VIDEO: renderVideoThumbnail,
}

export const renderRecipe = (
	mediaType: EditableMediaType,
	sourcePath: string,
	steps: RecipeStep[],
	outputDir: string,
	signal?: AbortSignal
): Promise<RenderedFile> => {
	const first = steps[0] ? operationById(steps[0].op) : undefined
	if (first && isRemoteOperation(first)) return renderRemote(first, sourcePath, steps[0].params, outputDir, signal)
	return RENDERERS[mediaType](sourcePath, steps, outputDir, signal)
}

export const renderThumbnail = async (
	mediaType: EditableMediaType,
	renderedPath: string,
	outputDir: string
): Promise<string | null> => {
	const render = THUMBNAIL_RENDERERS[mediaType]
	return render ? render(renderedPath, outputDir) : null
}

export type { RenderedFile } from "./rendered-file"
export { UnrenderableSourceError } from "./rendered-file"
