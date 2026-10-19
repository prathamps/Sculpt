"use client"

import { useState } from "react"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
	UploadCloud,
	File as FileIcon,
	X,
	Loader2,
	AlertCircle,
	ChevronDown,
} from "lucide-react"
import { Progress } from "@/components/ui/progress"
import {
	captureThumbnail,
	getVideoDuration,
	thumbnailFileName,
	withMimeTypeTheApiCanMap,
} from "@/features/viewer/media-capture"
import {
	PreparedModelUpload,
	prepareModelUpload,
} from "@/features/model/model-capture"
import { isModelFile, needsGlbConversion } from "@/features/model/model-formats"
import {
	ACCEPTED_FORMAT_COUNT,
	ACCEPTED_FORMAT_GROUPS,
	FILE_INPUT_ACCEPT,
	MAX_UPLOAD_MB,
	isAcceptedUpload,
	isTooLargeToConvertInBrowser,
	isWithinUploadLimit,
	oversizedUploadMessage,
	rejectedUploadMessage,
	unconvertibleModelMessage,
} from "./upload-formats"
import { submitMediaUpload } from "./resumable-upload"
import { describeError } from "@/lib/errors"
import { cn } from "@/lib/utils"

const refuseUnconvertedModel = (
	file: File,
	prepared: PreparedModelUpload | null
): void => {
	if (!prepared || !needsGlbConversion(file) || prepared.glb) return
	throw new Error(
		prepared.failureReason
			? `${file.name} could not be converted for viewing: ${prepared.failureReason}. Try re-exporting it, or export to GLB directly.`
			: `${file.name} could not be converted for viewing. Try exporting it to GLB from your 3D tool.`
	)
}

interface AssetUploadModalProps {
	projectId: string | null
	isOpen: boolean
	onClose: () => void
	onUploadComplete: () => void
	assetId?: string
	folderId?: string | null
}

