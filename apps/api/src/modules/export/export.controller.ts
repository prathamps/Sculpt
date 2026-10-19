import { Request, Response } from "express"
import { AuthenticatedUser } from "../../types"
import {
	buildAssetReport,
	buildAssetReportCsv,
	getAssetProjectId,
} from "./report.service"
import { getMemberRole } from "../projects/access"
import { canSeeInternalComments } from "../comments/comments.service"
import { recordAudit, requestIp } from "../audit/audit.service"
import { respondWithError } from "../../lib/http"
import { ValidationError } from "../../lib/errors"
import { isTimecode } from "../../lib/timecode"
import { authorizedScope } from "../../middleware/authorize.middleware"
import {
	buildVersionMarkers,
	renderFcp7Xml,
	renderResolveEdl,
	timelineStartFrames,
} from "./markers.service"
import { AuditTarget } from "../audit/audit-targets"

const auditExport = (req: Request, assetId: string, format: string) =>
	recordAudit({
		action: "report.exported",
		targetType: AuditTarget.asset,
		targetId: assetId,
		actorId: (req.user as AuthenticatedUser)?.id,
		metadata: { format },
		ipAddress: requestIp(req),
	})

interface ExportScope {
	includeInternal: boolean
}

const authorizeExport = async (
	assetId: string,
	userId: string,
	res: Response
): Promise<ExportScope | null> => {
	const projectId = await getAssetProjectId(assetId)
	if (!projectId) {
		res.status(404).json({ message: "File not found" })
		return null
	}
	const role = await getMemberRole(projectId, userId)
	if (!role) {
		res.status(403).json({ message: "You are not a member of this project" })
		return null
	}
	return { includeInternal: canSeeInternalComments(role) }
}

const slug = (name: string) =>
	name.replace(/[^a-z0-9-_]+/gi, "_").slice(0, 60) || "report"

export const getAssetReportJson = async (
	req: Request,
	res: Response
): Promise<void> => {
	try {
		const { assetId } = req.params
		const userId = (req.user as AuthenticatedUser).id
		const scope = await authorizeExport(assetId, userId, res)
		if (!scope) return

		const report = await buildAssetReport(assetId, scope.includeInternal)
		if (!report) {
			res.status(404).json({ message: "File not found" })
			return
		}
		res.setHeader(
			"Content-Disposition",
			`attachment; filename="${slug(report.asset.name)}-report.json"`
		)
		await auditExport(req, assetId, "json")
		res.status(200).json(report)
	} catch (error) {
		respondWithError(res, error, "generate report")
	}
}

export const getAssetReportCsv = async (
	req: Request,
	res: Response
): Promise<void> => {
	try {
		const { assetId } = req.params
		const userId = (req.user as AuthenticatedUser).id
		const scope = await authorizeExport(assetId, userId, res)
		if (!scope) return

		const report = await buildAssetReport(assetId, scope.includeInternal)
		if (!report) {
			res.status(404).json({ message: "File not found" })
			return
		}
		const csv = buildAssetReportCsv(report)
		res.setHeader("Content-Type", "text/csv; charset=utf-8")
		res.setHeader(
			"Content-Disposition",
			`attachment; filename="${slug(report.asset.name)}-report.csv"`
		)
		await auditExport(req, assetId, "csv")
		res.status(200).send(csv)
	} catch (error) {
		respondWithError(res, error, "generate report")
	}
}

const MARKER_FORMATS = {
	edl: { contentType: "text/plain; charset=utf-8", render: renderResolveEdl },
	xml: { contentType: "application/xml; charset=utf-8", render: renderFcp7Xml },
} as const

type MarkerFormat = keyof typeof MARKER_FORMATS

const requestedTimelineStart = (req: Request): string | null => {
	const start = req.query.timelineStart
	return typeof start === "string" && start ? start : null
}

const exportMarkers =
	(format: MarkerFormat) =>
	async (req: Request, res: Response): Promise<void> => {
		try {
			const { userId, role } = authorizedScope(res)
			const { versionId } = req.params
			const markers = await buildVersionMarkers(
				versionId,
				canSeeInternalComments(role)
			)
			if (!markers) {
				res.status(404).json({ message: "Version not found" })
				return
			}
			const requestedStart = requestedTimelineStart(req)
			if (requestedStart && !isTimecode(requestedStart)) {
				throw new ValidationError("timelineStart must look like HH:MM:SS:FF.")
			}
			const startFrames = timelineStartFrames(markers, requestedStart)
			if (startFrames === null) {
				throw new ValidationError("timelineStart is not valid at this frame rate.")
			}
			const { contentType, render } = MARKER_FORMATS[format]
			res.setHeader("Content-Type", contentType)
			res.setHeader(
				"Content-Disposition",
				`attachment; filename="${slug(markers.assetName)}-${slug(
					markers.versionName
				)}-markers.${format}"`
			)
			await recordAudit({
				action: "report.exported",
				targetType: AuditTarget.assetVersion,
				targetId: versionId,
				actorId: userId,
				metadata: { format: `markers.${format}`, markers: markers.markers.length },
				ipAddress: requestIp(req),
			})
			res.status(200).send(render(markers, startFrames))
		} catch (error) {
			respondWithError(res, error, "export markers")
		}
	}

export const getVersionMarkersEdl = exportMarkers("edl")

export const getVersionMarkersXml = exportMarkers("xml")
