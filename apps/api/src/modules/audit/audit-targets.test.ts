import { describe, expect, it } from "vitest"
import { AuditTarget } from "./audit-targets"

describe("audit target labels", () => {
	it("keep the labels already written to the hash-chained log, so filtering by target spans every entry", () => {
		expect(AuditTarget).toEqual({
			asset: "image",
			assetVersion: "imageVersion",
			assetVersionChange: "image_version",
			storedFile: "mediaAsset",
		})
	})
})
