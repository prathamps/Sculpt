import dotenv from "dotenv"

dotenv.config()

import http from "http"
import { createApp } from "./app"
import { assertStartupConfiguration, startupWarnings } from "./lib/config"
import { logger } from "./lib/logger"
import { attachRealtime, io } from "./realtime/socket"
import { startRenditionMaintenance } from "./modules/media/rendition-recovery"
import { startSessionMaintenance } from "./modules/auth/session.maintenance"
import { startStagingReaper } from "./middleware/upload.middleware"
import { startResumableUploadReaper } from "./modules/media/resumable-upload.service"
import { notificationQueueDrained } from "./modules/notifications/notification.service"
import { startNotificationRetention } from "./modules/notifications/notification.maintenance"
import { startAuditRetention } from "./modules/audit/audit.maintenance"
import { startInvitationMaintenance } from "./modules/projects/invitation.maintenance"
import { startOAuthMaintenance } from "./modules/oauth/oauth.maintenance"
import { startAgentRunMaintenance } from "./modules/agents/agent-run.maintenance"
import { listenForAgentMentions } from "./modules/agents/agent-mentions"
import { mcpResource, mcpServiceSecretProblem } from "./modules/oauth/oauth.config"
import { createWorker, workerOptionsFromEnv } from "./jobs/worker"
import { jobHandlers } from "./jobs/registry"
import { workerMode } from "./jobs/worker-mode"
import "./lib/redis"

try {
	assertStartupConfiguration()
	const mcpSecretProblem = mcpServiceSecretProblem()
	if (mcpSecretProblem) throw new Error(mcpSecretProblem)
} catch (error) {
	logger.error("Refusing to start with an unsafe configuration", error)
	process.exit(1)
}

startupWarnings().forEach((warning) => logger.warn(warning))

if (!mcpResource()) {
	logger.info(
		"MCP_RESOURCE_URL is not set, so AI assistants cannot connect through the MCP service. Personal access tokens still work against the REST API."
	)
}

if (process.env.SCULPT_INSTANCE_ID?.trim()) {
	logger.info(
		"Running as one of several API replicas: resumable uploads are assembled on local disk, so share the uploads volume between replicas or route each person to one replica."
	)
}

const port = Number(process.env.PORT) || 3001

const DEFAULT_SHUTDOWN_GRACE_MS = 30000

const shutdownGraceMs = (): number => {
	const configured = Number(process.env.SHUTDOWN_GRACE_MS)
	return Number.isFinite(configured) && configured > 0
		? configured
		: DEFAULT_SHUTDOWN_GRACE_MS
}

const inlineWorker = workerMode() === "inline" ? createWorker(jobHandlers(), workerOptionsFromEnv()) : null

const shutdownGracefully = (server: http.Server, signal: string): void => {
	logger.info("Received shutdown signal, draining connections", { signal })
	setTimeout(() => {
		logger.warn("Shutdown grace period elapsed, exiting with work in flight")
		process.exit(1)
	}, shutdownGraceMs()).unref()
	const jobsFinished = inlineWorker?.stop()
	io.disconnectSockets(true)
	server.close(() => {
		void Promise.allSettled([notificationQueueDrained(), jobsFinished]).finally(() => {
			logger.info("Server drained, exiting")
			process.exit(0)
		})
	})
}

const start = async (): Promise<void> => {
	const server = http.createServer(createApp())

	const realtimeShared = await attachRealtime(server)
	if (!realtimeShared && workerMode() === "external") {
		logger.error("WORKER_MODE=external needs Redis: without it, updates from the worker never reach browsers")
	}

	await startRenditionMaintenance()
	startSessionMaintenance()
	startNotificationRetention()
	startAuditRetention()
	startInvitationMaintenance()
	startOAuthMaintenance()
	startAgentRunMaintenance()
	listenForAgentMentions()
	startStagingReaper()
	startResumableUploadReaper()
	inlineWorker?.start()

	process.on("SIGTERM", () => shutdownGracefully(server, "SIGTERM"))
	process.on("SIGINT", () => shutdownGracefully(server, "SIGINT"))

	server.listen(port, () => {
		logger.info("Server listening", { port })
	})
}

void start().catch((error) => {
	logger.error("Server failed to start", error)
	process.exit(1)
})
