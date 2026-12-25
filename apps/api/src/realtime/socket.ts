import http from "http"
import { Server, Socket } from "socket.io"
import { createAdapter } from "@socket.io/redis-adapter"
import { markOnline, markOffline, startPresenceHeartbeat } from "../lib/presence"
import { redisClient } from "../lib/redis"
import { isAllowedOrigin } from "../lib/cors"
import { resolveSocketUser, socketAuth, SocketUser } from "./socketAuth"
import {
	addViewer,
	updateViewer,
	removeViewer,
	getViewers,
	refreshViewerTtls,
} from "./viewerPresence"
import {
	canViewInternalComments,
	canViewVersion,
	isProjectMember,
	projectIdsForUser,
} from "../modules/projects/access"
import { logger } from "../lib/logger"
import { runPeriodically } from "../lib/schedule"
import { forEachConcurrently } from "../lib/concurrency"

export const io = new Server({
	cors: {
		origin: (origin, callback) =>
			isAllowedOrigin(origin ?? undefined)
				? callback(null, true)
				: callback(new Error("Not allowed by CORS")),
		methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
		credentials: true,
		allowedHeaders: ["Content-Type", "Authorization", "Cookie"],
	},
	transports: ["websocket", "polling"],
	connectTimeout: 60000,
	pingTimeout: 60000,
	pingInterval: 25000,
})

export const SESSION_REVALIDATION_INTERVAL_MS = 60000
const REVALIDATION_CONCURRENCY = 8

const socketUser = (socket: Socket): SocketUser | null =>
	(socket.data.user as SocketUser | null) ?? null

const presenceUser = (user: SocketUser) => ({
	id: user.id,
	name: user.name,
	avatarUrl: user.avatarUrl,
})

const joinedVersions = (socket: Socket): Set<string> => {
	if (!socket.data.joinedVersions) socket.data.joinedVersions = new Set()
	return socket.data.joinedVersions as Set<string>
}

const joinedProjects = (socket: Socket): Set<string> => {
	if (!socket.data.joinedProjects) socket.data.joinedProjects = new Set()
	return socket.data.joinedProjects as Set<string>
}

export const versionRoom = (assetVersionId: string): string =>
	`assetVersion:${assetVersionId}`

export const internalVersionRoom = (assetVersionId: string): string =>
	`assetVersion:${assetVersionId}:internal`

const viewersStillInRoom = (assetVersionId: string) =>
	io.to(versionRoom(assetVersionId))

export const guardedHandler =
	<TArgs extends unknown[]>(
		event: string,
		handler: (...args: TArgs) => Promise<void>
	) =>
	(...args: TArgs): Promise<void> =>
		handler(...args).catch((error) =>
			logger.error("socket handler failed", error, { event })
		)

const leaveVersionRoom = (socket: Socket, assetVersionId: string): void => {
	socket.leave(versionRoom(assetVersionId))
	socket.leave(internalVersionRoom(assetVersionId))
	joinedVersions(socket).delete(assetVersionId)
	removeViewer(assetVersionId, socket.id).catch((error) =>
		logger.error("Could not drop viewer presence", error, { assetVersionId })
	)
	viewersStillInRoom(assetVersionId).emit("presence:leave", {
		socketId: socket.id,
		assetVersionId,
	})
}

const leaveProjectRoom = (socket: Socket, projectId: string): void => {
	socket.leave(`project:${projectId}`)
	joinedProjects(socket).delete(projectId)
}

const resyncInternalRoom = async (
	socket: Socket,
	userId: string,
	assetVersionId: string
): Promise<void> => {
	const room = internalVersionRoom(assetVersionId)
	const allowed = await canViewInternalComments(userId, assetVersionId)
	if (allowed && !socket.rooms.has(room)) socket.join(room)
	if (!allowed && socket.rooms.has(room)) socket.leave(room)
}

export const revalidateSocketAccess = async (
	socket: Socket
): Promise<boolean> => {
	const user = await resolveSocketUser(socket)
	if (!user) {
		socket.emit("session_expired")
		socket.disconnect(true)
		return false
	}
	socket.data.user = user

	for (const projectId of Array.from(joinedProjects(socket))) {
		if (await isProjectMember(projectId, user.id)) continue
		leaveProjectRoom(socket, projectId)
		socket.emit("project_access_revoked", { projectId })
	}

	for (const assetVersionId of Array.from(joinedVersions(socket))) {
		if (!(await canViewVersion(user.id, assetVersionId))) {
			leaveVersionRoom(socket, assetVersionId)
			socket.emit("asset_version_access_revoked", { assetVersionId })
			continue
		}
		await resyncInternalRoom(socket, user.id, assetVersionId)
	}

	return true
}

const revalidateEach = (sockets: Socket[]): Promise<void> =>
	forEachConcurrently(sockets, REVALIDATION_CONCURRENCY, async (socket) => {
		await revalidateSocketAccess(socket).catch((error) =>
			logger.error("Socket revalidation failed", error, {
				socketId: socket.id,
			})
		)
	})

export const revalidateConnections = (): Promise<void> =>
	revalidateEach(Array.from(io.sockets.sockets.values()))

export const revalidateConnectionsOf = (userId: string): Promise<void> =>
	revalidateEach(
		Array.from(io.sockets.sockets.values()).filter(
			(socket) => socketUser(socket)?.id === userId
		)
	)

const VIEWER_HEARTBEAT_MS = 45000

export const startViewerPresenceHeartbeat = (): NodeJS.Timeout => {
	const timer = setInterval(() => {
		refreshViewerTtls().catch((error) =>
			logger.error("Viewer presence heartbeat failed", error)
		)
	}, VIEWER_HEARTBEAT_MS)
	timer.unref()
	return timer
}

