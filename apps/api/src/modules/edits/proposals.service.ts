import fs from "fs/promises"
import os from "os"
import path from "path"
import { randomUUID } from "crypto"
import { AssetVersion, Prisma, ProjectRole, Proposal, ProposalStatus, VersionOrigin } from "@prisma/client"
import { prisma } from "../../lib/prisma"
import { logger } from "../../lib/logger"
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../../lib/errors"
import { io, versionRoom } from "../../realtime/socket"
import { storage } from "../../storage"
import { enqueueJob } from "../../jobs/job-queue"
import { roleMeets } from "../projects/access"
import {
	MAX_VERSION_NUMBER_ATTEMPTS,
	concurrentVersionError,
	createVersionRow,
	isVersionNumberConflict,
} from "../media/assets.service"
import { adoptStoredFiles, forgetProjectAssets, recordProjectAssets, versionAssets } from "../media/media-access.service"
import { enqueueVideoProxy, stageVideoForProcessing } from "../media/video-pipeline"
import { RecipeStep, RecipeStepInput, normalizeRecipe, recipeStepsSchema } from "./recipe"

export const EDIT_RENDER_JOB = "edit.render"
export const MAX_RENDERING_PER_PROJECT = 50
const PROPOSAL_LIST_LIMIT = 50

export const PROPOSAL_INCLUDE = {
	author: { select: { id: true, name: true, avatarUrl: true, kind: true } },
	decidedBy: { select: { id: true, name: true } },
	agentRun: { select: { id: true, agent: { select: { id: true, handle: true } } } },
} satisfies Prisma.ProposalInclude

export type ProposalView = Prisma.ProposalGetPayload<{ include: typeof PROPOSAL_INCLUDE }>

const OPEN_STATUSES: ProposalStatus[] = ["RENDERING", "READY", "FAILED"]

export interface ProposalRequest {
	baseVersionId: string
	title: string
	steps: RecipeStepInput[]
	authorId: string
	origin?: Extract<VersionOrigin, "EDIT" | "AGENT">
	commentId?: string | null
	agentRunId?: string | null
	capacityChecked?: boolean
}

export const announceProposal = (proposal: Pick<Proposal, "id" | "baseVersionId" | "status">): void => {
	io.to(versionRoom(proposal.baseVersionId)).emit("proposal-updated", {
		proposalId: proposal.id,
		baseVersionId: proposal.baseVersionId,
		status: proposal.status,
	})
}

export const recipeStepsOf = (recipe: Prisma.JsonValue): RecipeStep[] => {
	const steps = (recipe as { steps?: unknown } | null)?.steps
	return recipeStepsSchema.parse(steps) as RecipeStep[]
}

const assertCommentOnVersion = async (commentId: string, versionId: string): Promise<void> => {
	const comment = await prisma.comment.findFirst({
		where: { id: commentId, assetVersionId: versionId },
		select: { id: true },
	})
	if (!comment) throw new ValidationError("The comment must belong to the version being edited")
}

export const assertRenderCapacity = async (projectId: string, additional = 1): Promise<void> => {
	const rendering = await prisma.proposal.count({ where: { projectId, status: "RENDERING" } })
	if (rendering + additional > MAX_RENDERING_PER_PROJECT) {
		throw new ConflictError("Too many edits are rendering in this project. Try again when some finish.")
	}
}

export type ProposalAttribution = Pick<ProposalRequest, "origin" | "agentRunId">

export const createProposal = async (request: ProposalRequest): Promise<ProposalView> => {
	const base = await prisma.assetVersion.findUnique({
		where: { id: request.baseVersionId },
		select: { id: true, mediaType: true, asset: { select: { projectId: true } } },
	})
	if (!base) throw new NotFoundError("Version not found")
	const steps = normalizeRecipe(request.steps, base.mediaType)
	if (request.commentId) await assertCommentOnVersion(request.commentId, base.id)
	if (!request.capacityChecked) await assertRenderCapacity(base.asset.projectId)

	const proposal = await prisma.$transaction(async (tx) => {
		const created = await tx.proposal.create({
			data: {
				baseVersionId: base.id,
				projectId: base.asset.projectId,
				title: request.title,
				origin: request.origin ?? "EDIT",
				recipe: { steps } as unknown as Prisma.InputJsonValue,
				mediaType: base.mediaType,
				authorId: request.authorId,
				commentId: request.commentId ?? null,
				agentRunId: request.agentRunId ?? null,
			},
			include: PROPOSAL_INCLUDE,
		})
		await enqueueJob(EDIT_RENDER_JOB, { proposalId: created.id, projectId: base.asset.projectId }, {}, tx)
		return created
	})
	announceProposal(proposal)
	return proposal
}

export const getProposal = async (proposalId: string): Promise<ProposalView> => {
	const proposal = await prisma.proposal.findUnique({
		where: { id: proposalId },
		include: PROPOSAL_INCLUDE,
	})
	if (!proposal) throw new NotFoundError("Proposal not found")
	return proposal
}

export const listVersionProposals = (versionId: string): Promise<ProposalView[]> =>
	prisma.proposal.findMany({
		where: { baseVersionId: versionId },
		include: PROPOSAL_INCLUDE,
		orderBy: { createdAt: "desc" },
		take: PROPOSAL_LIST_LIMIT,
	})

