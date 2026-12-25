"use client"

import { useEffect, useRef, useState } from "react"
import { Loader2, SplitSquareHorizontal } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn, mediaUrl } from "@/lib/utils"
import { AssetVersion, EditableMediaType, RecipeStep } from "@/types"
import { Region, Size, isPreviewable, regionFromDrag, renderPreview } from "./edit-preview"

const PREVIEW_MAX_SIDE = 1800
const FRAME_PADDING = 24
const ORIGINAL: RecipeStep[] = []

export const previewSourceOf = (version: AssetVersion, mediaType: EditableMediaType): string | null => {
	if (mediaType === "IMAGE") return mediaUrl(version.proxyUrl || version.url)
	if (mediaType === "VIDEO" && version.thumbnailUrl) return mediaUrl(version.thumbnailUrl)
	return null
}

const fit = (content: Size, frame: Size): Size => {
	const scale = Math.min((frame.width - FRAME_PADDING * 2) / content.width, (frame.height - FRAME_PADDING * 2) / content.height)
	const safe = Math.max(scale, 0)
	return { width: Math.floor(content.width * safe), height: Math.floor(content.height * safe) }
}

function useLoadedImage(source: string) {
	const [image, setImage] = useState<HTMLImageElement | null>(null)
	const [failed, setFailed] = useState(false)

	useEffect(() => {
		setFailed(false)
		setImage(null)
		const loading = new window.Image()
		loading.decoding = "async"
		loading.onload = () => setImage(loading)
		loading.onerror = () => setFailed(true)
		loading.src = source
		return () => {
			loading.onload = null
			loading.onerror = null
		}
	}, [source])

	return { image, failed }
}

function useFrameSize<T extends HTMLElement>() {
	const ref = useRef<T>(null)
	const [size, setSize] = useState<Size | null>(null)

	useEffect(() => {
		const element = ref.current
		if (!element) return
		const observer = new ResizeObserver(([entry]) => {
			if (!entry) return
			setSize({ width: entry.contentRect.width, height: entry.contentRect.height })
		})
		observer.observe(element)
		return () => observer.disconnect()
	}, [])

	return { ref, size }
}

interface EditPreviewProps {
	source: string
	steps: RecipeStep[]
	region: Region | null
	onRegion: ((region: Region) => void) | null
	className?: string
}

export function EditPreview({ source, steps, region, onRegion, className }: EditPreviewProps) {
	const frame = useFrameSize<HTMLDivElement>()
	const holderRef = useRef<HTMLDivElement>(null)
	const { image, failed } = useLoadedImage(source)
	const [rendered, setRendered] = useState<Size | null>(null)
	const [comparing, setComparing] = useState(false)
	const [drag, setDrag] = useState<{ start: { x: number; y: number }; end: { x: number; y: number } } | null>(null)
	const shownSteps = comparing ? ORIGINAL : steps
	const hasVisibleChange = steps.some(isPreviewable)

	useEffect(() => {
		const holder = holderRef.current
		if (!holder || !image) return
		const frameRequest = requestAnimationFrame(() => {
			const canvas = renderPreview(image, shownSteps, PREVIEW_MAX_SIDE)
			canvas.className = "block h-full w-full select-none"
			canvas.setAttribute("aria-hidden", "true")
			holder.replaceChildren(canvas)
			setRendered((current) =>
				current?.width === canvas.width && current.height === canvas.height ? current : { width: canvas.width, height: canvas.height }
			)
		})
		return () => cancelAnimationFrame(frameRequest)
	}, [image, shownSteps])

	useEffect(() => {
		if (!hasVisibleChange) setComparing(false)
	}, [hasVisibleChange])

	const pointAt = (event: React.PointerEvent): { x: number; y: number } | null => {
		const bounds = holderRef.current?.getBoundingClientRect()
		if (!bounds || bounds.width === 0 || bounds.height === 0) return null
		return {
			x: Math.min(Math.max((event.clientX - bounds.left) / bounds.width, 0), 1),
			y: Math.min(Math.max((event.clientY - bounds.top) / bounds.height, 0), 1),
		}
	}

	const display = rendered && frame.size ? fit(rendered, frame.size) : null
	const shownRegion = comparing ? null : drag ? regionFromDrag(drag.start, drag.end) : region
	const picking = !!onRegion && !comparing

	return (
		<div ref={frame.ref} className={cn("relative flex h-full w-full items-center justify-center overflow-hidden", className)}>
			{failed ? (
				<p className="max-w-xs p-6 text-center text-sm text-muted-foreground">The preview could not be loaded. Edits still render on the server.</p>
			) : (
				<>
					{!image && <Loader2 className="absolute h-6 w-6 animate-spin text-muted-foreground" aria-hidden="true" />}
					<div
						className="relative shadow-sm"
						style={display ? { width: display.width, height: display.height } : { visibility: "hidden" }}
					>
						<div
							ref={holderRef}
							className={cn("h-full w-full", picking && "touch-none cursor-crosshair")}
							onPointerDown={(event) => {
								if (!picking) return
								const point = pointAt(event)
								if (!point) return
								event.currentTarget.setPointerCapture(event.pointerId)
								setDrag({ start: point, end: point })
							}}
							onPointerMove={(event) => {
								if (!drag) return
								const point = pointAt(event)
								if (point) setDrag({ ...drag, end: point })
							}}
							onPointerUp={() => {
								if (drag && onRegion) {
									const picked = regionFromDrag(drag.start, drag.end)
									if (picked.width > 0.01 && picked.height > 0.01) onRegion(picked)
								}
								setDrag(null)
							}}
							onPointerCancel={() => setDrag(null)}
							onLostPointerCapture={() => setDrag(null)}
						/>
						{shownRegion && (
							<div
								className="pointer-events-none absolute border-2 border-primary bg-primary/10 shadow-[0_0_0_9999px_color-mix(in_oklab,var(--background)_55%,transparent)]"
								style={{
									left: `${shownRegion.x * 100}%`,
									top: `${shownRegion.y * 100}%`,
									width: `${shownRegion.width * 100}%`,
									height: `${shownRegion.height * 100}%`,
								}}
							/>
						)}
					</div>
					<div className="pointer-events-none absolute inset-x-0 bottom-3 flex flex-col items-center gap-2 px-3">
						{picking && (
							<p className="rounded-full bg-background/90 px-3 py-1 text-xs text-muted-foreground shadow-sm">
								Drag on the picture to choose the area
							</p>
						)}
						{hasVisibleChange && (
							<Button
								type="button"
								size="sm"
								variant={comparing ? "default" : "secondary"}
								className="pointer-events-auto h-8 gap-1.5 shadow-sm select-none"
								aria-pressed={comparing}
								onPointerDown={() => setComparing(true)}
								onPointerUp={() => setComparing(false)}
								onPointerLeave={() => setComparing(false)}
								onPointerCancel={() => setComparing(false)}
								onKeyDown={(event) => {
									if (event.key === " " || event.key === "Enter") {
										event.preventDefault()
										setComparing(true)
									}
								}}
								onKeyUp={() => setComparing(false)}
								onBlur={() => setComparing(false)}
							>
								<SplitSquareHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
								{comparing ? "Showing the original" : "Hold to see the original"}
							</Button>
						)}
					</div>
				</>
			)}
		</div>
	)
}
