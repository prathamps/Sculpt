import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("../../lib/prisma", () => ({
	prisma: { agentRun: { findMany: vi.fn(), updateMany: vi.fn() } },
}))
vi.mock("./agent-runs.service", () => ({ finishRun: vi.fn(), replyAsAgent: vi.fn() }))

import { prisma } from "../../lib/prisma"
import { finishRun, replyAsAgent } from "./agent-runs.service"
import { UNCLAIMED_LOCAL_RUN_MS, expireUnclaimedLocalRuns, failSilentLocalRuns } from "./agent-run.maintenance"

const mocked = vi.mocked(prisma, true)
const NOW = Date.parse("2026-10-18T12:00:00Z")

beforeEach(() => vi.clearAllMocks())

describe("stale agent runs", () => {
	it("fail local runs nobody claimed within a day and say so in the thread", async () => {
		mocked.agentRun.findMany.mockResolvedValue([{ id: "r1", agentId: "a1", triggerCommentId: "c1" }] as never)
		mocked.agentRun.updateMany.mockResolvedValue({ count: 1 })

		expect(await expireUnclaimedLocalRuns(NOW)).toBe(1)

		expect(mocked.agentRun.findMany).toHaveBeenCalledWith(expect.objectContaining({
			where: { status: "QUEUED", runtime: "LOCAL", createdAt: { lt: new Date(NOW - UNCLAIMED_LOCAL_RUN_MS) } },
		}))
		expect(replyAsAgent).toHaveBeenCalledWith(expect.objectContaining({ id: "r1" }), expect.stringContaining("no local bridge"))
	})

	it("leave a run alone when a bridge claims it during the sweep", async () => {
		mocked.agentRun.findMany.mockResolvedValue([{ id: "r1", agentId: "a1", triggerCommentId: "c1" }] as never)
		mocked.agentRun.updateMany.mockResolvedValue({ count: 0 })

		expect(await expireUnclaimedLocalRuns(NOW)).toBe(0)
		expect(replyAsAgent).not.toHaveBeenCalled()
	})

	it("fail local runs whose bridge stopped extending its token", async () => {
		mocked.agentRun.findMany.mockResolvedValue([{ id: "r2" }] as never)
		vi.mocked(finishRun).mockResolvedValue({ id: "r2" } as never)

		expect(await failSilentLocalRuns(NOW)).toBe(1)
		expect(finishRun).toHaveBeenCalledWith("r2", { status: "FAILED", failureReason: "the local bridge stopped responding" })
	})
})
