import { z } from "zod"
import sharp from "sharp"
import { center, simplify, textureCompress, weld } from "@gltf-transform/functions"
import { MeshoptSimplifier } from "meshoptimizer"
import { ModelOperation } from "./operation"
import { UnrenderableSourceError } from "../render/rendered-file"

const vector = z.tuple([z.number(), z.number(), z.number()])
const HEX_COLOUR = /^#[0-9a-fA-F]{6}$/

const defineModelOperation = <TParams extends z.ZodType>(
	operation: Omit<ModelOperation<TParams>, "mediaType">
): ModelOperation<TParams> => ({ ...operation, mediaType: "MODEL" })

const DEGREES_TO_RADIANS = Math.PI / 180

const asVector = (value: readonly unknown[]): [number, number, number] => [
	Number(value[0] ?? 0),
	Number(value[1] ?? 0),
	Number(value[2] ?? 0),
]

export const quaternionFromEuler = ([x, y, z]: [number, number, number]): [number, number, number, number] => {
	const [hx, hy, hz] = [x, y, z].map((degrees) => (degrees * DEGREES_TO_RADIANS) / 2)
	const [cx, cy, cz] = [Math.cos(hx), Math.cos(hy), Math.cos(hz)]
	const [sx, sy, sz] = [Math.sin(hx), Math.sin(hy), Math.sin(hz)]
	return [
		sx * cy * cz + cx * sy * sz,
		cx * sy * cz - sx * cy * sz,
		cx * cy * sz + sx * sy * cz,
		cx * cy * cz - sx * sy * sz,
	]
}

export const linearFromHex = (hex: string): [number, number, number] => {
	const channel = (offset: number) => {
		const srgb = parseInt(hex.slice(offset, offset + 2), 16) / 255
		return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4
	}
	return [channel(1), channel(3), channel(5)]
}

export const transform = defineModelOperation({
	id: "model.transform",
	title: "Move, rotate or scale",
	summary: "Moves, rotates (in degrees, XYZ order) and uniformly scales the whole model.",
	params: z.object({
		translate: vector.default([0, 0, 0]).describe("Offset along X, Y and Z in model units"),
		rotate: vector.default([0, 0, 0]).describe("Rotation around X, Y and Z in degrees"),
		scale: z.number().min(0.0001).max(10000).default(1).describe("Uniform scale factor; 0.01 converts centimetres to metres"),
	}),
	apply: async (document, params) => {
		const root = document.getRoot()
		for (const scene of root.listScenes()) {
			const pivot = document
				.createNode("SculptTransform")
				.setTranslation(asVector(params.translate))
				.setRotation(quaternionFromEuler(asVector(params.rotate)))
				.setScale([params.scale, params.scale, params.scale])
			for (const child of scene.listChildren()) {
				scene.removeChild(child)
				pivot.addChild(child)
			}
			scene.addChild(pivot)
		}
	},
})

export const recenter = defineModelOperation({
	id: "model.center",
	title: "Re-centre",
	summary: "Moves the model so its centre, or the middle of its base, sits at the origin.",
	params: z.object({ pivot: z.enum(["center", "below"]).default("center") }),
	apply: async (document, params) => {
		await document.transform(center({ pivot: params.pivot }))
	},
})

export const reducePolygons = defineModelOperation({
	id: "model.simplify",
	title: "Reduce polygons",
	summary: "Simplifies meshes to a fraction of their triangles while keeping the shape.",
	params: z.object({
		ratio: z.number().min(0.01).max(1).describe("Fraction of triangles to keep, e.g. 0.5"),
		error: z.number().min(0.0001).max(0.1).default(0.001).describe("Largest allowed shape deviation, as a fraction of the model size"),
	}),
	apply: async (document, params) => {
		await MeshoptSimplifier.ready
		await document.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: params.ratio, error: params.error }))
	},
})

export const materialColour = defineModelOperation({
	id: "model.material_color",
	title: "Change material colour",
	summary: "Sets the base colour of one named material, or of every material.",
	params: z.object({
		material: z.string().trim().min(1).max(200).optional().describe("Material name; every material when omitted"),
		color: z.string().regex(HEX_COLOUR).describe("Colour as #rrggbb"),
	}),
	apply: async (document, params) => {
		const [r, g, b] = linearFromHex(params.color)
		const targets = document
			.getRoot()
			.listMaterials()
			.filter((material) => !params.material || material.getName() === params.material)
		if (targets.length === 0) throw new UnrenderableSourceError(`No material is named "${params.material}"`)
		for (const material of targets) {
			const alpha = material.getBaseColorFactor()[3]
			material.setBaseColorFactor([r, g, b, alpha])
		}
	},
})

export const textureSize = defineModelOperation({
	id: "model.texture_resize",
	title: "Shrink textures",
	summary: "Downscales PNG, JPEG and WebP textures so no side is larger than the limit.",
	params: z.object({ maxSize: z.number().int().min(64).max(8192).describe("Largest texture side in pixels") }),
	apply: async (document, params) => {
		await document.transform(textureCompress({ encoder: sharp, resize: [params.maxSize, params.maxSize] }))
	},
})

export const MODEL_OPERATIONS = [transform, recenter, reducePolygons, materialColour, textureSize]
