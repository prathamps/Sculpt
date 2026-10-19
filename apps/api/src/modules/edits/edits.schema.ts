import { z } from "zod"
import { recipeStepsSchema } from "./recipe"
import { EDITABLE_MEDIA_TYPES } from "./operations/operation"

export const createProposalSchema = z.object({
	title: z.string().trim().min(1).max(120),
	steps: recipeStepsSchema,
	commentId: z.string().min(1).optional(),
})

export const operationCatalogQuerySchema = z.object({
	mediaType: z.enum(EDITABLE_MEDIA_TYPES as [string, ...string[]]).optional(),
})

export const projectProposalsQuerySchema = z.object({
	status: z.enum(["RENDERING", "READY", "FAILED", "ACCEPTED", "DECLINED"]).optional(),
})

export type CreateProposalBody = z.infer<typeof createProposalSchema>

export const saveRecipeSchema = z.object({
	name: z.string().trim().min(1).max(80),
	mediaType: z.enum(EDITABLE_MEDIA_TYPES as [string, ...string[]]),
	steps: recipeStepsSchema,
})

export const applyRecipeSchema = z.object({
	assetIds: z.array(z.string().min(1).max(64)).min(1).max(25),
})

export const listRecipesQuerySchema = z.object({
	mediaType: z.enum(EDITABLE_MEDIA_TYPES as [string, ...string[]]).optional(),
})
