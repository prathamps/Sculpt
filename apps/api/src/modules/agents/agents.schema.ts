import { z } from "zod"
import { AGENT_MODELS } from "./hosted-runner"

const instructions = z.string().trim().max(4000).nullable().optional()
const apiKey = z.string().trim().max(500).nullable().optional()
const model = z.enum(AGENT_MODELS).nullable().optional()
const maxRunsPerDay = z.number().int().min(1).max(500).optional()

export const createAgentSchema = z.object({
	handle: z.string().trim().toLowerCase().min(3).max(32),
	runtime: z.enum(["HOSTED", "LOCAL"]).default("HOSTED"),
	model,
	instructions,
	apiKey,
	maxRunsPerDay,
})

export const updateAgentSchema = z.object({
	runtime: z.enum(["HOSTED", "LOCAL"]).optional(),
	model,
	instructions,
	apiKey,
	maxRunsPerDay,
	enabled: z.boolean().optional(),
})

export const requestRunSchema = z.object({
	instruction: z.string().trim().min(1).max(4000),
	assetVersionId: z.string().min(1).max(64).optional(),
})

export const listRunsQuerySchema = z.object({
	agentId: z.string().min(1).max(64).optional(),
})

export const claimRunSchema = z.object({
	bridge: z.string().trim().min(1).max(80).default("local bridge"),
})

export const completeRunSchema = z.object({
	status: z.enum(["SUCCEEDED", "FAILED"]),
	summary: z.string().trim().max(4000).optional(),
	failureReason: z.string().trim().max(1000).optional(),
})
