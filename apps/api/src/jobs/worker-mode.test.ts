import { afterEach, describe, expect, it } from "vitest"
import { workerMode } from "./worker-mode"

describe("worker mode", () => {
	afterEach(() => {
		delete process.env.WORKER_MODE
	})

	it("runs jobs inside the API unless a separate worker is configured", () => {
		expect(workerMode()).toBe("inline")
		process.env.WORKER_MODE = "something-else"
		expect(workerMode()).toBe("inline")
	})

	it("leaves jobs to the worker process when WORKER_MODE=external", () => {
		process.env.WORKER_MODE = " External "
		expect(workerMode()).toBe("external")
	})
})
