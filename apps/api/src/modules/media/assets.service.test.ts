import { describe, expect, it, vi, beforeEach } from "vitest"

vi.mock("../../lib/prisma", () => ({
	prisma: {
		$transaction: vi.fn(),
		asset: {
			create: vi.fn(),
			findUnique: vi.fn(),
			findMany: vi.fn(),
			count: vi.fn(),
			delete: vi.fn(),
		},
		assetVersion: {
			create: vi.fn(),
			findFirst: vi.fn(),
			findUnique: vi.fn(),
			count: vi.fn(),
			delete: vi.fn(),
		},
		storedFile: {
			createMany: vi.fn(),
			deleteMany: vi.fn(),
			findUnique: vi.fn(),
		},
		commentAttachment: {
			findMany: vi.fn(),
		},
		proposal: {
			findMany: vi.fn().mockResolvedValue([]),
			updateMany: vi.fn().mockResolvedValue({ count: 0 }),
		},
	},
}))

vi.mock("../../storage", () => ({
	storage: {
		store: vi.fn(),
		remove: vi.fn(),
	},
}))

import { Prisma } from "@prisma/client"
import { prisma } from "../../lib/prisma"
import { storage } from "../../storage"
import {
	addAssetsToProject,
	addAssetVersion,
	deleteAsset,
	deleteAssetVersion,
	listProjectMedia,
} from "./assets.service"

const mocked = vi.mocked(prisma, true)
const mockedStorage = vi.mocked(storage, true)

const versionNumberConflict = () =>
	new Prisma.PrismaClientKnownRequestError("unique violation", {
		code: "P2002",
		clientVersion: "test",
	})

beforeEach(() => {
	vi.clearAllMocks()
	mocked.$transaction.mockImplementation(async (arg: unknown) =>
		typeof arg === "function" ? (arg as (tx: unknown) => unknown)(prisma) : arg
	)
})

describe("addAssetsToProject", () => {
	it("persists mediaType, duration and thumbnailUrl on the first version", async () => {
		mocked.asset.create.mockResolvedValue({ versions: [] } as never)

		await addAssetsToProject([
			{
				url: "uploads/a.mp4",
				name: "a.mp4",
				projectId: "p1",
				mediaType: "VIDEO",
				duration: 12.4,
				thumbnailUrl: "uploads/a-thumb.jpg",
			},
		])

		expect(mocked.asset.create).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({
					versions: {
						create: expect.objectContaining({
							mediaType: "VIDEO",
							duration: 12.4,
							thumbnailUrl: "uploads/a-thumb.jpg",
						}),
					},
				}),
			})
		)
	})

	it("creates every image inside one transaction so a failure leaves no orphan rows", async () => {
		mocked.asset.create.mockResolvedValue({ versions: [] } as never)

		await addAssetsToProject([
			{ url: "uploads/a.png", name: "a.png", projectId: "p1" },
			{ url: "uploads/b.png", name: "b.png", projectId: "p1" },
		])

		expect(mocked.$transaction).toHaveBeenCalledTimes(1)
		expect(mocked.asset.create).toHaveBeenCalledTimes(2)
	})

	it("records which version and kind of file each stored asset is, so access can be authorized and audited", async () => {
		mocked.asset.create.mockResolvedValue({
			versions: [
				{ id: "v1", url: "uploads/a.png", thumbnailUrl: "uploads/a-t.jpg", proxyUrl: null },
			],
		} as never)

		await addAssetsToProject([
			{ url: "uploads/a.png", name: "a.png", projectId: "p1" },
		])

		expect(mocked.storedFile.createMany).toHaveBeenCalledWith(
			expect.objectContaining({
				data: [
					{ storedPath: "a.png", kind: "ORIGINAL", assetVersionId: "v1", projectId: "p1" },
					{ storedPath: "a-t.jpg", kind: "THUMBNAIL", assetVersionId: "v1", projectId: "p1" },
				],
				skipDuplicates: true,
			})
		)
	})
})

