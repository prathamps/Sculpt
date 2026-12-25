import { Request, Response } from "express"
import { ProposalStatus } from "@prisma/client"
import { authorizedScope } from "../../middleware/authorize.middleware"
import { respondWithError } from "../../lib/http"
import { prisma } from "../../lib/prisma"
import { AuthenticatedUser } from "../../types"
import { recordAudit, requestIp } from "../audit/audit.service"
import { AuditTarget } from "../audit/audit-targets"
import * as notificationService from "../notifications/notification.service"
import * as proposals from "./proposals.service"
import * as recipes from "./recipes.service"
import { operationCatalog } from "./operations"
import { EditableMediaType } from "./operations/operation"
import { describeRecipe } from "./recipe"
import { CreateProposalBody } from "./edits.schema"

const actorName = (user: AuthenticatedUser): string => user.name || user.email

const versionLabel = async (versionId: string) =>
	prisma.assetVersion.findUnique({
		where: { id: versionId },
		select: { versionName: true, asset: { select: { id: true, name: true } } },
	})

export const listOperations = (req: Request, res: Response): void => {
	const { mediaType } = (res.locals.query ?? {}) as { mediaType?: EditableMediaType }
	res.status(200).json({ operations: operationCatalog(mediaType) })
}

const attributionOf = (req: Request): proposals.ProposalAttribution => ({
	origin: (req.user as AuthenticatedUser).kind === "AGENT" ? "AGENT" : "EDIT",
	agentRunId: req.auth?.method === "agent_run" ? req.auth.tokenId : null,
})

export const createProposal = async (req: Request, res: Response): Promise<void> => {
	try {
		const { userId, projectId } = authorizedScope(res)
		const body = req.body as CreateProposalBody
		const proposal = await proposals.createProposal({
			baseVersionId: req.params.versionId,
			title: body.title,
			steps: body.steps,
			commentId: body.commentId,
			authorId: userId,
			...attributionOf(req),
		})

		await recordAudit({
			action: "proposal.created",
			targetType: AuditTarget.assetVersion,
			targetId: req.params.versionId,
			actorId: userId,
			metadata: { proposalId: proposal.id, steps: describeRecipe(proposals.recipeStepsOf(proposal.recipe)) },
			ipAddress: requestIp(req),
		})

		const label = await versionLabel(req.params.versionId)
		if (label) {
			notificationService.createProjectNotification({
				projectId,
				excludeUserIds: [userId],
				onlyRoles: ["EDITOR", "OWNER"],
				content: `${actorName(req.user as AuthenticatedUser)} proposed an edit to ${label.asset.name} (${label.versionName}): ${proposal.title}`,
				metadata: {
					assetId: label.asset.id,
					assetVersionId: req.params.versionId,
					proposalId: proposal.id,
					type: "proposal",
				},
			})
		}

		res.status(202).json(proposal)
	} catch (error) {
		respondWithError(res, error, "propose an edit")
	}
}

export const listVersionProposals = async (req: Request, res: Response): Promise<void> => {
	try {
		authorizedScope(res)
		res.status(200).json({ proposals: await proposals.listVersionProposals(req.params.versionId) })
	} catch (error) {
		respondWithError(res, error, "list proposals")
	}
}

export const listProjectProposals = async (req: Request, res: Response): Promise<void> => {
	try {
		const { projectId } = authorizedScope(res)
		const { status } = (res.locals.query ?? {}) as { status?: ProposalStatus }
		res.status(200).json({ proposals: await proposals.listProjectProposals(projectId, status) })
	} catch (error) {
		respondWithError(res, error, "list proposals")
	}
}

export const getProposal = async (req: Request, res: Response): Promise<void> => {
	try {
		authorizedScope(res)
		res.status(200).json(await proposals.getProposal(req.params.proposalId))
	} catch (error) {
		respondWithError(res, error, "fetch proposal")
	}
}

