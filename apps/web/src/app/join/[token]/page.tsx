"use client"

import Link from "next/link"
import { useCallback, useEffect, useState } from "react"
import { useParams, useRouter } from "next/navigation"
import { useAuth } from "@/context/AuthContext"
import { Button } from "@/components/ui/button"
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card"
import { Loader2 } from "lucide-react"
import { api } from "@/lib/api"
import { describeError } from "@/lib/errors"

export default function JoinPage() {
	const { token } = useParams<{ token: string }>()
	const router = useRouter()
	const { isAuthenticated, loading } = useAuth()
	const [error, setError] = useState<string | null>(null)
	const [isJoining, setIsJoining] = useState(false)

	useEffect(() => {
		if (loading || isAuthenticated) return
		router.replace(`/login?next=${encodeURIComponent(`/join/${token}`)}`)
	}, [loading, isAuthenticated, router, token])

	const join = useCallback(async () => {
		setIsJoining(true)
		setError(null)
		try {
			await api.post(`/api/share/${token}`)
			router.replace("/dashboard")
		} catch (caught) {
			setError(describeError(caught, "This link could not be used to join the project."))
			setIsJoining(false)
		}
	}, [token, router])

	if (loading || !isAuthenticated) {
		return (
			<main className="flex min-h-screen items-center justify-center bg-background p-4">
				<Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
				<span className="sr-only" role="status">
					Checking your sign-in…
				</span>
			</main>
		)
	}

	return (
		<main className="flex min-h-screen items-center justify-center bg-background p-4">
			<Card className="w-full max-w-md">
				<CardHeader>
					<CardTitle>Join this project?</CardTitle>
					<CardDescription>
						Someone shared a project with you. If you join, its members will see
						your name and email address.
					</CardDescription>
				</CardHeader>
				<CardContent className="flex flex-col gap-3">
					{error && (
						<p className="text-sm text-destructive" role="alert">
							{error}
						</p>
					)}
					<div className="flex gap-2">
						<Button onClick={join} disabled={isJoining}>
							{isJoining && (
								<Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
							)}
							Join project
						</Button>
						<Button variant="outline" asChild>
							<Link href="/dashboard">Not now</Link>
						</Button>
					</div>
				</CardContent>
			</Card>
		</main>
	)
}
