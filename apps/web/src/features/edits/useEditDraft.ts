"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { EditOperation, EditableMediaType, RecipeStep } from "@/types"
import { fieldsOf, hasRegion, initialParams, missingRequired } from "./param-fields"
import { useEditOperations } from "./useEditOperations"

export interface DraftStep extends RecipeStep {
	key: string
}

export const MAX_STEPS = 12
export const REMOTE_PREFIX = "provider."
const TIMELINE_OPERATIONS = new Set(["video.trim", "video.cut", "video.speed"])

let draftCounter = 0
const nextKey = () => `step-${++draftCounter}`

export interface Playback {
	duration: number | null
	playhead: number | null
}

const MIN_CUT_SECONDS = 1

const roundedSeconds = (value: number) => Number(value.toFixed(2))

export const timeRangeFor = (operationId: string, { duration, playhead }: Playback): Record<string, number> => {
	if (!duration) return {}
	if (operationId === "video.trim") return { start: 0, end: roundedSeconds(duration) }
	if (operationId === "video.cut") {
		const start = Math.min(playhead ?? 0, Math.max(0, duration - MIN_CUT_SECONDS))
		return { start: roundedSeconds(start), end: roundedSeconds(Math.min(start + MIN_CUT_SECONDS, duration)) }
	}
	return {}
}

const withoutEmpty = (params: Record<string, unknown>): Record<string, unknown> =>
	Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined && value !== ""))

export function useEditDraft(versionId: string | null, mediaType: EditableMediaType | null, active: boolean) {
	const { operations, error } = useEditOperations(active ? mediaType : null)
	const [steps, setSteps] = useState<DraftStep[]>([])
	const [selectedKey, setSelectedKey] = useState<string | null>(null)
	const [title, setTitle] = useState("")
	const [titleTouched, setTitleTouched] = useState(false)

	const reset = useCallback(() => {
		setSteps([])
		setSelectedKey(null)
		setTitle("")
		setTitleTouched(false)
	}, [])

	useEffect(() => reset(), [versionId, reset])

	const operationById = useMemo(() => new Map(operations.map((operation) => [operation.id, operation])), [operations])
	const selectedIndex = steps.findIndex((step) => step.key === selectedKey)
	const selected = selectedIndex >= 0 ? steps[selectedIndex] : null
	const selectedOperation = selected ? operationById.get(selected.op) : undefined
	const selectedFields = useMemo(() => (selectedOperation ? fieldsOf(selectedOperation.params) : []), [selectedOperation])
	const picksRegion = !!selected && hasRegion(selectedFields)
	const previewSteps = useMemo(() => (picksRegion ? steps.slice(0, selectedIndex) : steps), [picksRegion, steps, selectedIndex])

	const titleOf = (step: RecipeStep) => operationById.get(step.op)?.title ?? step.op
	const effectiveTitle = titleTouched ? title : steps.map(titleOf).join(", ")
	const hasRemoteStep = steps.some((step) => step.op.startsWith(REMOTE_PREFIX))
	const timelineChangesBeforeSelected = steps.slice(0, Math.max(0, selectedIndex)).some((step) => TIMELINE_OPERATIONS.has(step.op))

	const incomplete = steps
		.map((step, index) => {
			const operation = operationById.get(step.op)
			const missing = operation ? missingRequired(fieldsOf(operation.params), step.params) : []
			return missing.length > 0 ? `Step ${index + 1} needs ${missing.join(", ")}` : null
		})
		.filter((problem): problem is string => !!problem)

	const canAdd = (operation: EditOperation) =>
		steps.length < MAX_STEPS && !hasRemoteStep && !(operation.id.startsWith(REMOTE_PREFIX) && steps.length > 0)

	const addStep = (operation: EditOperation, playback: Playback) => {
		const params = { ...initialParams(fieldsOf(operation.params)), ...timeRangeFor(operation.id, playback) }
		const step: DraftStep = { key: nextKey(), op: operation.id, params }
		setSteps((current) => [...current, step])
		setSelectedKey(step.key)
	}

	const toggleSelected = (key: string) => setSelectedKey((current) => (current === key ? null : key))

	const updateSelected = (params: Record<string, unknown>) => {
		if (!selected) return
		setSteps((current) => current.map((step) => (step.key === selected.key ? { ...step, params } : step)))
	}

	const move = (index: number, offset: number) => {
		setSteps((current) => {
			const next = [...current]
			const [moved] = next.splice(index, 1)
			if (moved) next.splice(index + offset, 0, moved)
			return next
		})
	}

	const remove = (key: string) => {
		setSteps((current) => current.filter((step) => step.key !== key))
		setSelectedKey((current) => (current === key ? null : current))
	}

	const loadRecipe = (recipe: { name: string; steps: RecipeStep[] }) => {
		const loaded = recipe.steps.map((step) => ({ key: nextKey(), op: step.op, params: { ...step.params } }))
		setSteps(loaded)
		setSelectedKey(null)
		setTitle(recipe.name)
		setTitleTouched(true)
	}

	const renameTo = (value: string) => {
		setTitleTouched(true)
		setTitle(value)
	}

	const payloadSteps = () => steps.map((step) => ({ op: step.op, params: withoutEmpty(step.params) }))

	return {
		operations,
		error,
		steps,
		selected,
		selectedOperation,
		selectedFields,
		picksRegion,
		previewSteps,
		effectiveTitle,
		incomplete,
		timelineChangesBeforeSelected,
		titleOf,
		canAdd,
		addStep,
		toggleSelected,
		updateSelected,
		move,
		remove,
		loadRecipe,
		renameTo,
		payloadSteps,
		reset,
	}
}

export type EditDraft = ReturnType<typeof useEditDraft>
