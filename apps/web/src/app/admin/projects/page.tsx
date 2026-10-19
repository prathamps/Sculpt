import { AdminLayout } from "@/features/admin/AdminLayout"
import { AdminProjectManagement } from "@/features/admin/AdminProjectManagement"

export default function AdminProjectsPage() {
	return (
		<AdminLayout>
			<AdminProjectManagement />
		</AdminLayout>
	)
}
