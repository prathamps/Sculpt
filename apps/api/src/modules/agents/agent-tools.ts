import { z } from "zod"
import type Anthropic from "@anthropic-ai/sdk"
import { SculptClient, SculptRequestError } from "./sculpt-client"

type ToolResultContent = Anthropic.Beta.BetaToolResultBlockParam["content"]

const AGENT_ANNOTATION_COLOR = "#7C5CE8"
const PROPOSAL_POLL_MS = 1500
const PROPOSAL_WAIT_MS = 120000

interface VersionSummary {
	id: string
	mediaType: string
	url: string
	proxyUrl: string | null
	thumbnailUrl: string | null
	versionName: string
	duration: number | null
}

interface ProposalSummary {
	id: string
	status: string
	url: string | null
	thumbnailUrl: string | null
	mediaType: string
	failureReason: string | null
	title: string
}

const id = z.string().trim().min(1).max(64)
const fraction = z.number().min(0).max(1)

const inputs = {
	get_version: z.object({ versionId: id }),
	view_version: z.object({ versionId: id }),
	list_comments: z.object({ versionId: id }),
	add_comment: z.object({
		versionId: id,
		content: z.string().trim().min(1).max(4000),
		region: z.object({ x: fraction, y: fraction, width: fraction, height: fraction }).optional(),
		timestamp: z.number().nonnegative().optional(),
		page: z.number().int().positive().optional(),
	}),
	list_edit_operations: z.object({ mediaType: z.enum(["IMAGE", "VIDEO", "MODEL"]) }),
	propose_edit: z.object({
		versionId: id,
		title: z.string().trim().min(1).max(120),
		steps: z.array(z.object({ op: z.string().min(1).max(64), params: z.record(z.string(), z.unknown()).default({}) })).min(1).max(12),
		commentId: id.optional(),
	}),
	wait_for_proposal: z.object({ proposalId: id }),
	view_proposal: z.object({ proposalId: id }),
}

export type AgentToolName = keyof typeof inputs

const regionSchema = {
	type: "object",
	properties: {
		x: { type: "number", minimum: 0, maximum: 1 },
		y: { type: "number", minimum: 0, maximum: 1 },
		width: { type: "number", minimum: 0, maximum: 1 },
		height: { type: "number", minimum: 0, maximum: 1 },
	},
	required: ["x", "y", "width", "height"],
	description: "Rectangle as fractions of width and height measured from the top-left.",
}

const versionInput = {
	type: "object" as const,
	properties: { versionId: { type: "string" } },
	required: ["versionId"],
}

export const AGENT_TOOLS: Anthropic.Beta.BetaTool[] = [
	{
		name: "get_version",
		description: "Returns a version's details: media type, name, duration and processing state.",
		input_schema: versionInput,
	},
	{
		name: "view_version",
		description: "Shows the version as an image: the picture for images, a poster frame for videos, a thumbnail for 3D models.",
		input_schema: versionInput,
	},
	{
		name: "list_comments",
		description: "Lists the comment threads on a version, with anchors (regions, timestamps, pages).",
		input_schema: versionInput,
	},
	{
		name: "add_comment",
		description: "Starts a new comment thread on a version, optionally anchored to a region, a video time in seconds, or a PDF page. Use it for feedback that is not part of your final reply.",
		input_schema: {
			type: "object",
			properties: {
				versionId: { type: "string" },
				content: { type: "string" },
				region: regionSchema,
				timestamp: { type: "number", minimum: 0 },
				page: { type: "integer", minimum: 1 },
			},
			required: ["versionId", "content"],
		},
	},
	{
		name: "list_edit_operations",
		description: "Lists the edit operations Sculpt can render for a media type, with JSON schemas for their parameters.",
		input_schema: {
			type: "object",
			properties: { mediaType: { type: "string", enum: ["IMAGE", "VIDEO", "MODEL"] } },
			required: ["mediaType"],
		},
	},
	{
		name: "propose_edit",
		description: "Renders edit steps on a version as a proposal. An editor reviews and accepts it; nothing changes before that. Steps apply in order; each is {op, params}.",
		input_schema: {
			type: "object",
			properties: {
				versionId: { type: "string" },
				title: { type: "string", description: "Short description of the edit" },
				steps: {
					type: "array",
					items: {
						type: "object",
						properties: { op: { type: "string" }, params: { type: "object" } },
						required: ["op", "params"],
					},
				},
				commentId: { type: "string", description: "The comment that asked for the change" },
			},
			required: ["versionId", "title", "steps"],
		},
	},
	{
		name: "wait_for_proposal",
		description: "Waits until a proposal has rendered or failed, up to two minutes.",
		input_schema: { type: "object", properties: { proposalId: { type: "string" } }, required: ["proposalId"] },
	},
	{
		name: "view_proposal",
		description: "Shows a rendered proposal as an image so you can check your edit before reporting back.",
		input_schema: { type: "object", properties: { proposalId: { type: "string" } }, required: ["proposalId"] },
	},
]

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const json = (value: unknown): string => JSON.stringify(value)

