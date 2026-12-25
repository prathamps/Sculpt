import { Router } from "express"
import * as agentsController from "./agents.controller"
import { authenticateJWT } from "../../middleware/auth.middleware"
import { requireScope } from "../../middleware/scope.middleware"
import {
	projectIdFromAgentRunParam,
	projectIdFromParam,
	requireProjectRole,
} from "../../middleware/authorize.middleware"
import { validateBody, validateQuery } from "../../middleware/validate.middleware"
import { writeRateLimit } from "../../middleware/rate-limit.middleware"
import {
	claimRunSchema,
	completeRunSchema,
	createAgentSchema,
	listRunsQuerySchema,
	requestRunSchema,
	updateAgentSchema,
} from "./agents.schema"

const projectAgentRouter = Router({ mergeParams: true })

const onProject = (minimum: "VIEWER" | "MEMBER" | "OWNER") => requireProjectRole(minimum, projectIdFromParam())

projectAgentRouter.get("/", onProject("VIEWER"), agentsController.listAgents)
projectAgentRouter.post("/", onProject("OWNER"), validateBody(createAgentSchema), agentsController.createAgent)
projectAgentRouter.get("/runs", onProject("VIEWER"), validateQuery(listRunsQuerySchema), agentsController.listRuns)
projectAgentRouter.patch("/:agentId", onProject("OWNER"), validateBody(updateAgentSchema), agentsController.updateAgent)
projectAgentRouter.post("/:agentId/runs", onProject("MEMBER"), validateBody(requestRunSchema), agentsController.requestRun)

const agentRunRouter = Router()

const onRun = (minimum: "VIEWER" | "MEMBER") => requireProjectRole(minimum, projectIdFromAgentRunParam())

agentRunRouter.use(authenticateJWT)
agentRunRouter.use(writeRateLimit())
agentRunRouter.post("/claim", requireScope("sculpt:read"), requireScope("sculpt:feedback"), validateBody(claimRunSchema), agentsController.claimLocalRun)
agentRunRouter.get("/:runId", onRun("VIEWER"), agentsController.getRun)
agentRunRouter.post("/:runId/cancel", onRun("MEMBER"), agentsController.cancelRun)
agentRunRouter.post("/:runId/heartbeat", requireScope("sculpt:feedback"), agentsController.heartbeat)
agentRunRouter.post("/:runId/complete", requireScope("sculpt:feedback"), validateBody(completeRunSchema), agentsController.completeRun)

export { projectAgentRouter, agentRunRouter }
