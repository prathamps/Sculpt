import dotenv from "dotenv"

dotenv.config()

import { assertStartupConfiguration } from "./lib/config"
import { logger } from "./lib/logger"
import { prisma } from "./lib/prisma"
import { attachRealtimeBroadcaster } from "./realtime/socket"
import { createWorker, workerOptionsFromEnv } from "./jobs/worker"
import { jobHandlers } from "./jobs/registry"
import "./lib/redis"

try {
	assertStartupConfiguration()
} catch (error) {
	logger.error("Refusing to start the worker with an unsafe configuration", error)
	process.exit(1)
}

const SHUTDOWN_GRACE_MS = 60000

const start = async (): Promise<void> => {
	if (!(await attachRealtimeBroadcaster())) {
		throw new Error("The worker needs Redis (REDIS_URL) to send realtime updates to the API; refusing to start without it")
	}
	if (!process.env.INTERNAL_API_URL?.trim()) {
		logger.warn("INTERNAL_API_URL is not set, so hosted agents will call the API at http://127.0.0.1. Set it to the API address this worker can reach.")
	}
	const worker = createWorker(jobHandlers(), workerOptionsFromEnv())
	worker.start()

	const shutdown = (signal: string): void => {
		logger.info("Worker received shutdown signal, finishing running jobs", { signal })
		setTimeout(() => process.exit(1), SHUTDOWN_GRACE_MS).unref()
		void worker
			.stop()
			.then(() => prisma.$disconnect())
			.finally(() => process.exit(0))
	}
	process.on("SIGTERM", () => shutdown("SIGTERM"))
	process.on("SIGINT", () => shutdown("SIGINT"))
}

void start().catch((error) => {
	logger.error("Worker failed to start", error)
	process.exit(1)
})
