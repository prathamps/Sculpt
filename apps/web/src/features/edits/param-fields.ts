import { JsonSchema } from "@/types"

export type ParamField =
	| { key: string; kind: "number"; label: string; description?: string; min?: number; max?: number; step: number; integer: boolean; required: boolean; defaultValue?: number }
	| { key: string; kind: "choice"; label: string; description?: string; options: (string | number)[]; required: boolean; defaultValue?: string | number }
	| { key: string; kind: "color"; label: string; description?: string; required: boolean; defaultValue?: string }
	| { key: string; kind: "text"; label: string; description?: string; required: boolean; maxLength?: number; defaultValue?: string }
	| { key: string; kind: "vector3"; label: string; description?: string; required: boolean; defaultValue?: [number, number, number] }

export const REGION_KEYS = ["x", "y", "width", "height"] as const

const HEX_PATTERN = "^#[0-9a-fA-F]{6}$"

const labelOf = (key: string): string =>
	key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (first) => first.toUpperCase())

const mergedObject = (schema: JsonSchema): { properties: Record<string, JsonSchema>; required: Set<string> } => {
	const parts = schema.allOf ?? [schema]
	const properties: Record<string, JsonSchema> = {}
	const required = new Set<string>()
	for (const part of parts) {
		Object.assign(properties, part.properties ?? {})
		for (const key of part.required ?? []) required.add(key)
	}
	return { properties, required }
}

const constOptions = (schema: JsonSchema): (string | number)[] | null => {
	if (schema.enum) return schema.enum.filter((value): value is string | number => typeof value === "string" || typeof value === "number")
	if (schema.anyOf?.every((option) => option.const !== undefined)) {
		return schema.anyOf.map((option) => option.const as string | number)
	}
	return null
}

const stepFor = (min: number | undefined, max: number | undefined, integer: boolean): number => {
	if (integer) return 1
	if (min !== undefined && max !== undefined && max - min <= 2) return 0.01
	if (min !== undefined && max !== undefined && max - min <= 10) return 0.05
	return 0.1
}

export const fieldsOf = (schema: JsonSchema): ParamField[] => {
	const { properties, required } = mergedObject(schema)
	return Object.entries(properties).map(([key, property]): ParamField => {
		const base = { key, label: labelOf(key), description: property.description, required: required.has(key) }
		const options = constOptions(property)
		if (options) return { ...base, kind: "choice", options, defaultValue: property.default as string | number | undefined }
		if (property.type === "string" && property.pattern === HEX_PATTERN) {
			return { ...base, kind: "color", defaultValue: property.default as string | undefined }
		}
		if (property.type === "array" && property.prefixItems?.length === 3) {
			return { ...base, kind: "vector3", defaultValue: property.default as [number, number, number] | undefined }
		}
		if (property.type === "number" || property.type === "integer") {
			const integer = property.type === "integer"
			const min = property.minimum ?? property.exclusiveMinimum
			return {
				...base,
				kind: "number",
				min,
				max: property.maximum,
				integer,
				step: stepFor(min, property.maximum, integer),
				defaultValue: property.default as number | undefined,
			}
		}
		return { ...base, kind: "text", maxLength: property.maxLength, defaultValue: property.default as string | undefined }
	})
}

export const hasRegion = (fields: ParamField[]): boolean =>
	REGION_KEYS.every((key) => fields.some((field) => field.key === key))

const NEUTRAL = 1

export const neutralNumber = (field: { min?: number; max?: number; integer: boolean }): number => {
	const min = field.min ?? 0
	const max = field.max ?? Math.max(min, NEUTRAL)
	if (min <= 0 && max >= 0) return 0
	if (min <= NEUTRAL && max >= NEUTRAL) return NEUTRAL
	const middle = (min + max) / 2
	return field.integer ? Math.round(middle) : middle
}

export const initialParams = (fields: ParamField[]): Record<string, unknown> => {
	const params: Record<string, unknown> = {}
	for (const field of fields) {
		if (field.defaultValue !== undefined) params[field.key] = field.defaultValue
		else if (field.required && field.kind === "choice") params[field.key] = field.options[0]
		else if (field.required && field.kind === "color") params[field.key] = "#ffffff"
		else if (field.required && field.kind === "number") params[field.key] = neutralNumber(field)
	}
	if (hasRegion(fields)) Object.assign(params, { x: 0.25, y: 0.25, width: 0.5, height: 0.5 })
	return params
}

export const missingRequired = (fields: ParamField[], params: Record<string, unknown>): string[] =>
	fields
		.filter((field) => field.required && (params[field.key] === undefined || params[field.key] === ""))
		.map((field) => field.label)
