import { randomUUID } from "crypto"
import os from "os"
import { Job } from "@prisma/client"
import { logger } from "../lib/logger"
import { runPeriodically } from "../lib/schedule"
import { runOutsideRequestContext } from "../lib/request-context"
import {
	claimNextJob,
	completeJob,
	extendLease,
	failJob,
	onJobEnqueued,
	pruneFinishedJobs,
	takeAbandonedJobs,
} from "./job-queue"
import { JobContext, JobHandler, LEASE_LOST, PermanentJobError, RAN_TOO_LONG } from "./job-handler"

export { LEASE_LOST, RAN_TOO_LONG } from "./job-handler"

export const DEFAULT_LEASE_MS = 120000
export const DEFAULT_MAX_RUNTIME_MS = 60 * 60000
const DEFAULT_POLL_INTERVAL_MS = 2000
const DEFAULT_CONCURRENCY = 2
const ABANDONED_SWEEP_INTERVAL_MS = 60000
const PRUNE_INTERVAL_MS = 6 * 3600000

export interface WorkerOptions {
	workerId?: string
	concurrency?: number
	pollIntervalMs?: number
}

export interface Worker {
	start: () => void
	stop: () => Promise<void>
	activeJobs: () => number
}

const numberFromEnv = (name: string, fallback: number): number => {
	const value = Number(process.env[name])
	return Number.isFinite(value) && value > 0 ? value : fallback
}

export const workerOptionsFromEnv = (): WorkerOptions => ({
	concurrency: numberFromEnv("WORKER_CONCURRENCY", DEFAULT_CONCURRENCY),
	pollIntervalMs: numberFromEnv("WORKER_POLL_INTERVAL_MS", DEFAULT_POLL_INTERVAL_MS),
})

const reasonOf = (error: unknown): string =>
	error instanceof Error ? error.message : String(error)

const giveUp = async (handler: JobHandler, job: Job, reason: string): Promise<void> => {
	if (!handler.onGiveUp) return
	try {
		await handler.onGiveUp(handler.parse(job.payload), reason)
	} catch (error) {
		logger.error("Job give-up handler failed", error, { jobId: job.id, kind: job.kind })
	}
}

export const kindsWithRoom = (
	handlers: JobHandler[],
	running: (kind: string) => number,
	defaultConcurrency: number
): string[] =>
	handlers
		.filter((handler) => running(handler.kind) < (handler.concurrency ?? defaultConcurrency))
		.map((handler) => handler.kind)

export const createWorker = (
	handlers: JobHandler[],
	options: WorkerOptions = {}
): Worker => {
	const workerId = options.workerId ?? `${os.hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`
	const concurrency = options.concurrency ?? DEFAULT_CONCURRENCY
	const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS
	const byKind = new Map(handlers.map((handler) => [handler.kind, handler]))
	const kinds = [...byKind.keys()]
	const inFlight = new Map<Promise<void>, string>()
	let running = false
	let pollTimer: NodeJS.Timeout | null = null
	let unsubscribe: (() => void) | null = null
	const timers: NodeJS.Timeout[] = []

	const leaseOf = (handler: JobHandler): number => handler.leaseMs ?? DEFAULT_LEASE_MS
	const runningOf = (kind: string): number => [...inFlight.values()].filter((value) => value === kind).length

	const execute = async (job: Job, handler: JobHandler): Promise<void> => {
		const leaseMs = leaseOf(handler)
		const controller = new AbortController()
		const context: JobContext = {
			jobId: job.id,
			attempt: job.attempts,
			isFinalAttempt: job.attempts >= job.maxAttempts,
			signal: controller.signal,
			heartbeat: async () => {
				if (controller.signal.aborted) return
				if (!(await extendLease(job.id, workerId, leaseMs))) controller.abort(LEASE_LOST)
			},
		}
		const keepAlive = setInterval(() => {
			void context.heartbeat().catch((error) =>
				logger.warn("Could not extend a job lease", { jobId: job.id, detail: reasonOf(error) })
			)
		}, Math.max(1000, Math.floor(leaseMs / 3)))
		keepAlive.unref()
		const deadline = setTimeout(() => controller.abort(RAN_TOO_LONG), handler.maxRuntimeMs ?? DEFAULT_MAX_RUNTIME_MS)
		deadline.unref()
		try {
			await handler.run(handler.parse(job.payload), context)
			if (!(await completeJob(job.id, workerId))) {
				logger.warn("Finished a job this worker no longer owned", { jobId: job.id, kind: job.kind })
			}
		} catch (error) {
			const reason = controller.signal.aborted ? String(controller.signal.reason) : reasonOf(error)
			const retryable = !(error instanceof PermanentJobError) && controller.signal.reason !== RAN_TOO_LONG
			const result = await failJob(job, workerId, reason, retryable)
			logger.error("Job failed", error, { jobId: job.id, kind: job.kind, attempt: job.attempts, outcome: result.outcome, owned: result.owned })
			if (result.owned && result.outcome === "give_up") await giveUp(handler, job, reason)
		} finally {
			clearInterval(keepAlive)
			clearTimeout(deadline)
		}
	}

	let filling = false
	const longestLease = Math.max(DEFAULT_LEASE_MS, ...handlers.map(leaseOf))

	const fill = async (): Promise<void> => {
		if (filling) return
		filling = true
		try {
			while (running) {
				const available = kindsWithRoom(handlers, runningOf, concurrency)
				if (available.length === 0) return
				const job = await claimNextJob(workerId, available, longestLease)
				if (!job) return
				const handler = byKind.get(job.kind)
				if (!handler) {
					await failJob(job, workerId, `No handler for ${job.kind}`, false)
					continue
				}
				const task: Promise<void> = execute(job, handler)
					.catch((error) => logger.error("Could not record the outcome of a job", error, { jobId: job.id, kind: job.kind }))
					.finally(() => {
						inFlight.delete(task)
						schedule(0)
					})
				inFlight.set(task, job.kind)
			}
		} finally {
			filling = false
		}
	}

	const schedule = (delayMs: number): void => {
		if (!running) return
		if (pollTimer) clearTimeout(pollTimer)
		pollTimer = runOutsideRequestContext(() => setTimeout(() => {
			pollTimer = null
			void fill()
				.catch((error) => logger.error("Job polling failed", error))
				.finally(() => schedule(pollIntervalMs))
		}, delayMs))
		pollTimer.unref()
	}

	const sweepAbandoned = async (): Promise<void> => {
		for (const job of await takeAbandonedJobs(kinds)) {
			const handler = byKind.get(job.kind)
			if (handler) await giveUp(handler, job, job.lastError ?? "The job was abandoned.")
		}
	}

	return {
		start: () => {
			if (running || kinds.length === 0) return
			running = true
			unsubscribe = onJobEnqueued(() => schedule(0))
			timers.push(runPeriodically("Abandoned job sweep", ABANDONED_SWEEP_INTERVAL_MS, sweepAbandoned))
			timers.push(runPeriodically("Finished job pruning", PRUNE_INTERVAL_MS, pruneFinishedJobs))
			logger.info("Job worker started", { workerId, concurrency, kinds })
			schedule(0)
		},
		stop: async () => {
			running = false
			if (pollTimer) clearTimeout(pollTimer)
			unsubscribe?.()
			timers.forEach(clearInterval)
			await Promise.allSettled([...inFlight.keys()])
		},
		activeJobs: () => inFlight.size,
	}
}
