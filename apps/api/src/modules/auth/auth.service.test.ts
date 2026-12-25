import { describe, expect, it, vi, beforeEach } from "vitest"

vi.mock("../../lib/prisma", () => ({
	prisma: {
		user: {
			findFirst: vi.fn(),
			findUnique: vi.fn(),
			update: vi.fn(),
			create: vi.fn(),
		},
		mfaRecoveryCode: { deleteMany: vi.fn() },
	},
}))

vi.mock("../audit/audit.service", () => ({
	recordAudit: vi.fn(),
}))

vi.mock("../oauth/credential-changes", () => ({
	endDelegatedAccess: vi.fn(async () => ({ connections: 0, personalAccessTokens: 0 })),
}))

import { prisma } from "../../lib/prisma"
import { recordAudit } from "../audit/audit.service"
import bcrypt from "bcrypt"
import { endDelegatedAccess } from "../oauth/credential-changes"
import { changeUserPassword, findOrCreateOAuthUser } from "./auth.service"

const mocked = vi.mocked(prisma, true)

const googleIdentity = {
	provider: "google",
	providerId: "g-123",
	email: "victim@corp.com",
	emailVerified: true,
	name: "Victim",
	avatarUrl: null,
}

beforeEach(() => {
	vi.clearAllMocks()
})

describe("findOrCreateOAuthUser", () => {
	it("returns the user already linked to this provider identity", async () => {
		const linkedUser = { id: "u1", avatarUrl: "x" }
		mocked.user.findFirst.mockResolvedValue(linkedUser as never)

		const user = await findOrCreateOAuthUser(googleIdentity)

		expect(user).toBe(linkedUser)
		expect(mocked.user.findUnique).not.toHaveBeenCalled()
	})

	it("refuses to link an existing account when the provider email is unverified", async () => {
		mocked.user.findFirst.mockResolvedValue(null)
		mocked.user.findUnique.mockResolvedValue({
			id: "victim",
			providerId: null,
		} as never)

		const user = await findOrCreateOAuthUser({
			...googleIdentity,
			emailVerified: false,
		})

		expect(user).toBeNull()
		expect(mocked.user.update).not.toHaveBeenCalled()
		expect(mocked.user.create).not.toHaveBeenCalled()
	})

	it("refuses to hijack an account already linked to another provider identity", async () => {
		mocked.user.findFirst.mockResolvedValue(null)
		mocked.user.findUnique.mockResolvedValue({
			id: "victim",
			providerId: "github-999",
		} as never)

		const user = await findOrCreateOAuthUser(googleIdentity)

		expect(user).toBeNull()
		expect(mocked.user.update).not.toHaveBeenCalled()
	})

	it("links a verified provider email to an unlinked account and audits it", async () => {
		mocked.user.findFirst.mockResolvedValue(null)
		mocked.user.findUnique.mockResolvedValue({
			id: "u2",
			providerId: null,
			avatarUrl: null,
		} as never)
		mocked.user.update.mockResolvedValue({ id: "u2" } as never)

		const user = await findOrCreateOAuthUser(googleIdentity)

		expect(user).toEqual({ id: "u2" })
		expect(mocked.user.update).toHaveBeenCalledWith(
			expect.objectContaining({
				where: { id: "u2" },
				data: expect.objectContaining({
					provider: "google",
					providerId: "g-123",
				}),
			})
		)
		expect(vi.mocked(recordAudit)).toHaveBeenCalledWith(
			expect.objectContaining({ action: "user.oauth_linked" })
		)
	})

	it("revokes the password, two-factor setup, sessions and tokens of an unverified account when its email owner links it", async () => {
		mocked.user.findFirst.mockResolvedValue(null)
		mocked.user.findUnique.mockResolvedValue({
			id: "squatted",
			providerId: null,
			avatarUrl: null,
		} as never)
		mocked.user.update.mockResolvedValue({ id: "squatted" } as never)

		await findOrCreateOAuthUser(googleIdentity)

		expect(mocked.user.update).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({
					password: null,
					totpSecret: null,
					totpEnabledAt: null,
					tokenVersion: { increment: 1 },
				}),
			})
		)
		expect(mocked.mfaRecoveryCode.deleteMany).toHaveBeenCalledWith({ where: { userId: "squatted" } })
		expect(vi.mocked(endDelegatedAccess)).toHaveBeenCalledWith("squatted", "signed_out_everywhere")
	})

	it("creates a fresh account when no user owns the email", async () => {
		mocked.user.findFirst.mockResolvedValue(null)
		mocked.user.findUnique.mockResolvedValue(null)
		mocked.user.create.mockResolvedValue({ id: "new" } as never)

		const user = await findOrCreateOAuthUser(googleIdentity)

		expect(user).toEqual({ id: "new" })
	})
})

describe("changeUserPassword", () => {
	beforeEach(() => vi.clearAllMocks())

	it("ends every app connection and personal access token after the password changes", async () => {
		mocked.user.findUnique.mockResolvedValue({
			id: "u1",
			password: await bcrypt.hash("old-password", 4),
		} as never)

		await changeUserPassword("u1", "old-password", "new-password-123")

		expect(mocked.user.update).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({ tokenVersion: { increment: 1 } }),
			})
		)
		expect(vi.mocked(endDelegatedAccess)).toHaveBeenCalledWith("u1", "password_changed")
	})

	it("leaves delegated access alone when the current password is wrong", async () => {
		mocked.user.findUnique.mockResolvedValue({
			id: "u1",
			password: await bcrypt.hash("old-password", 4),
		} as never)

		await expect(changeUserPassword("u1", "guess", "new-password-123")).rejects.toThrow()
		expect(vi.mocked(endDelegatedAccess)).not.toHaveBeenCalled()
	})
})
