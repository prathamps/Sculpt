import { JobHandler } from "./job-handler"
import { editRenderJob } from "../modules/edits/edit-render.job"
import { agentRunJob } from "../modules/agents/agent-run.job"

export const jobHandlers = (): JobHandler[] => [editRenderJob as JobHandler, agentRunJob as JobHandler]
