export type WorkerMode = "inline" | "external"

export const workerMode = (): WorkerMode =>
	process.env.WORKER_MODE?.trim().toLowerCase() === "external" ? "external" : "inline"