export const listProjectProposals = (
	projectId: string,
	status?: ProposalStatus
): Promise<ProposalView[]> =>
	prisma.proposal.findMany({
		where: { projectId, ...(status ? { status } : { status: { in: OPEN_STATUSES } }) },
		include: PROPOSAL_INCLUDE,
		orderBy: { createdAt: "desc" },
		take: PROPOSAL_LIST_LIMIT,
	})

const discardFiles = async (urls: (string | null)[]): Promise<void> => {
	const present = urls.filter((url): url is string => !!url)
	await forgetProjectAssets(present)
	await Promise.all(present.map((url) => storage.remove(url)))
}

const scheduleVideoRenditions = async (version: AssetVersion, needsPoster: boolean): Promise<void> => {
	const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "sculpt-accept-"))
	try {
		const copied = path.join(workDir, `accepted-${randomUUID()}${path.extname(version.url)}`)
		await storage.copyToFile(version.url, copied)
		const sourcePath = await stageVideoForProcessing(copied)
		enqueueVideoProxy({ versionId: version.id, sourcePath, needsPoster })
	} catch (error) {
		logger.error("Could not schedule renditions for an accepted proposal", error, { versionId: version.id })
	} finally {
		await fs.rm(workDir, { recursive: true, force: true })
	}
}

const statusRefusal = (status: ProposalStatus): string => {
	if (status === "RENDERING") return "This proposal is still rendering"
	if (status === "FAILED") return "This proposal failed to render and cannot be accepted"
	return "This proposal was already decided"
}

export const acceptProposal = async (
	proposalId: string,
	userId: string
): Promise<{ proposal: ProposalView; version: AssetVersion }> => {
	const proposal = await prisma.proposal.findUnique({
		where: { id: proposalId },
		include: { baseVersion: { select: { assetId: true } } },
	})
	if (!proposal) throw new NotFoundError("Proposal not found")
	if (proposal.status !== "READY" || !proposal.url) throw new ValidationError(statusRefusal(proposal.status))

	const fileUrl = proposal.url
	const versionOptions = {
		mediaType: proposal.mediaType,
		duration: proposal.duration,
		thumbnailUrl: proposal.thumbnailUrl,
		proxyStatus: proposal.mediaType === "VIDEO" ? ("PENDING" as const) : null,
		origin: proposal.origin,
		parentVersionId: proposal.baseVersionId,
		recipe: proposal.recipe as Prisma.InputJsonValue,
		createdById: proposal.authorId ?? userId,
	}

	let accepted: { proposal: ProposalView; version: AssetVersion & { asset: { projectId: string } } } | null = null
	for (let attempt = 0; attempt < MAX_VERSION_NUMBER_ATTEMPTS && !accepted; attempt++) {
		try {
			accepted = await prisma.$transaction(async (tx) => {
				const claim = await tx.proposal.updateMany({
					where: { id: proposalId, status: "READY" },
					data: { status: "ACCEPTED", decidedById: userId, decidedAt: new Date() },
				})
				if (claim.count === 0) throw new ConflictError("Someone else decided this proposal first")
				const version = await createVersionRow(tx, proposal.baseVersion.assetId, fileUrl, versionOptions)
				const linked = await tx.proposal.update({
					where: { id: proposalId },
					data: { acceptedVersionId: version.id },
					include: PROPOSAL_INCLUDE,
				})
				return { proposal: linked, version }
			})
		} catch (error) {
			if (!isVersionNumberConflict(error)) throw error
		}
	}
	if (!accepted) throw concurrentVersionError()

	const { version } = accepted
	await recordProjectAssets(versionAssets(version), version.asset.projectId)
	await adoptStoredFiles([
		{ url: proposal.url, kind: "ORIGINAL", assetVersionId: version.id },
		{ url: proposal.thumbnailUrl, kind: "THUMBNAIL", assetVersionId: version.id },
	])
	if (version.mediaType === "VIDEO") await scheduleVideoRenditions(version, !version.thumbnailUrl)
	announceProposal(accepted.proposal)
	return accepted
}

const forgetRenderedOutput = async (where: Prisma.ProposalWhereInput): Promise<void> => {
	const rendered = await prisma.proposal.findMany({ where, select: { url: true, thumbnailUrl: true } })
	await prisma.proposal.updateMany({ where, data: { url: null, thumbnailUrl: null } })
	await discardFiles(rendered.flatMap((proposal) => [proposal.url, proposal.thumbnailUrl]))
}

export const declineProposal = async (
	proposalId: string,
	actor: { userId: string; role: ProjectRole }
): Promise<ProposalView> => {
	const proposal = await prisma.proposal.findUnique({ where: { id: proposalId } })
	if (!proposal) throw new NotFoundError("Proposal not found")
	if (!roleMeets(actor.role, "EDITOR") && proposal.authorId !== actor.userId) {
		throw new ForbiddenError("Only an editor or the person who proposed it can decline a proposal")
	}
	const { count } = await prisma.proposal.updateMany({
		where: { id: proposalId, status: { in: OPEN_STATUSES } },
		data: { status: "DECLINED", decidedById: actor.userId, decidedAt: new Date() },
	})
	if (count === 0) throw new ConflictError("This proposal was already decided")
	await forgetRenderedOutput({ id: proposalId })
	const declined = await getProposal(proposalId)
	announceProposal(declined)
	return declined
}

export const discardProposalOutput = discardFiles
