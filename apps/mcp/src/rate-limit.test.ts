import { describe, expect, it } from "vitest"
import { createFixedWindowLimiter } from "./rate-limit.js"

describe("createFixedWindowLimiter", () => {
	it("refuses a key that goes over its limit and says when to come back", () => {
		const limiter = createFixedWindowLimiter({ limit: 2, windowMs: 60000 })

		expect(limiter.take("a", 0).allowed).toBe(true)
		expect(limiter.take("a", 1000).allowed).toBe(true)
		expect(limiter.take("a", 2000)).toEqual({ allowed: false, retryAfterSeconds: 58 })
	})

	it("counts every key on its own", () => {
		const limiter = createFixedWindowLimiter({ limit: 1, windowMs: 60000 })

		expect(limiter.take("a", 0).allowed).toBe(true)
		expect(limiter.take("b", 0).allowed).toBe(true)
		expect(limiter.take("a", 1).allowed).toBe(false)
	})

	it("starts counting afresh once the window has passed", () => {
		const limiter = createFixedWindowLimiter({ limit: 1, windowMs: 60000 })

		limiter.take("a", 0)
		expect(limiter.take("a", 59999).allowed).toBe(false)
		expect(limiter.take("a", 60000).allowed).toBe(true)
	})

	it("never remembers more keys than it was told to", () => {
		const limiter = createFixedWindowLimiter({ limit: 1, windowMs: 60000, maxTrackedKeys: 2 })

		limiter.take("a", 0)
		limiter.take("b", 0)
		limiter.take("c", 0)

		expect(limiter.take("a", 1).allowed).toBe(true)
	})
})