describe("addAssetVersion", () => {
	it("increments the version number and defaults the name", async () => {
		mocked.assetVersion.findFirst.mockResolvedValue({
			versionNumber: 3,
		} as never)
		mocked.assetVersion.create.mockResolvedValue({
			url: "uploads/b.pdf",
			thumbnailUrl: null,
			proxyUrl: null,
			asset: { projectId: "p1" },
		} as never)

		await addAssetVersion("img1", "uploads/b.pdf", {
			mediaType: "PDF",
			thumbnailUrl: "uploads/b-thumb.jpg",
		})

		expect(mocked.assetVersion.create).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({
					versionName: "Version 4",
					versionNumber: 4,
					mediaType: "PDF",
					thumbnailUrl: "uploads/b-thumb.jpg",
				}),
			})
		)
	})

	it("retries with a fresh number when two uploads race for the same version", async () => {
		mocked.assetVersion.findFirst
			.mockResolvedValueOnce({ versionNumber: 1 } as never)
			.mockResolvedValueOnce({ versionNumber: 2 } as never)
		mocked.assetVersion.create
			.mockRejectedValueOnce(versionNumberConflict())
			.mockResolvedValueOnce({
				url: "uploads/c.png",
				thumbnailUrl: null,
				proxyUrl: null,
				asset: { projectId: "p1" },
			} as never)

		await addAssetVersion("img1", "uploads/c.png")

		expect(mocked.assetVersion.create).toHaveBeenCalledTimes(2)
		const secondAttempt = mocked.assetVersion.create.mock.calls[1][0] as {
			data: { versionNumber: number }
		}
		expect(secondAttempt.data.versionNumber).toBe(3)
	})

	it("gives up with a clear error when the race never resolves", async () => {
		mocked.assetVersion.findFirst.mockResolvedValue({
			versionNumber: 1,
		} as never)
		mocked.assetVersion.create.mockRejectedValue(versionNumberConflict())

		await expect(addAssetVersion("img1", "uploads/d.png")).rejects.toThrow(
			/at the same time/i
		)
	})

	it("propagates errors that are not version-number conflicts", async () => {
		mocked.assetVersion.findFirst.mockResolvedValue(null)
		mocked.assetVersion.create.mockRejectedValue(new Error("database is down"))

		await expect(addAssetVersion("img1", "uploads/e.png")).rejects.toThrow(
			"database is down"
		)
		expect(mocked.assetVersion.create).toHaveBeenCalledTimes(1)
	})
})

describe("deleteAsset", () => {
	beforeEach(() => {
		mocked.commentAttachment.findMany.mockResolvedValue([])
	})

	it("removes every version file and its thumbnail when present", async () => {
		mocked.asset.findUnique.mockResolvedValue({
			id: "img1",
			versions: [
				{ url: "uploads/v1.png", thumbnailUrl: null },
				{ url: "uploads/v2.mp4", thumbnailUrl: "uploads/v2-thumb.jpg" },
			],
		} as never)
		mocked.asset.delete.mockResolvedValue({} as never)

		await deleteAsset("img1")

		expect(mockedStorage.remove).toHaveBeenCalledTimes(3)
		expect(mockedStorage.remove).toHaveBeenCalledWith("uploads/v1.png")
		expect(mockedStorage.remove).toHaveBeenCalledWith("uploads/v2.mp4")
		expect(mockedStorage.remove).toHaveBeenCalledWith("uploads/v2-thumb.jpg")
	})

	it("forgets asset ownership so the paths stop resolving", async () => {
		mocked.asset.findUnique.mockResolvedValue({
			id: "img1",
			versions: [{ url: "uploads/v1.png", thumbnailUrl: null }],
		} as never)
		mocked.asset.delete.mockResolvedValue({} as never)

		await deleteAsset("img1")

		expect(mocked.storedFile.deleteMany).toHaveBeenCalledWith({
			where: { storedPath: { in: ["v1.png"] } },
		})
	})

	it("removes files attached to comments on any of its versions", async () => {
		mocked.asset.findUnique.mockResolvedValue({
			id: "img1",
			versions: [{ url: "uploads/v1.png", thumbnailUrl: null }],
		} as never)
		mocked.commentAttachment.findMany.mockResolvedValue([
			{ url: "uploads/attached.pdf" },
		] as never)
		mocked.asset.delete.mockResolvedValue({} as never)

		await deleteAsset("img1")

		expect(mocked.commentAttachment.findMany).toHaveBeenCalledWith({
			where: { comment: { assetVersion: { assetId: "img1" } } },
			select: { url: true },
		})
		expect(mockedStorage.remove).toHaveBeenCalledWith("uploads/attached.pdf")
	})

	it("removes the files of proposals nobody accepted, but not accepted ones that now belong to a version", async () => {
		mocked.asset.findUnique.mockResolvedValue({ id: "img1", versions: [] } as never)
		mocked.proposal.findMany.mockResolvedValue([{ url: "uploads/edit.png", thumbnailUrl: "uploads/edit-thumb.jpg" }] as never)
		mocked.asset.delete.mockResolvedValue({} as never)

		await deleteAsset("img1")

		expect(mocked.proposal.findMany).toHaveBeenCalledWith(expect.objectContaining({
			where: { baseVersion: { assetId: "img1" }, status: { not: "ACCEPTED" } },
		}))
		expect(mockedStorage.remove).toHaveBeenCalledWith("uploads/edit.png")
		expect(mockedStorage.remove).toHaveBeenCalledWith("uploads/edit-thumb.jpg")
	})
})

