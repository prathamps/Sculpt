import { beforeEach, describe, expect, it, vi } from "vitest"

const emit = vi.fn()

vi.mock("../../lib/prisma", () => ({
	prisma: {
		agentRun: { findMany: vi.fn(), findUniqueOrThrow: vi.fn(), updateMany: vi.fn() },
		agent: { findUnique: vi.fn() },
		comment: { findUnique: vi.fn() },
	},
}))
vi.mock("../../realtime/socket", () => ({ io: { to: vi.fn(() => ({ emit })) } }))
vi.mock("../../jobs/job-queue", () => ({ enqueueJob: vi.fn() }))
vi.mock("../comments/comments.service", () => ({ createComment: vi.fn() }))

import { prisma } from "../../lib/prisma"
import { createComment } from "../comments/comments.service"
import { cancelRunsOfAgent, failRunBeforeStart } from "./agent-runs.service"

const mocked = vi.mocked(prisma, true)

beforeEach(() => {
	vi.clearAllMocks()
	mocked.agentRun.updateMany.mockResolvedValue({ count: 1 })
})

describe("turning an agent off", () => {
	it("cancels its queued and running runs, revokes their tokens and tells the project", async () => {
		mocked.agentRun.findMany.mockResolvedValue([
			{ id: "r1", projectId: "proj", agentId: "a1" },
			{ id: "r2", projectId: "proj", agentId: "a1" },
		] as never)

		expect(await cancelRunsOfAgent("a1", "The agent was turned off")).toBe(2)

		expect(mocked.agentRun.findMany).toHaveBeenCalledWith(
			expect.objectContaining({ where: { agentId: "a1", status: { in: ["QUEUED", "RUNNING"] } } })
		)
		expect(mocked.agentRun.updateMany).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({ status: "CANCELLED", tokenHash: null, tokenExpiresAt: null }),
			})
		)
		expect(emit).toHaveBeenCalledTimes(2)
		expect(emit).toHaveBeenCalledWith("agent-run-updated", { runId: "r1", agentId: "a1", status: "CANCELLED" })
	})

	it("does nothing when no run is unfinished", async () => {
		mocked.agentRun.findMany.mockResolvedValue([])
		expect(await cancelRunsOfAgent("a1", "The agent was turned off")).toBe(0)
		expect(mocked.agentRun.updateMany).not.toHaveBeenCalled()
	})
})

describe("a run that fails before it starts", () => {
	it("is announced and answered in the thread", async () => {
		mocked.agentRun.findUniqueOrThrow.mockResolvedValue({
			id: "r1",
			projectId: "proj",
			agentId: "a1",
			status: "FAILED",
			triggerCommentId: "c1",
		} as never)
		mocked.comment.findUnique.mockResolvedValue({ id: "c1", parentId: null, assetVersionId: "v1" } as never)
		mocked.agent.findUnique.mockResolvedValue({ userId: "agent-user", enabled: true } as never)

		await failRunBeforeStart("r1", "something went wrong on the server")

		expect(mocked.agentRun.updateMany).toHaveBeenCalledWith(
			expect.objectContaining({ where: { id: "r1", status: "QUEUED" } })
		)
		expect(createComment).toHaveBeenCalledWith(
			expect.objectContaining({ parentId: "c1", content: expect.stringContaining("something went wrong on the server") })
		)
		expect(emit).toHaveBeenCalledWith("agent-run-updated", { runId: "r1", agentId: "a1", status: "FAILED" })
	})

	it("stays silent when the run had already started", async () => {
		mocked.agentRun.updateMany.mockResolvedValue({ count: 0 })
		expect(await failRunBeforeStart("r1", "lease lost")).toBeNull()
		expect(emit).not.toHaveBeenCalled()
	})
})
