import { z } from "zod"
import { defineTool, ToolInputError } from "../tool-kit.js"
import { idOf, pathSegment } from "../inputs.js"
import { fetchPreview } from "./media.js"

export interface Proposal {
	id: string
	baseVersionId: string
	title: string
	status: "RENDERING" | "READY" | "FAILED" | "ACCEPTED" | "DECLINED"
	mediaType: "IMAGE" | "VIDEO" | "PDF" | "MODEL"
	url: string | null
	thumbnailUrl: string | null
	duration: number | null
	failureReason: string | null
	acceptedVersionId: string | null
}

const PROPOSAL_POLL_MS = 1500
const DEFAULT_WAIT_SECONDS = 60
const MAX_WAIT_SECONDS = 180

const proposal = (proposalId: string) => `/api/proposals/${pathSegment(proposalId)}`
const versionProposals = (versionId: string) => `/api/assets/versions/${pathSegment(versionId)}/proposals`

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const step = z.object({
	op: z.string().trim().min(1).max(64).describe("Operation id from list_edit_operations, e.g. image.crop."),
	params: z.record(z.string(), z.unknown()).default({}).describe("Parameters matching that operation's schema."),
})

const describeStatus = (subject: Proposal): string => {
	if (subject.status === "RENDERING") return "Still rendering. Call wait_for_proposal to keep waiting."
	if (subject.status === "FAILED") return `Rendering failed: ${subject.failureReason ?? "unknown reason"}.`
	if (subject.status === "ACCEPTED") return "Accepted; it is now a version of the asset."
	if (subject.status === "DECLINED") return "Declined."
	return "Rendered and waiting for an editor to accept or decline it. Use view_proposal to check the result."
}

