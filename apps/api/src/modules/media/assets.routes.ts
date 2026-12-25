import { Router } from "express"
import * as assetController from "./assets.controller"
import { authenticateJWT } from "../../middleware/auth.middleware"
import {
	projectIdFromAssetParam,
	projectIdFromParam,
	projectIdFromVersionParam,
	requireProjectRole,
} from "../../middleware/authorize.middleware"
import {
	discardStagedUploadsWhenRequestEnds,
	rejectMismatchedUploads,
	upload,
} from "../../middleware/upload.middleware"
import {
	validateBody,
	validateQuery,
} from "../../middleware/validate.middleware"
import { writeRateLimit } from "../../middleware/rate-limit.middleware"
import {
	deleteAssetsSchema,
	listMediaQuerySchema,
	renameAssetSchema,
	renameVersionSchema,
} from "./media.schema"
import commentsRouter from "../comments/comments.routes"
import { attachResumableUploads } from "./resumable-upload.middleware"
import { versionReviewRouter } from "../reviews/reviews.routes"
import { versionProposalRouter } from "../edits/edits.routes"

const router = Router()

router.use(authenticateJWT)
router.use(writeRateLimit())

const onAsset = (minimum: "VIEWER" | "EDITOR", param = "id") =>
	requireProjectRole(minimum, projectIdFromAssetParam(param))

const onVersion = (minimum: "VIEWER" | "EDITOR", param = "versionId") =>
	requireProjectRole(minimum, projectIdFromVersionParam(param))

router.get("/:id", onAsset("VIEWER"), assetController.getAsset)
router.put(
	"/:id",
	onAsset("EDITOR"),
	validateBody(renameAssetSchema),
	assetController.updateAsset
)
router.delete("/:id", onAsset("EDITOR"), assetController.deleteAsset)

router.get("/versions/:versionId", onVersion("VIEWER"), assetController.getAssetVersion)
router.get(
	"/versions/:versionId/download",
	onVersion("VIEWER"),
	assetController.downloadOriginal
)
router.post(
	"/:assetId/versions",
	onAsset("EDITOR", "assetId"),
	discardStagedUploadsWhenRequestEnds,
	upload.fields([
		{ name: "image", maxCount: 1 },
		{ name: "thumbnail", maxCount: 1 },
		{ name: "modelProxy", maxCount: 1 },
	]),
	attachResumableUploads("image", 1),
	rejectMismatchedUploads,
	assetController.uploadAssetVersion
)
router.put(
	"/versions/:versionId",
	onVersion("EDITOR"),
	validateBody(renameVersionSchema),
	assetController.updateAssetVersion
)
router.delete(
	"/versions/:versionId",
	onVersion("EDITOR"),
	assetController.deleteAssetVersion
)

router.use("/", commentsRouter)
router.use("/", versionReviewRouter)
router.use("/", versionProposalRouter)

const projectAssetsRouter = Router({ mergeParams: true })

projectAssetsRouter.use(authenticateJWT)

projectAssetsRouter.post(
	"/",
	requireProjectRole("EDITOR", projectIdFromParam("projectId")),
	discardStagedUploadsWhenRequestEnds,
	upload.fields([
		{ name: "images", maxCount: 10 },
		{ name: "thumbnails", maxCount: 10 },
		{ name: "modelProxies", maxCount: 10 },
	]),
	attachResumableUploads("images", 10),
	rejectMismatchedUploads,
	assetController.uploadAsset
)
projectAssetsRouter.get(
	"/",
	requireProjectRole("VIEWER", projectIdFromParam("projectId")),
	validateQuery(listMediaQuerySchema),
	assetController.getProjectAssets
)
projectAssetsRouter.post(
	"/delete",
	requireProjectRole("EDITOR", projectIdFromParam("projectId")),
	validateBody(deleteAssetsSchema),
	assetController.deleteAssets
)

export { router as assetRouter, projectAssetsRouter }
