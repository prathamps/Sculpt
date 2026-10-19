"use client"

import { useState } from "react"
import { FolderInputIcon, Trash2Icon, Wand2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ConfirmationModal } from "@/components/ConfirmationModal"
import { FolderNode } from "@/features/media/useProjectFolders"
import { api } from "@/lib/api"
import { describeError } from "@/lib/errors"
import { toast } from "sonner"
import { useRecipes } from "@/features/edits/useRecipes"
import { Recipe } from "@/types"

interface SelectionToolbarProps {
	projectId: string
	selectedIds: string[]
	folders: FolderNode[]
	currentFolderId: string | null
	onClear: () => void
	onChanged: () => void
}

export function SelectionToolbar({
	projectId,
	selectedIds,
	folders,
	currentFolderId,
	onClear,
	onChanged,
}: SelectionToolbarProps) {
	const [isConfirmingDelete, setConfirmingDelete] = useState(false)
	const [isWorking, setIsWorking] = useState(false)

	const [recipeMenuOpen, setRecipeMenuOpen] = useState(false)
	const { recipes } = useRecipes(projectId, null, recipeMenuOpen)
	const count = selectedIds.length
	const label = `${count} file${count === 1 ? "" : "s"}`

	const moveSelected = async (folderId: string | null) => {
		setIsWorking(true)
		try {
			await api.patch(`/api/projects/${projectId}/assets/folder`, {
				assetIds: selectedIds,
				folderId,
			})
			toast.success(`Moved ${label}.`)
			onClear()
			onChanged()
		} catch (error) {
			toast.error(describeError(error, "Could not move the selected files."))
		} finally {
			setIsWorking(false)
		}
	}

	const applyRecipe = async (recipe: Recipe) => {
		setIsWorking(true)
		try {
			const result = await api.post<{ proposals: unknown[]; skipped: { assetId: string; reason: string }[] }>(
				`/api/projects/${projectId}/recipes/${recipe.id}/apply`,
				{ assetIds: selectedIds }
			)
			const skipped = result.skipped.length > 0 ? ` ${result.skipped.length} skipped (wrong type).` : ""
			toast.success(`Rendering ${result.proposals.length} proposal${result.proposals.length === 1 ? "" : "s"} from "${recipe.name}".${skipped}`)
			onClear()
		} catch (error) {
			toast.error(describeError(error, "Could not apply the recipe."))
		} finally {
			setIsWorking(false)
		}
	}

	const deleteSelected = async () => {
		setIsWorking(true)
		try {
			await api.post(`/api/projects/${projectId}/assets/delete`, {
				assetIds: selectedIds,
			})
			toast.success(`Deleted ${label}.`)
			setConfirmingDelete(false)
			onClear()
			onChanged()
		} catch (error) {
			toast.error(describeError(error, "Could not delete the selected files."))
		} finally {
			setIsWorking(false)
		}
	}

	return (
		<>
			<div
				role="region"
				aria-label={`${label} selected`}
				className="mb-4 flex flex-wrap items-center gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2"
			>
				<span className="text-sm font-medium">{label} selected</span>
				<div className="ml-auto flex items-center gap-2">
					<DropdownMenu open={recipeMenuOpen} onOpenChange={setRecipeMenuOpen}>
						<DropdownMenuTrigger asChild>
							<Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" disabled={isWorking}>
								<Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
								Apply recipe
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end" className="max-h-64 w-60 overflow-y-auto">
							{recipes.length === 0 ? (
								<DropdownMenuItem disabled>No recipes yet. Save one from Quick edit.</DropdownMenuItem>
							) : (
								recipes.map((recipe) => (
									<DropdownMenuItem key={recipe.id} onClick={() => applyRecipe(recipe)} className="flex flex-col items-start">
										<span>{recipe.name}</span>
										<span className="text-xs text-muted-foreground">{recipe.mediaType.toLowerCase()} · {recipe.steps.length} step{recipe.steps.length === 1 ? "" : "s"}</span>
									</DropdownMenuItem>
								))
							)}
						</DropdownMenuContent>
					</DropdownMenu>
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<Button
								variant="outline"
								size="sm"
								className="h-8 gap-1.5 text-xs"
								disabled={isWorking}
							>
								<FolderInputIcon className="h-3.5 w-3.5" aria-hidden="true" />
								Move to
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end" className="max-h-64 overflow-y-auto">
							<DropdownMenuItem
								disabled={currentFolderId === null}
								onClick={() => moveSelected(null)}
							>
								All files
							</DropdownMenuItem>
							{folders.map((folder) => (
								<DropdownMenuItem
									key={folder.id}
									disabled={folder.id === currentFolderId}
									onClick={() => moveSelected(folder.id)}
								>
									{folder.name}
								</DropdownMenuItem>
							))}
						</DropdownMenuContent>
					</DropdownMenu>
					<Button
						variant="outline"
						size="sm"
						className="h-8 gap-1.5 text-xs text-destructive hover:text-destructive"
						onClick={() => setConfirmingDelete(true)}
						disabled={isWorking}
					>
						<Trash2Icon className="h-3.5 w-3.5" aria-hidden="true" />
						Delete
					</Button>
					<Button
						variant="ghost"
						size="icon"
						className="h-8 w-8"
						onClick={onClear}
						aria-label="Clear selection"
					>
						<X className="h-3.5 w-3.5" aria-hidden="true" />
					</Button>
				</div>
			</div>

			<ConfirmationModal
				isOpen={isConfirmingDelete}
				onClose={() => setConfirmingDelete(false)}
				onConfirm={deleteSelected}
				title={`Delete ${label}`}
				description={`Delete ${label}? Every version, comment and annotation on them goes too. This cannot be undone.`}
				isConfirming={isWorking}
			/>
		</>
	)
}