describe("deleteAssetVersion", () => {
	beforeEach(() => {
		mocked.commentAttachment.findMany.mockResolvedValue([])
	})

	it("refuses to delete the only version", async () => {
		mocked.assetVersion.findUnique.mockResolvedValue({
			id: "v1",
			assetId: "img1",
			url: "uploads/v1.png",
			thumbnailUrl: null,
		} as never)
		mocked.assetVersion.count.mockResolvedValue(1)

		await expect(deleteAssetVersion("v1")).rejects.toThrow(
			"Cannot delete the only version of a file"
		)
		expect(mocked.assetVersion.delete).not.toHaveBeenCalled()
	})

	it("removes the file and its thumbnail", async () => {
		mocked.assetVersion.findUnique.mockResolvedValue({
			id: "v2",
			assetId: "img1",
			url: "uploads/v2.mp4",
			thumbnailUrl: "uploads/v2-thumb.jpg",
		} as never)
		mocked.assetVersion.count.mockResolvedValue(2)
		mocked.assetVersion.delete.mockResolvedValue({} as never)

		await deleteAssetVersion("v2")

		expect(mockedStorage.remove).toHaveBeenCalledWith("uploads/v2.mp4")
		expect(mockedStorage.remove).toHaveBeenCalledWith("uploads/v2-thumb.jpg")
		expect(mocked.proposal.updateMany).toHaveBeenCalledWith({
			where: { acceptedVersionId: "v2" },
			data: { url: null, thumbnailUrl: null },
		})
	})

	it("removes files attached to the version comments", async () => {
		mocked.assetVersion.findUnique.mockResolvedValue({
			id: "v2",
			assetId: "img1",
			url: "uploads/v2.mp4",
			thumbnailUrl: null,
		} as never)
		mocked.assetVersion.count.mockResolvedValue(2)
		mocked.assetVersion.delete.mockResolvedValue({} as never)
		mocked.commentAttachment.findMany.mockResolvedValue([
			{ url: "uploads/ref.png" },
		] as never)

		await deleteAssetVersion("v2")

		expect(mocked.commentAttachment.findMany).toHaveBeenCalledWith({
			where: { comment: { assetVersionId: "v2" } },
			select: { url: true },
		})
		expect(mockedStorage.remove).toHaveBeenCalledWith("uploads/ref.png")
	})
})

describe("listProjectMedia", () => {
	beforeEach(() => {
		mocked.asset.count.mockResolvedValue(0)
		mocked.asset.findMany.mockResolvedValue([])
	})

	it("returns one page in the requested order instead of the whole project", async () => {
		mocked.asset.findMany.mockResolvedValue([
			{ id: "i1", name: "a.png", versions: [{ id: "v3" }] },
		] as never)
		mocked.asset.count.mockResolvedValueOnce(130)

		const result = await listProjectMedia("p1", {
			folderId: null,
			sort: "a-z",
			page: { page: 2, pageSize: 60 },
		})

		expect(mocked.asset.findMany).toHaveBeenCalledWith(
			expect.objectContaining({
				where: { projectId: "p1", folderId: null },
				orderBy: [{ name: "asc" }, { id: "asc" }],
				skip: 60,
				take: 60,
			})
		)
		expect(result.items[0].latestVersion).toEqual({ id: "v3" })
		expect(result.total).toBe(130)
		expect(result.totalPages).toBe(3)
	})

	it("filters by name and media type on the server", async () => {
		await listProjectMedia("p1", {
			search: "hero",
			mediaType: "VIDEO",
			sort: "newest",
			page: { page: 1, pageSize: 60 },
		})

		expect(mocked.asset.findMany).toHaveBeenCalledWith(
			expect.objectContaining({
				where: {
					projectId: "p1",
					name: { contains: "hero", mode: "insensitive" },
					versions: { some: { mediaType: "VIDEO" } },
				},
			})
		)
	})

	it("counts each media type across the folder regardless of the active filter", async () => {
		mocked.asset.count.mockImplementation((async (args: {
			where: { versions?: { some: { mediaType: string } }; name?: unknown }
		}) => {
			if (args.where.name) return 1
			const type = args.where.versions?.some.mediaType
			return { VIDEO: 3, PDF: 2, MODEL: 1 }[type ?? ""] ?? 10
		}) as never)

		const result = await listProjectMedia("p1", {
			search: "x",
			sort: "newest",
			page: { page: 1, pageSize: 60 },
		})

		expect(result.counts).toEqual({
			total: 10,
			images: 4,
			videos: 3,
			pdfs: 2,
			models: 1,
		})
		expect(result.total).toBe(1)
	})
})
