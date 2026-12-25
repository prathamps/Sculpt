import { z } from "zod"
import { defineTool } from "../tool-kit.js"
import { idOf, pathSegment } from "../inputs.js"

export const agentTools = [
	defineTool({
		name: "list_agents",
		title: "List a project's agents",
		description:
			"Lists the AI agents in a project (mentionable as @handle in comments) and their recent runs. Agents comment and propose edits; editors accept them.",
		scope: "sculpt:read",
		effect: "read",
		input: { projectId: idOf("project") },
		run: async ({ projectId }, { api }) => {
			const [{ agents }, { runs }] = await Promise.all([
				api.get<{ agents: unknown[] }>(`/api/projects/${pathSegment(projectId)}/agents`),
				api.get<{ runs: unknown[] }>(`/api/projects/${pathSegment(projectId)}/agents/runs`),
			])
			return { data: { agents, runs } }
		},
	}),
	defineTool({
		name: "ask_agent",
		title: "Hand a task to a project agent",
		description:
			"Asks one of the project's agents to do something, optionally about a specific version. The agent works in the background, replies with what it did and may propose edits. Prefer mentioning it in a comment when the request belongs in a thread.",
		scope: "sculpt:feedback",
		effect: "write",
		input: {
			projectId: idOf("project"),
			agentId: idOf("agent"),
			instruction: z.string().trim().min(1).max(4000),
			versionId: z.string().trim().max(64).optional().describe("The version the task is about."),
		},
		run: async ({ projectId, agentId, instruction, versionId }, { api }) => ({
			summary: "The agent has the task. Use get_agent_run to follow it.",
			data: await api.post(`/api/projects/${pathSegment(projectId)}/agents/${pathSegment(agentId)}/runs`, {
				instruction,
				assetVersionId: versionId,
			}),
		}),
	}),
	defineTool({
		name: "get_agent_run",
		title: "Check on an agent run",
		description: "Returns an agent run's status, summary, failure reason and the proposals it made.",
		scope: "sculpt:read",
		effect: "read",
		input: { runId: idOf("agent run") },
		run: async ({ runId }, { api }) => ({ data: await api.get(`/api/agent-runs/${pathSegment(runId)}`) }),
	}),
]
