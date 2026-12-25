import { Prisma, ReviewDecision, ReviewStatus } from "@prisma/client"
import { prisma } from "../../lib/prisma"
import { NotFoundError } from "../../lib/errors"
import { io } from "../../realtime/socket"

const REVIEWER_SELECT = {
	select: { id: true, name: true, email: true, avatarUrl: true },
}

export const deriveReviewStatus = (
	decisions: ReviewDecision[]
): ReviewStatus => {
	if (decisions.includes(ReviewDecision.CHANGES_REQUESTED)) {
		return ReviewStatus.CHANGES_REQUESTED
	}
	if (decisions.includes(ReviewDecision.APPROVED)) {
		return ReviewStatus.APPROVED
	}
	return ReviewStatus.PENDING
}

const recalculateStatus = async (
	tx: Prisma.TransactionClient,
	assetVersionId: string
): Promise<ReviewStatus> => {
	const reviews = await tx.review.findMany({
		where: { assetVersionId },
		select: { decision: true },
	})
	const reviewStatus = deriveReviewStatus(reviews.map((r) => r.decision))

	await tx.assetVersion.update({
		where: { id: assetVersionId },
		data: { reviewStatus },
	})

	return reviewStatus
}

const announce = (assetVersionId: string, reviewStatus: ReviewStatus): void => {
	io.to(`assetVersion:${assetVersionId}`).emit("review-updated", {
		assetVersionId,
		reviewStatus,
	})
}

export const recordDecision = async (input: {
	assetVersionId: string
	userId: string
	decision: ReviewDecision
	note?: string | null
}): Promise<{ reviewStatus: ReviewStatus }> => {
	const version = await prisma.assetVersion.findUnique({
		where: { id: input.assetVersionId },
		select: { id: true },
	})
	if (!version) throw new NotFoundError("Version not found")

	const reviewStatus = await prisma.$transaction(async (tx) => {
		await tx.review.upsert({
			where: {
				assetVersionId_userId: {
					assetVersionId: input.assetVersionId,
					userId: input.userId,
				},
			},
			update: { decision: input.decision, note: input.note ?? null },
			create: {
				assetVersionId: input.assetVersionId,
				userId: input.userId,
				decision: input.decision,
				note: input.note ?? null,
			},
		})
		return recalculateStatus(tx, input.assetVersionId)
	})

	announce(input.assetVersionId, reviewStatus)
	return { reviewStatus }
}

export const withdrawDecision = async (
	assetVersionId: string,
	userId: string
): Promise<{ reviewStatus: ReviewStatus }> => {
	const reviewStatus = await prisma.$transaction(async (tx) => {
		await tx.review.deleteMany({ where: { assetVersionId, userId } })
		return recalculateStatus(tx, assetVersionId)
	})

	announce(assetVersionId, reviewStatus)
	return { reviewStatus }
}

export const listDecisions = async (assetVersionId: string) => {
	const [version, reviews] = await Promise.all([
		prisma.assetVersion.findUnique({
			where: { id: assetVersionId },
			select: { reviewStatus: true, dueAt: true },
		}),
		prisma.review.findMany({
			where: { assetVersionId },
			include: { user: REVIEWER_SELECT },
			orderBy: { updatedAt: "desc" },
		}),
	])

	if (!version) throw new NotFoundError("Version not found")

	return {
		reviewStatus: version.reviewStatus,
		dueAt: version.dueAt,
		reviews,
	}
}

export const setDueDate = async (
	assetVersionId: string,
	dueAt: Date | null
): Promise<void> => {
	await prisma.assetVersion.update({
		where: { id: assetVersionId },
		data: { dueAt },
	})

	io.to(`assetVersion:${assetVersionId}`).emit("review-due-date-updated", {
		assetVersionId,
		dueAt,
	})
}

export const projectReviewSummary = async (projectId: string) => {
	const grouped = await prisma.assetVersion.groupBy({
		by: ["reviewStatus"],
		where: { asset: { projectId } },
		_count: { _all: true },
	})

	const counts: Record<ReviewStatus, number> = {
		PENDING: 0,
		CHANGES_REQUESTED: 0,
		APPROVED: 0,
	}

	for (const row of grouped) {
		counts[row.reviewStatus] = row._count._all
	}

	return counts
}
