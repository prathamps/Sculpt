import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("../../lib/prisma", () => {
	const prisma = {
		agent: { count: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
		agentRun: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
		user: { create: vi.fn(), findUnique: vi.fn(), findMany: vi.fn() },
		projectMember: { create: vi.fn() },
		$transaction: vi.fn(),
	}
	prisma.$transaction.mockImplementation(async (work: (tx: typeof prisma) => unknown) => work(prisma))
	return { prisma }
})

vi.mock("./agent-runs.service", () => ({ requestRun: vi.fn(), replyAsAgent: vi.fn() }))

import { prisma } from "../../lib/prisma"
import { ConflictError } from "../../lib/errors"
import { hashSecret } from "../oauth/secrets"
import { createAgent } from "./agents.service"
import { AGENT_RUN_SCOPES, clearAgentRunTokenCache, verifyAgentRunToken } from "./agent-run-tokens"
import { dispatchAgentMentions, listenForAgentMentions } from "./agent-mentions"
import { announceCommentCreated } from "../comments/comment-events"
import { replyAsAgent, requestRun } from "./agent-runs.service"

const mocked = vi.mocked(prisma, true)

beforeEach(() => {
	vi.clearAllMocks()
	clearAgentRunTokenCache()
	mocked.$transaction.mockImplementation((async (work: (tx: typeof prisma) => unknown) => work(prisma)) as never)
})

describe("creating agents", () => {
	it("requires a mentionable handle", async () => {
		await expect(createAgent("p1", { handle: "Fixer Bot", runtime: "LOCAL" }, "owner")).rejects.toThrow(/lowercase/)
		await expect(createAgent("p1", { handle: "ab", runtime: "LOCAL" }, "owner")).rejects.toThrow(/lowercase/)
	})

	it("requires an API key for agents that run on the server", async () => {
		await expect(createAgent("p1", { handle: "cloudy", runtime: "HOSTED" }, "owner")).rejects.toThrow(/API key/)
	})

	it("gives the agent its own non-human identity that joins the project as a member", async () => {
		mocked.agent.count.mockResolvedValue(0)
		mocked.user.create.mockResolvedValue({ id: "agent-user" } as never)
		mocked.agent.create.mockImplementation((async ({ data }: { data: Record<string, unknown> }) => ({ id: "a1", createdAt: new Date(), updatedAt: new Date(), enabled: true, ...data })) as never)

		const agent = await createAgent("p1", { handle: "fixer", runtime: "LOCAL" }, "owner")

		expect(mocked.user.create).toHaveBeenCalledWith({
			data: expect.objectContaining({ kind: "AGENT", name: "fixer", emailNotifications: false, email: expect.stringMatching(/@agents\.sculpt\.invalid$/) }),
		})
		expect(mocked.projectMember.create).toHaveBeenCalledWith({ data: { projectId: "p1", userId: "agent-user", role: "MEMBER" } })
		expect(agent).toMatchObject({ handle: "fixer", hasApiKey: false })
		expect(agent).not.toHaveProperty("apiKeyCiphertext")
	})
})

describe("agent run tokens", () => {
	const run = (overrides: Record<string, unknown> = {}) => ({
		id: "r1",
		status: "RUNNING",
		tokenExpiresAt: new Date(Date.now() + 60000),
		projectId: "p1",
		agent: { id: "a1", userId: "agent-user", enabled: true },
		...overrides,
	})

	it("authenticate as the agent with read and feedback scopes only while the run is running", async () => {
		mocked.agentRun.findUnique.mockResolvedValue(run() as never)
		const verified = await verifyAgentRunToken("sculpt_agt_abc")
		expect(verified).toMatchObject({ runId: "r1", userId: "agent-user", scopes: AGENT_RUN_SCOPES })
		expect(mocked.agentRun.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { tokenHash: hashSecret("sculpt_agt_abc") } }))
		expect(AGENT_RUN_SCOPES).not.toContain("sculpt:content")
	})

	it("stop working once the run ends, expires or the agent is turned off", async () => {
		mocked.agentRun.findUnique.mockResolvedValueOnce(run({ status: "SUCCEEDED" }) as never)
		expect(await verifyAgentRunToken("sculpt_agt_1")).toBeNull()
		mocked.agentRun.findUnique.mockResolvedValueOnce(run({ tokenExpiresAt: new Date(Date.now() - 1) }) as never)
		expect(await verifyAgentRunToken("sculpt_agt_2")).toBeNull()
		mocked.agentRun.findUnique.mockResolvedValueOnce(run({ agent: { id: "a1", userId: "u", enabled: false } }) as never)
		expect(await verifyAgentRunToken("sculpt_agt_3")).toBeNull()
	})

	it("ignore tokens of other kinds without a lookup", async () => {
		expect(await verifyAgentRunToken("sculpt_pat_abc")).toBeNull()
		expect(mocked.agentRun.findUnique).not.toHaveBeenCalled()
	})
})

