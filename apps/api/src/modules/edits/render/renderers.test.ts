import fs from "fs/promises"
import os from "os"
import path from "path"
import sharp from "sharp"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { Document, NodeIO } from "@gltf-transform/core"
import { renderRecipe, renderThumbnail, UnrenderableSourceError } from "."
import { normalizeRecipe } from "../recipe"
import { probeDuration, probeHasAudio, runFfmpeg } from "../../media/ffmpeg"

let workDir: string

beforeAll(async () => {
	workDir = await fs.mkdtemp(path.join(os.tmpdir(), "sculpt-render-"))
})

afterAll(async () => {
	await fs.rm(workDir, { recursive: true, force: true })
})

const halfRedHalfBlue = async (): Promise<string> => {
	const sourcePath = path.join(workDir, `source-${Date.now()}.png`)
	const left = await sharp({ create: { width: 50, height: 40, channels: 3, background: "#ff0000" } }).png().toBuffer()
	await sharp({ create: { width: 100, height: 40, channels: 3, background: "#0000ff" } })
		.composite([{ input: left, left: 0, top: 0 }])
		.png()
		.toFile(sourcePath)
	return sourcePath
}

const centrePixel = async (filePath: string) => {
	const { data, info } = await sharp(filePath).raw().toBuffer({ resolveWithObject: true })
	const offset = (Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)) * info.channels
	return { r: data[offset], g: data[offset + 1], b: data[offset + 2], width: info.width, height: info.height }
}

describe("image recipes", () => {
	it("crop to the left half keeps only the red side", async () => {
		const steps = normalizeRecipe([{ op: "image.crop", params: { x: 0, y: 0, width: 0.5, height: 1 } }], "IMAGE")
		const rendered = await renderRecipe("IMAGE", await halfRedHalfBlue(), steps, workDir)
		const pixel = await centrePixel(rendered.path)
		expect(rendered.mimeType).toBe("image/png")
		expect(pixel).toMatchObject({ width: 50, height: 40, r: 255, b: 0 })
	})

	it("apply steps in order, so a crop after a rotation sees the rotated frame", async () => {
		const steps = normalizeRecipe(
			[
				{ op: "image.rotate", params: { degrees: 90 } },
				{ op: "image.crop", params: { x: 0, y: 0, width: 1, height: 0.5 } },
			],
			"IMAGE"
		)
		const rendered = await renderRecipe("IMAGE", await halfRedHalfBlue(), steps, workDir)
		const pixel = await centrePixel(rendered.path)
		expect(pixel).toMatchObject({ width: 40, height: 50, r: 255, b: 0 })
	})

	it("raising exposure by one stop doubles mid-tones", async () => {
		const sourcePath = path.join(workDir, "grey.png")
		await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 60, g: 60, b: 60 } } }).png().toFile(sourcePath)
		const steps = normalizeRecipe([{ op: "image.adjust", params: { exposure: 1 } }], "IMAGE")
		const pixel = await centrePixel((await renderRecipe("IMAGE", sourcePath, steps, workDir)).path)
		expect(pixel.r).toBe(120)
	})

	it("produce a small JPEG thumbnail of the result", async () => {
		const steps = normalizeRecipe([{ op: "image.flip", params: { direction: "horizontal" } }], "IMAGE")
		const rendered = await renderRecipe("IMAGE", await halfRedHalfBlue(), steps, workDir)
		const thumbnail = await renderThumbnail("IMAGE", rendered.path, workDir)
		expect(thumbnail).not.toBeNull()
		expect((await sharp(thumbnail as string).metadata()).format).toBe("jpeg")
	})

	it("refuse a vector drawing that reached the renderer under another image's file name", async () => {
		const sourcePath = path.join(workDir, "disguised.tga")
		await fs.writeFile(
			sourcePath,
			'<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="red"/></svg>'
		)
		const steps = normalizeRecipe([{ op: "image.rotate", params: { degrees: 180 } }], "IMAGE")
		await expect(renderRecipe("IMAGE", sourcePath, steps, workDir)).rejects.toThrow(/Only JPEG, PNG/)
	})

	it("refuse files sharp cannot decode as unrenderable rather than retrying", async () => {
		const sourcePath = path.join(workDir, "broken.png")
		await fs.writeFile(sourcePath, "not an image")
		const steps = normalizeRecipe([{ op: "image.rotate", params: { degrees: 180 } }], "IMAGE")
		await expect(renderRecipe("IMAGE", sourcePath, steps, workDir)).rejects.toBeInstanceOf(UnrenderableSourceError)
	})
})

