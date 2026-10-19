import { prisma } from "../../lib/prisma"
import { logger } from "../../lib/logger"
import { AppError } from "../../lib/errors"
import { agentsForUsers } from "./agents.service"
import { replyAsAgent, requestRun } from "./agent-runs.service"
import { onCommentCreated } from "../comments/comment-events"

export interface MentioningComment {
	id: string
	content: string
	assetVersionId: string
	internal: boolean
}

export const dispatchAgentMentions = async (
	comment: MentioningComment,
	authorId: string,
	agentUserIds: string[]
): Promise<void> => {
	if (comment.internal || agentUserIds.length === 0) return
	const author = await prisma.user.findUnique({ where: { id: authorId }, select: { kind: true } })
	if (author?.kind !== "HUMAN") return
	for (const agent of await agentsForUsers(agentUserIds)) {
		try {
			await requestRun({
				agentId: agent.id,
				requestedById: authorId,
				instruction: comment.content,
				triggerCommentId: comment.id,
				assetVersionId: comment.assetVersionId,
			})
		} catch (error) {
			logger.warn("Could not start an agent run from a mention", {
				agentId: agent.id,
				detail: error instanceof Error ? error.message : undefined,
			})
			await replyAsAgent(
				{ agentId: agent.id, triggerCommentId: comment.id },
				`I can't start right now: ${error instanceof AppError ? error.message : "something went wrong on the server"}.`
			)
		}
	}
}

export const listenForAgentMentions = (): (() => void) =>
	onCommentCreated((event) =>
		event.inInternalThread
			? Promise.resolve()
			: dispatchAgentMentions(event.comment, event.authorId, event.mentionedAgentUserIds)
	)
