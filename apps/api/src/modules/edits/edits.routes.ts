import { Router } from "express"
import * as editsController from "./edits.controller"
import { authenticateJWT } from "../../middleware/auth.middleware"
import { requireScope } from "../../middleware/scope.middleware"
import {
	humansOnly,
	projectIdFromParam,
	projectIdFromProposalParam,
	projectIdFromVersionParam,
	requireProjectRole,
} from "../../middleware/authorize.middleware"
import { validateBody, validateQuery } from "../../middleware/validate.middleware"
import { writeRateLimit } from "../../middleware/rate-limit.middleware"
import {
	createProposalSchema,
	operationCatalogQuerySchema,
	projectProposalsQuerySchema,
	saveRecipeSchema,
	applyRecipeSchema,
	listRecipesQuerySchema,
} from "./edits.schema"

const operationsRouter = Router()

operationsRouter.use(authenticateJWT)
operationsRouter.get(
	"/",
	requireScope("sculpt:read"),
	validateQuery(operationCatalogQuerySchema),
	editsController.listOperations
)

const versionProposalRouter = Router()

const onVersion = (minimum: "VIEWER" | "MEMBER") =>
	requireProjectRole(minimum, projectIdFromVersionParam("versionId"))

versionProposalRouter.get(
	"/versions/:versionId/proposals",
	onVersion("VIEWER"),
	editsController.listVersionProposals
)
versionProposalRouter.post(
	"/versions/:versionId/proposals",
	onVersion("MEMBER"),
	validateBody(createProposalSchema),
	editsController.createProposal
)

const proposalRouter = Router()

const onProposal = (minimum: "VIEWER" | "MEMBER" | "EDITOR") =>
	requireProjectRole(minimum, projectIdFromProposalParam())

proposalRouter.use(authenticateJWT)
proposalRouter.use(writeRateLimit())
proposalRouter.get("/:proposalId", onProposal("VIEWER"), editsController.getProposal)
proposalRouter.post("/:proposalId/accept", onProposal("EDITOR"), editsController.acceptProposal)
proposalRouter.post("/:proposalId/decline", onProposal("MEMBER"), editsController.declineProposal)

const projectProposalRouter = Router({ mergeParams: true })

projectProposalRouter.get(
	"/",
	requireProjectRole("VIEWER", projectIdFromParam()),
	validateQuery(projectProposalsQuerySchema),
	editsController.listProjectProposals
)

const projectRecipeRouter = Router({ mergeParams: true })

const onProject = (minimum: "VIEWER" | "MEMBER" | "EDITOR") => requireProjectRole(minimum, projectIdFromParam())

projectRecipeRouter.get("/", onProject("VIEWER"), validateQuery(listRecipesQuerySchema), editsController.listRecipes)
projectRecipeRouter.post("/", onProject("MEMBER"), humansOnly, validateBody(saveRecipeSchema), editsController.saveRecipe)
projectRecipeRouter.delete("/:recipeId", onProject("EDITOR"), editsController.deleteRecipe)
projectRecipeRouter.post("/:recipeId/apply", onProject("MEMBER"), validateBody(applyRecipeSchema), editsController.applyRecipe)

export { operationsRouter, versionProposalRouter, proposalRouter, projectProposalRouter, projectRecipeRouter }
