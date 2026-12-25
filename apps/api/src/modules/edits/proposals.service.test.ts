import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("../../lib/prisma", () => {
	const prisma = {
		assetVersion: { findUnique: vi.fn() },
		comment: { findFirst: vi.fn() },
		asset: { findMany: vi.fn() },
		recipe: { findFirst: vi.fn() },
		proposal: {
			count: vi.fn(),
			create: vi.fn(),
			findUnique: vi.fn(),
			findMany: vi.fn(),
			update: vi.fn(),
			updateMany: vi.fn(),
		},
		$transaction: vi.fn(),
	}
	prisma.$transaction.mockImplementation(async (work: (tx: typeof prisma) => unknown) => work(prisma))
	return { prisma }
})

vi.mock("../../realtime/socket", () => ({
	io: { to: vi.fn(() => ({ emit: vi.fn() })) },
	versionRoom: (id: string) => `assetVersion:${id}`,
}))

vi.mock("../../jobs/job-queue", () => ({ enqueueJob: vi.fn() }))
vi.mock("../../storage", () => ({ storage: { remove: vi.fn(), copyToFile: vi.fn() } }))
vi.mock("../media/assets.service", () => ({
	MAX_VERSION_NUMBER_ATTEMPTS: 3,
	createVersionRow: vi.fn(),
	isVersionNumberConflict: (error: unknown) => error instanceof Error && error.message === "version number taken",
	concurrentVersionError: () => new Error("Another version was uploaded at the same time. Try again."),
}))
vi.mock("../media/media-access.service", () => ({
	adoptStoredFiles: vi.fn(),
	forgetProjectAssets: vi.fn(),
	recordProjectAssets: vi.fn(),
	versionAssets: vi.fn(() => []),
}))
vi.mock("../media/video-pipeline", () => ({ enqueueVideoProxy: vi.fn(), stageVideoForProcessing: vi.fn() }))

import { prisma } from "../../lib/prisma"
import { enqueueJob } from "../../jobs/job-queue"
import { storage } from "../../storage"
import { createVersionRow } from "../media/assets.service"
import { adoptStoredFiles } from "../media/media-access.service"
import { acceptProposal, createProposal, declineProposal } from "./proposals.service"
import { applyRecipe } from "./recipes.service"

const mocked = vi.mocked(prisma, true)

const readyProposal = (overrides: Record<string, unknown> = {}) => ({
	id: "p1",
	baseVersionId: "v1",
	projectId: "proj",
	status: "READY",
	url: "uploads/edit.png",
	thumbnailUrl: "uploads/thumb.jpg",
	mediaType: "IMAGE",
	duration: null,
	origin: "EDIT",
	recipe: { steps: [{ op: "image.flip", params: { direction: "horizontal" } }] },
	authorId: "author",
	baseVersion: { assetId: "asset1" },
	...overrides,
})

beforeEach(() => {
	vi.clearAllMocks()
	mocked.$transaction.mockImplementation((async (work: (tx: typeof prisma) => unknown) => work(prisma)) as never)
	mocked.proposal.count.mockResolvedValue(0)
	mocked.proposal.create.mockImplementation((async ({ data }: { data: Record<string, unknown> }) => ({ id: "new", status: "RENDERING", ...data })) as never)
	mocked.proposal.findUnique.mockResolvedValue(readyProposal() as never)
	mocked.proposal.updateMany.mockResolvedValue({ count: 1 })
	mocked.proposal.findMany.mockResolvedValue([{ url: "uploads/edit.png", thumbnailUrl: "uploads/thumb.jpg" }] as never)
	mocked.proposal.update.mockImplementation((async ({ data }: { data: Record<string, unknown> }) => ({ ...readyProposal(), ...data })) as never)
})

