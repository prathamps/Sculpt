export const LEASE_LOST = "Another worker took over this job after its lease expired"
export const RAN_TOO_LONG = "The job ran longer than its time limit"

export class PermanentJobError extends Error {}

export class JobInterruptedError extends Error {}

export interface JobContext {
	jobId: string
	attempt: number
	isFinalAttempt: boolean
	signal: AbortSignal
	heartbeat: () => Promise<void>
}

export interface JobHandler<TPayload = unknown> {
	kind: string
	parse: (payload: unknown) => TPayload
	run: (payload: TPayload, context: JobContext) => Promise<void>
	onGiveUp?: (payload: TPayload, reason: string) => Promise<void>
	leaseMs?: number
	concurrency?: number
	maxRuntimeMs?: number
}

export const throwIfInterrupted = (signal: AbortSignal): void => {
	if (signal.aborted) throw new JobInterruptedError(String(signal.reason ?? "The job was interrupted"))
}
