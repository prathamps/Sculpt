"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { Asset, AssetVersion, ProjectRole } from "@/types"
import { ContentPolicy, OPEN_CONTENT_POLICY } from "@/features/projects/content-policy"
import {
	VersionProcessingUpdate,
	useVersionProcessingUpdates,
} from "./useVersionProcessing"

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"

interface UseFileViewerOptions {
	assetId: string
	projectId: string
	isAuthenticated: boolean
}

export function useFileViewer({
	assetId,
	projectId,
	isAuthenticated,
}: UseFileViewerOptions) {
	const router = useRouter()
	const pathname = usePathname()
	const searchParams = useSearchParams()
	const searchParamsRef = useRef(searchParams)
	searchParamsRef.current = searchParams

	const [role, setRole] = useState<ProjectRole | null>(null)
	const [contentPolicy, setContentPolicy] = useState<ContentPolicy>(OPEN_CONTENT_POLICY)
	const [loadError, setLoadError] = useState(false)
	const [asset, setAsset] = useState<Asset | null>(null)
	const [selectedVersion, setSelectedVersion] = useState<AssetVersion | null>(
		null
	)
	const [isImageLoading, setIsImageLoading] = useState(true)

	const buildUrl = useCallback(
		(updates: Record<string, string | null>) => {
			const next = new URLSearchParams(searchParamsRef.current.toString())
			for (const [key, value] of Object.entries(updates)) {
				if (value === null) next.delete(key)
				else next.set(key, value)
			}
			const qs = next.toString()
			return qs ? `${pathname}?${qs}` : pathname
		},
		[pathname]
	)

	const fetchAsset = useCallback(async () => {
		if (!isAuthenticated) return
		setIsImageLoading(true)
		setLoadError(false)
		try {
			const res = await fetch(`${API_URL}/api/assets/${assetId}`, {
				credentials: "include",
			})
			if (res.ok) {
				const data: Asset = await res.json()
				setAsset(data)
				const requested = searchParamsRef.current.get("v")
				const fromParam = data.versions?.find((v) => v.id === requested)
				setSelectedVersion(
					fromParam ?? data.latestVersion ?? data.versions?.[0] ?? null
				)
			} else {
				setLoadError(true)
			}
		} catch (error) {
			console.error("Failed to fetch asset:", error)
			setLoadError(true)
		} finally {
			setIsImageLoading(false)
		}
	}, [isAuthenticated, assetId])

	useEffect(() => {
		fetchAsset()
	}, [fetchAsset])

	useEffect(() => {
		if (!isAuthenticated) return
		let cancelled = false

		const load = async (attempt = 0): Promise<void> => {
			try {
				const res = await fetch(
					`${API_URL}/api/projects/${projectId}/my-role`,
					{ credentials: "include" }
				)
				if (cancelled) return
				if (res.ok) {
					const data = await res.json()
					setRole(data?.role ?? null)
					setContentPolicy({
						allowDownloads: data?.allowDownloads ?? true,
						watermarkViewers: data?.watermarkViewers ?? false,
					})
					return
				}
				if (res.status === 403) {
					setRole(null)
					return
				}
				throw new Error(`role fetch failed: ${res.status}`)
			} catch {
				if (cancelled || attempt >= 3) return
				setTimeout(() => load(attempt + 1), 1000 * (attempt + 1))
			}
		}

		load()
		return () => {
			cancelled = true
		}
	}, [isAuthenticated, projectId])

	const applyVersionUpdate = useCallback((update: VersionProcessingUpdate) => {
		const patch = (version: AssetVersion) =>
			version.id === update.id ? { ...version, ...update } : version
		setAsset((prev) =>
			prev ? { ...prev, versions: prev.versions.map(patch) } : prev
		)
		setSelectedVersion((prev) => (prev ? patch(prev) : prev))
	}, [])
	useVersionProcessingUpdates(selectedVersion?.id ?? null, applyVersionUpdate)

	return {
		router,
		searchParams,
		buildUrl,
		role,
		contentPolicy,
		loadError,
		asset,
		setAsset,
		selectedVersion,
		setSelectedVersion,
		isImageLoading,
		fetchAsset,
	}
}

export function useCompareMode({
	asset,
	selectedVersion,
	searchParams,
	buildUrl,
	router,
}: {
	asset: Asset | null
	selectedVersion: AssetVersion | null
	searchParams: ReturnType<typeof useSearchParams>
	buildUrl: (updates: Record<string, string | null>) => string
	router: ReturnType<typeof useRouter>
}) {
	const compareId = searchParams.get("compare")
	const compareVersion =
		compareId && asset
			? (asset.versions.find((v) => v.id === compareId) ?? null)
			: null
	const isCompareMode =
		!!compareVersion && !!selectedVersion && (asset?.versions.length ?? 0) >= 2

	useEffect(() => {
		if (!asset || !compareId) return
		const valid =
			asset.versions.length >= 2 &&
			asset.versions.some((v) => v.id === compareId)
		if (!valid) {
			router.replace(buildUrl({ compare: null }), { scroll: false })
		}
	}, [asset, compareId, router, buildUrl])

	const enterCompare = () => {
		if (!asset || !selectedVersion || asset.versions.length < 2) return
		const other =
			asset.versions.find((v) => v.id !== selectedVersion.id) ??
			selectedVersion
		router.push(buildUrl({ v: selectedVersion.id, compare: other.id }), {
			scroll: false,
		})
	}

	const exitCompare = () => {
		router.replace(buildUrl({ v: selectedVersion?.id ?? null, compare: null }), {
			scroll: false,
		})
	}

	return { compareId, compareVersion, isCompareMode, enterCompare, exitCompare }
}
