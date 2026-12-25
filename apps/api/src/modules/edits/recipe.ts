import { z } from "zod"
import { ValidationError } from "../../lib/errors"
import { operationById } from "./operations"
import { EditableMediaType, isEditableMediaType, isRemoteOperation } from "./operations/operation"
import { MAX_COMBINED_SLOWDOWN, slowsDownTooMuch } from "./operations/video-operations"

export const MAX_RECIPE_STEPS = 12

export const recipeStepSchema = z.object({
	op: z.string().trim().min(1).max(64),
	params: z.record(z.string(), z.unknown()).default({}),
})

export const recipeStepsSchema = z.array(recipeStepSchema).min(1).max(MAX_RECIPE_STEPS)

export type RecipeStepInput = z.input<typeof recipeStepSchema>

export interface RecipeStep {
	op: string
	params: Record<string, unknown>
}

const issuesOf = (error: z.ZodError): string =>
	error.issues.map((issue) => `${issue.path.join(".") || "params"}: ${issue.message}`).join("; ")

export const editableMediaTypeOf = (mediaType: string): EditableMediaType => {
	if (!isEditableMediaType(mediaType)) {
		throw new ValidationError(`${mediaType.toLowerCase()} files cannot be edited in Sculpt yet`)
	}
	return mediaType
}

export const normalizeRecipe = (steps: RecipeStepInput[], mediaType: string): RecipeStep[] => {
	const editable = editableMediaTypeOf(mediaType)
	if (steps.length === 0) throw new ValidationError("A recipe needs at least one step")
	if (steps.length > MAX_RECIPE_STEPS) {
		throw new ValidationError(`A recipe can have at most ${MAX_RECIPE_STEPS} steps`)
	}
	const normalized = steps.map((step, index) => {
		const operation = operationById(step.op)
		if (!operation) throw new ValidationError(`Step ${index + 1}: there is no operation called ${step.op}`)
		if (isRemoteOperation(operation) && steps.length > 1) {
			throw new ValidationError(`${operation.title} runs on an external service and must be the only step`)
		}
		if (operation.mediaType !== editable) {
			throw new ValidationError(
				`Step ${index + 1}: ${step.op} works on ${operation.mediaType.toLowerCase()} files, not ${editable.toLowerCase()} files`
			)
		}
		const parsed = operation.params.safeParse(step.params ?? {})
		if (!parsed.success) throw new ValidationError(`Step ${index + 1} (${step.op}): ${issuesOf(parsed.error)}`)
		return { op: operation.id, params: parsed.data as Record<string, unknown> }
	})
	if (slowsDownTooMuch(normalized)) {
		throw new ValidationError(
			`The speed steps together may slow a video down at most ${MAX_COMBINED_SLOWDOWN} times`
		)
	}
	return normalized
}

export const describeRecipe = (steps: RecipeStep[]): string =>
	steps.map((step) => operationById(step.op)?.title ?? step.op).join(", ")