const previewUrlOf = (subject: { mediaType: string; url: string | null; proxyUrl?: string | null; thumbnailUrl: string | null }) =>
	subject.mediaType === "IMAGE" ? subject.proxyUrl ?? subject.url : subject.thumbnailUrl

const imageResult = async (client: SculptClient, storedUrl: string | null, caption: string): Promise<ToolResultContent> => {
	if (!storedUrl) return `${caption} No preview image is available.`
	let preview: Awaited<ReturnType<SculptClient["preview"]>>
	try {
		preview = await client.preview(storedUrl)
	} catch {
		return `${caption} The preview image could not be loaded.`
	}
	return [
		{ type: "text", text: caption },
		{ type: "image", source: { type: "base64", media_type: preview.mediaType, data: preview.data } },
	]
}

export const annotationFor = (region: { x: number; y: number; width: number; height: number } | undefined, timestamp?: number, page?: number) =>
	region
		? [
				{
					id: Date.now(),
					type: "rect",
					color: AGENT_ANNOTATION_COLOR,
					points: [
						{ x: region.x, y: region.y },
						{ x: Math.min(1, region.x + region.width), y: Math.min(1, region.y + region.height) },
					],
					...(timestamp !== undefined ? { t: timestamp } : {}),
					...(page !== undefined ? { page } : {}),
				},
			]
		: null

const versionPath = (versionId: string) => `/api/assets/versions/${encodeURIComponent(versionId)}`
const proposalPath = (proposalId: string) => `/api/proposals/${encodeURIComponent(proposalId)}`

export interface ToolOutcome {
	content: ToolResultContent
	isError: boolean
	proposalId?: string
}

const runTool = async (name: AgentToolName, input: unknown, client: SculptClient): Promise<ToolOutcome> => {
	switch (name) {
		case "get_version": {
			const { versionId } = inputs.get_version.parse(input)
			return { content: json(await client.get(versionPath(versionId))), isError: false }
		}
		case "view_version": {
			const { versionId } = inputs.view_version.parse(input)
			const version = await client.get<VersionSummary>(versionPath(versionId))
			const caption = `${version.versionName} (${version.mediaType.toLowerCase()}${version.duration ? `, ${version.duration.toFixed(1)}s` : ""}).`
			return { content: await imageResult(client, previewUrlOf(version), caption), isError: false }
		}
		case "list_comments": {
			const { versionId } = inputs.list_comments.parse(input)
			return { content: json(await client.get(`${versionPath(versionId)}/comments?pageSize=100`)), isError: false }
		}
		case "add_comment": {
			const parsed = inputs.add_comment.parse(input)
			const created = await client.post<{ id: string }>(`${versionPath(parsed.versionId)}/comments`, {
				content: parsed.content,
				annotation: annotationFor(parsed.region, parsed.timestamp, parsed.page),
				timestamp: parsed.timestamp,
				page: parsed.page,
			})
			return { content: `Comment posted (${created.id}).`, isError: false }
		}
		case "list_edit_operations": {
			const { mediaType } = inputs.list_edit_operations.parse(input)
			return { content: json(await client.get(`/api/edit-operations?mediaType=${mediaType}`)), isError: false }
		}
		case "propose_edit": {
			const parsed = inputs.propose_edit.parse(input)
			const proposal = await client.post<ProposalSummary>(`${versionPath(parsed.versionId)}/proposals`, {
				title: parsed.title,
				steps: parsed.steps,
				commentId: parsed.commentId,
			})
			return { content: `Proposal ${proposal.id} is rendering. Use wait_for_proposal, then view_proposal.`, isError: false, proposalId: proposal.id }
		}
		case "wait_for_proposal": {
			const { proposalId } = inputs.wait_for_proposal.parse(input)
			const deadline = Date.now() + PROPOSAL_WAIT_MS
			let proposal = await client.get<ProposalSummary>(proposalPath(proposalId))
			while (proposal.status === "RENDERING" && Date.now() < deadline) {
				await sleep(PROPOSAL_POLL_MS)
				proposal = await client.get<ProposalSummary>(proposalPath(proposalId))
			}
			return { content: json({ id: proposal.id, status: proposal.status, failureReason: proposal.failureReason }), isError: false }
		}
		case "view_proposal": {
			const { proposalId } = inputs.view_proposal.parse(input)
			const proposal = await client.get<ProposalSummary>(proposalPath(proposalId))
			return {
				content: await imageResult(client, previewUrlOf(proposal), `Proposal "${proposal.title}" (${proposal.status}).`),
				isError: false,
			}
		}
	}
}

const isToolName = (name: string): name is AgentToolName => Object.prototype.hasOwnProperty.call(inputs, name)

export const executeAgentTool = async (name: string, input: unknown, client: SculptClient): Promise<ToolOutcome> => {
	if (!isToolName(name)) return { content: `There is no tool called ${name}.`, isError: true }
	try {
		return await runTool(name, input, client)
	} catch (error) {
		if (error instanceof z.ZodError) {
			return { content: `Invalid input: ${error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")}`, isError: true }
		}
		if (error instanceof SculptRequestError) return { content: `Sculpt refused (${error.status}): ${error.message}`, isError: true }
		throw error
	}
}