export const editTools = [
	defineTool({
		name: "list_edit_operations",
		title: "List the quick edits Sculpt can make",
		description:
			"Lists the edit operations Sculpt can render on the server (crop, tone, trim, speed, mute, re-centre, recolour, reduce polygons and more), each with a JSON schema for its parameters. Regions are fractions of the width and height from the top-left; times are seconds.",
		scope: "sculpt:read",
		effect: "read",
		input: { mediaType: z.enum(["IMAGE", "VIDEO", "MODEL"]).optional() },
		run: async ({ mediaType }, { api }) => ({ data: await api.get("/api/edit-operations", { mediaType }) }),
	}),
	defineTool({
		name: "propose_edit",
		title: "Propose an edit to a version",
		description:
			"Renders a list of edit steps on a version as a proposal. Nothing changes until an editor accepts it, when it becomes the next version with its recipe and parent recorded. Use for small fixes reviewers ask for: crops, tone, trims, cutting a range, muting, recolouring a material. Steps apply in order.",
		scope: "sculpt:feedback",
		effect: "write",
		input: {
			versionId: idOf("version to edit"),
			title: z.string().trim().min(1).max(120).describe("What the edit does, e.g. 'Tighter crop, +0.3 exposure'."),
			steps: z.array(step).min(1).max(12),
			commentId: z.string().trim().max(64).optional().describe("The comment on this version that asked for the change."),
		},
		run: async ({ versionId, title, steps, commentId }, { api }) => ({
			summary: "Proposal created and rendering. Call wait_for_proposal, then view_proposal to check it.",
			data: await api.post(versionProposals(versionId), { title, steps, commentId }),
		}),
	}),
	defineTool({
		name: "list_proposals",
		title: "List proposed edits",
		description:
			"Lists proposed edits on one version (versionId) or the open ones across a project (projectId), newest first.",
		scope: "sculpt:read",
		effect: "read",
		input: {
			versionId: z.string().trim().max(64).optional(),
			projectId: z.string().trim().max(64).optional(),
			status: z.enum(["RENDERING", "READY", "FAILED", "ACCEPTED", "DECLINED"]).optional(),
		},
		run: async ({ versionId, projectId, status }, { api }) => {
			if (versionId) return { data: await api.get(versionProposals(versionId)) }
			if (projectId) {
				return { data: await api.get(`/api/projects/${pathSegment(projectId)}/proposals`, { status }) }
			}
			throw new ToolInputError("Give a versionId or a projectId.")
		},
	}),
	defineTool({
		name: "wait_for_proposal",
		title: "Wait for a proposal to render",
		description: "Waits until a proposed edit has rendered (or failed), up to timeoutSeconds.",
		scope: "sculpt:read",
		effect: "read",
		input: {
			proposalId: idOf("proposal"),
			timeoutSeconds: z.number().int().positive().max(MAX_WAIT_SECONDS).optional(),
		},
		run: async ({ proposalId, timeoutSeconds }, { api }) => {
			const deadline = Date.now() + (timeoutSeconds ?? DEFAULT_WAIT_SECONDS) * 1000
			let current = await api.get<Proposal>(proposal(proposalId))
			while (current.status === "RENDERING" && Date.now() < deadline) {
				await sleep(PROPOSAL_POLL_MS)
				current = await api.get<Proposal>(proposal(proposalId))
			}
			return { summary: describeStatus(current), data: current }
		},
	}),
	defineTool({
		name: "view_proposal",
		title: "Look at a proposed edit",
		description:
			"Shows the rendered result of a proposal as an image: the edited picture for images and a poster frame for videos. Compare it with view_version of the base version.",
		scope: "sculpt:read",
		effect: "read",
		input: { proposalId: idOf("proposal") },
		run: async ({ proposalId }, context) => {
			const subject = await context.api.get<Proposal>(proposal(proposalId))
			if (!subject.url) return { summary: describeStatus(subject), data: subject }
			const preview = await fetchPreview(
				{
					id: subject.id,
					assetId: "",
					url: subject.url,
					versionName: subject.title,
					versionNumber: 0,
					mediaType: subject.mediaType,
					thumbnailUrl: subject.thumbnailUrl,
					proxyUrl: null,
					proxyStatus: null,
					reviewStatus: "PENDING",
					duration: subject.duration,
					frameRate: null,
					dueAt: null,
				},
				context
			)
			if (!preview) return { summary: `${describeStatus(subject)} No image preview is available for this proposal.` }
			return {
				summary: `${subject.title}: ${describeStatus(subject)}`,
				content: [{ type: "image", data: preview.bytes.toString("base64"), mimeType: preview.mimeType }],
			}
		},
	}),
	defineTool({
		name: "accept_proposal",
		title: "Accept a proposed edit",
		description:
			"Turns a rendered proposal into the next version of the asset. Editors only. Confirm with the person first unless they asked you to accept it.",
		scope: "sculpt:content",
		effect: "write",
		input: { proposalId: idOf("proposal") },
		run: async ({ proposalId }, { api }) => ({
			summary: "Accepted as a new version.",
			data: await api.post(`${proposal(proposalId)}/accept`, {}),
		}),
	}),
	defineTool({
		name: "list_recipes",
		title: "List saved edit recipes",
		description: "Lists a project's saved edit recipes: named lists of edit steps that can be applied to many assets at once.",
		scope: "sculpt:read",
		effect: "read",
		input: { projectId: idOf("project"), mediaType: z.enum(["IMAGE", "VIDEO", "MODEL"]).optional() },
		run: async ({ projectId, mediaType }, { api }) => ({
			data: await api.get(`/api/projects/${pathSegment(projectId)}/recipes`, { mediaType }),
		}),
	}),
	defineTool({
		name: "save_recipe",
		title: "Save edit steps as a recipe",
		description: "Saves a named list of edit steps (the same shape propose_edit takes) so it can be applied to other assets.",
		scope: "sculpt:feedback",
		effect: "write",
		input: {
			projectId: idOf("project"),
			name: z.string().trim().min(1).max(80),
			mediaType: z.enum(["IMAGE", "VIDEO", "MODEL"]),
			steps: z.array(step).min(1).max(12),
		},
		run: async ({ projectId, name, mediaType, steps }, { api }) => ({
			summary: "Recipe saved.",
			data: await api.post(`/api/projects/${pathSegment(projectId)}/recipes`, { name, mediaType, steps }),
		}),
	}),
	defineTool({
		name: "apply_recipe",
		title: "Apply a recipe to several assets",
		description:
			"Renders a saved recipe on the latest version of each listed asset (up to 25) as proposals. Assets of another media type are skipped and reported.",
		scope: "sculpt:feedback",
		effect: "write",
		input: {
			projectId: idOf("project"),
			recipeId: idOf("recipe"),
			assetIds: z.array(z.string().trim().min(1).max(64)).min(1).max(25),
		},
		run: async ({ projectId, recipeId, assetIds }, { api }) => ({
			summary: "Proposals are rendering. Use list_proposals with the projectId to follow them.",
			data: await api.post(`/api/projects/${pathSegment(projectId)}/recipes/${pathSegment(recipeId)}/apply`, { assetIds }),
		}),
	}),
	defineTool({
		name: "decline_proposal",
		title: "Decline a proposed edit",
		description: "Declines a proposal and deletes its rendered file. Editors, or the person who proposed it, may do this.",
		scope: "sculpt:feedback",
		effect: "destructive",
		input: { proposalId: idOf("proposal") },
		run: async ({ proposalId }, { api }) => ({
			summary: "Declined.",
			data: await api.post(`${proposal(proposalId)}/decline`, {}),
		}),
	}),
]
