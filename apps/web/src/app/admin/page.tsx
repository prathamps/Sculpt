import { AdminLayout } from "@/features/admin/AdminLayout"
import { AdminDashboard } from "@/features/admin/AdminDashboard"

export default function AdminPage() {
	return (
		<AdminLayout>
			<AdminDashboard />
		</AdminLayout>
	)
}
