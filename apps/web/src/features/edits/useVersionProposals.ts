"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { useSocket } from "@/context/SocketContext"
import { api } from "@/lib/api"
import { describeError } from "@/lib/errors"
import { AssetVersion, Proposal } from "@/types"

const proposalsPath = (versionId: string) => `/api/assets/versions/${versionId}/proposals`

export function useVersionProposals(versionId: string | null) {
	const { socket, isConnected, reconnectCount } = useSocket()
	const [proposals, setProposals] = useState<Proposal[]>([])
	const [pendingId, setPendingId] = useState<string | null>(null)
	const latestRequest = useRef(0)

	const refresh = useCallback(async () => {
		const request = ++latestRequest.current
		if (!versionId) {
			setProposals([])
			return
		}
		try {
			const result = await api.get<{ proposals: Proposal[] }>(proposalsPath(versionId))
			if (request === latestRequest.current) setProposals(result.proposals)
		} catch {
			if (request === latestRequest.current) setProposals([])
		}
	}, [versionId])

	useEffect(() => {
		setProposals([])
		void refresh()
	}, [refresh])

	useEffect(() => {
		if (reconnectCount > 0) void refresh()
	}, [reconnectCount, refresh])

	useEffect(() => {
		if (!socket || !isConnected || !versionId) return
		const onUpdate = (event: { baseVersionId: string }) => {
			if (event.baseVersionId === versionId) void refresh()
		}
		socket.on("proposal-updated", onUpdate)
		return () => {
			socket.off("proposal-updated", onUpdate)
		}
	}, [socket, isConnected, versionId, refresh])

	const accept = useCallback(
		async (proposal: Proposal): Promise<AssetVersion | null> => {
			setPendingId(proposal.id)
			try {
				const result = await api.post<{ version: AssetVersion }>(`/api/proposals/${proposal.id}/accept`)
				toast.success(`Accepted as ${result.version.versionName}`)
				await refresh()
				return result.version
			} catch (error) {
				toast.error(describeError(error, "Could not accept the proposal."))
				return null
			} finally {
				setPendingId(null)
			}
		},
		[refresh]
	)

	const decline = useCallback(
		async (proposal: Proposal): Promise<void> => {
			setPendingId(proposal.id)
			try {
				await api.post(`/api/proposals/${proposal.id}/decline`)
				await refresh()
			} catch (error) {
				toast.error(describeError(error, "Could not decline the proposal."))
			} finally {
				setPendingId(null)
			}
		},
		[refresh]
	)

	return { proposals, refresh, accept, decline, pendingId }
}
