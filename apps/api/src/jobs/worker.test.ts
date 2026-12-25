import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("./job-queue", () => ({
	claimNextJob: vi.fn(),
	completeJob: vi.fn(),
	extendLease: vi.fn(),
	failJob: vi.fn(),
	onJobEnqueued: vi.fn(() => () => undefined),
	pruneFinishedJobs: vi.fn(),
	takeAbandonedJobs: vi.fn().mockResolvedValue([]),
}))

import { claimNextJob, completeJob, extendLease, failJob } from "./job-queue"
import { JobHandler, PermanentJobError } from "./job-handler"
import { LEASE_LOST, createWorker, kindsWithRoom } from "./worker"

const job = (kind: string, id = "j1") => ({ id, kind, payload: {}, attempts: 1, maxAttempts: 3 })

const settle = () => new Promise((resolve) => setTimeout(resolve, 30))

beforeEach(() => {
	vi.clearAllMocks()
	vi.mocked(completeJob).mockResolvedValue(true)
	vi.mocked(extendLease).mockResolvedValue(true)
})

afterEach(() => {
	vi.useRealTimers()
})

describe("job kinds", () => {
	it("give each kind its own slots so long agent runs never starve renders", () => {
		const handlers = [
			{ kind: "edit.render", concurrency: 2 },
			{ kind: "agent.run", concurrency: 1 },
		] as JobHandler[]
		const running: Record<string, number> = { "edit.render": 1, "agent.run": 1 }
		expect(kindsWithRoom(handlers, (kind) => running[kind] ?? 0, 4)).toEqual(["edit.render"])
	})
})

describe("running jobs", () => {
	it("completes a job that ran to the end", async () => {
		vi.mocked(claimNextJob).mockResolvedValueOnce(job("a") as never).mockResolvedValue(null)
		const run = vi.fn().mockResolvedValue(undefined)
		const worker = createWorker([{ kind: "a", parse: (p) => p, run }], { pollIntervalMs: 10000 })
		worker.start()
		await settle()
		await worker.stop()
		expect(run).toHaveBeenCalled()
		expect(completeJob).toHaveBeenCalledWith("j1", expect.any(String))
	})

	it("calls the give-up handler only when this worker still owned the failed job", async () => {
		const onGiveUp = vi.fn()
		const handler: JobHandler = { kind: "a", parse: (p) => p, run: vi.fn().mockRejectedValue(new PermanentJobError("bad")), onGiveUp }

		vi.mocked(claimNextJob).mockResolvedValueOnce(job("a") as never).mockResolvedValue(null)
		vi.mocked(failJob).mockResolvedValueOnce({ outcome: "give_up", owned: false })
		let worker = createWorker([handler], { pollIntervalMs: 10000 })
		worker.start()
		await settle()
		await worker.stop()
		expect(onGiveUp).not.toHaveBeenCalled()

		vi.mocked(claimNextJob).mockResolvedValueOnce(job("a", "j2") as never).mockResolvedValue(null)
		vi.mocked(failJob).mockResolvedValueOnce({ outcome: "give_up", owned: true })
		worker = createWorker([handler], { pollIntervalMs: 10000 })
		worker.start()
		await settle()
		await worker.stop()
		expect(onGiveUp).toHaveBeenCalledWith({}, "bad")
	})

	it("tells a running job to stop when its lease was taken over", async () => {
		vi.mocked(claimNextJob).mockResolvedValueOnce(job("a") as never).mockResolvedValue(null)
		vi.mocked(extendLease).mockResolvedValue(false)
		vi.mocked(failJob).mockResolvedValue({ outcome: "retry", owned: false })
		let seenReason: unknown = null
		const handler: JobHandler = {
			kind: "a",
			parse: (p) => p,
			leaseMs: 3000,
			run: async (_payload, context) => {
				await context.heartbeat()
				seenReason = context.signal.reason
				throw new Error("stopped")
			},
		}
		const worker = createWorker([handler], { pollIntervalMs: 10000 })
		worker.start()
		await settle()
		await worker.stop()
		expect(seenReason).toBe(LEASE_LOST)
		expect(failJob).toHaveBeenCalledWith(expect.objectContaining({ id: "j1" }), expect.any(String), LEASE_LOST, true)
	})
})

describe("worker resilience", () => {
	it("keeps running when recording a job's failure itself fails", async () => {
		vi.mocked(claimNextJob).mockResolvedValueOnce(job("a") as never).mockResolvedValue(null)
		vi.mocked(failJob).mockRejectedValue(new Error("database went away"))
		const worker = createWorker([{ kind: "a", parse: (p) => p, run: vi.fn().mockRejectedValue(new Error("boom")) }], { pollIntervalMs: 10000 })
		worker.start()
		await settle()
		await expect(worker.stop()).resolves.toBeUndefined()
		expect(worker.activeJobs()).toBe(0)
	})
})
