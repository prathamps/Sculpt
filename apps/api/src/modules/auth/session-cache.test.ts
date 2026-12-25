import { describe, expect, it, vi, beforeEach } from "vitest"

vi.mock("../../lib/prisma", () => ({
	prisma: {
		user: { findUnique: vi.fn(), update: vi.fn() },
		revokedSession: { findUnique: vi.fn(), upsert: vi.fn() },
	},
}))

vi.mock("../oauth/credential-changes", () => ({
	endDelegatedAccess: vi.fn(async () => ({ connections: 0, personalAccessTokens: 0 })),
}))

import { prisma } from "../../lib/prisma"
import { endDelegatedAccess } from "../oauth/credential-changes"
import {
	clearSessionCache,
	revokeAllSessionsForUser,
	revokeSession,
	userForSession,
} from "./session.service"

const mocked = vi.mocked(prisma, true)

const claims = { id: "u1", jti: "session-1", ver: 0, typ: "user" as const, sst: 0 }

beforeEach(() => {
	vi.clearAllMocks()
	clearSessionCache()
	mocked.revokedSession.findUnique.mockResolvedValue(null)
	mocked.user.findUnique.mockResolvedValue({ id: "u1", tokenVersion: 0 } as never)
})

describe("userForSession", () => {
	it("serves repeated requests on one session from a single lookup", async () => {
		await userForSession(claims)
		await userForSession(claims)

		expect(mocked.user.findUnique).toHaveBeenCalledTimes(1)
	})

	it("rejects the session immediately after a logout on this instance", async () => {
		await userForSession(claims)
		await revokeSession(claims)
		mocked.revokedSession.findUnique.mockResolvedValue({ jti: "session-1" } as never)

		expect(await userForSession(claims)).toBeNull()
	})

	it("signs out every token of the same sign-in, so a cookie that was slid before logout stops working", async () => {
		const slidCopy = { ...claims, jti: "session-1-slid" }
		await revokeSession(claims)
		const revoked = (mocked.revokedSession.upsert.mock.calls[0]![0] as { create: { jti: string } }).create.jti
		mocked.revokedSession.findUnique.mockImplementation((async ({ where }: { where: { jti: string } }) =>
			where.jti === revoked ? { jti: revoked } : null) as never)

		expect(await userForSession(slidCopy)).toBeNull()
		expect(await userForSession({ ...claims, jti: "another-device", sst: 5 })).not.toBeNull()
	})

	it("keeps a logout on record for as long as any token of that sign-in could still be valid", async () => {
		await revokeSession({ ...claims, sst: Date.now() })
		const { expiresAt } = (mocked.revokedSession.upsert.mock.calls[0]![0] as { create: { expiresAt: Date } }).create

		expect(expiresAt.getTime() - Date.now()).toBeGreaterThan(7 * 24 * 3600000)
	})

	it("rejects every session immediately after the user's sessions are revoked", async () => {
		await userForSession(claims)
		await revokeAllSessionsForUser("u1")
		mocked.user.findUnique.mockResolvedValue({ id: "u1", tokenVersion: 1 } as never)

		expect(await userForSession(claims)).toBeNull()
		expect(vi.mocked(endDelegatedAccess)).toHaveBeenCalledWith("u1", "signed_out_everywhere")
	})

	it("never caches a session whose token version is stale", async () => {
		mocked.user.findUnique.mockResolvedValue({ id: "u1", tokenVersion: 2 } as never)

		expect(await userForSession(claims)).toBeNull()
		expect(await userForSession(claims)).toBeNull()
		expect(mocked.user.findUnique).toHaveBeenCalledTimes(2)
	})
})
