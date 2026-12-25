import { describe, expect, it } from "vitest"
import { JsonSchema } from "@/types"
import { fieldsOf, hasRegion, initialParams, missingRequired, neutralNumber } from "./param-fields"
import { sameShape } from "./ProposalPreviewDialog"
import { previewSizeAfter, regionFromDrag, sizeAfter, timelineSummary, toneFilter } from "./edit-preview"
import { timeRangeFor } from "./useEditDraft"

const blurRegionSchema: JsonSchema = {
	allOf: [
		{
			type: "object",
			properties: {
				x: { type: "number", minimum: 0, maximum: 1 },
				y: { type: "number", minimum: 0, maximum: 1 },
				width: { type: "number", exclusiveMinimum: 0, maximum: 1 },
				height: { type: "number", exclusiveMinimum: 0, maximum: 1 },
			},
			required: ["x", "y", "width", "height"],
		},
		{ type: "object", properties: { strength: { type: "number", minimum: 1, maximum: 100, default: 40 } } },
	],
}

describe("operation parameter forms", () => {
	it("merge allOf parts, so region operations get both the rectangle and their own settings", () => {
		const fields = fieldsOf(blurRegionSchema)
		expect(fields.map((field) => field.key)).toEqual(["x", "y", "width", "height", "strength"])
		expect(hasRegion(fields)).toBe(true)
		expect(initialParams(fields)).toMatchObject({ strength: 40, x: 0.25, width: 0.5 })
	})

	it("turn constant unions into choices and default required choices to the first option", () => {
		const fields = fieldsOf({
			type: "object",
			properties: { degrees: { anyOf: [{ type: "number", const: 90 }, { type: "number", const: 180 }] } },
			required: ["degrees"],
		})
		expect(fields[0]).toMatchObject({ kind: "choice", options: [90, 180] })
		expect(initialParams(fields)).toEqual({ degrees: 90 })
	})

	it("recognise colours and 3D vectors", () => {
		const fields = fieldsOf({
			type: "object",
			properties: {
				color: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
				translate: { type: "array", prefixItems: [{ type: "number" }, { type: "number" }, { type: "number" }], default: [0, 0, 0] },
			},
			required: ["color"],
		})
		expect(fields.map((field) => field.kind)).toEqual(["color", "vector3"])
	})

	it("report required fields that are still empty", () => {
		const fields = fieldsOf({ type: "object", properties: { end: { type: "number" } }, required: ["end"] })
		expect(missingRequired(fields, {})).toEqual(["End"])
		expect(missingRequired(fields, { end: 2 })).toEqual([])
	})
})

describe("safe starting values", () => {
	it("start required numbers at a value that changes nothing, never at an extreme", () => {
		expect(neutralNumber({ min: 0.25, max: 4, integer: false })).toBe(1)
		expect(neutralNumber({ min: 0.01, max: 1, integer: false })).toBe(1)
		expect(neutralNumber({ min: -40, max: 20, integer: false })).toBe(0)
		expect(neutralNumber({ min: 64, max: 8192, integer: true })).toBe(4128)
	})

	it("compare before and after only when their shapes match", () => {
		expect(sameShape(1.6, 1.6)).toBe(true)
		expect(sameShape(1.6, 0.625)).toBe(false)
		expect(sameShape(null, 1)).toBe(false)
	})
})

describe("edit previews", () => {
	it("mirror the server's tone maths: exposure doubles per stop, contrast and saturation are offsets from 1", () => {
		expect(toneFilter({ exposure: 1, contrast: 0.5, saturation: -1 })).toBe("brightness(2) contrast(1.5) saturate(0)")
	})

	it("track the frame through crops and quarter turns so later regions land on the right pixels", () => {
		const cropped = sizeAfter({ op: "image.crop", params: { x: 0, y: 0, width: 0.5, height: 1 } }, { width: 100, height: 40 })
		expect(cropped).toEqual({ width: 50, height: 40 })
		expect(sizeAfter({ op: "image.rotate", params: { degrees: 90 } }, cropped)).toEqual({ width: 40, height: 50 })
	})

	it("keep resize previews inside the preview box while showing the new shape", () => {
		const size = previewSizeAfter({ op: "image.resize", params: { width: 4000, height: 1000, fit: "fill" } }, { width: 800, height: 800 })
		expect(size).toEqual({ width: 800, height: 200 })
	})

	it("build a region from a drag in any direction and keep it inside the frame", () => {
		expect(regionFromDrag({ x: 0.8, y: 0.9 }, { x: 0.2, y: 0.1 })).toEqual({ x: 0.2, y: 0.1, width: 0.6, height: 0.8 })
		expect(regionFromDrag({ x: 0.14999, y: 0 }, { x: 0.5, y: 0.5 }).x).toBe(0.15)
		expect(regionFromDrag({ x: 0.066, y: 0 }, { x: 1, y: 1 }).width).toBe(0.934)
		expect(regionFromDrag({ x: 0.5, y: 0.5 }, { x: 1.4, y: 1.2 }).width).toBeCloseTo(0.5)
	})

	it("summarise timeline edits with the resulting length", () => {
		expect(
			timelineSummary(
				[
					{ op: "video.trim", params: { start: 2, end: 12 } },
					{ op: "video.speed", params: { factor: 2 } },
					{ op: "video.mute", params: {} },
				],
				30
			)
		).toBe("keep 2.0s–12.0s · 2× speed · no audio → about 5.0s")
		expect(timelineSummary([{ op: "video.adjust", params: {} }], 30)).toBeNull()
	})
})

describe("timeRangeFor", () => {
	it("starts a trim as the whole clip so the first render is never empty", () => {
		expect(timeRangeFor("video.trim", { duration: 8, playhead: 3 })).toEqual({ start: 0, end: 8 })
	})

	it("starts a cut as one second from the playhead, kept inside the clip", () => {
		expect(timeRangeFor("video.cut", { duration: 8, playhead: 3 })).toEqual({ start: 3, end: 4 })
		expect(timeRangeFor("video.cut", { duration: 8, playhead: 7.8 })).toEqual({ start: 7, end: 8 })
		expect(timeRangeFor("video.cut", { duration: 0.5, playhead: null })).toEqual({ start: 0, end: 0.5 })
	})

	it("leaves other operations and unknown durations to the schema defaults", () => {
		expect(timeRangeFor("video.speed", { duration: 8, playhead: 3 })).toEqual({})
		expect(timeRangeFor("video.trim", { duration: null, playhead: 3 })).toEqual({})
	})
})
