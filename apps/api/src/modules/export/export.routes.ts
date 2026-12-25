import { Router } from "express"
import * as exportController from "./export.controller"
import { authenticateJWT } from "../../middleware/auth.middleware"
import { requireScope } from "../../middleware/scope.middleware"
import {
	projectIdFromVersionParam,
	requireProjectRole,
} from "../../middleware/authorize.middleware"

const router = Router()

router.use(authenticateJWT)

router.get(
	"/asset/:assetId/report.json",
	requireScope("sculpt:read"),
	exportController.getAssetReportJson
)
router.get(
	"/asset/:assetId/report.csv",
	requireScope("sculpt:read"),
	exportController.getAssetReportCsv
)

router.get(
	"/version/:versionId/markers.edl",
	requireProjectRole("VIEWER", projectIdFromVersionParam()),
	exportController.getVersionMarkersEdl
)
router.get(
	"/version/:versionId/markers.xml",
	requireProjectRole("VIEWER", projectIdFromVersionParam()),
	exportController.getVersionMarkersXml
)

export default router
