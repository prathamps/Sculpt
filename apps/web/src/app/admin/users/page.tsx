import { AdminLayout } from "@/features/admin/AdminLayout"
import { AdminUserManagement } from "@/features/admin/AdminUserManagement"

export default function AdminUsersPage() {
	return (
		<AdminLayout>
			<AdminUserManagement />
		</AdminLayout>
	)
}
