import { describe, expect, it } from "vitest"
import { MAX_RECIPE_STEPS, describeRecipe, normalizeRecipe } from "./recipe"
import { operationCatalog } from "./operations"
import { atempoChain } from "./operations/video-operations"
import { linearFromHex, quaternionFromEuler } from "./operations/model-operations"
import { assertRenderableLength, longestOutputSecondsFor, planVideoEdit } from "./render/video-renderer"
import { UnrenderableSourceError } from "./render/rendered-file"

describe("edited video length", () => {
	it("may grow to four times the source, and to four hours at most", () => {
		expect(longestOutputSecondsFor(60)).toBe(240)
		expect(longestOutputSecondsFor(2 * 3600)).toBe(4 * 3600)
	})

	it("never has to be shorter than a long source", () => {
		expect(longestOutputSecondsFor(6 * 3600)).toBe(6 * 3600)
	})

	it("refuses a plan that outgrows the cap or leaves nothing", () => {
		expect(() => assertRenderableLength({ duration: 240 }, 60)).not.toThrow()
		expect(() => assertRenderableLength({ duration: 241 }, 60)).toThrow(UnrenderableSourceError)
		expect(() => assertRenderableLength({ duration: 60 * 4 ** 12 }, 60)).toThrow(/too long/)
		expect(() => assertRenderableLength({ duration: 0 }, 60)).toThrow(/leave nothing/)
	})
})

describe("recipes", () => {
	it("fill in defaults so a stored recipe replays exactly", () => {
		expect(normalizeRecipe([{ op: "image.adjust", params: { exposure: 1 } }], "IMAGE")).toEqual([
			{ op: "image.adjust", params: { exposure: 1, contrast: 0, saturation: 0 } },
		])
	})

	it("refuse operations for another media type", () => {
		expect(() => normalizeRecipe([{ op: "video.trim", params: { end: 2 } }], "IMAGE")).toThrow(/video files, not image files/)
	})

	it("refuse PDFs, which have no edit operations yet", () => {
		expect(() => normalizeRecipe([{ op: "image.rotate", params: { degrees: 90 } }], "PDF")).toThrow(/cannot be edited/)
	})

	it("explain which step and field is wrong", () => {
		expect(() =>
			normalizeRecipe(
				[
					{ op: "image.rotate", params: { degrees: 90 } },
					{ op: "image.crop", params: { x: 0.8, y: 0, width: 0.5, height: 1 } },
				],
				"IMAGE"
			)
		).toThrow(/Step 2 \(image.crop\).*inside the frame/)
	})

	it("refuse a crop too thin to leave any picture", () => {
		expect(() =>
			normalizeRecipe([{ op: "video.crop", params: { x: 0, y: 0, width: 0.00004, height: 1 } }], "VIDEO")
		).toThrow(/video.crop/)
	})

	it("refuse speed steps that together slow a video more than four times", () => {
		const slow = { op: "video.speed", params: { factor: 0.25 } }
		const fast = { op: "video.speed", params: { factor: 4 } }

		expect(() => normalizeRecipe(Array.from({ length: MAX_RECIPE_STEPS }, () => slow), "VIDEO")).toThrow(/at most 4 times/)
		expect(() => normalizeRecipe([slow, { op: "video.speed", params: { factor: 0.9 } }], "VIDEO")).toThrow(/at most 4 times/)
		expect(normalizeRecipe([slow], "VIDEO")).toHaveLength(1)
		expect(normalizeRecipe([slow, fast, slow], "VIDEO")).toHaveLength(3)
		expect(normalizeRecipe([{ op: "video.speed", params: { factor: 0.4 } }, { op: "video.speed", params: { factor: 0.625 } }], "VIDEO")).toHaveLength(2)
	})

	it("cap the number of steps", () => {
		const steps = Array.from({ length: MAX_RECIPE_STEPS + 1 }, () => ({ op: "image.flip", params: { direction: "horizontal" } }))
		expect(() => normalizeRecipe(steps, "IMAGE")).toThrow(/at most/)
	})

	it("describe a recipe by its step titles for audit entries", () => {
		expect(describeRecipe([{ op: "image.crop", params: {} }, { op: "image.adjust", params: {} }])).toBe("Crop, Adjust tone")
	})

	it("publish every operation with a JSON schema for clients and AI tools", () => {
		const catalog = operationCatalog()
		expect(catalog.length).toBeGreaterThanOrEqual(19)
		for (const entry of catalog) expect(entry.params).toBeTypeOf("object")
		expect(operationCatalog("MODEL").every((entry) => entry.mediaType === "MODEL")).toBe(true)
	})
})

describe("video edit planning", () => {
	it("chains atempo stages because one stage only covers half to double speed", () => {
		expect(atempoChain(4)).toBe("atempo=2,atempo=2")
		expect(atempoChain(0.25)).toBe("atempo=0.5,atempo=0.5")
		expect(atempoChain(1.5)).toBe("atempo=1.5")
	})

	it("track the running length so a fade-out lands at the new end", () => {
		const plan = planVideoEdit(
			normalizeRecipe(
				[
					{ op: "video.trim", params: { start: 2, end: 12 } },
					{ op: "video.fade", params: { fadeOut: 1 } },
				],
				"VIDEO"
			),
			{ duration: 30, hasAudio: true }
		)
		expect(plan.duration).toBe(10)
		expect(plan.videoFilters[1]).toBe("fade=t=out:st=9:d=1")
		expect(plan.keepAudio).toBe(true)
	})

	it("drop the audio map entirely when the source is silent or audio is removed", () => {
		expect(planVideoEdit(normalizeRecipe([{ op: "video.volume", params: { gainDb: 3 } }], "VIDEO"), { duration: 5, hasAudio: false }).keepAudio).toBe(false)
		expect(planVideoEdit(normalizeRecipe([{ op: "video.mute", params: {} }], "VIDEO"), { duration: 5, hasAudio: true }).keepAudio).toBe(false)
	})
})

describe("model edit maths", () => {
	it("converts a quarter turn about Y into a unit quaternion", () => {
		const [x, y, z, w] = quaternionFromEuler([0, 90, 0])
		expect(x).toBeCloseTo(0)
		expect(y).toBeCloseTo(Math.SQRT1_2)
		expect(z).toBeCloseTo(0)
		expect(w).toBeCloseTo(Math.SQRT1_2)
	})

	it("converts sRGB hex colours to the linear values glTF stores", () => {
		const [r, g, b] = linearFromHex("#808080")
		expect(r).toBeCloseTo(0.2158, 3)
		expect(g).toBe(r)
		expect(b).toBe(r)
	})
})
