"use client"

import { ReactNode, useState } from "react"
import { ArrowDown, ArrowUp, BookmarkPlus, BookOpen, ChevronDown, Loader2, Trash2, Wand2, X } from "lucide-react"
import { toast } from "sonner"
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { api } from "@/lib/api"
import { describeError } from "@/lib/errors"
import { cn } from "@/lib/utils"
import { AssetVersion, EditableMediaType, Proposal } from "@/types"
import { ParamInput } from "./ParamInput"
import { isPreviewable, timelineSummary } from "./edit-preview"
import { EditDraft } from "./useEditDraft"
import { useRecipes } from "./useRecipes"

interface EditPanelProps {
	draft: EditDraft
	version: AssetVersion
	projectId: string
	mediaType: EditableMediaType
	playheadSeconds?: number | null
	preview?: ReactNode
	onClose: () => void
	onProposed: (proposal: Proposal) => void
	className?: string
}

export function EditPanel({ draft, version, projectId, mediaType, playheadSeconds, preview, onClose, onProposed, className }: EditPanelProps) {
	const { recipes, refresh: refreshRecipes } = useRecipes(projectId, mediaType)
	const [savingRecipe, setSavingRecipe] = useState(false)
	const [submitting, setSubmitting] = useState(false)
	const { steps, selected, selectedOperation, selectedFields, incomplete } = draft
	const ready = steps.length > 0 && incomplete.length === 0
	const summary = mediaType === "VIDEO" ? timelineSummary(steps, version.duration ?? null) : null
	const unpreviewed = mediaType === "MODEL" ? 0 : steps.filter((step) => !isPreviewable(step)).length

	const saveRecipe = async () => {
		setSavingRecipe(true)
		try {
			await api.post(`/api/projects/${projectId}/recipes`, {
				name: (draft.effectiveTitle || "Quick edit").slice(0, 80),
				mediaType,
				steps: draft.payloadSteps(),
			})
			toast.success("Saved as a recipe. Apply it to other files from the project view.")
			await refreshRecipes()
		} catch (reason) {
			toast.error(describeError(reason, "Could not save the recipe."))
		} finally {
			setSavingRecipe(false)
		}
	}

	const submit = async () => {
		setSubmitting(true)
		try {
			const proposal = await api.post<Proposal>(`/api/assets/versions/${version.id}/proposals`, {
				title: draft.effectiveTitle.slice(0, 120) || "Quick edit",
				steps: draft.payloadSteps(),
			})
			toast.success("Rendering your proposal. It appears under Proposed edits when it is ready.")
			draft.reset()
			onProposed(proposal)
		} catch (reason) {
			toast.error(describeError(reason, "Could not propose the edit."))
		} finally {
			setSubmitting(false)
		}
	}

	return (
		<aside aria-label="Quick edit" className={cn("flex min-h-0 flex-col border-border bg-card text-card-foreground", className)}>
			<header className="flex items-center gap-2 border-b border-border px-4 py-3">
				<Wand2 className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
				<div className="min-w-0 flex-1">
					<h2 className="text-sm font-semibold leading-tight">Quick edit</h2>
					<p className="truncate text-xs text-muted-foreground">Proposes a new version of {version.versionName}</p>
				</div>
				<Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label="Close quick edit" onClick={onClose}>
					<X className="h-4 w-4" aria-hidden="true" />
				</Button>
			</header>

			<div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
				{preview}

				<section aria-labelledby="edit-tools-heading" className="space-y-2">
					<div className="flex items-center justify-between">
						<h3 id="edit-tools-heading" className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
							Add a step
						</h3>
						{recipes.length > 0 && (
							<DropdownMenu>
								<DropdownMenuTrigger asChild>
									<Button type="button" size="sm" variant="ghost" className="h-7 gap-1 px-2 text-xs">
										<BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
										Recipes
									</Button>
								</DropdownMenuTrigger>
								<DropdownMenuContent align="end" className="w-56">
									{recipes.map((recipe) => (
										<DropdownMenuItem key={recipe.id} onSelect={() => draft.loadRecipe(recipe)}>
											{recipe.name}
										</DropdownMenuItem>
									))}
								</DropdownMenuContent>
							</DropdownMenu>
						)}
					</div>
					{draft.error ? (
						<p className="text-xs text-destructive">{describeError(draft.error, "Could not load the edit operations.")}</p>
					) : draft.operations.length === 0 ? (
						<Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Loading tools" />
					) : (
						<div className="grid grid-cols-2 gap-1.5">
							{draft.operations.map((operation) => (
								<Button
									key={operation.id}
									type="button"
									variant="outline"
									size="sm"
									title={operation.summary}
									className="h-auto min-h-8 justify-start whitespace-normal px-2.5 py-1.5 text-left text-xs font-normal"
									disabled={!draft.canAdd(operation)}
									onClick={() => draft.addStep(operation, { duration: version.duration ?? null, playhead: playheadSeconds ?? null })}
								>
									{operation.title}
								</Button>
							))}
						</div>
					)}
				</section>

				<section aria-labelledby="edit-steps-heading" className="space-y-2">
					<h3 id="edit-steps-heading" className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
						Steps{steps.length > 0 ? ` (${steps.length})` : ""}
					</h3>
					{steps.length === 0 ? (
						<p className="rounded-md border border-dashed border-border p-3 text-xs text-muted-foreground">
							Pick a tool above. Steps apply in order, and nothing changes until an editor accepts the proposal.
						</p>
					) : (
						<ol className="space-y-1.5">
							{steps.map((step, index) => {
								const open = step.key === selected?.key
								return (
									<li key={step.key} className={cn("rounded-md border", open ? "border-primary/60 bg-primary/5" : "border-border")}>
										<div className="flex items-center gap-0.5 py-0.5 pl-1 pr-1">
											<button
												type="button"
												className="flex min-w-0 flex-1 items-center gap-1.5 rounded px-1.5 py-1 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
												aria-expanded={open}
												onClick={() => draft.toggleSelected(step.key)}
											>
												<ChevronDown className={cn("h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform", !open && "-rotate-90")} aria-hidden="true" />
												<span className="truncate">
													{index + 1}. {draft.titleOf(step)}
												</span>
											</button>
											<Button type="button" variant="ghost" size="icon" className="h-7 w-7" aria-label={`Move step ${index + 1} up`} disabled={index === 0} onClick={() => draft.move(index, -1)}>
												<ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
											</Button>
											<Button type="button" variant="ghost" size="icon" className="h-7 w-7" aria-label={`Move step ${index + 1} down`} disabled={index === steps.length - 1} onClick={() => draft.move(index, 1)}>
												<ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
											</Button>
											<Button type="button" variant="ghost" size="icon" className="h-7 w-7" aria-label={`Remove step ${index + 1}`} onClick={() => draft.remove(step.key)}>
												<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
											</Button>
										</div>
										{open && selectedOperation && (
											<div className="space-y-3 border-t border-border/60 px-3 pb-3 pt-2">
												<p className="text-xs text-muted-foreground">{selectedOperation.summary}</p>
												{selectedFields.map((field) => (
													<ParamInput
														key={field.key}
														idPrefix={step.key}
														field={field}
														value={step.params[field.key]}
														playheadSeconds={mediaType === "VIDEO" && !draft.timelineChangesBeforeSelected ? playheadSeconds : null}
														onChange={(value) => draft.updateSelected({ ...step.params, [field.key]: value })}
													/>
												))}
											</div>
										)}
									</li>
								)
							})}
						</ol>
					)}
					{summary && <p className="text-xs text-muted-foreground">Result: {summary}</p>}
					{unpreviewed > 0 && (
						<p className="text-xs text-muted-foreground">
							{unpreviewed === 1 ? "One step is" : `${unpreviewed} steps are`} not previewed here; the render applies them.
						</p>
					)}
					{mediaType === "MODEL" && steps.length > 0 && (
						<p className="text-xs text-muted-foreground">3D edits are not previewed live. Render the proposal to inspect the result in 3D.</p>
					)}
				</section>
			</div>

			<footer className="space-y-2 border-t border-border px-4 py-3">
				<div className="space-y-1">
					<Label htmlFor="edit-title" className="text-xs font-medium">
						Title
					</Label>
					<Input
						id="edit-title"
						className="h-8"
						maxLength={120}
						placeholder="What this edit does"
						value={draft.effectiveTitle}
						onChange={(event) => draft.renameTo(event.target.value)}
					/>
				</div>
				{incomplete[0] && (
					<p className="text-xs text-destructive" role="status">
						{incomplete[0]}
					</p>
				)}
				<div className="flex gap-2">
					<Button type="button" variant="outline" size="icon" className="h-9 w-9 shrink-0" aria-label="Save as recipe" title="Save as recipe" onClick={saveRecipe} disabled={savingRecipe || !ready}>
						{savingRecipe ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <BookmarkPlus className="h-4 w-4" aria-hidden="true" />}
					</Button>
					<Button type="button" className="h-9 flex-1" onClick={submit} disabled={submitting || !ready}>
						{submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
						Render proposal
					</Button>
				</div>
			</footer>
		</aside>
	)
}
