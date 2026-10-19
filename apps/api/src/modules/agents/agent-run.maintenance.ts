import { prisma } from "../../lib/prisma"
import { logger } from "../../lib/logger"
import { runPeriodically } from "../../lib/schedule"
import { finishRun, replyAsAgent } from "./agent-runs.service"

export const UNCLAIMED_LOCAL_RUN_MS = 24 * 3600000
const SWEEP_INTERVAL_MS = 5 * 60000
const UNCLAIMED_REASON = "no local bridge picked this up within a day"
const SILENT_BRIDGE_REASON = "the local bridge stopped responding"

export const expireUnclaimedLocalRuns = async (now = Date.now()): Promise<number> => {
	const stale = await prisma.agentRun.findMany({
		where: { status: "QUEUED", runtime: "LOCAL", createdAt: { lt: new Date(now - UNCLAIMED_LOCAL_RUN_MS) } },
		select: { id: true, agentId: true, triggerCommentId: true },
		take: 100,
	})
	let expired = 0
	for (const run of stale) {
		const { count } = await prisma.agentRun.updateMany({
			where: { id: run.id, status: "QUEUED" },
			data: { status: "FAILED", failureReason: UNCLAIMED_REASON, finishedAt: new Date(now) },
		})
		if (count === 0) continue
		expired += 1
		await replyAsAgent(run, `I couldn't start this: ${UNCLAIMED_REASON}.`)
	}
	return expired
}

export const failSilentLocalRuns = async (now = Date.now()): Promise<number> => {
	const silent = await prisma.agentRun.findMany({
		where: { status: "RUNNING", runtime: "LOCAL", tokenExpiresAt: { lt: new Date(now) } },
		select: { id: true },
		take: 100,
	})
	let failed = 0
	for (const run of silent) {
		if (await finishRun(run.id, { status: "FAILED", failureReason: SILENT_BRIDGE_REASON })) failed += 1
	}
	return failed
}

export const startAgentRunMaintenance = (): NodeJS.Timeout =>
	runPeriodically("Agent run maintenance", SWEEP_INTERVAL_MS, async () => {
		const expired = await expireUnclaimedLocalRuns()
		const failed = await failSilentLocalRuns()
		if (expired + failed > 0) logger.info("Closed stale agent runs", { expired, failed })
	})
