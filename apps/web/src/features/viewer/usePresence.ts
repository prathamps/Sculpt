"use client"

import { useState, useEffect, useRef, useMemo } from "react"
import { useAuth } from "@/context/AuthContext"
import { useSocket } from "@/context/SocketContext"

export interface PresencePeer {
	socketId: string
	user: { id: string; name: string | null; avatarUrl?: string | null }
	time: number
}

const BROADCAST_THROTTLE_MS = 1000
const SEND_IMMEDIATELY_ON_SEEK_SECONDS = 3

export function usePresence(
	assetVersionId: string | null,
	currentTime: number
) {
	const { user } = useAuth()
	const { socket, isConnected } = useSocket()
	const [peers, setPeers] = useState<Record<string, PresencePeer>>({})
	const lastSentAtRef = useRef(0)
	const lastSentTimeRef = useRef(0)

	useEffect(() => {
		setPeers({})
	}, [assetVersionId])

	useEffect(() => {
		if (!socket || !isConnected || !assetVersionId) return

		const handleState = (payload: {
			assetVersionId: string
			peers: PresencePeer[]
		}) => {
			if (payload.assetVersionId !== assetVersionId) return
			setPeers(
				Object.fromEntries(
					payload.peers
						.filter((p) => p.socketId !== socket.id)
						.map((p) => [p.socketId, p])
				)
			)
		}

		const handlePeer = (payload: PresencePeer & { assetVersionId: string }) => {
			if (
				payload.assetVersionId !== assetVersionId ||
				payload.socketId === socket.id
			) {
				return
			}
			setPeers((prev) => ({ ...prev, [payload.socketId]: payload }))
		}

		const handleLeave = (payload: {
			socketId: string
			assetVersionId: string
		}) => {
			if (payload.assetVersionId !== assetVersionId) return
			setPeers((prev) => {
				if (!(payload.socketId in prev)) return prev
				const next = { ...prev }
				delete next[payload.socketId]
				return next
			})
		}

		socket.on("presence:state", handleState)
		socket.on("presence:peer", handlePeer)
		socket.on("presence:leave", handleLeave)
		return () => {
			socket.off("presence:state", handleState)
			socket.off("presence:peer", handlePeer)
			socket.off("presence:leave", handleLeave)
		}
	}, [socket, isConnected, assetVersionId])

	useEffect(() => {
		if (!socket || !isConnected || !assetVersionId) return
		const now = Date.now()
		const seeked =
			Math.abs(currentTime - lastSentTimeRef.current) >
			SEND_IMMEDIATELY_ON_SEEK_SECONDS
		if (!seeked && now - lastSentAtRef.current < BROADCAST_THROTTLE_MS) return
		lastSentAtRef.current = now
		lastSentTimeRef.current = currentTime
		socket.emit("presence:update", { assetVersionId, time: currentTime })
	}, [socket, isConnected, assetVersionId, currentTime])

	return useMemo(
		() => Object.values(peers).filter((p) => p.user.id !== user?.id),
		[peers, user?.id]
	)
}
