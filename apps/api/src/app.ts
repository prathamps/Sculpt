import express from "express"
import cors from "cors"
import cookieParser from "cookie-parser"
import passport from "./modules/auth/passport"
import authRoutes from "./modules/auth/auth.routes"
import userRoutes from "./modules/auth/users.routes"
import projectRoutes from "./modules/projects/projects.routes"
import shareRoutes from "./modules/projects/share.routes"
import invitationRoutes from "./modules/projects/invitations.routes"
import { assetRouter } from "./modules/media/assets.routes"
import notificationRoutes from "./modules/notifications/notifications.routes"
import exportRoutes from "./modules/export/export.routes"
import resumableUploadRoutes from "./modules/media/resumable-upload.routes"
import adminRoutes from "./modules/admin/admin.routes"
import searchRoutes from "./modules/search/search.routes"
import { consentRouter, oauthPublicRouter } from "./modules/oauth/oauth.routes"
import { requireScope } from "./middleware/scope.middleware"
import { serveMediaFile } from "./modules/media/media-files.controller"
import { healthCheck } from "./modules/health/health.controller"
import { serveMetrics } from "./modules/health/metrics.controller"
import { recordRequestMetrics } from "./lib/metrics"
import { isAllowedOrigin, seeksBearerAccess } from "./lib/cors"
import { isProduction } from "./lib/config"
import { logger } from "./lib/logger"
import { authenticateJWT } from "./middleware/auth.middleware"
import { rejectCrossSiteMutations } from "./middleware/csrf.middleware"
import { warnWhenForwardedHeadersAreIgnored } from "./middleware/proxy-trust.middleware"
import { rewriteLegacyPaths } from "./middleware/legacy-paths.middleware"
import { operationsRouter, proposalRouter } from "./modules/edits/edits.routes"
import { agentRunRouter } from "./modules/agents/agents.routes"
import { bindRequestContext } from "./lib/request-context"
import { oversizedUploadMessage } from "./middleware/upload.middleware"

const pdfJsRangedFetchHeader = "Range"

const JSON_BODY_LIMIT = "1mb"

const corsOptions: cors.CorsOptions = {
	origin: (origin, callback) => {
		if (isAllowedOrigin(origin)) return callback(null, true)
		callback(new Error("Not allowed by CORS"))
	},
	credentials: true,
	methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
	allowedHeaders: [
		"Content-Type",
		"Authorization",
		"Cookie",
		"X-Request-Id",
		pdfJsRangedFetchHeader,
	],
	exposedHeaders: ["X-Request-Id", "WWW-Authenticate", "X-Sculpt-Scopes"],
}

const bearerCorsOptions: cors.CorsOptions = {
	...corsOptions,
	origin: true,
	credentials: false,
}

const corsOptionsFor = (req: express.Request): cors.CorsOptions => {
	const origin = typeof req.headers.origin === "string" ? req.headers.origin : undefined
	if (!isAllowedOrigin(origin) && seeksBearerAccess(req)) return bearerCorsOptions
	return corsOptions
}

const trustProxyOnlyWithKnownHopCount = (app: express.Express): void => {
	if (!process.env.TRUST_PROXY) return
	const hops = Number(process.env.TRUST_PROXY)
	app.set("trust proxy", Number.isNaN(hops) ? process.env.TRUST_PROXY : hops)
}

const API_CONTENT_SECURITY_POLICY = [
	"default-src 'none'",
	"frame-ancestors 'none'",
	"base-uri 'none'",
	"form-action 'none'",
].join("; ")

const HSTS_MAX_AGE_SECONDS = 31536000

const applySecurityHeaders: express.RequestHandler = (_req, res, next) => {
	res.setHeader("X-Content-Type-Options", "nosniff")
	res.setHeader("Referrer-Policy", "no-referrer")
	res.setHeader("X-Frame-Options", "DENY")
	res.setHeader("Cross-Origin-Resource-Policy", "same-site")
	res.setHeader("Content-Security-Policy", API_CONTENT_SECURITY_POLICY)
	res.setHeader("X-Permitted-Cross-Domain-Policies", "none")
	if (isProduction()) {
		res.setHeader(
			"Strict-Transport-Security",
			`max-age=${HSTS_MAX_AGE_SECONDS}; includeSubDomains`
		)
	}
	next()
}

const isUploadRejection = (err: Error & { code?: string }): boolean =>
	err?.code === "LIMIT_FILE_SIZE" ||
	err?.code === "LIMIT_UNEXPECTED_FILE" ||
	!!err?.message?.startsWith("Unsupported file type")

export const createApp = (): express.Express => {
	const app = express()

	trustProxyOnlyWithKnownHopCount(app)
	app.use(rewriteLegacyPaths)
	app.use(bindRequestContext)
	app.use(warnWhenForwardedHeadersAreIgnored())
	app.use(recordRequestMetrics)
	app.use(applySecurityHeaders)

	app.use(oauthPublicRouter)

	app.use(cors((req, callback) => callback(null, corsOptionsFor(req as express.Request))))
	app.use(rejectCrossSiteMutations)
	app.use(express.json({ limit: JSON_BODY_LIMIT }))
	app.use(cookieParser())
	app.use(passport.initialize())

	app.get(
		"/uploads/:filename",
		authenticateJWT,
		requireScope("sculpt:read"),
		serveMediaFile
	)

	app.get("/health", healthCheck)
	app.get("/metrics", serveMetrics)

	app.use("/api/auth", authRoutes)
	app.use("/api/users", userRoutes)
	app.use("/api/projects", projectRoutes)
	app.use("/api/assets", assetRouter)
	app.use("/api/share", shareRoutes)
	app.use("/api/invitations", invitationRoutes)
	app.use("/api/notifications", notificationRoutes)
	app.use("/api/admin", adminRoutes)
	app.use("/api/export", exportRoutes)
	app.use("/api/uploads", resumableUploadRoutes)
	app.use("/api/search", searchRoutes)
	app.use("/api/proposals", proposalRouter)
	app.use("/api/edit-operations", operationsRouter)
	app.use("/api/agent-runs", agentRunRouter)
	app.use("/api/oauth", consentRouter)

	app.use(
		(
			err: Error & { code?: string },
			req: express.Request,
			res: express.Response,
			next: express.NextFunction
		) => {
			if (res.headersSent) return next(err)
			if (isUploadRejection(err)) {
				res.status(400).json({
					message:
						err.code === "LIMIT_FILE_SIZE"
							? oversizedUploadMessage()
							: err.message,
				})
				return
			}
			logger.error("Unhandled request error", err, {
				method: req.method,
				path: req.path,
			})
			res.status(500).json({ message: "Internal server error" })
		}
	)

	return app
}
