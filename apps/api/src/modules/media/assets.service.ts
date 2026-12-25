import { Asset, AssetVersion, MediaType, Prisma, ProxyStatus, VersionOrigin } from "@prisma/client"
import { prisma } from "../../lib/prisma"
import { storage } from "../../storage"
import { ValidationError } from "../../lib/errors"
import {
	forgetProjectAssets,
	recordProjectAssets,
	versionAssets,
} from "./media-access.service"
import { PageRequest, Paginated, paginated, skipTake } from "../../lib/pagination"
import { MediaSort } from "./media.schema"

const VERSION_NUMBER_CONFLICT = "P2002"
export const MAX_VERSION_NUMBER_ATTEMPTS = 5

interface AssetPayload {
	url: string
	name: string
	projectId: string
	folderId?: string | null
	mediaType?: MediaType
	duration?: number | null
	thumbnailUrl?: string | null
	proxyUrl?: string | null
	proxyStatus?: ProxyStatus | null
	createdById?: string | null
}

interface VersionOptions {
	versionName?: string
	mediaType?: MediaType
	duration?: number | null
	thumbnailUrl?: string | null
	proxyUrl?: string | null
	proxyStatus?: ProxyStatus | null
	origin?: VersionOrigin
	parentVersionId?: string | null
	recipe?: Prisma.InputJsonValue
	createdById?: string | null
}

const assetUrlsOf = (
	version: Pick<AssetVersion, "url" | "thumbnailUrl" | "proxyUrl" | "proxyLowUrl">
): string[] =>
	[version.url, version.thumbnailUrl, version.proxyUrl, version.proxyLowUrl].filter(
		(url): url is string => !!url
	)

const commentAttachmentUrls = async (
	where: Prisma.CommentAttachmentWhereInput
): Promise<string[]> => {
	const attachments = await prisma.commentAttachment.findMany({
		where,
		select: { url: true },
	})
	return attachments.map((attachment) => attachment.url)
}

export const addAssetsToProject = async (
	assets: AssetPayload[]
): Promise<(Asset & { versions: AssetVersion[] })[]> => {
	if (assets.length === 0) return []

	const created = await prisma.$transaction((tx) =>
		Promise.all(
			assets.map((asset) =>
				tx.asset.create({
					data: {
						name: asset.name,
						projectId: asset.projectId,
						folderId: asset.folderId ?? null,
						versions: {
							create: {
								url: asset.url,
								versionName: "Version 1",
								versionNumber: 1,
								mediaType: asset.mediaType ?? MediaType.IMAGE,
								duration: asset.duration ?? null,
								thumbnailUrl: asset.thumbnailUrl ?? null,
								proxyUrl: asset.proxyUrl ?? null,
								proxyStatus: asset.proxyStatus ?? null,
								createdById: asset.createdById ?? null,
							},
						},
					},
					include: { versions: true },
				})
			)
		)
	)

	await recordProjectAssets(
		created.flatMap((asset) => asset.versions.flatMap(versionAssets)),
		assets[0].projectId
	)

	return created
}

export const getAssetsForProject = async (
	projectId: string,
	folderId?: string | null
): Promise<(Asset & { latestVersion: AssetVersion | null })[]> => {
	const assets = await prisma.asset.findMany({
		where: {
			projectId,
			...(folderId === undefined ? {} : { folderId }),
		},
		include: {
			versions: { orderBy: { versionNumber: "desc" }, take: 1 },
		},
		orderBy: { updatedAt: "desc" },
	})

	return assets.map((asset) => ({
		...asset,
		latestVersion: asset.versions[0] || null,
	}))
}

const MEDIA_ORDER: Record<MediaSort, Prisma.AssetOrderByWithRelationInput[]> = {
	newest: [{ createdAt: "desc" }, { id: "desc" }],
	oldest: [{ createdAt: "asc" }, { id: "asc" }],
	"a-z": [{ name: "asc" }, { id: "asc" }],
	"z-a": [{ name: "desc" }, { id: "desc" }],
}

const COUNTED_MEDIA_TYPES = [MediaType.VIDEO, MediaType.PDF, MediaType.MODEL] as const

export interface MediaCounts {
	total: number
	images: number
	videos: number
	pdfs: number
	models: number
}

export interface MediaListQuery {
	folderId?: string | null
	search?: string
	mediaType?: MediaType
	sort: MediaSort
	page: PageRequest
}

export type AssetWithLatestVersion = Asset & { latestVersion: AssetVersion | null }

const ofMediaType = (mediaType: MediaType): Prisma.AssetWhereInput => ({
	versions: { some: { mediaType } },
})

const countMediaByType = async (
	scope: Prisma.AssetWhereInput
): Promise<MediaCounts> => {
	const [total, videos, pdfs, models] = await Promise.all([
		prisma.asset.count({ where: scope }),
		...COUNTED_MEDIA_TYPES.map((mediaType) =>
			prisma.asset.count({ where: { ...scope, ...ofMediaType(mediaType) } })
		),
	])
	return {
		total,
		videos,
		pdfs,
		models,
		images: Math.max(0, total - videos - pdfs - models),
	}
}

export const listProjectMedia = async (
	projectId: string,
	query: MediaListQuery
): Promise<Paginated<AssetWithLatestVersion> & { counts: MediaCounts }> => {
	const scope: Prisma.AssetWhereInput = {
		projectId,
		...(query.folderId === undefined ? {} : { folderId: query.folderId }),
	}
	const where: Prisma.AssetWhereInput = {
		...scope,
		...(query.search
			? { name: { contains: query.search, mode: "insensitive" } }
			: {}),
		...(query.mediaType ? ofMediaType(query.mediaType) : {}),
	}

	const [total, assets, counts] = await Promise.all([
		prisma.asset.count({ where }),
		prisma.asset.findMany({
			where,
			include: {
				versions: { orderBy: { versionNumber: "desc" }, take: 1 },
			},
			orderBy: MEDIA_ORDER[query.sort],
			...skipTake(query.page),
		}),
		countMediaByType(scope),
	])

	return {
		...paginated(
			assets.map((asset) => ({
				...asset,
				latestVersion: asset.versions[0] ?? null,
			})),
			total,
			query.page
		),
		counts,
	}
}