describe("video recipes", () => {
	let videoPath: string

	beforeAll(async () => {
		videoPath = path.join(workDir, "clip.mp4")
		await runFfmpeg([
			"-f", "lavfi", "-i", "testsrc=size=64x48:rate=10:duration=2",
			"-f", "lavfi", "-i", "sine=frequency=440:duration=2",
			"-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", videoPath,
		])
	}, 60000)

	it("trimming keeps only the requested seconds", async () => {
		const steps = normalizeRecipe([{ op: "video.trim", params: { start: 0.5, end: 1.5 } }], "VIDEO")
		const rendered = await renderRecipe("VIDEO", videoPath, steps, workDir)
		expect(rendered.mimeType).toBe("video/mp4")
		expect(rendered.duration).toBeGreaterThan(0.8)
		expect(rendered.duration).toBeLessThan(1.3)
	}, 60000)

	it("removing audio leaves a silent video", async () => {
		const steps = normalizeRecipe([{ op: "video.mute", params: {} }], "VIDEO")
		const rendered = await renderRecipe("VIDEO", videoPath, steps, workDir)
		expect(await probeHasAudio(rendered.path)).toBe(false)
		expect(await probeDuration(rendered.path)).toBeGreaterThan(1.5)
	}, 60000)

	it("stops ffmpeg when the job is told to stop", async () => {
		const steps = normalizeRecipe([{ op: "video.mute", params: {} }], "VIDEO")
		const controller = new AbortController()
		const rendering = renderRecipe("VIDEO", videoPath, steps, workDir, controller.signal)
		controller.abort("The job ran longer than its time limit")
		await expect(rendering).rejects.toThrow(/time limit/)
	}, 60000)

	it("speed, crop and tone changes render together", async () => {
		const steps = normalizeRecipe(
			[
				{ op: "video.speed", params: { factor: 2 } },
				{ op: "video.crop", params: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 } },
				{ op: "video.adjust", params: { exposure: 0.5, saturation: -0.5 } },
				{ op: "video.fade", params: { fadeIn: 0.2, fadeOut: 0.2 } },
			],
			"VIDEO"
		)
		const rendered = await renderRecipe("VIDEO", videoPath, steps, workDir)
		expect(rendered.duration).toBeLessThan(1.3)
		expect(await probeHasAudio(rendered.path)).toBe(true)
	}, 60000)
})

describe("model recipes", () => {
	const writeTriangle = async (): Promise<string> => {
		const document = new Document()
		const buffer = document.createBuffer()
		const positions = document
			.createAccessor()
			.setType("VEC3")
			.setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]))
			.setBuffer(buffer)
		const material = document.createMaterial("Paint").setBaseColorFactor([1, 1, 1, 1])
		const primitive = document.createPrimitive().setAttribute("POSITION", positions).setMaterial(material)
		const mesh = document.createMesh("Triangle").addPrimitive(primitive)
		document.createScene().addChild(document.createNode("Root").setMesh(mesh))
		const modelPath = path.join(workDir, `triangle-${Date.now()}.glb`)
		await new NodeIO().write(modelPath, document)
		return modelPath
	}

	it("scaling and recolouring produce a GLB with the new transform and colour", async () => {
		const steps = normalizeRecipe(
			[
				{ op: "model.transform", params: { scale: 2 } },
				{ op: "model.material_color", params: { material: "Paint", color: "#ff0000" } },
			],
			"MODEL"
		)
		const rendered = await renderRecipe("MODEL", await writeTriangle(), steps, workDir)
		const document = await new NodeIO().read(rendered.path)
		const pivot = document.getRoot().listScenes()[0].listChildren()[0]
		expect(rendered.extension).toBe("glb")
		expect(pivot.getScale()).toEqual([2, 2, 2])
		expect(document.getRoot().listMaterials()[0].getBaseColorFactor()).toEqual([1, 0, 0, 1])
	})

	it("naming a material that does not exist fails the edit", async () => {
		const steps = normalizeRecipe([{ op: "model.material_color", params: { material: "Missing", color: "#00ff00" } }], "MODEL")
		await expect(renderRecipe("MODEL", await writeTriangle(), steps, workDir)).rejects.toThrow(/Missing/)
	})

	const glbWithJson = (json: object): Buffer => {
		const text = Buffer.from(JSON.stringify(json))
		const padded = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)])
		const header = Buffer.alloc(20)
		header.write("glTF", 0, "ascii")
		header.writeUInt32LE(2, 4)
		header.writeUInt32LE(20 + padded.length, 8)
		header.writeUInt32LE(padded.length, 12)
		header.writeUInt32LE(0x4e4f534a, 16)
		return Buffer.concat([header, padded])
	}

	it("refuse models that point at files outside themselves, so a model can never read the server's files", async () => {
		const sourcePath = path.join(workDir, "sneaky.glb")
		const steps = normalizeRecipe([{ op: "model.center", params: {} }], "MODEL")
		await fs.writeFile(sourcePath, glbWithJson({ asset: { version: "2.0" }, buffers: [{ uri: "../../.env", byteLength: 10 }] }))
		await expect(renderRecipe("MODEL", sourcePath, steps, workDir)).rejects.toThrow(/outside itself/)
		await fs.writeFile(sourcePath, glbWithJson({ asset: { version: "2.0" }, images: [{ uri: "/proc/self/environ" }] }))
		await expect(renderRecipe("MODEL", sourcePath, steps, workDir)).rejects.toBeInstanceOf(UnrenderableSourceError)
	})

	it("refuse models declaring too many vertices before decoding them, and odd JSON cleanly", async () => {
		const sourcePath = path.join(workDir, "huge.glb")
		const steps = normalizeRecipe([{ op: "model.center", params: {} }], "MODEL")
		await fs.writeFile(sourcePath, glbWithJson({ asset: { version: "2.0" }, accessors: [{ count: 5_000_000 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }] }))
		await expect(renderRecipe("MODEL", sourcePath, steps, workDir)).rejects.toThrow(/vertices/)
		await fs.writeFile(sourcePath, glbWithJson({ buffers: "not a list" }))
		await expect(renderRecipe("MODEL", sourcePath, steps, workDir)).rejects.toBeInstanceOf(UnrenderableSourceError)
	})

	it("refuse non-GLB sources as unrenderable", async () => {
		const sourcePath = path.join(workDir, "scene.obj")
		await fs.writeFile(sourcePath, "v 0 0 0")
		const steps = normalizeRecipe([{ op: "model.center", params: {} }], "MODEL")
		await expect(renderRecipe("MODEL", sourcePath, steps, workDir)).rejects.toBeInstanceOf(UnrenderableSourceError)
	})
})