export const startSessionRevalidation = (): NodeJS.Timeout =>
	runPeriodically(
		"Socket session revalidation",
		SESSION_REVALIDATION_INTERVAL_MS,
		revalidateConnections
	)

export const registerHandlers = (socket: Socket) => {
	socket.on(
		"join",
		guardedHandler("join", async () => {
			const user = socketUser(socket)
			if (!user) return
			socket.join(`user:${user.id}`)
			socket.data.userId = user.id
			markOnline(user.id, socket.id).catch((e) =>
				logger.error("presence markOnline failed", e)
			)
			for (const projectId of await projectIdsForUser(user.id)) {
				socket.join(`project:${projectId}`)
				joinedProjects(socket).add(projectId)
			}
			socket.emit("connection_confirmed", {
				message: "Successfully connected to notification service",
				userId: user.id,
			})
		})
	)

	socket.on(
		"joinProject",
		guardedHandler("joinProject", async (projectId: string) => {
			if (!projectId || typeof projectId !== "string") return
			const user = socketUser(socket)
			if (!user || !(await isProjectMember(projectId, user.id))) {
				socket.emit("project_join_denied", { projectId })
				return
			}
			socket.join(`project:${projectId}`)
			joinedProjects(socket).add(projectId)
			socket.emit("project_joined", {
				projectId,
				message: `Successfully joined project room ${projectId}`,
			})
		})
	)

	socket.on(
		"joinAssetVersion",
		guardedHandler("joinAssetVersion", async (assetVersionId: string) => {
			if (!assetVersionId || typeof assetVersionId !== "string") return
			const user = socketUser(socket)
			if (!user || !(await canViewVersion(user.id, assetVersionId))) {
				socket.emit("asset_version_join_denied", { assetVersionId })
				return
			}
			socket.join(versionRoom(assetVersionId))
			if (await canViewInternalComments(user.id, assetVersionId)) {
				socket.join(internalVersionRoom(assetVersionId))
			}
			joinedVersions(socket).add(assetVersionId)
			await addViewer(assetVersionId, socket.id, presenceUser(user))
			socket.emit("asset_version_joined", {
				assetVersionId,
				message: `Successfully joined image version room ${assetVersionId}`,
			})
			socket.emit("presence:state", {
				assetVersionId,
				peers: await getViewers(assetVersionId),
			})
			socket.to(versionRoom(assetVersionId)).emit("presence:peer", {
				socketId: socket.id,
				assetVersionId,
				user: presenceUser(user),
				time: 0,
			})
		})
	)

	socket.on(
		"presence:update",
		guardedHandler(
			"presence:update",
			async (payload: { assetVersionId?: unknown; time?: unknown }) => {
				const user = socketUser(socket)
				const assetVersionId = payload?.assetVersionId
				const time = payload?.time
				if (
					!user ||
					typeof assetVersionId !== "string" ||
					typeof time !== "number" ||
					!Number.isFinite(time) ||
					time < 0
				) {
					return
				}
				if (!socket.rooms.has(versionRoom(assetVersionId))) return
				await updateViewer(assetVersionId, socket.id, time)
				socket.volatile.to(versionRoom(assetVersionId)).emit("presence:peer", {
					socketId: socket.id,
					assetVersionId,
					user: presenceUser(user),
					time,
				})
			}
		)
	)

	socket.on("leaveAssetVersion", (assetVersionId: string) => {
		if (assetVersionId) leaveVersionRoom(socket, assetVersionId)
	})

	socket.on("error", (error) => {
		logger.error("socket error", error, { socketId: socket.id })
	})

	socket.on("disconnect", () => {
		for (const assetVersionId of Array.from(joinedVersions(socket))) {
			leaveVersionRoom(socket, assetVersionId)
		}
		const userId = socket.data.userId as string | undefined
		if (userId) {
			markOffline(userId, socket.id).catch((e) =>
				logger.error("presence markOffline failed", e)
			)
		}
	})
}

const attachRedisAdapter = async (): Promise<boolean> => {
	if (!redisClient.isReady) {
		logger.warn(
			"Socket.IO is running without the Redis adapter — realtime events stay local to this instance"
		)
		return false
	}

	try {
		const subscriber = redisClient.duplicate()
		await subscriber.connect()
		io.adapter(createAdapter(redisClient, subscriber))
		logger.info("Socket.IO Redis adapter attached")
		return true
	} catch (error) {
		logger.error("Could not attach the Socket.IO Redis adapter", error)
		return false
	}
}

const REDIS_READY_WAIT_MS = 5000

const redisReady = async (): Promise<void> => {
	if (redisClient.isReady) return
	await new Promise<void>((resolve) => {
		const onReady = () => {
			clearTimeout(timer)
			resolve()
		}
		const timer = setTimeout(() => {
			redisClient.off("ready", onReady)
			resolve()
		}, REDIS_READY_WAIT_MS)
		timer.unref()
		redisClient.once("ready", onReady)
	})
}

export const attachRealtimeBroadcaster = async (): Promise<boolean> => {
	await redisReady()
	return attachRedisAdapter()
}

export const attachRealtime = async (server: http.Server): Promise<boolean> => {
	await redisReady()
	const shared = await attachRedisAdapter()
	io.use(socketAuth)
	io.on("connection", registerHandlers)
	io.attach(server)
	startPresenceHeartbeat()
	startViewerPresenceHeartbeat()
	startSessionRevalidation()
	return shared
}
