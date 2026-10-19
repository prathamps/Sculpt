"use client"

import { Button } from "@/components/ui/button"
import { FileCard } from "@/features/media/FileCard"
import { Project } from "@/types"
import { useRouter } from "next/navigation"
import { useRovingGrid } from "@/hooks/useRovingGrid"
import {
	PlusIcon,
	FolderIcon,
	
	Grid2X2,
	ListIcon,
	SlidersHorizontal,
	
	FileImageIcon,
	
	ClockIcon,
	
	X,
	Search,
	Loader2,
} from "lucide-react"
import { useState, useEffect, useCallback } from "react"
import { cn } from "@/lib/utils"
import {
	DropdownMenu,
	DropdownMenuContent,
	
	DropdownMenuCheckboxItem,
	
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { UserAvatar } from "@/components/UserAvatar"
import { FolderBrowser } from "@/features/media/FolderBrowser"
import { SelectionToolbar } from "@/features/media/SelectionToolbar"
import { FolderNode } from "@/features/media/useProjectFolders"
import { useProjectMedia } from "@/features/media/useProjectMedia"
import { useDebouncedValue } from "@/hooks/useDebouncedValue"
import { MediaFileType, MediaSort } from "@/features/media/media-list"
import { LoadMoreTrigger } from "@/components/LoadMoreTrigger"

interface ProjectContentViewProps {
	project: Project | null
	mediaRevision: number
	onUploadClick: () => void
	onProjectChanged: () => void
	currentFolderId: string | null
	onNavigateFolder: (folderId: string | null) => void
	folders: FolderNode[]
	onFoldersChanged: () => void
	canEdit: boolean
}

const FILE_TYPE_LABELS: Record<MediaFileType, string> = {
	all: "All files",
	image: "Images only",
	video: "Videos only",
	pdf: "PDFs only",
	model: "3D models only",
}

const SEARCH_DEBOUNCE_MS = 250

export function ProjectContentView({
	project,
	mediaRevision,
	onUploadClick,
	onProjectChanged,
	currentFolderId,
	onNavigateFolder,
	folders,
	onFoldersChanged,
	canEdit,
}: ProjectContentViewProps) {
	const router = useRouter()
	const [viewMode, setViewMode] = useState<"grid" | "list">("grid")
	const [fileType, setFileType] = useState<MediaFileType>("all")
	const [sortBy, setSortBy] = useState<MediaSort>("newest")
	const [searchQuery, setSearchQuery] = useState("")
	const [showFilterBar, setShowFilterBar] = useState(false)
	const [selectedIds, setSelectedIds] = useState<string[]>([])
	const debouncedSearch = useDebouncedValue(searchQuery, SEARCH_DEBOUNCE_MS)

	const media = useProjectMedia(
		project?.id ?? null,
		{
			folderId: currentFolderId,
			search: debouncedSearch,
			fileType,
			sort: sortBy,
		},
		mediaRevision
	)
	const files = media.assets
	const fileTypeCount = media.counts
	const { refresh: refreshMedia, loadMore } = media

	const handleMediaChanged = useCallback(() => {
		void refreshMedia()
		onProjectChanged()
	}, [refreshMedia, onProjectChanged])

	const handleLoadMore = useCallback(() => {
		void loadMore()
	}, [loadMore])

	useEffect(() => {
		setSelectedIds([])
	}, [currentFolderId, project?.id])

	const toggleSelected = (assetId: string) => {
		setSelectedIds((ids) =>
			ids.includes(assetId)
				? ids.filter((id) => id !== assetId)
				: [...ids, assetId]
		)
	}

	const clearSelection = () => setSelectedIds([])

	const { getItemProps } = useRovingGrid<HTMLDivElement>({
		itemCount: files.length,
		onActivate: (index) => {
			const file = files[index]
			if (file && project) {
				router.push(`/project/${project.id}/asset/${file.id}`)
			}
		},
	})

	if (!project) {
		return (
			<div className="flex flex-1 items-center justify-center p-8">
				<div className="flex w-full max-w-md flex-col items-center justify-center rounded-lg border border-dashed border-border bg-card/50 p-12 text-center">
					<FolderIcon className="h-12 w-12 text-muted-foreground/50" aria-hidden="true" />
					<h2 className="mt-4 text-xl font-medium">No project selected</h2>
					<p className="mt-2 text-sm text-muted-foreground">
						Select a project from the sidebar or create a new one.
					</p>
				</div>
			</div>
		)
	}

	return (
		<main className="flex-1 overflow-y-auto p-5 md:p-6">
			<div className="mb-6 flex flex-col gap-4 border-b border-border/30 pb-4 sm:flex-row sm:items-center sm:justify-between">
				<div>
					<h1 className="text-xl font-semibold text-foreground md:text-2xl">
						{project.name}
					</h1>
					<div className="mt-1 flex items-center">
						<div className="flex -space-x-2 overflow-hidden">
							{project.members.slice(0, 5).map((member) => (
								<UserAvatar
									key={member.user.id}
									className="h-6 w-6 border-2 border-background"
									fallbackClassName="text-xs"
									name={member.user.name}
									email={member.user.email}
									avatarUrl={member.user.avatarUrl}
								/>
							))}
							{project.members.length > 5 && (
								<div className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-background bg-muted text-xs">
									+{project.members.length - 5}
								</div>
							)}
						</div>
						<span className="ml-2 text-xs text-muted-foreground">
							{project.members.length} member
							{project.members.length !== 1 && "s"}
						</span>
					</div>
				</div>
				<div className="flex items-center gap-3">
					<div className="flex items-center rounded-md border border-border/40 bg-background p-0.5">
						<button
							className={cn(
								"flex h-7 w-7 items-center justify-center rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
								viewMode === "grid"
									? "bg-card text-foreground"
									: "text-muted-foreground hover:text-foreground"
							)}
							onClick={() => setViewMode("grid")}
							aria-label="Grid view"
							aria-pressed={viewMode === "grid"}
						>
							<Grid2X2 className="h-4 w-4" aria-hidden="true" />
						</button>
						<button
							className={cn(
								"flex h-7 w-7 items-center justify-center rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
								viewMode === "list"
									? "bg-card text-foreground"
									: "text-muted-foreground hover:text-foreground"
							)}
							onClick={() => setViewMode("list")}
							aria-label="List view"
							aria-pressed={viewMode === "list"}
						>
							<ListIcon className="h-4 w-4" aria-hidden="true" />
						</button>
					</div>
					<Button
						variant={showFilterBar ? "default" : "outline"}
						size="sm"
						className={cn(
							"h-7 gap-1",
							showFilterBar &&
								"bg-primary text-primary-foreground hover:bg-primary/90"
						)}
						onClick={() => setShowFilterBar(!showFilterBar)}
					>
						<SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
						<span className="text-xs">Filter</span>
					</Button>
					<Button
						size="sm"
						className="h-7 gap-1 bg-primary hover:bg-primary/90 text-primary-foreground"
						onClick={onUploadClick}
					>
						<PlusIcon className="h-3.5 w-3.5" aria-hidden="true" />
						<span className="text-xs">Upload</span>
					</Button>
				</div>
			</div>

			{showFilterBar && (
				<div className="mb-4 rounded-md border border-border/50 bg-card/50 p-3">
					<div className="flex flex-wrap items-center gap-3">
						<div className="relative flex-1 min-w-[200px]">
							<Search className="absolute left-2 top-2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
							<Input
								placeholder="Search files..."
								aria-label="Search files"
								value={searchQuery}
								onChange={(e) => setSearchQuery(e.target.value)}
								className="pl-8 h-8 bg-background/70"
							/>
							{searchQuery && (
								<Button
									variant="ghost"
									size="icon"
									className="absolute right-1 top-1 h-6 w-6 text-muted-foreground hover:text-primary"
									onClick={() => setSearchQuery("")}
									aria-label="Clear search"
								>
									<X className="h-3.5 w-3.5" aria-hidden="true" />
								</Button>
							)}
						</div>

						<DropdownMenu>
							<DropdownMenuTrigger asChild>
								<Button
									variant="outline"
									size="sm"
									className="h-8 gap-1.5 px-3 hover:text-primary"
								>
									<FileImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
									<span className="text-xs">{FILE_TYPE_LABELS[fileType]}</span>
								</Button>
							</DropdownMenuTrigger>
							<DropdownMenuContent align="end" className="w-40">
								<DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
									File Type
								</DropdownMenuLabel>
								<DropdownMenuSeparator />
								<DropdownMenuCheckboxItem
									checked={fileType === "all"}
									onCheckedChange={() => setFileType("all")}
									className="text-xs"
								>
									All files ({fileTypeCount.total})
								</DropdownMenuCheckboxItem>
								<DropdownMenuCheckboxItem
									checked={fileType === "image"}
									onCheckedChange={() => setFileType("image")}
									className="text-xs"
								>
									Images only ({fileTypeCount.images})
								</DropdownMenuCheckboxItem>
								<DropdownMenuCheckboxItem
									checked={fileType === "video"}
									onCheckedChange={() => setFileType("video")}
									className="text-xs"
								>
									Videos only ({fileTypeCount.videos})
								</DropdownMenuCheckboxItem>
								<DropdownMenuCheckboxItem
									checked={fileType === "pdf"}
									onCheckedChange={() => setFileType("pdf")}
									className="text-xs"
								>
									PDFs only ({fileTypeCount.pdfs})
								</DropdownMenuCheckboxItem>
								<DropdownMenuCheckboxItem
									checked={fileType === "model"}
									onCheckedChange={() => setFileType("model")}
									className="text-xs"
								>
									3D models only ({fileTypeCount.models})
								</DropdownMenuCheckboxItem>
							</DropdownMenuContent>
						</DropdownMenu>

						<DropdownMenu>
							<DropdownMenuTrigger asChild>
								<Button
									variant="outline"
									size="sm"
									className="h-8 gap-1.5 px-3 hover:text-primary"
								>
									<ClockIcon className="h-3.5 w-3.5" aria-hidden="true" />
									<span className="text-xs">
										{sortBy === "newest"
											? "Newest first"
											: sortBy === "oldest"
											? "Oldest first"
											: sortBy === "a-z"
											? "A to Z"
											: "Z to A"}
									</span>
								</Button>
							</DropdownMenuTrigger>
							<DropdownMenuContent align="end" className="w-40">
								<DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
									Sort By
								</DropdownMenuLabel>
								<DropdownMenuSeparator />
								<DropdownMenuCheckboxItem
									checked={sortBy === "newest"}
									onCheckedChange={() => setSortBy("newest")}
									className="text-xs"
								>
									Newest first
								</DropdownMenuCheckboxItem>
								<DropdownMenuCheckboxItem
									checked={sortBy === "oldest"}
									onCheckedChange={() => setSortBy("oldest")}
									className="text-xs"
								>
									Oldest first
								</DropdownMenuCheckboxItem>
								<DropdownMenuSeparator />
								<DropdownMenuCheckboxItem
									checked={sortBy === "a-z"}
									onCheckedChange={() => setSortBy("a-z")}
									className="text-xs"
								>
									Name (A to Z)
								</DropdownMenuCheckboxItem>
								<DropdownMenuCheckboxItem
									checked={sortBy === "z-a"}
									onCheckedChange={() => setSortBy("z-a")}
									className="text-xs"
								>
									Name (Z to A)
								</DropdownMenuCheckboxItem>
							</DropdownMenuContent>
						</DropdownMenu>

						{(searchQuery || fileType !== "all" || sortBy !== "newest") && (
							<Button
								variant="ghost"
								size="sm"
								className="h-8 text-xs text-muted-foreground hover:text-primary"
								onClick={() => {
									setSearchQuery("")
									setFileType("all")
									setSortBy("newest")
								}}
							>
								Reset filters
							</Button>
						)}
					</div>
				</div>
			)}

			<FolderBrowser
				projectId={project.id}
				folders={folders}
				currentFolderId={currentFolderId}
				onNavigate={onNavigateFolder}
				onFoldersChanged={onFoldersChanged}
				canEdit={canEdit}
			/>

			{canEdit && selectedIds.length > 0 && (
				<SelectionToolbar
					projectId={project.id}
					selectedIds={selectedIds}
					folders={folders}
					currentFolderId={currentFolderId}
					onClear={clearSelection}
					onChanged={handleMediaChanged}
				/>
			)}

			<div className="flex items-center justify-between pb-4">
				<h3 className="text-sm font-medium" aria-live="polite">
					{media.total} file
					{media.total !== 1 && "s"}
					{fileTypeCount.total !== media.total &&
						` (filtered from ${fileTypeCount.total})`}
				</h3>
			</div>

			{media.isLoading && files.length === 0 ? (
				<div className="flex items-center justify-center p-12">
					<Loader2
						className="h-6 w-6 animate-spin text-muted-foreground"
						aria-hidden="true"
					/>
					<span className="sr-only">Loading files</span>
				</div>
			) : media.error && files.length === 0 ? (
				<div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-card/50 p-12 text-center">
					<p className="text-sm text-destructive">{media.error}</p>
					<Button
						variant="outline"
						className="mt-4"
						onClick={() => void refreshMedia()}
					>
						Try again
					</Button>
				</div>
			) : fileTypeCount.total > 0 ? (
				<>
					{files.length > 0 ? (
						<>
							<div
								role="list"
								aria-label="Project files"
								className={cn(
									"grid gap-4",
									viewMode === "grid"
										? "grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
										: "grid-cols-1"
								)}
							>
								{files.map((image, index) => (
									<div
										key={image.id}
										role="listitem"
										aria-label={image.name}
										className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
										{...getItemProps(index)}
									>
										<FileCard
											file={image}
											projectId={project.id}
											onProjectChanged={handleMediaChanged}
											viewMode={viewMode}
											linkTabIndex={-1}
											folders={folders}
											canEdit={canEdit}
											isSelected={selectedIds.includes(image.id)}
											onToggleSelected={
												canEdit ? () => toggleSelected(image.id) : undefined
											}
										/>
									</div>
								))}
							</div>
							{media.hasMore && (
								<LoadMoreTrigger
									onLoadMore={handleLoadMore}
									isLoading={media.isLoadingMore}
									label="Load more files"
								/>
							)}
						</>
					) : (
						<div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-card/50 p-12 text-center">
							<div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted/60">
								<Search className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
							</div>
							<h2 className="mt-4 text-lg font-medium">
								No files match your filters
							</h2>
							<p className="mt-2 max-w-md text-sm text-muted-foreground">
								Try adjusting your search or filter criteria to find what you&apos;re
								looking for.
							</p>
							<Button
								variant="outline"
								onClick={() => {
									setSearchQuery("")
									setFileType("all")
									setSortBy("newest")
								}}
								className="mt-6 hover:text-primary hover:border-primary"
							>
								Clear all filters
							</Button>
						</div>
					)}
				</>
			) : (
				<div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-card/50 p-12 text-center">
					<div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
						<PlusIcon className="h-6 w-6" aria-hidden="true" />
					</div>
					<h2 className="mt-4 text-lg font-medium">No files yet</h2>
					<p className="mt-2 max-w-md text-sm text-muted-foreground">
						Upload your first file to start working on this project.
					</p>
					<Button
						onClick={onUploadClick}
						className="mt-6 bg-primary hover:bg-primary/90 text-primary-foreground"
					>
						<PlusIcon className="mr-2 h-4 w-4" aria-hidden="true" />
						Upload File
					</Button>
				</div>
			)}
		</main>
	)
}
