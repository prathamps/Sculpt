import fs from "fs/promises"
import os from "os"
import path from "path"
import { z } from "zod"
import { Prisma } from "@prisma/client"
import { prisma } from "../../lib/prisma"
import { storage } from "../../storage"
import { JobHandler, PermanentJobError, throwIfInterrupted } from "../../jobs/job-handler"
import { recordProjectAssets } from "../media/media-access.service"
import { contentPolicyFor } from "../projects/content-policy"
import { EditableMediaType } from "./operations/operation"
import { editableMediaTypeOf } from "./recipe"
import { renderRecipe, renderThumbnail, RenderedFile, UnrenderableSourceError } from "./render"
import { EDIT_RENDER_JOB, announceProposal, discardProposalOutput, recipeStepsOf } from "./proposals.service"

const RENDER_LEASE_MS = 5 * 60000
const RENDER_MAX_RUNTIME_MS = 45 * 60000
const DEFAULT_RENDER_CONCURRENCY = 2

const renderConcurrency = (): number => Math.max(1, Number(process.env.RENDER_CONCURRENCY) || DEFAULT_RENDER_CONCURRENCY)
const SHARP_READABLE = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".tif", ".tiff", ".avif"])

const payloadSchema = z.object({ proposalId: z.string().min(1) })

interface SourceUrls {
	url: string
	proxyUrl: string | null
}

const extensionOf = (url: string): string => path.extname(url.split("?")[0]).toLowerCase()

export const sourceUrlFor = (
	mediaType: EditableMediaType,
	version: SourceUrls,
	originalsAreWithheld = false
): string => {
	if (originalsAreWithheld && version.proxyUrl) return version.proxyUrl
	if (mediaType === "MODEL") return version.proxyUrl ?? version.url
	if (mediaType === "IMAGE" && !SHARP_READABLE.has(extensionOf(version.url)) && version.proxyUrl) {
		return version.proxyUrl
	}
	return version.url
}

const storeRendered = (file: RenderedFile, title: string) =>
	storage.store({ path: file.path, originalName: `${title}.${file.extension}`, mimeType: file.mimeType })

const storeThumbnail = async (thumbnailPath: string | null): Promise<string | null> =>
	thumbnailPath
		? storage.store({ path: thumbnailPath, originalName: path.basename(thumbnailPath), mimeType: "image/jpeg" })
		: null

const renderOrRefuse = async (...args: Parameters<typeof renderRecipe>): Promise<RenderedFile> => {
	try {
		return await renderRecipe(...args)
	} catch (error) {
		if (error instanceof UnrenderableSourceError) throw new PermanentJobError(error.message)
		throw error
	}
}

const storedRecipeOf = (proposal: { mediaType: string; recipe: Prisma.JsonValue }) => {
	try {
		return { mediaType: editableMediaTypeOf(proposal.mediaType), steps: recipeStepsOf(proposal.recipe) }
	} catch (error) {
		throw new PermanentJobError(`The stored recipe is not valid: ${error instanceof Error ? error.message : String(error)}`)
	}
}

const markFailed = async (proposalId: string, reason: string): Promise<void> => {
	const proposal = await prisma.proposal.findUnique({ where: { id: proposalId } })
	if (!proposal || proposal.status !== "RENDERING") return
	const failed = await prisma.proposal.update({
		where: { id: proposalId },
		data: { status: "FAILED", failureReason: reason.slice(0, 500) },
	})
	announceProposal(failed)
}

export const editRenderJob: JobHandler<z.infer<typeof payloadSchema>> = {
	kind: EDIT_RENDER_JOB,
	parse: (payload) => payloadSchema.parse(payload),
	leaseMs: RENDER_LEASE_MS,
	maxRuntimeMs: RENDER_MAX_RUNTIME_MS,
	concurrency: renderConcurrency(),
	run: async ({ proposalId }, context) => {
		const proposal = await prisma.proposal.findUnique({
			where: { id: proposalId },
			include: { baseVersion: { select: { url: true, proxyUrl: true } } },
		})
		if (!proposal || proposal.status !== "RENDERING") return

		const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "sculpt-edit-"))
		try {
			const { mediaType, steps } = storedRecipeOf(proposal)
			const policy = await contentPolicyFor(proposal.projectId)
			const sourceUrl = sourceUrlFor(mediaType, proposal.baseVersion, policy?.allowDownloads === false)
			const sourcePath = path.join(workDir, `source${extensionOf(sourceUrl)}`)
			await storage.copyToFile(sourceUrl, sourcePath)

			const rendered = await renderOrRefuse(mediaType, sourcePath, steps, workDir, context.signal)
			throwIfInterrupted(context.signal)
			const thumbnailPath = await renderThumbnail(mediaType, rendered.path, workDir).catch(() => null)
			const stored: (string | null)[] = []
			let published = false
			try {
				const url = await storeRendered(rendered, proposal.title)
				stored.push(url)
				const thumbnailUrl = await storeThumbnail(thumbnailPath)
				stored.push(thumbnailUrl)
				await recordProjectAssets(
					[
						{ url, kind: "PROXY" },
						{ url: thumbnailUrl, kind: "THUMBNAIL" },
					],
					proposal.projectId
				)
				throwIfInterrupted(context.signal)
				const { count } = await prisma.proposal.updateMany({
					where: { id: proposalId, status: "RENDERING" },
					data: { status: "READY", url, thumbnailUrl, duration: rendered.duration },
				})
				published = count === 1
				if (!published) return
			} finally {
				if (!published) await discardProposalOutput(stored)
			}
			announceProposal({ id: proposalId, baseVersionId: proposal.baseVersionId, status: "READY" })
		} finally {
			await fs.rm(workDir, { recursive: true, force: true })
		}
	},
	onGiveUp: ({ proposalId }, reason) => markFailed(proposalId, reason),
}
