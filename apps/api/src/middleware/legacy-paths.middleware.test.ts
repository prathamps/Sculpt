import { describe, expect, it } from "vitest"
import { currentPathFor } from "./legacy-paths.middleware"

describe("legacy media paths", () => {
	it("serve asset routes from the old /api/images prefix", () => {
		expect(currentPathFor("/api/images/a1")).toBe("/api/assets/a1")
		expect(currentPathFor("/api/images/versions/v1/comments?limit=5")).toBe(
			"/api/assets/versions/v1/comments?limit=5"
		)
		expect(currentPathFor("/api/images")).toBe("/api/assets")
	})

	it("serve project asset routes from the old per-project images prefix", () => {
		expect(currentPathFor("/api/projects/p1/images?page=2")).toBe(
			"/api/projects/p1/assets?page=2"
		)
		expect(currentPathFor("/api/projects/p1/images/a1/folder")).toBe(
			"/api/projects/p1/assets/a1/folder"
		)
	})

	it("serve asset reports from the old export path", () => {
		expect(currentPathFor("/api/export/image/a1/report.csv")).toBe(
			"/api/export/asset/a1/report.csv"
		)
	})

	it("leave paths that merely start with the same letters alone", () => {
		expect(currentPathFor("/api/imagesearch")).toBe("/api/imagesearch")
		expect(currentPathFor("/api/projects/p1/images-archive")).toBe(
			"/api/projects/p1/images-archive"
		)
		expect(currentPathFor("/uploads/image.png")).toBe("/uploads/image.png")
	})
})
