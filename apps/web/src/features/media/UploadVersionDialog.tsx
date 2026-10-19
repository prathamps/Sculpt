"use client"

import { useState } from "react"
import { toast } from "sonner"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Asset } from "@/types"
import {
	captureThumbnail,
	getVideoDuration,
	thumbnailFileName,
	withMimeTypeTheApiCanMap,
} from "@/features/viewer/media-capture"
import { prepareModelUpload } from "@/features/model/model-capture"
import { isModelFile } from "@/features/model/model-formats"
import { FILE_INPUT_ACCEPT } from "./upload-formats"
import { submitMediaUpload } from "./resumable-upload"
import { describeError } from "@/lib/errors"

interface UploadVersionDialogProps {
	assetId: string
	open: boolean
	onOpenChange: (open: boolean) => void
	onUploaded: (image: Asset) => void
}

export function UploadVersionDialog({
	assetId,
	open,
	onOpenChange,
	onUploaded,
}: UploadVersionDialogProps) {
	const [uploadFile, setUploadFile] = useState<File | null>(null)
	const [versionName, setVersionName] = useState("")
	const [isUploading, setIsUploading] = useState(false)
	const [uploadPercent, setUploadPercent] = useState(0)

	const handleUpload = async () => {
		if (!uploadFile || !assetId) return

		setIsUploading(true)
		setUploadPercent(0)
		try {
			const fileToUpload = withMimeTypeTheApiCanMap(uploadFile)
			const formData = new FormData()
			if (versionName) {
				formData.append("versionName", versionName)
			}

			if (fileToUpload.type.startsWith("video/")) {
				const duration = await getVideoDuration(fileToUpload)
				if (duration != null) formData.append("duration", String(duration))
			}
			const prepared = isModelFile(fileToUpload)
				? await prepareModelUpload(fileToUpload)
				: null
			const thumbnail = prepared
				? prepared.thumbnail
				: await captureThumbnail(fileToUpload)
			if (thumbnail) {
				formData.append("thumbnail", thumbnail, thumbnailFileName(thumbnail))
			}
			if (prepared?.glb) {
				formData.append("modelProxy", prepared.glb, "converted.glb")
			}

			const updated = await submitMediaUpload<Asset>({
				path: `/api/assets/${assetId}/versions`,
				formData,
				field: "image",
				files: [fileToUpload],
				target: { assetId },
				onProgress: setUploadPercent,
			})
			onUploaded(updated)
			onOpenChange(false)
			setUploadFile(null)
			setVersionName("")
		} catch (error) {
			toast.error(describeError(error, "Failed to upload the new version."))
		} finally {
			setIsUploading(false)
		}
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Upload New Version</DialogTitle>
					<DialogDescription>
						Upload a new version (image, video, PDF or 3D model) of this file
					</DialogDescription>
				</DialogHeader>
				<div className="space-y-4">
					<div>
						<Input
							type="text"
							placeholder="Version name (optional)"
							aria-label="Version name"
							value={versionName}
							onChange={(e) => setVersionName(e.target.value)}
						/>
					</div>
					<div>
						<Input
							type="file"
							aria-label="Version file"
							onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
							accept={FILE_INPUT_ACCEPT}
						/>
					</div>
					<div className="flex justify-end gap-2">
						<Button variant="outline" onClick={() => onOpenChange(false)}>
							Cancel
						</Button>
						<Button
							onClick={handleUpload}
							disabled={!uploadFile || isUploading}
						>
							{isUploading ? (
								<>
									<Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
									{uploadPercent > 0 ? `Uploading ${uploadPercent}%` : "Uploading..."}
								</>
							) : (
								"Upload"
							)}
						</Button>
					</div>
				</div>
			</DialogContent>
		</Dialog>
	)
}
