import { EventEmitter } from "events"
import { Job, Prisma } from "@prisma/client"
import { prisma } from "../lib/prisma"

export const DEFAULT_MAX_ATTEMPTS = 3
const FAIRNESS_WINDOW = 100
const MAX_ERROR_LENGTH = 2000
const BASE_RETRY_DELAY_MS = 5000
const MAX_RETRY_DELAY_MS = 10 * 60000
const SUCCEEDED_RETENTION_MS = 7 * 24 * 3600000
const FAILED_RETENTION_MS = 30 * 24 * 3600000

type JobClient = Pick<Prisma.TransactionClient, "job">

export interface EnqueueOptions {
	maxAttempts?: number
	runAfter?: Date
}

const enqueued = new EventEmitter()

export const onJobEnqueued = (listener: () => void): (() => void) => {
	enqueued.on("job", listener)
	return () => enqueued.off("job", listener)
}

export const announceEnqueuedJob = (): void => {
	enqueued.emit("job")
}

export const enqueueJob = async (
	kind: string,
	payload: Prisma.InputJsonValue,
	options: EnqueueOptions = {},
	client: JobClient = prisma
): Promise<Job> => {
	const job = await client.job.create({
		data: {
			kind,
			payload,
			maxAttempts: options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
			runAfter: options.runAfter ?? new Date(),
		},
	})
	announceEnqueuedJob()
	return job
}

export const retryDelayMs = (attempt: number): number =>
	Math.min(BASE_RETRY_DELAY_MS * 2 ** Math.max(0, attempt - 1), MAX_RETRY_DELAY_MS)

export const truncatedError = (error: unknown): string => {
	const message = error instanceof Error ? error.message : String(error)
	return message.slice(0, MAX_ERROR_LENGTH)
}

export const claimNextJob = async (
	workerId: string,
	kinds: string[],
	leaseMs: number
): Promise<Job | null> => {
	if (kinds.length === 0) return null
	const rows = await prisma.$queryRaw<Job[]>`
		UPDATE "Job"
		SET status = 'RUNNING',
			"lockedBy" = ${workerId},
			"lockedUntil" = NOW() + make_interval(secs => ${leaseMs / 1000}),
			attempts = attempts + 1,
			"updatedAt" = NOW()
		WHERE id = (
			SELECT candidate.id FROM "Job" candidate
			WHERE candidate.id IN (
				SELECT oldest.id FROM "Job" oldest
				WHERE oldest.kind IN (${Prisma.join(kinds)})
					AND oldest.attempts < oldest."maxAttempts"
					AND (
						(oldest.status = 'QUEUED' AND oldest."runAfter" <= NOW())
						OR (oldest.status = 'RUNNING' AND oldest."lockedUntil" < NOW())
					)
				ORDER BY oldest."runAfter" ASC
				LIMIT ${FAIRNESS_WINDOW}
			)
				AND candidate.kind IN (${Prisma.join(kinds)})
				AND candidate.attempts < candidate."maxAttempts"
				AND (
					(candidate.status = 'QUEUED' AND candidate."runAfter" <= NOW())
					OR (candidate.status = 'RUNNING' AND candidate."lockedUntil" < NOW())
				)
			ORDER BY (
				SELECT COUNT(*) FROM "Job" busy
				WHERE busy.status = 'RUNNING'
					AND busy."lockedUntil" >= NOW()
					AND busy.payload->>'projectId' = candidate.payload->>'projectId'
			) ASC, candidate."runAfter" ASC
			LIMIT 1
			FOR UPDATE SKIP LOCKED
		)
		RETURNING *`
	return rows[0] ?? null
}

export const extendLease = async (
	jobId: string,
	workerId: string,
	leaseMs: number
): Promise<boolean> => {
	const { count } = await prisma.job.updateMany({
		where: { id: jobId, lockedBy: workerId, status: "RUNNING" },
		data: { lockedUntil: new Date(Date.now() + leaseMs) },
	})
	return count === 1
}

export const completeJob = async (jobId: string, workerId: string): Promise<boolean> => {
	const { count } = await prisma.job.updateMany({
		where: { id: jobId, lockedBy: workerId, status: "RUNNING" },
		data: { status: "SUCCEEDED", lockedBy: null, lockedUntil: null, lastError: null },
	})
	return count === 1
}

export type FailureOutcome = "retry" | "give_up"

export const failureOutcome = (
	job: Pick<Job, "attempts" | "maxAttempts">,
	retryable: boolean
): FailureOutcome => (retryable && job.attempts < job.maxAttempts ? "retry" : "give_up")

export const failJob = async (
	job: Job,
	workerId: string,
	error: unknown,
	retryable: boolean
): Promise<{ outcome: FailureOutcome; owned: boolean }> => {
	const outcome = failureOutcome(job, retryable)
	const { count } = await prisma.job.updateMany({
		where: { id: job.id, lockedBy: workerId, status: "RUNNING" },
		data:
			outcome === "retry"
				? {
						status: "QUEUED",
						lockedBy: null,
						lockedUntil: null,
						lastError: truncatedError(error),
						runAfter: new Date(Date.now() + retryDelayMs(job.attempts)),
					}
				: {
						status: "FAILED",
						lockedBy: null,
						lockedUntil: null,
						lastError: truncatedError(error),
					},
	})
	return { outcome, owned: count === 1 }
}

export const takeAbandonedJobs = async (kinds: string[]): Promise<Job[]> => {
	if (kinds.length === 0) return []
	return prisma.$queryRaw<Job[]>`
		UPDATE "Job"
		SET status = 'FAILED',
			"lockedBy" = NULL,
			"lockedUntil" = NULL,
			"lastError" = COALESCE("lastError", 'The worker running this job stopped before it finished.'),
			"updatedAt" = NOW()
		WHERE kind IN (${Prisma.join(kinds)})
			AND attempts >= "maxAttempts"
			AND status = 'RUNNING'
			AND "lockedUntil" < NOW()
		RETURNING *`
}

export const pruneFinishedJobs = async (now = Date.now()): Promise<number> => {
	const { count } = await prisma.job.deleteMany({
		where: {
			OR: [
				{ status: "SUCCEEDED", updatedAt: { lt: new Date(now - SUCCEEDED_RETENTION_MS) } },
				{ status: "FAILED", updatedAt: { lt: new Date(now - FAILED_RETENTION_MS) } },
			],
		},
	})
	return count
}

export const queuedJobCount = (): Promise<number> =>
	prisma.job.count({ where: { status: { in: ["QUEUED", "RUNNING"] } } })
