"use client"

import { useCallback, useEffect, useState } from "react"
import { api } from "@/lib/api"
import { EditableMediaType, Recipe } from "@/types"

export function useRecipes(projectId: string | null, mediaType: EditableMediaType | null, enabled = true) {
	const [recipes, setRecipes] = useState<Recipe[]>([])

	const refresh = useCallback(async () => {
		if (!projectId) return
		const query = mediaType ? `?mediaType=${mediaType}` : ""
		const result = await api.get<{ recipes: Recipe[] }>(`/api/projects/${projectId}/recipes${query}`)
		setRecipes(result.recipes)
	}, [projectId, mediaType])

	useEffect(() => {
		if (!enabled) return
		void refresh().catch(() => setRecipes([]))
	}, [enabled, refresh])

	return { recipes, refresh }
}
