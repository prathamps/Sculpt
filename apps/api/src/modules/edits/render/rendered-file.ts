export interface RenderedFile {
	path: string
	mimeType: string
	extension: string
	duration: number | null
}

export class UnrenderableSourceError extends Error {}
