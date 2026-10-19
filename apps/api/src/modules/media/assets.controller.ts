import { Request, Response } from "express"
import * as assetService from "./assets.service"
import {
	detectMediaType,
	needsBrowserSafeImageRendition,
} from "../../middleware/upload.middleware"
import { authorizedScope } from "../../middleware/authorize.middleware"
import { parseFilesMeta } from "./upload-meta"
import {
	discardStagedVideo,
	enqueueVideoProxy,
	stageVideoForProcessing,
} from "./video-pipeline"
import { enqueueImageRendition } from "./image-pipeline"
import path from "path"
import { storage, uploadsDir } from "../../storage"
import { storedPathOf } from "./media-access.service"
import { downloadFileName } from "./download-name"
import { ForbiddenError, NotFoundError, ValidationError } from "../../lib/errors"
import {
	contentPolicyFor,
	mayDownloadOriginals,
} from "../projects/content-policy"
import { respondWithError } from "../../lib/http"
import { recordAudit, requestIp } from "../audit/audit.service"
import { assertFolderInProject } from "../folders/folders.service"
import { ProxyStatus } from "@prisma/client"
import { ListMediaQuery } from "./media.schema"
import { AuditTarget } from "../audit/audit-targets"

const withLatestVersion = (
	asset: NonNullable<Awaited<ReturnType<typeof assetService.getAssetById>>>
) => ({
	...asset,
	latestVersion: asset.versions[0] ?? null,
})

const folderScopeOf = (req: Request): string | null | undefined => {
	const folder = req.query.folderId
	if (folder === undefined) return undefined
	if (folder === "" || folder === "root") return null
	return typeof folder === "string" ? folder : undefined
}

const uploadFolderOf = (req: Request): string | null => {
	const folder = req.body?.folderId
	return typeof folder === "string" && folder ? folder : null
}

type UploadFields = Record<string, Express.Multer.File[] | undefined>

interface StoredMediaFiles {
	url: string
	thumbnailUrl: string | null
	modelProxyUrl: string | null
}

const storeUploadedFile = async (
	file: Express.Multer.File
): Promise<string> =>
	storage.store({
		path: file.path,
		originalName: file.originalname,
		mimeType: file.mimetype,
	})

const proxyStatusFor = (
	transcodeSource: string | null,
	modelProxyUrl: string | null
): ProxyStatus | null =>
	transcodeSource
		? ProxyStatus.PENDING
		: modelProxyUrl
			? ProxyStatus.READY
			: null

const scheduleRendition = (
	versionId: string,
	sourcePath: string,
	mediaType: string,
	hasPoster: boolean
): void => {
	if (mediaType === "VIDEO") {
		enqueueVideoProxy({ versionId, sourcePath, needsPoster: !hasPoster })
		return
	}
	enqueueImageRendition({ versionId, sourcePath })
}

export const uploadAsset = async (
	req: Request,
	res: Response
): Promise<void> => {
	const { userId, projectId } = authorizedScope(res)
	const fields = (req.files ?? {}) as UploadFields
	const files = fields.images ?? []
	const thumbnails = fields.thumbnails ?? []
	const modelProxies = fields.modelProxies ?? []

	const storedUrls: string[] = []
	const stagedSources: (string | null)[] = []

	try {
		if (files.length === 0) {
			throw new ValidationError("No files uploaded.")
		}

		const folderId = await assertFolderInProject(
			uploadFolderOf(req),
			projectId
		)

		const metas = parseFilesMeta(
			req.body.filesMeta,
			files.length,
			{ thumbnails: thumbnails.length, modelProxies: modelProxies.length },
			req.body.duration ? Number(req.body.duration) : null
		)

		const assetPayloads = []
		let thumbnailIndex = 0
		let modelProxyIndex = 0

		for (const [index, file] of files.entries()) {
			const mediaType = detectMediaType(file.mimetype)
			const needsRendition =
				mediaType === "VIDEO" || needsBrowserSafeImageRendition(file.mimetype)
			const transcodeSource = needsRendition
				? await stageVideoForProcessing(file.path)
				: null
			stagedSources.push(transcodeSource)

			const stored: StoredMediaFiles = {
				url: await storeUploadedFile(file),
				thumbnailUrl: null,
				modelProxyUrl: null,
			}
			storedUrls.push(stored.url)

			if (metas[index].hasThumbnail) {
				stored.thumbnailUrl = await storeUploadedFile(
					thumbnails[thumbnailIndex++]
				)
				storedUrls.push(stored.thumbnailUrl)
			}

			if (metas[index].hasModelProxy) {
				stored.modelProxyUrl = await storeUploadedFile(
					modelProxies[modelProxyIndex++]
				)
				storedUrls.push(stored.modelProxyUrl)
			}

			assetPayloads.push({
				url: stored.url,
				name: file.originalname,
				projectId,
				folderId,
				mediaType,
				duration: metas[index].duration,
				thumbnailUrl: stored.thumbnailUrl,
				proxyUrl: stored.modelProxyUrl,
				proxyStatus: proxyStatusFor(transcodeSource, stored.modelProxyUrl),
				createdById: userId,
			})
		}

		const created = await assetService.addAssetsToProject(assetPayloads)

		created.forEach((asset, index) => {
			const sourcePath = stagedSources[index]
			const firstVersion = asset.versions[0]
			if (!sourcePath || !firstVersion) return
			scheduleRendition(
				firstVersion.id,
				sourcePath,
				assetPayloads[index].mediaType,
				!!assetPayloads[index].thumbnailUrl
			)
			stagedSources[index] = null
		})

		await recordAudit({
			action: "media.uploaded",
			targetType: "project",
			targetId: projectId,
			actorId: userId,
			metadata: { files: assetPayloads.map((payload) => payload.name) },
			ipAddress: requestIp(req),
		})

		res.status(201).json(
			created.map((asset) => ({
				...asset,
				latestVersion: asset.versions[0] ?? null,
			}))
		)
	} catch (error) {
		await Promise.all(storedUrls.map((url) => storage.remove(url)))
		await Promise.all(
			stagedSources
				.filter((source): source is string => !!source)
				.map(discardStagedVideo)
		)
		respondWithError(res, error, "upload media")
	}
}