describe("proposing an edit", () => {
	it("validates the recipe against the version's media type and queues one render job", async () => {
		mocked.assetVersion.findUnique.mockResolvedValue({ id: "v1", mediaType: "IMAGE", asset: { projectId: "proj" } } as never)

		const proposal = await createProposal({
			baseVersionId: "v1",
			title: "Flip",
			steps: [{ op: "image.flip", params: { direction: "horizontal" } }],
			authorId: "author",
		})

		expect(proposal.status).toBe("RENDERING")
		expect(enqueueJob).toHaveBeenCalledWith("edit.render", { proposalId: "new", projectId: "proj" }, {}, prisma)
	})

	it("refuses a comment from another version as the request", async () => {
		mocked.assetVersion.findUnique.mockResolvedValue({ id: "v1", mediaType: "IMAGE", asset: { projectId: "proj" } } as never)
		mocked.comment.findFirst.mockResolvedValue(null)

		await expect(
			createProposal({ baseVersionId: "v1", title: "x", steps: [{ op: "image.flip", params: { direction: "vertical" } }], authorId: "a", commentId: "elsewhere" })
		).rejects.toThrow(/must belong to the version/)
	})

	it("stops accepting renders when a project already has too many in flight", async () => {
		mocked.assetVersion.findUnique.mockResolvedValue({ id: "v1", mediaType: "IMAGE", asset: { projectId: "proj" } } as never)
		mocked.proposal.count.mockResolvedValue(50)

		await expect(
			createProposal({ baseVersionId: "v1", title: "x", steps: [{ op: "image.flip", params: { direction: "vertical" } }], authorId: "a" })
		).rejects.toThrow(/Too many edits/)
	})
})

describe("accepting a proposal", () => {
	it("turns it into the next version that remembers its parent, origin, recipe and author", async () => {
		vi.mocked(createVersionRow).mockResolvedValue({ id: "v2", assetId: "asset1", mediaType: "IMAGE", url: "uploads/edit.png", thumbnailUrl: "uploads/thumb.jpg", asset: { projectId: "proj" } } as never)

		const { version } = await acceptProposal("p1", "editor")

		expect(version.id).toBe("v2")
		expect(createVersionRow).toHaveBeenCalledWith(prisma, "asset1", "uploads/edit.png", expect.objectContaining({
			origin: "EDIT",
			parentVersionId: "v1",
			createdById: "author",
			recipe: readyProposal().recipe,
		}))
		expect(adoptStoredFiles).toHaveBeenCalledWith(expect.arrayContaining([
			expect.objectContaining({ url: "uploads/edit.png", kind: "ORIGINAL", assetVersionId: "v2" }),
		]))
	})

	it("refuses proposals that are still rendering or failed", async () => {
		mocked.proposal.findUnique.mockResolvedValue(readyProposal({ status: "RENDERING", url: null }) as never)
		await expect(acceptProposal("p1", "editor")).rejects.toThrow(/still rendering/)
		mocked.proposal.findUnique.mockResolvedValue(readyProposal({ status: "FAILED", url: null }) as never)
		await expect(acceptProposal("p1", "editor")).rejects.toThrow(/failed to render/)
	})

	it("lets only one of two simultaneous accepts win", async () => {
		mocked.proposal.updateMany.mockResolvedValue({ count: 0 })
		await expect(acceptProposal("p1", "editor")).rejects.toThrow(/decided this proposal first/)
		expect(createVersionRow).not.toHaveBeenCalled()
	})

	it("retries the whole acceptance when another upload took the version number", async () => {
		vi.mocked(createVersionRow)
			.mockRejectedValueOnce(new Error("version number taken"))
			.mockResolvedValueOnce({ id: "v3", assetId: "asset1", mediaType: "IMAGE", url: "uploads/edit.png", thumbnailUrl: null, asset: { projectId: "proj" } } as never)

		const { version } = await acceptProposal("p1", "editor")

		expect(version.id).toBe("v3")
		expect(mocked.$transaction).toHaveBeenCalledTimes(2)
	})

	it("leaves the proposal untouched when creating the version fails for another reason", async () => {
		vi.mocked(createVersionRow).mockRejectedValue(new Error("disk on fire"))
		await expect(acceptProposal("p1", "editor")).rejects.toThrow(/disk on fire/)
		expect(mocked.$transaction).toHaveBeenCalledTimes(1)
	})
})

