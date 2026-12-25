"use client"

import { Suspense, useState, useEffect } from "react"
import { useSearchParams } from "next/navigation"
import Link from "next/link"
import Image from "next/image"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useAuth } from "@/context/AuthContext"
import { authToasts, errorUtils } from "@/features/auth/auth-toasts"
import { ArrowLeft, Loader2 } from "lucide-react"
import { Label } from "@/components/ui/label"
import { OAuthButtons } from "@/features/auth/OAuthButtons"
import { TwoFactorChallengeForm } from "@/features/auth/TwoFactorChallengeForm"
import { toast } from "sonner"
import { withDestination } from "@/features/auth/sign-in-destination"

function LoginPageInner() {
	const [email, setEmail] = useState("")
	const [password, setPassword] = useState("")
	const [isLoading, setIsLoading] = useState(false)
	const [awaitingSecondFactor, setAwaitingSecondFactor] = useState(false)
	const searchParams = useSearchParams()
	const { login } = useAuth()
	const nextDestination = searchParams.get("next")

	useEffect(() => {
		if (
			typeof window !== "undefined" &&
			new URLSearchParams(window.location.search).get("error") === "oauth"
		) {
			authToasts.showLoginError("unknown")
		}
	}, [])

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault()
		setIsLoading(true)
		const URI = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"

		try {
			const res = await fetch(`${URI}/api/auth/login`, {
				method: "POST",
				credentials: "include",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ email, password }),
			})

			if (res.ok) {
				const body = (await res.json().catch(() => null)) as { mfaRequired?: boolean } | null
				if (body?.mfaRequired) {
					setPassword("")
					setAwaitingSecondFactor(true)
					return
				}
				authToasts.showLoginSuccess()
				login(nextDestination ?? undefined)
			} else {
				let errorResponse
				try {
					errorResponse = await res.json()
				} catch {
					errorResponse = null
				}

				const errorType = errorUtils.getLoginErrorType(res.status)
				if (res.status === 429 && typeof errorResponse?.message === "string") {
					toast.error(errorResponse.message)
				} else {
					authToasts.showLoginError(errorType)
				}

				console.error("Login failed:", {
					status: res.status,
					statusText: res.statusText,
					response: errorResponse,
				})
			}
		} catch (error) {
			if (errorUtils.isNetworkError(error)) {
				authToasts.showLoginError("network_error")
			} else {
				authToasts.showLoginError("unknown")
			}

			console.error("Login error:", error)
		} finally {
			setIsLoading(false)
		}
	}

	return (
		<div className="flex min-h-screen flex-col bg-background">
			<div className="flex items-center gap-6 border-b border-border/40 px-6 py-4">
				<Link
					href="/"
					className="flex items-center gap-1 text-muted-foreground transition-colors hover:text-foreground"
				>
					<ArrowLeft className="h-4 w-4" aria-hidden="true" />
					<span className="text-sm">Back to home</span>
				</Link>
			</div>
			<div className="flex flex-1 flex-col items-center justify-center px-4 py-12">
				<div className="mx-auto w-full max-w-md">
					<div className="mb-8 flex flex-col items-center">
						<Image
							src="/logo.png"
							alt="Sculpt Logo"
							width={48}
							height={48}
							className="mb-2"
						/>
						<h1 className="text-center text-2xl font-semibold tracking-tight">
							Welcome back
						</h1>
						<p className="mt-2 text-center text-sm text-muted-foreground">
							Enter your credentials to access your account
						</p>
					</div>
					<div className="rounded-lg border border-border/50 bg-card p-6 shadow-sm">
						{awaitingSecondFactor ? (
							<TwoFactorChallengeForm
								onVerified={() => {
									authToasts.showLoginSuccess()
									login(nextDestination ?? undefined)
								}}
								onCancel={() => setAwaitingSecondFactor(false)}
							/>
						) : (
							<>
								<form onSubmit={handleSubmit} className="space-y-4">
									<div className="space-y-2">
										<Label htmlFor="email">Email</Label>
										<Input
											type="email"
											id="email"
											placeholder="name@example.com"
											required
											value={email}
											onChange={(e) => setEmail(e.target.value)}
											className="bg-background/50"
											autoComplete="email"
											autoFocus
										/>
									</div>
									<div className="space-y-2">
										<div className="flex items-center justify-between">
											<Label htmlFor="password">Password</Label>
											<Link
												href="/forgot-password"
												className="text-xs text-primary hover:underline"
											>
												Forgot password?
											</Link>
										</div>
										<Input
											type="password"
											id="password"
											required
											value={password}
											onChange={(e) => setPassword(e.target.value)}
											className="bg-background/50"
											autoComplete="current-password"
										/>
									</div>
									<Button type="submit" className="w-full" disabled={isLoading}>
										{isLoading ? (
											<>
												<Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
												Signing in...
											</>
										) : (
											"Sign In"
										)}
									</Button>
								</form>
								<div className="mt-4">
									<OAuthButtons />
								</div>
							</>
						)}
					</div>
					<div className="mt-6 text-center text-sm">
						Don&apos;t have an account?{" "}
						<Link
							href={withDestination("/register", nextDestination)}
							className="text-primary hover:underline"
						>
							Sign up
						</Link>
					</div>
				</div>
			</div>
		</div>
	)
}

export default function LoginPage() {
	return (
		<Suspense
			fallback={
				<div className="flex min-h-screen w-full items-center justify-center bg-background">
					<Loader2
						className="h-8 w-8 animate-spin text-primary/70"
						aria-hidden="true"
					/>
					<span className="sr-only">Loading sign-in</span>
				</div>
			}
		>
			<LoginPageInner />
		</Suspense>
	)
}