export const uploadAssetVersion = async (
	req: Request,
	res: Response
): Promise<void> => {
	const { userId } = authorizedScope(res)
	const { assetId } = req.params
	const fields = (req.files ?? {}) as UploadFields
	const file = fields.image?.[0]
	const thumbnail = fields.thumbnail?.[0]
	const modelProxy = fields.modelProxy?.[0]

	const storedUrls: string[] = []
	let transcodeSource: string | null = null

	try {
		if (!file) {
			throw new ValidationError("No file uploaded.")
		}

		const mediaType = detectMediaType(file.mimetype)
		const needsRendition =
			mediaType === "VIDEO" || needsBrowserSafeImageRendition(file.mimetype)
		transcodeSource = needsRendition
			? await stageVideoForProcessing(file.path)
			: null

		const url = await storeUploadedFile(file)
		storedUrls.push(url)

		let thumbnailUrl: string | null = null
		if (thumbnail) {
			thumbnailUrl = await storeUploadedFile(thumbnail)
			storedUrls.push(thumbnailUrl)
		}

		let modelProxyUrl: string | null = null
		if (modelProxy) {
			modelProxyUrl = await storeUploadedFile(modelProxy)
			storedUrls.push(modelProxyUrl)
		}

		const version = await assetService.addAssetVersion(assetId, url, {
			versionName: req.body.versionName,
			mediaType,
			duration: req.body.duration ? Number(req.body.duration) : null,
			thumbnailUrl,
			proxyUrl: modelProxyUrl,
			proxyStatus: proxyStatusFor(transcodeSource, modelProxyUrl),
			createdById: userId,
		})

		if (transcodeSource) {
			scheduleRendition(version.id, transcodeSource, mediaType, !!thumbnailUrl)
			transcodeSource = null
		}

		await recordAudit({
			action: "media.version_uploaded",
			targetType: AuditTarget.asset,
			targetId: assetId,
			actorId: userId,
			metadata: { versionName: req.body.versionName ?? null },
			ipAddress: requestIp(req),
		})

		const asset = await assetService.getAssetById(assetId)
		if (!asset) throw new NotFoundError("File not found")
		res.status(201).json(withLatestVersion(asset))
	} catch (error) {
		await Promise.all(storedUrls.map((url) => storage.remove(url)))
		if (transcodeSource) await discardStagedVideo(transcodeSource)
		respondWithError(res, error, "upload media version")
	}
}

export const getProjectAssets = async (
	req: Request,
	res: Response
): Promise<void> => {
	try {
		const { projectId } = authorizedScope(res)
		const query = res.locals.query as ListMediaQuery
		if (query.page === undefined) {
			res
				.status(200)
				.json(await assetService.getAssetsForProject(projectId, folderScopeOf(req)))
			return
		}
		res.status(200).json(
			await assetService.listProjectMedia(projectId, {
				folderId: folderScopeOf(req),
				search: query.q || undefined,
				mediaType: query.type,
				sort: query.sort,
				page: { page: query.page, pageSize: query.pageSize },
			})
		)
	} catch (error) {
		respondWithError(res, error, "list project media")
	}
}

export const getAsset = async (req: Request, res: Response): Promise<void> => {
	try {
		const asset = await assetService.getAssetById(req.params.id)
		if (!asset) throw new NotFoundError("File not found")
		res.status(200).json(withLatestVersion(asset))
	} catch (error) {
		respondWithError(res, error, "fetch file")
	}
}

