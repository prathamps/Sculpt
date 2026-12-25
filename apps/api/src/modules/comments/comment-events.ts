import { logger } from "../../lib/logger"

export interface CommentCreatedEvent {
	comment: { id: string; content: string; assetVersionId: string; internal: boolean }
	authorId: string
	mentionedAgentUserIds: string[]
	inInternalThread: boolean
}

type CommentCreatedListener = (event: CommentCreatedEvent) => Promise<void>

const listeners: CommentCreatedListener[] = []

export const onCommentCreated = (listener: CommentCreatedListener): (() => void) => {
	listeners.push(listener)
	return () => {
		const index = listeners.indexOf(listener)
		if (index >= 0) listeners.splice(index, 1)
	}
}

export const announceCommentCreated = async (event: CommentCreatedEvent): Promise<void> => {
	for (const listener of listeners) {
		try {
			await listener(event)
		} catch (error) {
			logger.error("A comment listener failed", error, { commentId: event.comment.id })
		}
	}
}
