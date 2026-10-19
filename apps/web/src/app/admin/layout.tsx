"use client"

import { useEffect } from "react"
import { useAdminAuth } from "@/features/admin/AdminAuthContext"
import { useRouter } from "next/navigation"
import { Loader2 } from "lucide-react"

export default function AdminLayout({
	children,
}: {
	children: React.ReactNode
}) {
	const { loading, isAdminAuthenticated } = useAdminAuth()
	const router = useRouter()

	useEffect(() => {
		if (!loading && !isAdminAuthenticated) {
			router.push("/admin-login")
		}
	}, [loading, isAdminAuthenticated, router])

	if (loading) {
		return (
			<div className="flex h-screen w-screen items-center justify-center">
				<Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden="true" />
				<span className="ml-2">Loading...</span>
			</div>
		)
	}

	if (!isAdminAuthenticated) {
		return null
	}

	return children
}
