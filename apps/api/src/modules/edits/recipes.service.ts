import { MediaType, Prisma, Recipe } from "@prisma/client"
import { prisma } from "../../lib/prisma"
import { ConflictError, NotFoundError, ValidationError } from "../../lib/errors"
import { RecipeStepInput, normalizeRecipe } from "./recipe"
import { ProposalAttribution, ProposalView, assertRenderCapacity, createProposal } from "./proposals.service"

export const MAX_ASSETS_PER_APPLY = 25

export interface RecipeInput {
	name: string
	mediaType: MediaType
	steps: RecipeStepInput[]
}

export interface ApplyResult {
	proposals: ProposalView[]
	skipped: { assetId: string; reason: string }[]
}

const isUniqueViolation = (error: unknown): boolean =>
	error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"

export const listRecipes = (projectId: string, mediaType?: MediaType): Promise<Recipe[]> =>
	prisma.recipe.findMany({
		where: { projectId, ...(mediaType ? { mediaType } : {}) },
		orderBy: { name: "asc" },
	})

export const recipeInProject = async (recipeId: string, projectId: string): Promise<Recipe> => {
	const recipe = await prisma.recipe.findFirst({ where: { id: recipeId, projectId } })
	if (!recipe) throw new NotFoundError("Recipe not found")
	return recipe
}

export const saveRecipe = async (projectId: string, input: RecipeInput, authorId: string): Promise<Recipe> => {
	const steps = normalizeRecipe(input.steps, input.mediaType)
	try {
		return await prisma.recipe.create({
			data: {
				projectId,
				name: input.name,
				mediaType: input.mediaType,
				steps: steps as unknown as Prisma.InputJsonValue,
				authorId,
			},
		})
	} catch (error) {
		if (isUniqueViolation(error)) throw new ConflictError(`A recipe called "${input.name}" already exists`)
		throw error
	}
}

export const deleteRecipe = async (recipeId: string, projectId: string): Promise<void> => {
	await recipeInProject(recipeId, projectId)
	await prisma.recipe.delete({ where: { id: recipeId } })
}

const latestVersions = async (projectId: string, assetIds: string[]) => {
	const assets = await prisma.asset.findMany({
		where: { id: { in: assetIds }, projectId },
		select: {
			id: true,
			versions: { orderBy: { versionNumber: "desc" }, take: 1, select: { id: true, mediaType: true } },
		},
	})
	return new Map(assets.map((asset) => [asset.id, asset.versions[0] ?? null]))
}

export const applyRecipe = async (
	recipeId: string,
	projectId: string,
	assetIds: string[],
	authorId: string,
	attribution: ProposalAttribution = {}
): Promise<ApplyResult> => {
	const unique = Array.from(new Set(assetIds))
	if (unique.length === 0) throw new ValidationError("Choose at least one asset")
	if (unique.length > MAX_ASSETS_PER_APPLY) {
		throw new ValidationError(`Apply a recipe to at most ${MAX_ASSETS_PER_APPLY} assets at a time`)
	}
	const recipe = await recipeInProject(recipeId, projectId)
	const versions = await latestVersions(projectId, unique)
	const skipped: ApplyResult["skipped"] = []
	const targets: string[] = []
	for (const assetId of unique) {
		const version = versions.get(assetId)
		if (!version) skipped.push({ assetId, reason: "not in this project" })
		else if (version.mediaType !== recipe.mediaType) skipped.push({ assetId, reason: `is not ${recipe.mediaType.toLowerCase()}` })
		else targets.push(version.id)
	}
	await assertRenderCapacity(projectId, targets.length)

	const proposals: ProposalView[] = []
	for (const baseVersionId of targets) {
		proposals.push(
			await createProposal({
				baseVersionId,
				title: recipe.name,
				steps: recipe.steps as unknown as RecipeStepInput[],
				authorId,
				origin: attribution.origin,
				agentRunId: attribution.agentRunId,
				capacityChecked: true,
			})
		)
	}
	return { proposals, skipped }
}
