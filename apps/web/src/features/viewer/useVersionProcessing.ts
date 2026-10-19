"use client"

import { useEffect } from "react"
import { useSocket } from "@/context/SocketContext"
import { AssetVersion } from "@/types"

export type VersionProcessingUpdate = Pick<
	AssetVersion,
	| "id"
	| "assetId"
	| "proxyUrl"
	| "proxyLowUrl"
	| "proxyStatus"
	| "duration"
	| "frameRate"
	| "startTimecode"
	| "thumbnailUrl"
>

export function useVersionProcessingUpdates(
	assetVersionId: string | null,
	onUpdate: (update: VersionProcessingUpdate) => void
) {
	const { socket, isConnected } = useSocket()

	useEffect(() => {
		if (!socket || !isConnected || !assetVersionId) return

		const handleVersionUpdated = (update: VersionProcessingUpdate) => {
			if (update.id === assetVersionId) onUpdate(update)
		}

		socket.on("version-updated", handleVersionUpdated)
		return () => {
			socket.off("version-updated", handleVersionUpdated)
		}
	}, [socket, isConnected, assetVersionId, onUpdate])
}
