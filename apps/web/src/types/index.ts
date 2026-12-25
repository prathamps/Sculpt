export type UserKind = "HUMAN" | "AGENT"

export interface User {
	id: string
	name: string | null
	email: string
	avatarUrl?: string | null
	kind?: UserKind
}

export type ProjectRole = "OWNER" | "EDITOR" | "MEMBER" | "VIEWER"

export interface ProjectMember {
	user: User
	role: ProjectRole
}

export interface Point {
	x: number
	y: number
}

export type AnnotationTool = "pencil" | "rect" | "line"

export interface Annotation {
	id: number
	type: AnnotationTool
	color: string
	points: Point[]
	isHighlighted?: boolean
	dimmed?: boolean
	pinned?: boolean
	t?: number
	tEnd?: number
	page?: number
}

export type MediaType = "IMAGE" | "VIDEO" | "PDF" | "MODEL"

export type Vec3 = [number, number, number]

export interface ModelAnchor {
	position: Vec3
	normal?: Vec3
	camera?: {
		position: Vec3
		target: Vec3
	}
}

export type ProxyStatus = "PENDING" | "READY" | "FAILED"

export interface AssetVersion {
	id: string
	url: string
	versionName: string
	versionNumber: number
	assetId: string
	mediaType?: MediaType
	duration?: number | null
	frameRate?: number | null
	startTimecode?: string | null
	thumbnailUrl?: string | null
	proxyUrl?: string | null
	proxyLowUrl?: string | null
	proxyStatus?: ProxyStatus | null
	reviewStatus?: ReviewStatus
	dueAt?: string | null
	origin?: VersionOrigin
	parentVersionId?: string | null
	recipe?: { steps: RecipeStep[] } | null
	createdById?: string | null
	createdAt: string
	updatedAt: string
}

export type VersionOrigin = "UPLOAD" | "EDIT" | "AGENT"

export interface RecipeStep {
	op: string
	params: Record<string, unknown>
}

export type ReviewStatus = "PENDING" | "CHANGES_REQUESTED" | "APPROVED"

export type ReviewDecisionValue = "APPROVED" | "CHANGES_REQUESTED"

export interface Review {
	id: string
	assetVersionId: string
	decision: ReviewDecisionValue
	note?: string | null
	createdAt: string
	updatedAt: string
	user: User | null
}

export interface Asset {
	id: string
	name: string
	projectId: string
	folderId?: string | null
	createdAt: string
	updatedAt: string
	versions: AssetVersion[]
	latestVersion?: AssetVersion
	versionCount?: number
	size?: number
}

export interface Folder {
	id: string
	name: string
	parentId: string | null
	assetCount: number
}

export interface CommentAttachment {
	id: string
	url: string
	fileName: string
	mimeType: string
}

export interface CommentMention {
	userId: string
	user?: { name: string | null }
}

export interface Comment {
	id: string
	content: string
	assetVersionId: string
	userId: string
	user: User
	parentId?: string
	replies?: Comment[]
	resolved: boolean
	internal?: boolean
	mentions?: CommentMention[]
	attachments?: CommentAttachment[]
	likeCount?: number
	isLikedByCurrentUser?: boolean
	annotation?: Annotation | Annotation[]
	timestamp?: number | null
	timestampEnd?: number | null
	page?: number | null
	modelAnchor?: ModelAnchor | null
	createdAt: string
	updatedAt: string
	editedAt?: string | null
}

export interface Project {
	id: string
	name: string
	allowDownloads?: boolean
	watermarkViewers?: boolean
	coverImage: Asset | null
	assetCount: number
	members: ProjectMember[]
	createdAt: string
}

export type RevisionCheckStatus = "FIXED" | "NOT_FIXED"

export interface RevisionCheckPerson {
	id: string
	name: string | null
	email: string
	avatarUrl?: string | null
}

export interface RevisionCheckItem {
	commentId: string
	content: string
	author: RevisionCheckPerson
	createdAt: string
	internal: boolean
	resolved: boolean
	fromVersion: { id: string; versionName: string; versionNumber: number }
	timestamp: number | null
	timestampEnd: number | null
	page: number | null
	modelAnchor: ModelAnchor | null
	annotation: Annotation | Annotation[] | null
	check: {
		status: RevisionCheckStatus
		checkedBy: RevisionCheckPerson | null
		checkedAt: string
	} | null
	stillOpenOn: { versionNumber: number; versionName: string } | null
}

export interface RevisionChecklist {
	versionId: string
	items: RevisionCheckItem[]
	summary: { total: number; fixed: number; notFixed: number; unchecked: number }
	truncated?: boolean
}

export type EditableMediaType = "IMAGE" | "VIDEO" | "MODEL"

export interface EditOperation {
	id: string
	mediaType: EditableMediaType
	title: string
	summary: string
	params: JsonSchema
}

export interface JsonSchema {
	type?: string
	properties?: Record<string, JsonSchema>
	required?: string[]
	allOf?: JsonSchema[]
	anyOf?: JsonSchema[]
	enum?: unknown[]
	const?: unknown
	default?: unknown
	description?: string
	minimum?: number
	maximum?: number
	exclusiveMinimum?: number
	pattern?: string
	prefixItems?: JsonSchema[]
	maxLength?: number
}

export type ProposalStatus = "RENDERING" | "READY" | "FAILED" | "ACCEPTED" | "DECLINED"

export interface Proposal {
	id: string
	baseVersionId: string
	projectId: string
	title: string
	origin: VersionOrigin
	recipe: { steps: RecipeStep[] }
	status: ProposalStatus
	mediaType: MediaType
	url: string | null
	thumbnailUrl: string | null
	duration: number | null
	failureReason: string | null
	commentId: string | null
	authorId: string | null
	author: (Pick<User, "id" | "name" | "avatarUrl"> & { kind: UserKind }) | null
	decidedBy: Pick<User, "id" | "name"> | null
	decidedAt: string | null
	acceptedVersionId: string | null
	agentRun: { id: string; agent: { id: string; handle: string } } | null
	createdAt: string
	updatedAt: string
}

export type AgentRuntime = "HOSTED" | "LOCAL"

export interface Agent {
	id: string
	projectId: string
	userId: string
	handle: string
	runtime: AgentRuntime
	model: string | null
	instructions: string | null
	maxRunsPerDay: number
	enabled: boolean
	hasApiKey: boolean
	createdAt: string
}

export type AgentRunStatus = "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED" | "CANCELLED"

export interface AgentRun {
	id: string
	agentId: string
	projectId: string
	status: AgentRunStatus
	runtime: AgentRuntime
	instruction: string
	summary: string | null
	failureReason: string | null
	triggerCommentId: string | null
	assetVersionId: string | null
	requestedById: string | null
	inputTokens: number
	outputTokens: number
	createdAt: string
	finishedAt: string | null
	agent: { id: string; handle: string; runtime: AgentRuntime }
	requestedBy: { id: string; name: string | null } | null
	proposals: { id: string; title: string; status: ProposalStatus }[]
}

export interface Recipe {
	id: string
	projectId: string
	name: string
	mediaType: EditableMediaType
	steps: RecipeStep[]
	authorId: string | null
	createdAt: string
}