describe("mention dispatch", () => {
	const comment = { id: "c1", content: "@fixer brighten", assetVersionId: "v1", internal: false }

	it("starts one run per mentioned agent for a person's comment", async () => {
		mocked.user.findUnique.mockResolvedValue({ kind: "HUMAN" } as never)
		mocked.agent.findMany.mockResolvedValue([{ id: "a1" }] as never)

		await dispatchAgentMentions(comment, "person", ["agent-user"])

		expect(requestRun).toHaveBeenCalledWith({
			agentId: "a1",
			requestedById: "person",
			instruction: "@fixer brighten",
			triggerCommentId: "c1",
			assetVersionId: "v1",
		})
	})

	it("never lets one agent trigger another", async () => {
		mocked.user.findUnique.mockResolvedValue({ kind: "AGENT" } as never)
		await dispatchAgentMentions(comment, "agent-user-2", ["agent-user"])
		expect(requestRun).not.toHaveBeenCalled()
	})

	it("ignores internal notes, which agents cannot read", async () => {
		await dispatchAgentMentions({ ...comment, internal: true }, "person", ["agent-user"])
		expect(mocked.user.findUnique).not.toHaveBeenCalled()
	})

	it("replies in the thread when the agent cannot start", async () => {
		mocked.user.findUnique.mockResolvedValue({ kind: "HUMAN" } as never)
		mocked.agent.findMany.mockResolvedValue([{ id: "a1" }] as never)
		vi.mocked(requestRun).mockRejectedValue(new ConflictError("@fixer has reached its limit of 5 runs a day"))

		await dispatchAgentMentions(comment, "person", ["agent-user"])

		expect(replyAsAgent).toHaveBeenCalledWith({ agentId: "a1", triggerCommentId: "c1" }, expect.stringContaining("limit of 5 runs"))
	})

	it("never posts internal error details in the thread", async () => {
		mocked.user.findUnique.mockResolvedValue({ kind: "HUMAN" } as never)
		mocked.agent.findMany.mockResolvedValue([{ id: "a1" }] as never)
		vi.mocked(requestRun).mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.5:5432"))

		await dispatchAgentMentions(comment, "person", ["agent-user"])

		expect(vi.mocked(replyAsAgent).mock.calls[0][1]).not.toContain("ECONNREFUSED")
	})
})

describe("listening for mentions", () => {
	it("skips replies inside internal threads, which agents cannot read", async () => {
		const stop = listenForAgentMentions()
		mocked.user.findUnique.mockResolvedValue({ kind: "HUMAN" } as never)
		mocked.agent.findMany.mockResolvedValue([{ id: "a1" }] as never)
		const comment = { id: "c2", content: "@fixer", assetVersionId: "v1", internal: false }

		await announceCommentCreated({ comment, authorId: "person", mentionedAgentUserIds: ["agent-user"], inInternalThread: true })
		expect(requestRun).not.toHaveBeenCalled()

		await announceCommentCreated({ comment, authorId: "person", mentionedAgentUserIds: ["agent-user"], inInternalThread: false })
		expect(requestRun).toHaveBeenCalledTimes(1)
		stop()
	})
})
