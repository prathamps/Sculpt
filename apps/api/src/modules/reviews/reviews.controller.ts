import { Request, Response } from "express"
import * as reviewService from "./reviews.service"
import { authorizedScope } from "../../middleware/authorize.middleware"
import { respondWithError } from "../../lib/http"
import { recordAudit, requestIp } from "../audit/audit.service"
import * as notificationService from "../notifications/notification.service"
import { prisma } from "../../lib/prisma"
import { AuthenticatedUser } from "../../types"
import { AuditTarget } from "../audit/audit-targets"

const describeDecision = (decision: string): string =>
	decision === "APPROVED" ? "approved" : "requested changes on"

const notifyProject = async (
	assetVersionId: string,
	actor: AuthenticatedUser,
	decision: string
): Promise<void> => {
	const version = await prisma.assetVersion.findUnique({
		where: { id: assetVersionId },
		select: {
			versionName: true,
			asset: { select: { id: true, name: true, projectId: true } },
		},
	})
	if (!version) return

	notificationService.createProjectNotification({
		projectId: version.asset.projectId,
		excludeUserIds: [actor.id],
		content: `${actor.name || actor.email} ${describeDecision(decision)} ${version.asset.name} (${version.versionName})`,
		metadata: {
			assetId: version.asset.id,
			assetVersionId,
			type: "review",
		},
	})
}

export const recordDecision = async (
	req: Request,
	res: Response
): Promise<void> => {
	try {
		const { userId } = authorizedScope(res)
		const { versionId } = req.params
		const { decision, note } = req.body

		const result = await reviewService.recordDecision({
			assetVersionId: versionId,
			userId,
			decision,
			note,
		})

		await recordAudit({
			action: "review.decision_recorded",
			targetType: AuditTarget.assetVersionChange,
			targetId: versionId,
			actorId: userId,
			metadata: { decision },
			ipAddress: requestIp(req),
		})

		await notifyProject(versionId, req.user as AuthenticatedUser, decision)

		res.status(200).json(result)
	} catch (error) {
		respondWithError(res, error, "record review decision")
	}
}

export const withdrawDecision = async (
	req: Request,
	res: Response
): Promise<void> => {
	try {
		const { userId } = authorizedScope(res)
		const result = await reviewService.withdrawDecision(
			req.params.versionId,
			userId
		)

		await recordAudit({
			action: "review.reopened",
			targetType: AuditTarget.assetVersionChange,
			targetId: req.params.versionId,
			actorId: userId,
			ipAddress: requestIp(req),
		})

		res.status(200).json(result)
	} catch (error) {
		respondWithError(res, error, "withdraw review decision")
	}
}

export const listDecisions = async (
	req: Request,
	res: Response
): Promise<void> => {
	try {
		const result = await reviewService.listDecisions(req.params.versionId)
		res.status(200).json(result)
	} catch (error) {
		respondWithError(res, error, "list review decisions")
	}
}

export const setDueDate = async (
	req: Request,
	res: Response
): Promise<void> => {
	try {
		const { userId, projectId } = authorizedScope(res)
		const { dueAt } = req.body
		await reviewService.setDueDate(
			req.params.versionId,
			dueAt ? new Date(dueAt) : null
		)
		await recordAudit({
			action: "review.due_date_changed",
			targetType: AuditTarget.assetVersion,
			targetId: req.params.versionId,
			actorId: userId,
			metadata: { projectId, dueAt: dueAt ?? null },
		})
		res.status(200).json({ dueAt: dueAt ?? null })
	} catch (error) {
		respondWithError(res, error, "set review due date")
	}
}

export const projectSummary = async (
	req: Request,
	res: Response
): Promise<void> => {
	try {
		const { projectId } = authorizedScope(res)
		const counts = await reviewService.projectReviewSummary(projectId)
		res.status(200).json(counts)
	} catch (error) {
		respondWithError(res, error, "summarise project reviews")
	}
}
