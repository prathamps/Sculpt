"use client"

import Link from "next/link"
import {
	PencilIcon,
	Trash2Icon,
	MoreHorizontal,
	ImageIcon,
	PlayIcon,
	Clock,
	ExternalLink,
	FileIcon,
	FileTextIcon,
	BoxIcon,
} from "lucide-react"
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Asset as File, MediaType } from "@/types"
import { useState } from "react"
import { RenameFileModal } from "./RenameFileModal"
import { cn, mediaUrl } from "@/lib/utils"
import { formatDistanceToNow } from "date-fns"
import { Card, CardContent } from "@/components/ui/card"
import { ThumbnailPlaceholder } from "./ThumbnailPlaceholder"
import { MoreVertical } from "lucide-react"
import { formatBytes } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { ConfirmationModal } from "@/components/ConfirmationModal"
import { Checkbox } from "@/components/ui/checkbox"
import { ReviewStatusBadge } from "@/features/review/ReviewPanel"
import { FolderNode } from "./useProjectFolders"
import {
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu"
import { FolderInputIcon } from "lucide-react"
import { api } from "@/lib/api"
import { describeError } from "@/lib/errors"
import { toast } from "sonner"

interface FileCardProps {
	file: File
	projectId: string
	onProjectChanged: () => void
	viewMode?: "grid" | "list"
	linkTabIndex?: number
	onRename?: (file: File) => void
	onDelete?: (file: File) => void
	folders?: FolderNode[]
	canEdit?: boolean
	isSelected?: boolean
	onToggleSelected?: () => void
}

interface ThumbnailProps {
	file: File
	mediaType: MediaType
	iconSize: string
	overlayIconSize: string
	zoomOnHover?: boolean
}

function CardThumbnail({
	file,
	mediaType,
	iconSize,
	overlayIconSize,
	zoomOnHover = false,
}: ThumbnailProps) {
	const [imageError, setImageError] = useState(false)
	const fileUrl =
		file.latestVersion?.url ??
		file.versions?.[0]?.url ??
		(file as unknown as { url?: string }).url
	const thumbnailUrl = file.latestVersion?.thumbnailUrl

	if (!fileUrl) {
		return (
			<div className="flex h-full w-full items-center justify-center">
				<FileIcon className={cn(iconSize, "text-muted-foreground")} aria-hidden="true" />
			</div>
		)
	}

	if (mediaType === "VIDEO") {
		return (
			<div className="relative h-full w-full">
				{thumbnailUrl && !imageError ? (
					<img
						src={mediaUrl(thumbnailUrl)}
						alt={file.name}
						className="h-full w-full object-cover"
						onError={() => setImageError(true)}
					/>
				) : (
					<video
						src={mediaUrl(file.latestVersion?.proxyUrl || fileUrl)}
						preload="metadata"
						muted
						playsInline
						aria-hidden="true"
						tabIndex={-1}
						className="pointer-events-none h-full w-full object-cover"
					/>
				)}
				<div className="absolute inset-0 flex items-center justify-center bg-black/40">
					<PlayIcon className={cn(overlayIconSize, "text-white")} aria-hidden="true" />
				</div>
			</div>
		)
	}

	if (mediaType === "MODEL") {
		if (thumbnailUrl && !imageError) {
			return (
				<div className="relative h-full w-full">
					<img
						src={mediaUrl(thumbnailUrl)}
						alt={file.name}
						className="h-full w-full object-cover"
						onError={() => setImageError(true)}
					/>
					<span className="absolute bottom-1.5 right-1.5 flex items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-medium text-white">
						<BoxIcon className="h-3 w-3" aria-hidden="true" />
						3D
					</span>
				</div>
			)
		}
		return (
			<div className="flex h-full w-full flex-col items-center justify-center gap-1">
				<BoxIcon className={cn(iconSize, "text-muted-foreground")} aria-hidden="true" />
				<span className="text-[10px] font-medium text-muted-foreground">3D</span>
			</div>
		)
	}

	if (mediaType === "PDF") {
		if (thumbnailUrl && !imageError) {
			return (
				<div className="relative h-full w-full">
					<img
						src={mediaUrl(thumbnailUrl)}
						alt={file.name}
						className="h-full w-full object-cover"
						onError={() => setImageError(true)}
					/>
					<span className="absolute bottom-1.5 right-1.5 flex items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-medium text-white">
						<FileTextIcon className="h-3 w-3" aria-hidden="true" />
						PDF
					</span>
				</div>
			)
		}
		return (
			<div className="flex h-full w-full flex-col items-center justify-center gap-1">
				<FileTextIcon className={cn(iconSize, "text-muted-foreground")} aria-hidden="true" />
				<span className="text-[10px] font-medium text-muted-foreground">PDF</span>
			</div>
		)
	}

	const previewUrl = thumbnailUrl || file.latestVersion?.proxyUrl || fileUrl

	if (imageError) return <ThumbnailPlaceholder iconSize={iconSize} />

	return (
		<img
			src={mediaUrl(previewUrl)}
			alt={file.name}
			className={cn(
				"h-full w-full object-cover",
				zoomOnHover && "transition-transform duration-200 group-hover:scale-105"
			)}
			onError={() => setImageError(true)}
		/>
	)
}

export function FileCard({
	file,
	projectId,
	onProjectChanged,
	viewMode = "grid",
	linkTabIndex,
	folders = [],
	canEdit = true,
	isSelected = false,
	onToggleSelected,
}: FileCardProps) {
	const [isRenameModalOpen, setRenameModalOpen] = useState(false)
	const [isConfirmingDelete, setConfirmingDelete] = useState(false)
	const [isDeleting, setIsDeleting] = useState(false)
	const mediaType: MediaType = file.latestVersion?.mediaType ?? "IMAGE"
	const reviewStatus = file.latestVersion?.reviewStatus
	const showReviewStatus = !!reviewStatus && reviewStatus !== "PENDING"
	const fileCreatedAt = new Date(file.createdAt)
	const formattedDate = formatDistanceToNow(fileCreatedAt, { addSuffix: true })
	const versionCount = file.versionCount ?? 1

	const handleDelete = async () => {
		setIsDeleting(true)
		try {
			await api.delete(`/api/assets/${file.id}`)
			toast.success(`Deleted "${file.name}".`)
			setConfirmingDelete(false)
			onProjectChanged()
		} catch (error) {
			toast.error(describeError(error, "Could not delete this file."))
		} finally {
			setIsDeleting(false)
		}
	}

	const selectionCheckbox = onToggleSelected && (
		<Checkbox
			checked={isSelected}
			onCheckedChange={onToggleSelected}
			onClick={(e) => e.stopPropagation()}
			aria-label={`Select ${file.name}`}
		/>
	)

	const moveToFolder = async (folderId: string | null) => {
		try {
			await api.patch(`/api/projects/${projectId}/assets/${file.id}/folder`, {
				folderId,
			})
			onProjectChanged()
		} catch (error) {
			toast.error(describeError(error, "Could not move this file."))
		}
	}

	const moveMenu = canEdit && folders.length > 0 && (
		<DropdownMenuSub>
			<DropdownMenuSubTrigger>
				<FolderInputIcon className="mr-2 h-4 w-4" aria-hidden="true" />
				Move to
			</DropdownMenuSubTrigger>
			<DropdownMenuSubContent className="max-h-64 overflow-y-auto">
				<DropdownMenuItem
					disabled={!file.folderId}
					onClick={() => moveToFolder(null)}
				>
					All files
				</DropdownMenuItem>
				{folders.map((folder) => (
					<DropdownMenuItem
						key={folder.id}
						disabled={folder.id === file.folderId}
						onClick={() => moveToFolder(folder.id)}
					>
						{folder.name}
					</DropdownMenuItem>
				))}
			</DropdownMenuSubContent>
		</DropdownMenuSub>
	)

	const deleteConfirmation = (
		<ConfirmationModal
			isOpen={isConfirmingDelete}
			onClose={() => setConfirmingDelete(false)}
			onConfirm={handleDelete}
			title="Delete file"
			description={`Delete "${file.name}"? This removes ${
				versionCount === 1 ? "its version" : `all ${versionCount} versions`
			}, every comment and annotation on it. This cannot be undone.`}
			isConfirming={isDeleting}
		/>
	)

	if (viewMode === "list") {
		return (
			<>
				<div
					className={cn(
						"group flex items-center justify-between rounded-md border bg-card p-3 transition-all hover:border-primary/40",
						isSelected ? "border-primary" : "border-border/40"
					)}
				>
					<div className="flex items-center gap-3 flex-1 min-w-0">
						{selectionCheckbox}
						<div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-md bg-muted/50">
							<CardThumbnail
								file={file}
								mediaType={mediaType}
								iconSize="h-6 w-6"
								overlayIconSize="h-4 w-4"
							/>
						</div>
						<div className="flex flex-col min-w-0">
							<h3 className="font-medium truncate pr-2" title={file.name}>
								{file.name}
							</h3>
							<div className="flex items-center text-xs text-muted-foreground gap-3">
								<span className="flex items-center gap-1">
									<Clock className="h-3 w-3" aria-hidden="true" />
									{formattedDate}
								</span>
								{file.size && <span>{formatBytes(file.size)}</span>}
								{showReviewStatus && (
									<ReviewStatusBadge
										status={reviewStatus}
										className="px-2 py-0.5 text-[10px]"
									/>
								)}
							</div>
						</div>
					</div>

					<div className="flex items-center gap-2">
						<Button
							asChild
							variant="ghost"
							size="icon"
							className="h-8 w-8 text-muted-foreground hover:text-primary"
						>
							<Link
								href={`/project/${projectId}/asset/${file.id}`}
								aria-label={`Open ${file.name}`}
								tabIndex={linkTabIndex}
							>
								<ExternalLink className="h-4 w-4" aria-hidden="true" />
							</Link>
						</Button>
						<DropdownMenu>
							<DropdownMenuTrigger asChild>
								<Button
									variant="ghost"
									size="icon"
									className="h-8 w-8 text-muted-foreground hover:text-primary"
									aria-label={`Actions for ${file.name}`}
								>
									<MoreHorizontal className="h-4 w-4" aria-hidden="true" />
								</Button>
							</DropdownMenuTrigger>
							<DropdownMenuContent align="end" className="w-52">
								<DropdownMenuItem onClick={() => setRenameModalOpen(true)}>
									<PencilIcon className="mr-2 h-4 w-4 text-primary/70" aria-hidden="true" />
									Rename
								</DropdownMenuItem>
								{moveMenu}
								<DropdownMenuItem asChild>
									<Link
										href={`/project/${projectId}/asset/${file.id}`}
										className="flex w-full cursor-default items-center"
									>
										<ImageIcon className="mr-2 h-4 w-4 text-primary/70" aria-hidden="true" />
										Open editor
									</Link>
								</DropdownMenuItem>
								<DropdownMenuSeparator />
								<DropdownMenuItem
									onClick={() => setConfirmingDelete(true)}
									className="text-destructive"
								>
									<Trash2Icon className="mr-2 h-4 w-4" aria-hidden="true" />
									Delete
								</DropdownMenuItem>
							</DropdownMenuContent>
						</DropdownMenu>
					</div>
				</div>
				<RenameFileModal
					isOpen={isRenameModalOpen}
					onClose={() => setRenameModalOpen(false)}
					file={file}
					onFileRenamed={onProjectChanged}
				/>
				{deleteConfirmation}
			</>
		)
	}

	return (
		<>
			<Card
				className={cn(
					"group relative gap-0 overflow-hidden bg-card py-0 hover:shadow-md",
					isSelected && "ring-2 ring-primary"
				)}
			>
				<Link
					href={`/project/${projectId}/asset/${file.id}`}
					tabIndex={linkTabIndex}
				>
					<div className="relative aspect-video overflow-hidden bg-muted">
						<CardThumbnail
							file={file}
							mediaType={mediaType}
							iconSize="h-10 w-10"
							overlayIconSize="h-8 w-8"
							zoomOnHover={mediaType === "IMAGE"}
						/>
						{showReviewStatus && (
							<ReviewStatusBadge
								status={reviewStatus}
								className="absolute left-1.5 top-1.5 z-10 bg-background/90 px-2 py-0.5 text-[10px]"
							/>
						)}
					</div>
				</Link>
				{selectionCheckbox && (
					<div
						className={cn(
							"absolute right-2 top-2 z-10 rounded bg-background/90 p-1 transition-opacity",
							isSelected
								? "opacity-100"
								: "opacity-0 focus-within:opacity-100 group-hover:opacity-100"
						)}
					>
						{selectionCheckbox}
					</div>
				)}
				<CardContent className="p-4">
					<div className="flex items-center justify-between">
						<div className="truncate">
							<Link
								href={`/project/${projectId}/asset/${file.id}`}
								tabIndex={linkTabIndex}
							>
								<h3 className="truncate font-medium group-hover:text-primary">
									{file.name}
								</h3>
							</Link>
							<div className="flex items-center gap-2 text-xs text-muted-foreground">
								<span>{formattedDate}</span>
								{file.size && <span>•</span>}
								{file.size && <span>{formatBytes(file.size)}</span>}
							</div>
						</div>
						<DropdownMenu>
							<DropdownMenuTrigger asChild>
								<Button
									variant="ghost"
									size="icon"
									className="h-8 w-8 text-muted-foreground hover:text-foreground"
									aria-label={`Actions for ${file.name}`}
								>
									<MoreVertical className="h-4 w-4" aria-hidden="true" />
								</Button>
							</DropdownMenuTrigger>
							<DropdownMenuContent align="end">
								<DropdownMenuItem onClick={() => setRenameModalOpen(true)}>
									<PencilIcon className="mr-2 h-4 w-4" aria-hidden="true" />
									Rename
								</DropdownMenuItem>
								{moveMenu}
								<DropdownMenuItem
									onClick={() => setConfirmingDelete(true)}
									className="text-destructive focus:text-destructive"
								>
									<Trash2Icon className="mr-2 h-4 w-4" aria-hidden="true" />
									Delete
								</DropdownMenuItem>
							</DropdownMenuContent>
						</DropdownMenu>
					</div>
				</CardContent>
			</Card>
			<RenameFileModal
				isOpen={isRenameModalOpen}
				onClose={() => setRenameModalOpen(false)}
				file={file}
				onFileRenamed={onProjectChanged}
			/>
			{deleteConfirmation}
		</>
	)
}
