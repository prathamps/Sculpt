const RADIAL_SEGMENTS = 72

const lathe = (profile, smooth) => {
	const rings = []
	const pushRing = (r, y, nr, ny) => {
		const length = Math.hypot(nr, ny) || 1
		rings.push({ r, y, nr: nr / length, ny: ny / length })
	}
	if (smooth) {
		profile.forEach(([r, y], i) => {
			const [pr, py] = profile[Math.max(0, i - 1)]
			const [nr, ny] = profile[Math.min(profile.length - 1, i + 1)]
			pushRing(r, y, -(ny - py), nr - pr)
		})
	} else {
		for (let i = 0; i < profile.length - 1; i++) {
			const [r0, y0] = profile[i]
			const [r1, y1] = profile[i + 1]
			pushRing(r0, y0, -(y1 - y0), r1 - r0)
			pushRing(r1, y1, -(y1 - y0), r1 - r0)
		}
	}
	const positions = []
	const normals = []
	const indices = []
	const stride = RADIAL_SEGMENTS + 1
	rings.forEach((ring) => {
		for (let j = 0; j <= RADIAL_SEGMENTS; j++) {
			const angle = (j / RADIAL_SEGMENTS) * Math.PI * 2
			const cos = Math.cos(angle)
			const sin = Math.sin(angle)
			positions.push(ring.r * cos, ring.y, ring.r * sin)
			normals.push(ring.nr * cos, ring.ny, ring.nr * sin)
		}
	})
	const step = smooth ? 1 : 2
	for (let i = 0; i < rings.length - 1; i += step) {
		for (let j = 0; j < RADIAL_SEGMENTS; j++) {
			const a = i * stride + j
			const b = (i + 1) * stride + j
			indices.push(a, a + 1, b, b, a + 1, b + 1)
		}
	}
	return { positions, normals, indices }
}

const shadeProfile = () => {
	const points = []
	const steps = 40
	for (let i = 0; i <= steps; i++) {
		const t = i / steps
		const angle = t * (Math.PI / 2)
		points.push([0.07 + 0.5 * Math.sin(angle) ** 0.85, 0.56 - 0.56 * (1 - Math.cos(angle)) ** 0.9])
	}
	return points
}

const sphereProfile = (radius, centerY) => {
	const points = []
	const steps = 24
	for (let i = 0; i <= steps; i++) {
		const angle = (i / steps) * Math.PI
		points.push([radius * Math.sin(angle), centerY + radius * Math.cos(angle)])
	}
	return points
}

const cylinderProfile = (radius, top, bottom) => [
	[0, top],
	[radius, top],
	[radius, bottom],
	[0, bottom],
]

const PARTS = [
	{
		geometry: lathe(shadeProfile(), true),
		material: { name: "Terracotta glaze", color: [0.27, 0.062, 0.024, 1], roughness: 0.85, metallic: 0 },
	},
	{
		geometry: lathe(cylinderProfile(0.085, 0.66, 0.55), false),
		material: { name: "Blackened brass", color: [0.03, 0.03, 0.03, 1], roughness: 0.45, metallic: 0.8 },
	},
	{
		geometry: lathe(cylinderProfile(0.012, 2.1, 0.66), false),
		material: { name: "Braided cord", color: [0.03, 0.03, 0.03, 1], roughness: 0.9, metallic: 0 },
	},
	{
		geometry: lathe(cylinderProfile(0.16, 2.16, 2.1), false),
		material: { name: "Ceiling canopy", color: [0.03, 0.03, 0.03, 1], roughness: 0.45, metallic: 0.8 },
	},
	{
		geometry: lathe(sphereProfile(0.1, 0.2), true),
		material: {
			name: "Opal bulb",
			color: [1, 0.95, 0.84, 1],
			roughness: 0.3,
			metallic: 0,
			emissive: [1, 0.82, 0.55],
		},
	},
]

const FLOAT = 5126
const UNSIGNED_INT = 5125
const ARRAY_BUFFER = 34962
const ELEMENT_ARRAY_BUFFER = 34963

const bounds = (values) => {
	const min = [Infinity, Infinity, Infinity]
	const max = [-Infinity, -Infinity, -Infinity]
	for (let i = 0; i < values.length; i += 3) {
		for (let axis = 0; axis < 3; axis++) {
			min[axis] = Math.min(min[axis], values[i + axis])
			max[axis] = Math.max(max[axis], values[i + axis])
		}
	}
	return { min, max }
}

export const buildPendantGlb = () => {
	const chunks = []
	const bufferViews = []
	const accessors = []
	let offset = 0
	const addView = (typedArray, target) => {
		const bytes = Buffer.from(typedArray.buffer)
		bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, target })
		chunks.push(bytes)
		offset += bytes.length
		return bufferViews.length - 1
	}
	const primitives = PARTS.map(({ geometry }, index) => {
		const positionView = addView(new Float32Array(geometry.positions), ARRAY_BUFFER)
		accessors.push({
			bufferView: positionView,
			componentType: FLOAT,
			count: geometry.positions.length / 3,
			type: "VEC3",
			...bounds(geometry.positions),
		})
		const position = accessors.length - 1
		const normalView = addView(new Float32Array(geometry.normals), ARRAY_BUFFER)
		accessors.push({
			bufferView: normalView,
			componentType: FLOAT,
			count: geometry.normals.length / 3,
			type: "VEC3",
		})
		const normal = accessors.length - 1
		const indexView = addView(new Uint32Array(geometry.indices), ELEMENT_ARRAY_BUFFER)
		accessors.push({
			bufferView: indexView,
			componentType: UNSIGNED_INT,
			count: geometry.indices.length,
			type: "SCALAR",
		})
		return {
			attributes: { POSITION: position, NORMAL: normal },
			indices: accessors.length - 1,
			material: index,
		}
	})
	const materials = PARTS.map(({ material }) => ({
		name: material.name,
		doubleSided: true,
		pbrMetallicRoughness: {
			baseColorFactor: material.color,
			roughnessFactor: material.roughness,
			metallicFactor: material.metallic,
		},
		...(material.emissive ? { emissiveFactor: material.emissive } : {}),
	}))
	const bin = Buffer.concat(chunks)
	const json = {
		asset: { version: "2.0", generator: "sculpt-showcase" },
		scene: 0,
		scenes: [{ nodes: [0] }],
		nodes: [{ name: "Arc pendant", mesh: 0 }],
		meshes: [{ name: "Arc pendant", primitives }],
		materials,
		accessors,
		bufferViews,
		buffers: [{ byteLength: bin.length }],
	}
	const pad = (buffer, fill) => {
		const remainder = buffer.length % 4
		return remainder === 0
			? buffer
			: Buffer.concat([buffer, Buffer.alloc(4 - remainder, fill)])
	}
	const jsonChunk = pad(Buffer.from(JSON.stringify(json), "utf8"), 0x20)
	const binChunk = pad(bin, 0)
	const header = Buffer.alloc(12)
	header.writeUInt32LE(0x46546c67, 0)
	header.writeUInt32LE(2, 4)
	header.writeUInt32LE(12 + 8 + jsonChunk.length + 8 + binChunk.length, 8)
	const chunkHeader = (length, type) => {
		const head = Buffer.alloc(8)
		head.writeUInt32LE(length, 0)
		head.writeUInt32LE(type, 4)
		return head
	}
	return Buffer.concat([
		header,
		chunkHeader(jsonChunk.length, 0x4e4f534a),
		jsonChunk,
		chunkHeader(binChunk.length, 0x004e4942),
		binChunk,
	])
}
