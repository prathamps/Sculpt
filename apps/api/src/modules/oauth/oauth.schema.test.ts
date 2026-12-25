import { describe, expect, it } from "vitest"
import { createPersonalTokenSchema } from "./oauth.schema"

describe("createPersonalTokenSchema", () => {
	const token = { name: "Laptop", scopes: ["sculpt:read"] }

	it("accepts a six-digit authenticator code", () => {
		expect(createPersonalTokenSchema.safeParse({ ...token, code: "123456" }).success).toBe(true)
	})

	it("rejects a code that is not six digits", () => {
		expect(createPersonalTokenSchema.safeParse({ ...token, code: "dddddd" }).success).toBe(false)
		expect(createPersonalTokenSchema.safeParse({ ...token, code: "12345" }).success).toBe(false)
	})
})
