"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { api } from "@/lib/api"
import { Agent, AgentRun } from "@/types"
import { isActiveRun } from "./agent-labels"

const ACTIVE_POLL_MS = 4000

export function useProjectAgents(projectId: string | null, enabled: boolean) {
	const [agents, setAgents] = useState<Agent[]>([])
	const [runs, setRuns] = useState<AgentRun[]>([])
	const [loading, setLoading] = useState(false)
	const latestRequest = useRef(0)

	const refresh = useCallback(async () => {
		if (!projectId) return
		const request = ++latestRequest.current
		const [agentList, runList] = await Promise.all([
			api.get<{ agents: Agent[] }>(`/api/projects/${projectId}/agents`),
			api.get<{ runs: AgentRun[] }>(`/api/projects/${projectId}/agents/runs`),
		])
		if (request !== latestRequest.current) return
		setAgents(agentList.agents)
		setRuns(runList.runs)
	}, [projectId])

	useEffect(() => {
		setAgents([])
		setRuns([])
		if (!enabled || !projectId) return
		setLoading(true)
		void refresh()
			.catch(() => undefined)
			.finally(() => setLoading(false))
	}, [enabled, projectId, refresh])

	const hasActiveRuns = runs.some((run) => isActiveRun(run.status))

	useEffect(() => {
		if (!enabled || !hasActiveRuns) return
		const timer = setInterval(() => void refresh().catch(() => undefined), ACTIVE_POLL_MS)
		return () => clearInterval(timer)
	}, [enabled, hasActiveRuns, refresh])

	return { agents, runs, loading, refresh }
}