export const getAssetVersion = async (
	req: Request,
	res: Response
): Promise<void> => {
	try {
		const version = await assetService.getAssetVersionById(req.params.versionId)
		if (!version) throw new NotFoundError("Version not found")
		res.status(200).json(version)
	} catch (error) {
		respondWithError(res, error, "fetch version")
	}
}

const DOWNLOAD_URL_TTL_SECONDS = 300

export const downloadOriginal = async (
	req: Request,
	res: Response
): Promise<void> => {
	try {
		const { userId, projectId, role } = authorizedScope(res)
		if (!mayDownloadOriginals(await contentPolicyFor(projectId), role)) {
			throw new ForbiddenError("Downloads are turned off for this project.")
		}
		const version = await assetService.getVersionForDownload(
			req.params.versionId
		)
		const storedPath = version ? storedPathOf(version.url) : null
		if (!version || !storedPath) {
			throw new NotFoundError("Version not found")
		}

		await recordAudit({
			action: "media.downloaded",
			targetType: AuditTarget.assetVersion,
			targetId: req.params.versionId,
			actorId: userId,
			metadata: {
				assetName: version.asset.name,
				versionNumber: version.versionNumber,
			},
			ipAddress: requestIp(req),
		})

		if (storage.temporaryReadUrl) {
			res.redirect(
				302,
				await storage.temporaryReadUrl(storedPath, DOWNLOAD_URL_TTL_SECONDS)
			)
			return
		}

		res.download(
			path.join(uploadsDir, storedPath),
			downloadFileName(version.asset.name, version.versionNumber, storedPath),
			(error) => {
				if (error && !res.headersSent) {
					res.status(404).json({ message: "Not found" })
				}
			}
		)
	} catch (error) {
		respondWithError(res, error, "download original media")
	}
}

export const deleteAssets = async (
	req: Request,
	res: Response
): Promise<void> => {
	try {
		const { projectId, userId } = authorizedScope(res)
		const assetIds: string[] = Array.from(new Set(req.body.assetIds))

		const owned = await assetService.assetIdsInProject(assetIds, projectId)
		if (owned.length !== assetIds.length) {
			throw new NotFoundError("File not found")
		}

		for (const assetId of owned) {
			await assetService.deleteAsset(assetId)
		}

		await recordAudit({
			action: "media.deleted",
			targetType: "project",
			targetId: projectId,
			actorId: userId,
			metadata: { assetIds: owned },
			ipAddress: requestIp(req),
		})

		res.status(200).json({ deleted: owned.length })
	} catch (error) {
		respondWithError(res, error, "delete media")
	}
}

export const deleteAsset = async (
	req: Request,
	res: Response
): Promise<void> => {
	try {
		const { userId } = authorizedScope(res)
		await assetService.deleteAsset(req.params.id)
		await recordAudit({
			action: "media.deleted",
			targetType: AuditTarget.asset,
			targetId: req.params.id,
			actorId: userId,
			ipAddress: requestIp(req),
		})
		res.status(204).send()
	} catch (error) {
		respondWithError(res, error, "delete file")
	}
}

export const deleteAssetVersion = async (
	req: Request,
	res: Response
): Promise<void> => {
	try {
		const { userId } = authorizedScope(res)
		await assetService.deleteAssetVersion(req.params.versionId)
		await recordAudit({
			action: "media.version_deleted",
			targetType: AuditTarget.assetVersionChange,
			targetId: req.params.versionId,
			actorId: userId,
			ipAddress: requestIp(req),
		})
		res.status(204).send()
	} catch (error) {
		respondWithError(res, error, "delete version")
	}
}

export const updateAsset = async (
	req: Request,
	res: Response
): Promise<void> => {
	try {
		const { userId } = authorizedScope(res)
		const { name } = req.body
		const updated = await assetService.updateAsset(req.params.id, { name })
		await recordAudit({
			action: "media.updated",
			targetType: AuditTarget.asset,
			targetId: req.params.id,
			actorId: userId,
			metadata: { name },
			ipAddress: requestIp(req),
		})
		res.status(200).json(updated)
	} catch (error) {
		respondWithError(res, error, "rename file")
	}
}

export const updateAssetVersion = async (
	req: Request,
	res: Response
): Promise<void> => {
	try {
		const { userId, projectId } = authorizedScope(res)
		const updated = await assetService.updateAssetVersion(
			req.params.versionId,
			{ versionName: req.body.versionName }
		)
		await recordAudit({
			action: "media.version_renamed",
			targetType: AuditTarget.assetVersion,
			targetId: req.params.versionId,
			actorId: userId,
			metadata: { projectId, versionName: req.body.versionName },
		})
		res.status(200).json(updated)
	} catch (error) {
		respondWithError(res, error, "rename version")
	}
}
