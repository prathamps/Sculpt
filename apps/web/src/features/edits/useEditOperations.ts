"use client"

import { useEffect, useState } from "react"
import { api } from "@/lib/api"
import { EditOperation, EditableMediaType } from "@/types"

const catalogs = new Map<EditableMediaType, Promise<EditOperation[]>>()

const loadCatalog = (mediaType: EditableMediaType): Promise<EditOperation[]> => {
	const cached = catalogs.get(mediaType)
	if (cached) return cached
	const request = api
		.get<{ operations: EditOperation[] }>(`/api/edit-operations?mediaType=${mediaType}`)
		.then((result) => result.operations)
		.catch((error) => {
			catalogs.delete(mediaType)
			throw error
		})
	catalogs.set(mediaType, request)
	return request
}

export const EDITABLE_MEDIA_TYPES: readonly EditableMediaType[] = ["IMAGE", "VIDEO", "MODEL"]

export const isEditable = (mediaType: string | undefined): mediaType is EditableMediaType =>
	!!mediaType && (EDITABLE_MEDIA_TYPES as readonly string[]).includes(mediaType)

export function useEditOperations(mediaType: EditableMediaType | null) {
	const [operations, setOperations] = useState<EditOperation[]>([])
	const [error, setError] = useState<unknown>(null)

	useEffect(() => {
		setOperations([])
		setError(null)
		if (!mediaType) return
		let cancelled = false
		loadCatalog(mediaType)
			.then((loaded) => {
				if (!cancelled) setOperations(loaded)
			})
			.catch((reason) => {
				if (!cancelled) setError(reason)
			})
		return () => {
			cancelled = true
		}
	}, [mediaType])

	return { operations, error }
}
