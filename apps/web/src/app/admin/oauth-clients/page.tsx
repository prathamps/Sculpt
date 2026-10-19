import { AdminLayout } from "@/features/admin/AdminLayout"
import { AdminOAuthClients } from "@/features/admin/AdminOAuthClients"

export default function AdminOAuthClientsPage() {
	return (
		<AdminLayout>
			<AdminOAuthClients />
		</AdminLayout>
	)
}
