import { prisma } from "../../lib/prisma"
import { ProjectRole } from "@prisma/client"
import { TtlCache, cachePositive } from "../../lib/ttl-cache"

export const ROLE_RANK: Record<ProjectRole, number> = {
	VIEWER: 0,
	MEMBER: 1,
	EDITOR: 2,
	OWNER: 3,
}

const MEMBERSHIP_CACHE_TTL_MS = 5000
const OWNERSHIP_CACHE_TTL_MS = 60000

const membershipRoles = new TtlCache<ProjectRole>(MEMBERSHIP_CACHE_TTL_MS)
const owningProjects = new TtlCache<string>(OWNERSHIP_CACHE_TTL_MS)

const membershipKey = (projectId: string, userId: string): string =>
	`${projectId}:${userId}`

export const forgetMembership = (projectId: string, userId?: string): void => {
	if (userId) {
		membershipRoles.delete(membershipKey(projectId, userId))
		return
	}
	membershipRoles.deleteWhere((_role, key) => key.startsWith(`${projectId}:`))
}

export const forgetMembershipsOfUser = (userId: string): void => {
	membershipRoles.deleteWhere((_role, key) => key.endsWith(`:${userId}`))
}

export const clearAccessCaches = (): void => {
	membershipRoles.clear()
	owningProjects.clear()
}

export const getMemberRole = async (
	projectId: string,
	userId: string
): Promise<ProjectRole | null> =>
	cachePositive(membershipRoles, membershipKey(projectId, userId), async () => {
		const member = await prisma.projectMember.findFirst({
			where: { projectId, userId },
			select: { role: true },
		})
		return member?.role ?? null
	})

export const roleMeets = (
	role: ProjectRole | null,
	minimum: ProjectRole
): boolean => role !== null && ROLE_RANK[role] >= ROLE_RANK[minimum]

export const getAssetProjectId = async (
	assetId: string
): Promise<string | null> =>
	cachePositive(owningProjects, `image:${assetId}`, async () => {
		const asset = await prisma.asset.findUnique({
			where: { id: assetId },
			select: { projectId: true },
		})
		return asset?.projectId ?? null
	})

export const getVersionProjectId = async (
	versionId: string
): Promise<string | null> =>
	cachePositive(owningProjects, `version:${versionId}`, async () => {
		const version = await prisma.assetVersion.findUnique({
			where: { id: versionId },
			select: { asset: { select: { projectId: true } } },
		})
		return version?.asset.projectId ?? null
	})

export const getCommentProjectId = async (
	commentId: string
): Promise<string | null> =>
	cachePositive(owningProjects, `comment:${commentId}`, async () => {
		const comment = await prisma.comment.findUnique({
			where: { id: commentId },
			select: {
				assetVersion: { select: { asset: { select: { projectId: true } } } },
			},
		})
		return comment?.assetVersion.asset.projectId ?? null
	})

export const getProposalProjectId = async (
	proposalId: string
): Promise<string | null> =>
	cachePositive(owningProjects, `proposal:${proposalId}`, async () => {
		const proposal = await prisma.proposal.findUnique({
			where: { id: proposalId },
			select: { projectId: true },
		})
		return proposal?.projectId ?? null
	})

export const getAgentRunProjectId = async (runId: string): Promise<string | null> =>
	cachePositive(owningProjects, `agentRun:${runId}`, async () => {
		const run = await prisma.agentRun.findUnique({ where: { id: runId }, select: { projectId: true } })
		return run?.projectId ?? null
	})

export const canViewVersion = async (
	userId: string,
	assetVersionId: string
): Promise<boolean> => {
	const projectId = await getVersionProjectId(assetVersionId)
	if (!projectId) return false
	return roleMeets(await getMemberRole(projectId, userId), "VIEWER")
}

export const canViewInternalComments = async (
	userId: string,
	assetVersionId: string
): Promise<boolean> => {
	const projectId = await getVersionProjectId(assetVersionId)
	if (!projectId) return false
	return roleMeets(await getMemberRole(projectId, userId), "EDITOR")
}

export const isProjectMember = async (
	projectId: string,
	userId: string
): Promise<boolean> => (await getMemberRole(projectId, userId)) !== null

export const isProjectOwner = async (
	projectId: string,
	userId: string
): Promise<boolean> => (await getMemberRole(projectId, userId)) === "OWNER"

export const projectIdsForUser = async (userId: string): Promise<string[]> => {
	const memberships = await prisma.projectMember.findMany({
		where: { userId },
		select: { projectId: true },
	})
	return memberships.map((membership) => membership.projectId)
}
