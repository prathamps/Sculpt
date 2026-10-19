"use client"

import { useEffect, useState } from "react"
import { formatDistanceToNow } from "date-fns"
import { Bot, Check, Eye, Loader2, Wand2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ConfirmationModal } from "@/components/ConfirmationModal"
import { UserAvatar } from "@/components/UserAvatar"
import { cn, mediaUrl } from "@/lib/utils"
import { AssetVersion, Proposal, ProposalStatus } from "@/types"
import { ProposalPreviewDialog } from "./ProposalPreviewDialog"

const STATUS_LABELS: Record<ProposalStatus, string> = {
	RENDERING: "Rendering",
	READY: "Ready to review",
	FAILED: "Failed",
	ACCEPTED: "Accepted",
	DECLINED: "Declined",
}

const STATUS_STYLES: Record<ProposalStatus, string> = {
	RENDERING: "bg-muted text-muted-foreground",
	READY: "bg-primary/10 text-primary border border-primary/20",
	FAILED: "bg-destructive/10 text-destructive border border-destructive/20",
	ACCEPTED: "bg-primary/10 text-primary border border-primary/20",
	DECLINED: "bg-muted text-muted-foreground line-through",
}

interface ProposalsPanelProps {
	baseVersion: AssetVersion
	proposals: Proposal[]
	pendingId: string | null
	currentUserId: string | null
	canAccept: boolean
	onAccept: (proposal: Proposal) => void
	onDecline: (proposal: Proposal) => void
	onOpenVersion: (versionId: string) => void
}

const authorLabel = (proposal: Proposal): string => {
	if (proposal.agentRun) return `@${proposal.agentRun.agent.handle}`
	return proposal.author?.name ?? "Deleted account"
}

export function ProposalsPanel({
	baseVersion,
	proposals,
	pendingId,
	currentUserId,
	canAccept,
	onAccept,
	onDecline,
	onOpenVersion,
}: ProposalsPanelProps) {
	const [previewing, setPreviewing] = useState<Proposal | null>(null)
	const [declining, setDeclining] = useState<Proposal | null>(null)

	useEffect(() => {
		setPreviewing(null)
		setDeclining(null)
	}, [baseVersion.id])

	useEffect(() => {
		const stillOpen = (candidate: Proposal | null) =>
			!!candidate && proposals.some((proposal) => proposal.id === candidate.id && proposal.status !== "DECLINED" && proposal.status !== "ACCEPTED")
		if (previewing && !proposals.some((proposal) => proposal.id === previewing.id)) setPreviewing(null)
		if (declining && !stillOpen(declining)) setDeclining(null)
	}, [proposals, previewing, declining])

	if (proposals.length === 0) return null

	const accept = (proposal: Proposal) => {
		setPreviewing(null)
		onAccept(proposal)
	}

	const confirmDecline = () => {
		if (!declining) return
		const proposal = declining
		setDeclining(null)
		setPreviewing(null)
		onDecline(proposal)
	}

	const mayDecline = (proposal: Proposal) =>
		(canAccept || proposal.authorId === currentUserId) && ["RENDERING", "READY", "FAILED"].includes(proposal.status)

	const actionsFor = (proposal: Proposal, compact: boolean) => {
		const busy = pendingId === proposal.id
		return (
			<>
				{proposal.status === "READY" && canAccept && (
					<Button type="button" size="sm" className={compact ? "h-7 px-2 text-xs" : undefined} disabled={busy} onClick={() => accept(proposal)}>
						{busy ? <Loader2 className="mr-1 h-3 w-3 animate-spin" aria-hidden="true" /> : <Check className="mr-1 h-3 w-3" aria-hidden="true" />}
						Accept
					</Button>
				)}
				{mayDecline(proposal) && (
					<Button type="button" size="sm" variant="outline" className={compact ? "h-7 px-2 text-xs" : undefined} disabled={busy} onClick={() => setDeclining(proposal)}>
						<X className="mr-1 h-3 w-3" aria-hidden="true" />
						{proposal.authorId === currentUserId && !canAccept ? "Withdraw" : "Decline"}
					</Button>
				)}
			</>
		)
	}

	return (
		<section aria-label="Proposed edits" className="space-y-2 border-b border-border p-3">
			<h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
				<Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
				Proposed edits ({proposals.length})
			</h3>
			<ul className="space-y-2">
				{proposals.map((proposal) => (
					<li key={proposal.id} className="rounded-md border border-border bg-card p-2">
						<div className="flex gap-2">
							{proposal.thumbnailUrl ? (
								<img src={mediaUrl(proposal.thumbnailUrl)} alt="" className="h-12 w-16 shrink-0 rounded object-cover" />
							) : (
								<div className="flex h-12 w-16 shrink-0 items-center justify-center rounded bg-muted">
									{proposal.status === "RENDERING" ? (
										<Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden="true" />
									) : (
										<Wand2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
									)}
								</div>
							)}
							<div className="min-w-0 flex-1">
								<p className="truncate text-sm font-medium" title={proposal.title}>
									{proposal.title}
								</p>
								<p className="flex items-center gap-1 text-xs text-muted-foreground">
									{proposal.agentRun ? (
										<Bot className="h-3 w-3" aria-hidden="true" />
									) : (
										<UserAvatar name={proposal.author?.name} avatarUrl={proposal.author?.avatarUrl} className="h-4 w-4" fallbackClassName="text-[8px]" />
									)}
									<span className="truncate">{authorLabel(proposal)}</span>
									<span aria-hidden="true">·</span>
									<span className="shrink-0">{formatDistanceToNow(new Date(proposal.createdAt), { addSuffix: true })}</span>
								</p>
								<span className={cn("mt-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-medium", STATUS_STYLES[proposal.status])}>
									{STATUS_LABELS[proposal.status]}
								</span>
							</div>
						</div>
						{proposal.status === "FAILED" && proposal.failureReason && (
							<p className="mt-1 text-xs text-destructive">{proposal.failureReason}</p>
						)}
						<div className="mt-2 flex flex-wrap gap-1">
							{proposal.url && proposal.status !== "DECLINED" && (
								<Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setPreviewing(proposal)}>
									<Eye className="mr-1 h-3 w-3" aria-hidden="true" />
									Preview
								</Button>
							)}
							{proposal.status === "ACCEPTED" && proposal.acceptedVersionId && (
								<Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => onOpenVersion(proposal.acceptedVersionId as string)}>
									Open the new version
								</Button>
							)}
							{actionsFor(proposal, true)}
						</div>
					</li>
				))}
			</ul>
			<ConfirmationModal
				isOpen={!!declining}
				onClose={() => setDeclining(null)}
				onConfirm={confirmDecline}
				title={declining?.authorId === currentUserId && !canAccept ? "Withdraw this proposal?" : "Decline this proposal?"}
				description={`"${declining?.title ?? "This proposal"}" and its rendered file will be deleted. The current version is not affected.`}
				confirmText={declining?.authorId === currentUserId && !canAccept ? "Withdraw" : "Decline"}
			/>
			<ProposalPreviewDialog
				proposal={previewing}
				baseVersion={baseVersion}
				onClose={() => setPreviewing(null)}
				actions={previewing ? actionsFor(proposals.find((candidate) => candidate.id === previewing.id) ?? previewing, false) : null}
			/>
		</section>
	)
}