export const getAssetById = async (
	id: string
): Promise<(Asset & { versions: AssetVersion[] }) | null> =>
	prisma.asset.findUnique({
		where: { id },
		include: { versions: { orderBy: { versionNumber: "desc" } } },
	})

export const getAssetVersionById = async (
	versionId: string
): Promise<AssetVersion | null> =>
	prisma.assetVersion.findUnique({ where: { id: versionId } })

export const getVersionForDownload = async (versionId: string) =>
	prisma.assetVersion.findUnique({
		where: { id: versionId },
		select: {
			url: true,
			versionNumber: true,
			asset: { select: { name: true } },
		},
	})

export const isVersionNumberConflict = (error: unknown): boolean =>
	error instanceof Prisma.PrismaClientKnownRequestError &&
	error.code === VERSION_NUMBER_CONFLICT

export const concurrentVersionError = (): ValidationError =>
	new ValidationError("Another version was uploaded at the same time. Try again.")

export const createVersionRow = async (
	client: Pick<Prisma.TransactionClient, "assetVersion">,
	assetId: string,
	fileUrl: string,
	options: VersionOptions = {}
) => {
	const latest = await client.assetVersion.findFirst({
		where: { assetId },
		orderBy: { versionNumber: "desc" },
		select: { versionNumber: true },
	})
	const nextVersionNumber = (latest?.versionNumber ?? 0) + 1
	return client.assetVersion.create({
		data: {
			url: fileUrl,
			versionName: options.versionName || `Version ${nextVersionNumber}`,
			versionNumber: nextVersionNumber,
			assetId,
			mediaType: options.mediaType ?? MediaType.IMAGE,
			duration: options.duration ?? null,
			thumbnailUrl: options.thumbnailUrl ?? null,
			proxyUrl: options.proxyUrl ?? null,
			proxyStatus: options.proxyStatus ?? null,
			origin: options.origin ?? VersionOrigin.UPLOAD,
			parentVersionId: options.parentVersionId ?? null,
			recipe: options.recipe,
			createdById: options.createdById ?? null,
		},
		include: { asset: { select: { projectId: true } } },
	})
}

export const addAssetVersion = async (
	assetId: string,
	fileUrl: string,
	options: VersionOptions = {}
): Promise<AssetVersion> => {
	for (let attempt = 0; attempt < MAX_VERSION_NUMBER_ATTEMPTS; attempt++) {
		try {
			const version = await createVersionRow(prisma, assetId, fileUrl, options)
			await recordProjectAssets(versionAssets(version), version.asset.projectId)
			return version
		} catch (error) {
			if (!isVersionNumberConflict(error)) throw error
		}
	}

	throw concurrentVersionError()
}

export const assetIdsInProject = async (
	assetIds: string[],
	projectId: string
): Promise<string[]> => {
	const assets = await prisma.asset.findMany({
		where: { id: { in: assetIds }, projectId },
		select: { id: true },
	})
	return assets.map((asset) => asset.id)
}

const unacceptedProposalUrls = async (where: Prisma.ProposalWhereInput): Promise<string[]> => {
	const proposals = await prisma.proposal.findMany({
		where: { ...where, status: { not: "ACCEPTED" } },
		select: { url: true, thumbnailUrl: true },
	})
	return proposals.flatMap((proposal) => [proposal.url, proposal.thumbnailUrl]).filter((url): url is string => !!url)
}

export const deleteAsset = async (id: string): Promise<void> => {
	const asset = await prisma.asset.findUnique({
		where: { id },
		include: { versions: true },
	})

	if (!asset) return

	const urls = [
		...asset.versions.flatMap(assetUrlsOf),
		...(await commentAttachmentUrls({
			comment: { assetVersion: { assetId: id } },
		})),
		...(await unacceptedProposalUrls({ baseVersion: { assetId: id } })),
	]

	await prisma.asset.delete({ where: { id } })
	await forgetProjectAssets(urls)
	await Promise.all(urls.map((url) => storage.remove(url)))
}

export const deleteAssetVersion = async (versionId: string): Promise<void> => {
	const version = await prisma.assetVersion.findUnique({
		where: { id: versionId },
	})

	if (!version) return

	const versionCount = await prisma.assetVersion.count({
		where: { assetId: version.assetId },
	})

	if (versionCount <= 1) {
		throw new ValidationError("Cannot delete the only version of a file")
	}

	const urls = [
		...assetUrlsOf(version),
		...(await commentAttachmentUrls({ comment: { assetVersionId: versionId } })),
		...(await unacceptedProposalUrls({ baseVersionId: versionId })),
	]

	await prisma.proposal.updateMany({
		where: { acceptedVersionId: versionId },
		data: { url: null, thumbnailUrl: null },
	})
	await prisma.assetVersion.delete({ where: { id: versionId } })
	await forgetProjectAssets(urls)
	await Promise.all(urls.map((url) => storage.remove(url)))
}

export const updateAsset = async (
	id: string,
	data: { name?: string }
): Promise<Asset> => prisma.asset.update({ where: { id }, data })

export const updateAssetVersion = async (
	versionId: string,
	data: { versionName?: string }
): Promise<AssetVersion> =>
	prisma.assetVersion.update({ where: { id: versionId }, data })
