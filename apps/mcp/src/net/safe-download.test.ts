import { describe, expect, it } from "vitest"
import { fileNameFrom } from "./safe-download.js"

describe("naming a downloaded file", () => {
	it("decodes the last path segment", () => {
		expect(fileNameFrom(new URL("https://example.com/art/hero%20v2.png"))).toBe("hero v2.png")
	})

	it("keeps a name with a malformed percent sequence instead of throwing", () => {
		expect(fileNameFrom(new URL("https://example.com/100%.png"))).toBe("100%.png")
	})

	it("has no name for a bare host", () => {
		expect(fileNameFrom(new URL("https://example.com/"))).toBeNull()
	})
})