describe("declining a proposal", () => {
	it("is allowed for editors and for the author, and deletes the rendered files", async () => {
		await declineProposal("p1", { userId: "author", role: "MEMBER" })
		expect(storage.remove).toHaveBeenCalledWith("uploads/edit.png")
		await declineProposal("p1", { userId: "someone", role: "EDITOR" })
	})

	it("stops pointing at the files it deleted", async () => {
		await declineProposal("p1", { userId: "author", role: "MEMBER" })
		expect(mocked.proposal.updateMany).toHaveBeenCalledWith({
			where: { id: "p1" },
			data: { url: null, thumbnailUrl: null },
		})
	})

	it("is refused for other members", async () => {
		await expect(declineProposal("p1", { userId: "someone", role: "MEMBER" })).rejects.toThrow(/Only an editor/)
		expect(storage.remove).not.toHaveBeenCalled()
	})

	it("never touches an accepted proposal, whose file now belongs to a version", async () => {
		mocked.proposal.updateMany.mockResolvedValue({ count: 0 })
		await expect(declineProposal("p1", { userId: "author", role: "EDITOR" })).rejects.toThrow(/already decided/)
		expect(storage.remove).not.toHaveBeenCalled()
	})
})

describe("applying a recipe to many assets", () => {
	it("proposes on each asset's latest version of the right type and reports the rest", async () => {
		mocked.recipe.findFirst.mockResolvedValue({ id: "r1", name: "Grade", mediaType: "IMAGE", steps: [{ op: "image.adjust", params: { exposure: 0.2 } }] } as never)
		mocked.asset.findMany.mockResolvedValue([
			{ id: "a1", versions: [{ id: "a1v3", mediaType: "IMAGE" }] },
			{ id: "a2", versions: [{ id: "a2v1", mediaType: "VIDEO" }] },
		] as never)
		mocked.assetVersion.findUnique.mockResolvedValue({ id: "a1v3", mediaType: "IMAGE", asset: { projectId: "proj" } } as never)

		const result = await applyRecipe("r1", "proj", ["a1", "a2", "a3", "a1"], "author")

		expect(result.proposals).toHaveLength(1)
		expect(result.skipped).toEqual([
			{ assetId: "a2", reason: "is not image" },
			{ assetId: "a3", reason: "not in this project" },
		])
	})

	it("records an agent's batch as the agent's work", async () => {
		mocked.recipe.findFirst.mockResolvedValue({ id: "r1", name: "Grade", mediaType: "IMAGE", steps: [{ op: "image.adjust", params: { exposure: 0.2 } }] } as never)
		mocked.asset.findMany.mockResolvedValue([{ id: "a1", versions: [{ id: "a1v3", mediaType: "IMAGE" }] }] as never)
		mocked.assetVersion.findUnique.mockResolvedValue({ id: "a1v3", mediaType: "IMAGE", asset: { projectId: "proj" } } as never)

		await applyRecipe("r1", "proj", ["a1"], "agent-user", { origin: "AGENT", agentRunId: "run1" })

		expect(mocked.proposal.create).toHaveBeenCalledWith(
			expect.objectContaining({ data: expect.objectContaining({ origin: "AGENT", agentRunId: "run1" }) })
		)
	})

	it("checks render capacity for the whole batch up front", async () => {
		mocked.recipe.findFirst.mockResolvedValue({ id: "r1", name: "Grade", mediaType: "IMAGE", steps: [] } as never)
		mocked.asset.findMany.mockResolvedValue(
			Array.from({ length: 3 }, (_, index) => ({ id: `a${index}`, versions: [{ id: `v${index}`, mediaType: "IMAGE" }] })) as never
		)
		mocked.proposal.count.mockResolvedValue(48)

		await expect(applyRecipe("r1", "proj", ["a0", "a1", "a2"], "author")).rejects.toThrow(/Too many edits/)
		expect(mocked.proposal.create).not.toHaveBeenCalled()
	})
})
