"use client"

import dynamic from "next/dynamic"
import { useEffect, useState } from "react"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { ImageDiffMode, ImageDiffView } from "@/features/compare/ImageDiffView"
import { mediaUrl } from "@/lib/utils"
import { AssetVersion, Proposal } from "@/types"

const ModelAnnotationCanvas = dynamic(
	() => import("@/features/model/ModelAnnotationCanvas").then((mod) => mod.ModelAnnotationCanvas),
	{ ssr: false }
)

const IMAGE_MODES: { mode: ImageDiffMode; label: string }[] = [
	{ mode: "swipe", label: "Swipe" },
	{ mode: "onion", label: "Onion skin" },
	{ mode: "difference", label: "Difference" },
]

export const proposalAsVersion = (proposal: Proposal, base: AssetVersion): AssetVersion => ({
	...base,
	id: proposal.id,
	url: proposal.url ?? base.url,
	proxyUrl: null,
	proxyLowUrl: null,
	thumbnailUrl: proposal.thumbnailUrl,
	versionName: proposal.title,
	duration: proposal.duration,
})

const ASPECT_TOLERANCE = 0.01

const aspectOf = (src: string): Promise<number | null> =>
	new Promise((resolve) => {
		const image = new window.Image()
		image.onload = () => resolve(image.naturalHeight ? image.naturalWidth / image.naturalHeight : null)
		image.onerror = () => resolve(null)
		image.src = src
	})

export const sameShape = (before: number | null, after: number | null): boolean =>
	before !== null && after !== null && Math.abs(before - after) / before <= ASPECT_TOLERANCE

const REFRAMING_OPERATIONS = /\.(crop|rotate|resize)$/

export const reframes = (proposal: Pick<Proposal, "recipe">): boolean =>
	(proposal.recipe?.steps ?? []).some((step) => REFRAMING_OPERATIONS.test(step.op))

function SideBySide({ before, after, afterLabel }: { before: string; after: string; afterLabel: string }) {
	return (
		<div className="grid h-full grid-cols-1 gap-2 p-2 sm:grid-cols-2">
			{[
				{ src: before, label: "Current" },
				{ src: after, label: afterLabel },
			].map((side) => (
				<figure key={side.label} className="flex min-h-0 flex-col items-center gap-1">
					<img src={side.src} alt={side.label} className="max-h-[52dvh] w-full object-contain" />
					<figcaption className="text-xs text-muted-foreground">{side.label}</figcaption>
				</figure>
			))}
		</div>
	)
}

interface ProposalPreviewDialogProps {
	proposal: Proposal | null
	baseVersion: AssetVersion
	onClose: () => void
	actions?: React.ReactNode
}

export function ProposalPreviewDialog({ proposal, baseVersion, onClose, actions }: ProposalPreviewDialogProps) {
	const [mode, setMode] = useState<ImageDiffMode>("swipe")
	const [shapesMatch, setShapesMatch] = useState(true)
	const url = proposal?.url ? mediaUrl(proposal.url) : null
	const baseUrl = mediaUrl(baseVersion.proxyUrl || baseVersion.url)
	const isImage = proposal?.mediaType === "IMAGE"

	useEffect(() => {
		if (!url || !isImage) return
		let cancelled = false
		setShapesMatch(!proposal || !reframes(proposal))
		if (proposal && reframes(proposal)) return
		void Promise.all([aspectOf(baseUrl), aspectOf(url)]).then(([before, after]) => {
			if (!cancelled) setShapesMatch(sameShape(before, after))
		})
		return () => {
			cancelled = true
		}
	}, [url, baseUrl, isImage, proposal])

	return (
		<Dialog open={!!proposal} onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="flex max-h-[92dvh] w-[calc(100vw-2rem)] max-w-5xl sm:max-w-5xl flex-col gap-4 overflow-hidden p-4 sm:p-6">
				<DialogHeader>
					<DialogTitle>{proposal?.title}</DialogTitle>
					<DialogDescription>
						Proposed edit of {baseVersion.versionName}
						{isImage && shapesMatch ? ". Swipe to compare the current version with the proposal." : "."}
					</DialogDescription>
				</DialogHeader>
				<div className="relative min-h-64 flex-1 overflow-hidden rounded-md border border-border bg-muted/20">
					{proposal && url && isImage && shapesMatch && (
						<ImageDiffView before={baseVersion} after={proposalAsVersion(proposal, baseVersion)} mode={mode} />
					)}
					{proposal && url && isImage && !shapesMatch && <SideBySide before={baseUrl} after={url} afterLabel={proposal.title} />}
					{proposal && url && proposal.mediaType === "VIDEO" && (
						<video src={url} controls playsInline className="h-full max-h-[60dvh] w-full bg-muted object-contain" aria-label={`Proposed edit: ${proposal.title}`} />
					)}
					{proposal && url && proposal.mediaType === "MODEL" && (
						<div className="h-[60dvh]">
							<ModelAnnotationCanvas modelUrl={url} canComment={false} pins={[]} fileName={proposal.title} />
						</div>
					)}
				</div>
				<DialogFooter className="flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
					{isImage && shapesMatch ? (
						<div role="group" aria-label="Comparison mode" className="flex gap-1">
							{IMAGE_MODES.map((option) => (
								<Button key={option.mode} type="button" size="sm" variant={mode === option.mode ? "default" : "outline"} aria-pressed={mode === option.mode} onClick={() => setMode(option.mode)}>
									{option.label}
								</Button>
							))}
						</div>
					) : (
						<span />
					)}
					<div className="flex gap-2">{actions}</div>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	)
}
