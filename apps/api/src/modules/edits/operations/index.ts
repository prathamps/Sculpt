import { z } from "zod"
import { EditOperation, EditableMediaType } from "./operation"
import { IMAGE_OPERATIONS } from "./image-operations"
import { VIDEO_OPERATIONS } from "./video-operations"
import { MODEL_OPERATIONS } from "./model-operations"
import { PROVIDER_OPERATIONS } from "./provider-operations"

export const EDIT_OPERATIONS: readonly EditOperation[] = [
	...IMAGE_OPERATIONS,
	...VIDEO_OPERATIONS,
	...MODEL_OPERATIONS,
	...PROVIDER_OPERATIONS,
]

const byId = new Map(EDIT_OPERATIONS.map((operation) => [operation.id, operation]))

export const operationById = (id: string): EditOperation | undefined => byId.get(id)

export interface OperationDescription {
	id: string
	mediaType: EditableMediaType
	title: string
	summary: string
	params: unknown
}

const describe = (operation: EditOperation): OperationDescription => ({
	id: operation.id,
	mediaType: operation.mediaType,
	title: operation.title,
	summary: operation.summary,
	params: z.toJSONSchema(operation.params, { io: "input", unrepresentable: "any" }),
})

const catalog = EDIT_OPERATIONS.map(describe)

export const operationCatalog = (mediaType?: EditableMediaType): OperationDescription[] =>
	mediaType ? catalog.filter((entry) => entry.mediaType === mediaType) : catalog
