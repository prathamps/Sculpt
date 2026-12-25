"use client"

import { useState, useEffect, useMemo } from "react"
import dynamic from "next/dynamic"
import { AnnotationCanvas } from "@/features/viewer/AnnotationCanvas"
import { VideoAnnotationCanvas } from "@/features/video/VideoAnnotationCanvas"
import { PdfAnnotationCanvas } from "@/features/pdf/PdfAnnotationCanvas"
import type { ModelPin } from "@/features/model/ModelAnnotationCanvas"
import { Button } from "@/components/ui/button"
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ChevronDown, MessageSquare, Pencil } from "lucide-react"
import { Annotation, Comment, AssetVersion } from "@/types"
import type { CameraLink, PlaybackLink } from "./camera-link"
import { cn, mediaUrl } from "@/lib/utils"

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"

const ModelAnnotationCanvas = dynamic(
	() =>
		import("@/features/model/ModelAnnotationCanvas").then((mod) => mod.ModelAnnotationCanvas),
	{ ssr: false }
)

interface ComparePaneProps {
	label: string
	version: AssetVersion
	versions: AssetVersion[]
	onVersionChange: (version: AssetVersion) => void
	cameraLink?: CameraLink | null
	playbackLink?: PlaybackLink | null
}

const COMPARE_COMMENT_PAGE_SIZE = 100
const MAX_COMPARE_COMMENT_PAGES = 20

const totalPagesIn = (body: unknown): number => {
	const total = (body as { totalPages?: unknown } | null)?.totalPages
	return typeof total === "number" && total > 0 ? Math.min(total, MAX_COMPARE_COMMENT_PAGES) : 1
}

const commentsIn = (body: unknown): Comment[] =>
	Array.isArray(body)
		? body
		: Array.isArray((body as { items?: unknown } | null)?.items)
			? (body as { items: Comment[] }).items
			: []

const flattenAnnotations = (comments: Comment[]): Annotation[] =>
	comments.flatMap((comment) => {
		const list = Array.isArray(comment.annotation)
			? comment.annotation
			: comment.annotation
			? [comment.annotation]
			: []
		return list.map((a) => ({
			...a,
			t: typeof comment.timestamp === "number" ? comment.timestamp : a.t,
			tEnd:
				typeof comment.timestampEnd === "number"
					? comment.timestampEnd
					: a.tEnd,
			page: typeof comment.page === "number" ? comment.page : a.page,
		}))
	})

export function ComparePane({
	label,
	version,
	versions,
	onVersionChange,
	cameraLink = null,
	playbackLink = null,
}: ComparePaneProps) {
	const [comments, setComments] = useState<Comment[]>([])
	const [showMarkup, setShowMarkup] = useState(true)
	const [pdfPage, setPdfPage] = useState(1)

	useEffect(() => {
		let cancelled = false
		setComments([])
		setPdfPage(1)
		;(async () => {
			try {
				const pageOf = async (page: number): Promise<unknown> => {
					const res = await fetch(
						`${API_URL}/api/assets/versions/${version.id}/comments?page=${page}&pageSize=${COMPARE_COMMENT_PAGE_SIZE}`,
						{ credentials: "include" }
					)
					return res.ok ? res.json() : null
				}
				const first = await pageOf(1)
				const rest = await Promise.all(
					Array.from({ length: totalPagesIn(first) - 1 }, (_, index) => pageOf(index + 2))
				)
				if (!cancelled) setComments([first, ...rest].flatMap(commentsIn))
			} catch (error) {
				console.error("Failed to fetch comments for compare pane:", error)
			}
		})()
		return () => {
			cancelled = true
		}
	}, [version.id])

	const annotations = useMemo(
		() => (showMarkup ? flattenAnnotations(comments) : []),
		[comments, showMarkup]
	)

	const modelPins = useMemo<ModelPin[]>(() => {
		if (version.mediaType !== "MODEL" || !showMarkup) return []
		return comments
			.filter((c) => c.modelAnchor)
			.slice()
			.sort(
				(a, b) =>
					new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
			)
			.map((c, index) => ({
				commentId: c.id,
				number: index + 1,
				label: c.user.name || c.user.email,
				anchor: c.modelAnchor!,
				selected: false,
			}))
	}, [comments, showMarkup, version.mediaType])

	const renderMedia = () => {
		if (version.mediaType === "MODEL") {
			return (
				<ModelAnnotationCanvas
					modelUrl={mediaUrl(version.proxyUrl || version.url)}
					canComment={false}
					pins={modelPins}
					cameraLink={cameraLink}
					enableShortcuts={false}
				/>
			)
		}
		if (version.mediaType === "VIDEO") {
			return (
				<VideoAnnotationCanvas
					videoUrl={mediaUrl(version.proxyUrl || version.url)}
					lowVideoUrl={version.proxyLowUrl ? mediaUrl(version.proxyLowUrl) : null}
					frameRate={version.frameRate}
					startTimecode={version.startTimecode}
					tool="pencil"
					color="#4783E8"
					canDraw={false}
					enableShortcuts={false}
					playbackLink={playbackLink}
					annotations={annotations}
					onAddAnnotation={() => undefined}
					initialDuration={version.duration}
					markers={comments
						.filter((c) => typeof c.timestamp === "number")
						.map((c) => {
							const name = c.user.name || c.user.email
							return {
								commentId: c.id,
								t: c.timestamp as number,
								tEnd: c.timestampEnd,
								label: name,
								initial: name.charAt(0).toUpperCase(),
							}
						})}
				/>
			)
		}
		if (version.mediaType === "PDF") {
			return (
				<PdfAnnotationCanvas
					pdfUrl={mediaUrl(version.url)}
					pageNumber={pdfPage}
					onPageChange={setPdfPage}
					tool="pencil"
					color="#4783E8"
					canDraw={false}
					annotations={annotations.filter(
						(a) => a.page === undefined || a.page === pdfPage
					)}
				/>
			)
		}
		return (
			<AnnotationCanvas
				imageUrl={mediaUrl(version.proxyUrl || version.url)}
				tool="pencil"
				color="#4783E8"
				readOnly
				annotations={annotations}
			/>
		)
	}

	return (
		<div className="flex min-h-0 min-w-0 flex-1 flex-col">
			<div className="flex flex-wrap items-center gap-2 border-b border-border/40 bg-card px-3 py-2">
				<span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
					{label}
				</span>
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<Button variant="outline" size="sm" className="h-7 gap-1 text-xs">
							{version.versionName}
							<ChevronDown className="h-3 w-3" aria-hidden="true" />
						</Button>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="start">
						{versions.map((v) => (
							<DropdownMenuItem
								key={v.id}
								onClick={() => onVersionChange(v)}
								className={cn("text-xs", v.id === version.id && "bg-accent")}
							>
								{v.versionName}
							</DropdownMenuItem>
						))}
					</DropdownMenuContent>
				</DropdownMenu>
				<span
					className="flex items-center gap-1 text-xs text-muted-foreground"
					title={`${comments.length} comments on this version`}
				>
					<MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
					{comments.length}
				</span>
				<Button
					variant={showMarkup ? "default" : "outline"}
					size="sm"
					className="ml-auto h-7 gap-1 text-xs"
					onClick={() => setShowMarkup((v) => !v)}
					aria-pressed={showMarkup}
					aria-label={`${showMarkup ? "Hide" : "Show"} comment markup for ${
						version.versionName
					}`}
				>
					<Pencil className="h-3 w-3" aria-hidden="true" />
					Markup
				</Button>
			</div>
			<div className="min-h-0 flex-1">{renderMedia()}</div>
		</div>
	)
}
