import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("../../lib/prisma", () => ({
	prisma: { agentRun: { findFirst: vi.fn(), updateMany: vi.fn() } },
}))

import { prisma } from "../../lib/prisma"
import {
	DEFAULT_RUN_TOKEN_TTL_MS,
	MAX_RUN_TOKEN_LIFETIME_MS,
	extendAgentRunToken,
} from "./agent-run-tokens"

const mocked = vi.mocked(prisma, true)
const NOW = Date.parse("2026-12-25T12:00:00Z")
const MINUTE = 60000

const runningLocalRun = (startedMinutesAgo: number, owners: string[] = ["operator"]) => ({
	startedAt: new Date(NOW - startedMinutesAgo * MINUTE),
	runtime: "LOCAL",
	agent: { createdById: "operator", project: { members: owners.map((userId) => ({ userId })) } },
})

beforeEach(() => {
	vi.clearAllMocks()
	mocked.agentRun.updateMany.mockResolvedValue({ count: 1 })
})

describe("extending an agent run token", () => {
	it("adds the usual window while the run is young", async () => {
		mocked.agentRun.findFirst.mockResolvedValue(runningLocalRun(5) as never)

		const expiresAt = await extendAgentRunToken("r1", DEFAULT_RUN_TOKEN_TTL_MS, NOW)

		expect(expiresAt?.getTime()).toBe(NOW + DEFAULT_RUN_TOKEN_TTL_MS)
	})

	it("never reaches past the hard limit counted from when the run started", async () => {
		mocked.agentRun.findFirst.mockResolvedValue(runningLocalRun(40) as never)

		const expiresAt = await extendAgentRunToken("r1", DEFAULT_RUN_TOKEN_TTL_MS, NOW)

		expect(expiresAt?.getTime()).toBe(NOW - 40 * MINUTE + MAX_RUN_TOKEN_LIFETIME_MS)
	})

	it("refuses once the hard limit has passed, however often the bridge asks", async () => {
		mocked.agentRun.findFirst.mockResolvedValue(runningLocalRun(46) as never)

		expect(await extendAgentRunToken("r1", DEFAULT_RUN_TOKEN_TTL_MS, NOW)).toBeNull()
		expect(mocked.agentRun.updateMany).not.toHaveBeenCalled()
	})

	it("refuses a local run whose operator is no longer an owner of the project", async () => {
		mocked.agentRun.findFirst.mockResolvedValue(runningLocalRun(5, ["someone-else"]) as never)

		expect(await extendAgentRunToken("r1", DEFAULT_RUN_TOKEN_TTL_MS, NOW)).toBeNull()
		expect(mocked.agentRun.updateMany).not.toHaveBeenCalled()
	})

	it("refuses a run that has finished or been cancelled", async () => {
		mocked.agentRun.findFirst.mockResolvedValue(null)

		expect(await extendAgentRunToken("r1", DEFAULT_RUN_TOKEN_TTL_MS, NOW)).toBeNull()
	})
})
