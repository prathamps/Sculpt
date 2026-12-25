import { MediaType, Prisma, ReviewStatus } from "@prisma/client"
import { prisma } from "../../lib/prisma"
import { canSeeInternalComments } from "../comments/comments.service"

export const SEARCH_RESULT_LIMIT = 20

export interface SearchFilters {
	mediaType?: MediaType
	reviewStatus?: ReviewStatus
}

export interface SearchHit {
	id: string
	label: string
	projectId: string
	projectName: string
}

export interface MediaSearchHit extends SearchHit {
	mediaType: string
	thumbnailUrl: string | null
}

export interface CommentSearchHit extends SearchHit {
	assetId: string
	assetVersionId: string
	authorName: string | null
	createdAt: Date
}

export interface SearchResults {
	projects: SearchHit[]
	media: MediaSearchHit[]
	comments: CommentSearchHit[]
}

const emptyResults = (): SearchResults => ({
	projects: [],
	media: [],
	comments: [],
})

interface AccessibleProjects {
	all: string[]
	withInternalAccess: string[]
}

const accessibleProjects = async (
	userId: string
): Promise<AccessibleProjects> => {
	const memberships = await prisma.projectMember.findMany({
		where: { userId },
		select: { projectId: true, role: true },
	})
	return {
		all: memberships.map((membership) => membership.projectId),
		withInternalAccess: memberships
			.filter((membership) => canSeeInternalComments(membership.role))
			.map((membership) => membership.projectId),
	}
}

const latestVersionMatches = (
	filters: SearchFilters
): Prisma.AssetWhereInput => {
	const versionFilter: Prisma.AssetVersionWhereInput = {
		...(filters.mediaType ? { mediaType: filters.mediaType } : {}),
		...(filters.reviewStatus ? { reviewStatus: filters.reviewStatus } : {}),
	}
	return Object.keys(versionFilter).length > 0
		? { versions: { some: versionFilter } }
		: {}
}

export const searchForUser = async (
	userId: string,
	query: string,
	limit: number = SEARCH_RESULT_LIMIT,
	filters: SearchFilters = {}
): Promise<SearchResults> => {
	const term = query.trim()
	if (!term) return emptyResults()

	const { all: projectIds, withInternalAccess } = await accessibleProjects(
		userId
	)
	if (projectIds.length === 0) return emptyResults()

	const contains = { contains: term, mode: "insensitive" as const }
	const isFiltered = !!(filters.mediaType || filters.reviewStatus)

	const [projects, media, comments] = await Promise.all([
		isFiltered
			? []
			: prisma.project.findMany({
					where: { id: { in: projectIds }, name: contains },
					select: { id: true, name: true },
					orderBy: { updatedAt: "desc" },
					take: limit,
				}),
		prisma.asset.findMany({
			where: {
				projectId: { in: projectIds },
				OR: [
					{ name: contains },
					{ versions: { some: { versionName: contains } } },
				],
				...latestVersionMatches(filters),
			},
			select: {
				id: true,
				name: true,
				projectId: true,
				project: { select: { name: true } },
				versions: {
					orderBy: { versionNumber: "desc" },
					take: 1,
					select: { mediaType: true, thumbnailUrl: true },
				},
			},
			orderBy: { updatedAt: "desc" },
			take: limit,
		}),
		prisma.comment.findMany({
			where: {
				content: contains,
				assetVersion: {
					...(filters.mediaType ? { mediaType: filters.mediaType } : {}),
					...(filters.reviewStatus
						? { reviewStatus: filters.reviewStatus }
						: {}),
					asset: { projectId: { in: projectIds } },
				},
				OR: [
					{ internal: false },
					{
						internal: true,
						assetVersion: {
							asset: { projectId: { in: withInternalAccess } },
						},
					},
				],
			},
			select: {
				id: true,
				content: true,
				createdAt: true,
				assetVersionId: true,
				user: { select: { name: true } },
				assetVersion: {
					select: {
						asset: {
							select: {
								id: true,
								projectId: true,
								project: { select: { name: true } },
							},
						},
					},
				},
			},
			orderBy: { createdAt: "desc" },
			take: limit,
		}),
	])

	return {
		projects: projects.map((project) => ({
			id: project.id,
			label: project.name,
			projectId: project.id,
			projectName: project.name,
		})),
		media: media.map((asset) => ({
			id: asset.id,
			label: asset.name,
			projectId: asset.projectId,
			projectName: asset.project.name,
			mediaType: asset.versions[0]?.mediaType ?? "IMAGE",
			thumbnailUrl: asset.versions[0]?.thumbnailUrl ?? null,
		})),
		comments: comments.map((comment) => ({
			id: comment.id,
			label: comment.content,
			projectId: comment.assetVersion.asset.projectId,
			projectName: comment.assetVersion.asset.project.name,
			assetId: comment.assetVersion.asset.id,
			assetVersionId: comment.assetVersionId,
			authorName: comment.user.name,
			createdAt: comment.createdAt,
		})),
	}
}
