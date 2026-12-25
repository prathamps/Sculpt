import { describe, expect, it } from "vitest"
import { failureOutcome, retryDelayMs, truncatedError } from "./job-queue"

describe("job retries", () => {
	it("retry until the last allowed attempt, then give up", () => {
		expect(failureOutcome({ attempts: 1, maxAttempts: 3 }, true)).toBe("retry")
		expect(failureOutcome({ attempts: 2, maxAttempts: 3 }, true)).toBe("retry")
		expect(failureOutcome({ attempts: 3, maxAttempts: 3 }, true)).toBe("give_up")
	})

	it("give up at once on errors that retrying cannot fix", () => {
		expect(failureOutcome({ attempts: 1, maxAttempts: 3 }, false)).toBe("give_up")
	})

	it("back off exponentially and cap the wait", () => {
		expect(retryDelayMs(1)).toBe(5000)
		expect(retryDelayMs(2)).toBe(10000)
		expect(retryDelayMs(30)).toBe(10 * 60000)
	})

	it("keep stored error messages short", () => {
		expect(truncatedError(new Error("x".repeat(5000)))).toHaveLength(2000)
		expect(truncatedError("plain")).toBe("plain")
	})
})