export function AssetUploadModal({
	projectId,
	isOpen,
	onClose,
	onUploadComplete,
	assetId,
	folderId = null,
}: AssetUploadModalProps) {
	const [files, setFiles] = useState<File[]>([])
	const [isUploading, setIsUploading] = useState(false)
	const [isPreparing, setIsPreparing] = useState(false)
	const [uploadProgress, setUploadProgress] = useState(0)
	const [error, setError] = useState("")
	const [isDraggingOver, setIsDraggingOver] = useState(false)

	const acceptSelection = (selectedFiles: File[]) => {
		if (selectedFiles.length > 0) {
			const wrongFormat = selectedFiles.filter((file) => !isAcceptedUpload(file))
			const tooLarge = selectedFiles.filter(
				(file) => isAcceptedUpload(file) && !isWithinUploadLimit(file)
			)
			const unconvertible = selectedFiles.filter(
				(file) =>
					isAcceptedUpload(file) &&
					isWithinUploadLimit(file) &&
					isTooLargeToConvertInBrowser(file)
			)
			const validFiles = selectedFiles.filter(
				(file) =>
					isAcceptedUpload(file) &&
					isWithinUploadLimit(file) &&
					!isTooLargeToConvertInBrowser(file)
			)

			setError(
				[
					rejectedUploadMessage(wrongFormat),
					oversizedUploadMessage(tooLarge),
					unconvertibleModelMessage(unconvertible),
				]
					.filter(Boolean)
					.join(" ")
			)

			if (assetId && validFiles.length > 1) {
				setFiles(validFiles.slice(0, 1))
				setError("Only one file can be uploaded as a new version.")
			} else {
				setFiles(validFiles)
			}
		}
	}

	const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
		if (e.target.files) acceptSelection(Array.from(e.target.files))
	}

	const handleDragOver = (e: React.DragEvent) => {
		e.preventDefault()
		if (!isUploading) setIsDraggingOver(true)
	}

	const handleDragLeave = (e: React.DragEvent) => {
		e.preventDefault()
		setIsDraggingOver(false)
	}

	const handleDrop = (e: React.DragEvent) => {
		e.preventDefault()
		setIsDraggingOver(false)
		if (isUploading) return
		acceptSelection(Array.from(e.dataTransfer.files))
	}

	const handleRemoveFile = (index: number) => {
		setFiles((prev) => prev.filter((_, i) => i !== index))
	}

	const handleUpload = async () => {
		if (files.length === 0 || (!projectId && !assetId)) {
			setError("Please select at least one file to upload.")
			return
		}
		setIsUploading(true)
		setIsPreparing(true)
		setError("")
		setUploadProgress(0)

		const formData = new FormData()

		try {
			let uploadPath: string
			let uploadField: string
			const mediaFiles: File[] = []

			const firstFile = files[0]
			if (assetId && firstFile) {
				const fileToUpload = withMimeTypeTheApiCanMap(firstFile)
				mediaFiles.push(fileToUpload)
				if (fileToUpload.type.startsWith("video/")) {
					const duration = await getVideoDuration(fileToUpload)
					if (duration != null) formData.append("duration", String(duration))
				}
				const prepared = isModelFile(fileToUpload)
					? await prepareModelUpload(fileToUpload)
					: null
				refuseUnconvertedModel(fileToUpload, prepared)
				const thumbnail = prepared
					? prepared.thumbnail
					: await captureThumbnail(fileToUpload)
				if (thumbnail) {
					formData.append("thumbnail", thumbnail, thumbnailFileName(thumbnail))
				}
				if (prepared?.glb) {
					formData.append("modelProxy", prepared.glb, "converted.glb")
				}

				uploadPath = `/api/assets/${assetId}/versions`
				uploadField = "image"
			} else {
				const filesMeta: {
					duration: number | null
					hasThumbnail: boolean
					hasModelProxy: boolean
				}[] = []
				for (const selected of files) {
					const file = withMimeTypeTheApiCanMap(selected)
					mediaFiles.push(file)
					const duration = file.type.startsWith("video/")
						? await getVideoDuration(file)
						: null
					const prepared = isModelFile(file)
						? await prepareModelUpload(file)
						: null
					refuseUnconvertedModel(file, prepared)
					const thumbnail = prepared
						? prepared.thumbnail
						: await captureThumbnail(file)
					if (thumbnail) {
						formData.append("thumbnails", thumbnail, thumbnailFileName(thumbnail))
					}
					if (prepared?.glb) {
						formData.append("modelProxies", prepared.glb, "converted.glb")
					}
					filesMeta.push({
						duration,
						hasThumbnail: !!thumbnail,
						hasModelProxy: !!prepared?.glb,
					})
				}
				formData.append("filesMeta", JSON.stringify(filesMeta))
				if (folderId) formData.append("folderId", folderId)

				uploadPath = `/api/projects/${projectId}/assets`
				uploadField = "images"
			}

			setIsPreparing(false)

			await submitMediaUpload({
				path: uploadPath,
				formData,
				field: uploadField,
				files: mediaFiles,
				target: assetId ? { assetId } : { projectId: projectId as string },
				onProgress: setUploadProgress,
			})

			onUploadComplete()
			onClose()
		} catch (uploadError) {
			setError(describeError(uploadError, "An error occurred during upload."))
			setUploadProgress(0)
		} finally {
			setIsPreparing(false)
			setIsUploading(false)
		}
	}

	const isVersionUpload = Boolean(assetId)
	const title = isVersionUpload ? "Upload New Version" : "Upload Files"
	const description = isVersionUpload
		? "Add a new version to your image."
		: "Add images, videos, PDFs or 3D models to your project."

	return (
		<Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
					<DialogDescription>{description}</DialogDescription>
				</DialogHeader>

				{isUploading ? (
					<div className="space-y-4 py-4">
						<div className="flex flex-col items-center justify-center text-center space-y-2">
							<Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden="true" />
							<h3 className="font-medium">
								{isPreparing ? "Preparing" : "Uploading"} {files.length} file
								{files.length !== 1 ? "s" : ""}
							</h3>
							<p className="text-sm text-muted-foreground">
								This may take a moment depending on the file size
							</p>
						</div>
						<Progress
							value={isPreparing ? undefined : uploadProgress}
							className="h-2 w-full bg-muted"
							aria-label={
								isPreparing ? "Preparing files" : `${uploadProgress}% uploaded`
							}
						/>
						<p className="text-xs text-center text-muted-foreground">
							{isPreparing
								? "Generating previews and converting formats in your browser"
								: `${uploadProgress}% uploaded`}
						</p>
					</div>
				) : (
					<>
						<div className="flex items-center justify-center w-full">
							<label
								htmlFor="dropzone-file"
								onDragOver={handleDragOver}
								onDragEnter={handleDragOver}
								onDragLeave={handleDragLeave}
								onDrop={handleDrop}
								className={cn(
									"flex flex-col items-center justify-center w-full h-52 border-2 border-dashed rounded-lg cursor-pointer transition-colors",
									isDraggingOver
										? "border-primary bg-primary/10"
										: "bg-muted/40 hover:bg-muted/60"
								)}
							>
								<div className="flex flex-col items-center justify-center gap-1.5 px-6 py-6 text-center">
									<UploadCloud className="mb-1 h-8 w-8 text-primary/80" aria-hidden="true" />
									<p className="text-sm text-foreground">
										<span className="font-semibold">Click to upload</span> or
										drag and drop
									</p>
									<p className="text-xs text-muted-foreground">
										Images, video, PDFs and 3D models
									</p>
									<p className="text-[11px] text-muted-foreground">
										Up to {MAX_UPLOAD_MB} MB per file
										{isVersionUpload ? " · one file per version" : ""}
									</p>
								</div>
								<Input
									id="dropzone-file"
									type="file"
									multiple={!isVersionUpload}
									className="hidden"
									onChange={handleFileChange}
									accept={FILE_INPUT_ACCEPT}
								/>
							</label>
						</div>

						<details className="group rounded-md border border-border/50 bg-muted/20 px-3 py-2">
							<summary className="flex cursor-pointer list-none items-center justify-between text-xs text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
								<span>Supported formats ({ACCEPTED_FORMAT_COUNT})</span>
								<ChevronDown
									className="h-3.5 w-3.5 transition-transform group-open:rotate-180"
									aria-hidden="true"
								/>
							</summary>
							<dl className="mt-2 space-y-1.5">
								{ACCEPTED_FORMAT_GROUPS.map(({ label, formats }) => (
									<div key={label}>
										<dt className="text-[11px] font-medium text-foreground/70">
											{label}
										</dt>
										<dd className="text-[11px] leading-snug text-muted-foreground">
											{formats}
										</dd>
									</div>
								))}
							</dl>
						</details>

						{error && (
							<div className="flex items-start gap-2 text-destructive text-sm">
								<AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
								<span>{error}</span>
							</div>
						)}

						{files.length > 0 && (
							<div className="mt-4 space-y-2">
								<div className="flex items-center justify-between">
									<p className="text-sm font-medium">Selected files</p>
									<Button
										variant="ghost"
										size="sm"
										className="h-7 px-2 text-xs text-muted-foreground hover:text-primary"
										onClick={() => setFiles([])}
									>
										Clear all
									</Button>
								</div>
								<div className="max-h-40 overflow-y-auto space-y-2 pr-1">
									{files.map((file, i) => (
										<div
											key={i}
											className="flex items-center justify-between gap-2 text-sm bg-muted/40 rounded-md p-2"
										>
											<div className="flex items-center gap-2 truncate">
												<FileIcon className="h-4 w-4 flex-shrink-0 text-primary/70" aria-hidden="true" />
												<span className="truncate max-w-[15rem]">
													{file.name}
												</span>
												<span className="text-xs text-muted-foreground">
													{(file.size / 1024).toFixed(0)} KB
												</span>
											</div>
											<Button
												variant="ghost"
												size="icon"
												className="h-6 w-6 text-muted-foreground hover:text-destructive"
												onClick={() => handleRemoveFile(i)}
											>
												<X className="h-3.5 w-3.5" aria-hidden="true" />
											</Button>
										</div>
									))}
								</div>
							</div>
						)}
					</>
				)}

				<DialogFooter>
					{!isUploading && (
						<>
							<Button
								variant="outline"
								onClick={onClose}
								disabled={isUploading}
							>
								Cancel
							</Button>
							<Button
								onClick={handleUpload}
								disabled={isUploading || files.length === 0}
								className="bg-primary hover:bg-primary/90"
							>
								{isUploading
									? "Uploading..."
									: `Upload ${files.length > 0 ? files.length : ""} file${
											files.length !== 1 ? "s" : ""
									  }`}
							</Button>
						</>
					)}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	)
}