export const acceptProposal = async (req: Request, res: Response): Promise<void> => {
	try {
		const { userId } = authorizedScope(res)
		const { proposal, version } = await proposals.acceptProposal(req.params.proposalId, userId)

		await recordAudit({
			action: "proposal.accepted",
			targetType: AuditTarget.asset,
			targetId: version.assetId,
			actorId: userId,
			metadata: { proposalId: proposal.id, versionId: version.id, baseVersionId: proposal.baseVersionId },
			ipAddress: requestIp(req),
		})

		if (proposal.authorId && proposal.authorId !== userId && proposal.author?.kind === "HUMAN") {
			await notificationService.createNotification({
				userId: proposal.authorId,
				content: `${actorName(req.user as AuthenticatedUser)} accepted your proposed edit "${proposal.title}" as ${version.versionName}`,
				metadata: {
					projectId: proposal.projectId,
					assetId: version.assetId,
					assetVersionId: version.id,
					proposalId: proposal.id,
					type: "proposal",
				},
			})
		}

		res.status(200).json({ proposal, version })
	} catch (error) {
		respondWithError(res, error, "accept proposal")
	}
}

export const declineProposal = async (req: Request, res: Response): Promise<void> => {
	try {
		const { userId, role } = authorizedScope(res)
		const proposal = await proposals.declineProposal(req.params.proposalId, { userId, role })

		await recordAudit({
			action: "proposal.declined",
			targetType: AuditTarget.assetVersion,
			targetId: proposal.baseVersionId,
			actorId: userId,
			metadata: { proposalId: proposal.id },
			ipAddress: requestIp(req),
		})

		res.status(200).json(proposal)
	} catch (error) {
		respondWithError(res, error, "decline proposal")
	}
}

export const listRecipes = async (req: Request, res: Response): Promise<void> => {
	try {
		const { projectId } = authorizedScope(res)
		const { mediaType } = (res.locals.query ?? {}) as { mediaType?: EditableMediaType }
		res.status(200).json({ recipes: await recipes.listRecipes(projectId, mediaType) })
	} catch (error) {
		respondWithError(res, error, "list recipes")
	}
}

export const saveRecipe = async (req: Request, res: Response): Promise<void> => {
	try {
		const { projectId, userId } = authorizedScope(res)
		const recipe = await recipes.saveRecipe(projectId, req.body, userId)
		await recordAudit({
			action: "recipe.saved",
			targetType: "recipe",
			targetId: recipe.id,
			actorId: userId,
			metadata: { projectId, name: recipe.name },
			ipAddress: requestIp(req),
		})
		res.status(201).json(recipe)
	} catch (error) {
		respondWithError(res, error, "save recipe")
	}
}

export const deleteRecipe = async (req: Request, res: Response): Promise<void> => {
	try {
		const { projectId, userId } = authorizedScope(res)
		await recipes.deleteRecipe(req.params.recipeId, projectId)
		await recordAudit({
			action: "recipe.deleted",
			targetType: "recipe",
			targetId: req.params.recipeId,
			actorId: userId,
			metadata: { projectId },
			ipAddress: requestIp(req),
		})
		res.status(204).end()
	} catch (error) {
		respondWithError(res, error, "delete recipe")
	}
}

export const applyRecipe = async (req: Request, res: Response): Promise<void> => {
	try {
		const { projectId, userId } = authorizedScope(res)
		const result = await recipes.applyRecipe(req.params.recipeId, projectId, req.body.assetIds, userId, attributionOf(req))
		await recordAudit({
			action: "recipe.applied",
			targetType: "recipe",
			targetId: req.params.recipeId,
			actorId: userId,
			metadata: { projectId, proposals: result.proposals.length, skipped: result.skipped.length },
			ipAddress: requestIp(req),
		})
		res.status(202).json(result)
	} catch (error) {
		respondWithError(res, error, "apply recipe")
	}
}
