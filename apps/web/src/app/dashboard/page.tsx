"use client"

import { useAuth } from "@/context/AuthContext"
import { useRouter } from "next/navigation"
import { useEffect, useState, useCallback } from "react"
import { Button } from "@/components/ui/button"
import { CreateProjectModal } from "@/features/projects/CreateProjectModal"
import { ProjectCard } from "@/features/projects/ProjectCard"
import { Header } from "@/features/shell/Header"
import { Project } from "@/types"
import { ProjectSettingsModal } from "@/features/projects/ProjectSettingsModal"
import { AgentsModal } from "@/features/agents/AgentsModal"
import { ConfirmationModal } from "@/components/ConfirmationModal"
import {
	PlusIcon,
	Loader2Icon,
	FolderPlusIcon,
	AlertTriangleIcon,
} from "lucide-react"
import { toast } from "sonner"
import { Paginated, api } from "@/lib/api"
import { describeError } from "@/lib/errors"

export default function DashboardPage() {
	const { loading, isAuthenticated } = useAuth()
	const router = useRouter()
	const [projects, setProjects] = useState<Project[]>([])
	const [isCreateModalOpen, setCreateModalOpen] = useState(false)
	const [projectToEdit, setProjectToEdit] = useState<Project | null>(null)
	const [agentsProject, setAgentsProject] = useState<Project | null>(null)
	const [projectToDelete, setProjectToDelete] = useState<Project | null>(null)
	const [isDeleting, setIsDeleting] = useState(false)
	const [isLoading, setIsLoading] = useState(true)
	const [loadError, setLoadError] = useState<string | null>(null)

	const handleRefreshProjects = useCallback(async () => {
		if (!isAuthenticated) return
		setIsLoading(true)
		setLoadError(null)
		try {
			const page = await api.get<Paginated<Project>>(
				"/api/projects?pageSize=100"
			)
			setProjects(page.items)
		} catch (error) {
			setLoadError(describeError(error, "Could not load your projects."))
		} finally {
			setIsLoading(false)
		}
	}, [isAuthenticated])

	useEffect(() => {
		if (isAuthenticated) {
			handleRefreshProjects()
		} else if (!loading) {
			router.push("/login")
		}
	}, [isAuthenticated, loading, router, handleRefreshProjects])

	const handleDeleteProject = async () => {
		if (!projectToDelete) return
		setIsDeleting(true)
		try {
			await api.delete(`/api/projects/${projectToDelete.id}`)
			toast.success(`Deleted "${projectToDelete.name}".`)
			await handleRefreshProjects()
			setProjectToDelete(null)
		} catch (error) {
			toast.error(describeError(error, "Could not delete the project."))
		} finally {
			setIsDeleting(false)
		}
	}

	if (loading) {
		return (
			<div className="flex h-screen w-full items-center justify-center bg-background">
				<Loader2Icon className="h-8 w-8 animate-spin text-primary/70" aria-hidden="true" />
			</div>
		)
	}

	return (
		<div className="flex min-h-screen w-full flex-col bg-background">
			<Header />
			<main className="flex-1 overflow-y-auto p-4 md:p-8">
				<div className="mx-auto max-w-7xl">
					<div className="mb-8 flex flex-col sm:flex-row sm:items-center sm:justify-between">
						<h1 className="text-2xl font-semibold md:text-3xl">Projects</h1>
						<Button
							onClick={() => setCreateModalOpen(true)}
							className="mt-4 sm:mt-0"
						>
							<PlusIcon className="mr-1 h-4 w-4" aria-hidden="true" />
							New Project
						</Button>
					</div>

					{isLoading ? (
						<div className="flex h-40 items-center justify-center">
							<Loader2Icon className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden="true" />
						</div>
					) : loadError ? (
						<div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-destructive/40 bg-destructive/5 p-12 text-center">
							<div className="flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
								<AlertTriangleIcon className="h-6 w-6" aria-hidden="true" />
							</div>
							<h2 className="mt-4 text-xl font-medium">
								We couldn&apos;t load your projects
							</h2>
							<p className="mt-2 max-w-sm text-muted-foreground">{loadError}</p>
							<Button
								variant="outline"
								className="mt-6"
								onClick={handleRefreshProjects}
							>
								Try again
							</Button>
						</div>
					) : projects.length > 0 ? (
						<div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
							{projects.map((project) => (
								<ProjectCard
									key={project.id}
									project={project}
									onEdit={setProjectToEdit}
									onDelete={setProjectToDelete}
									onAgents={setAgentsProject}
								/>
							))}
						</div>
					) : (
						<div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-card/50 p-12 text-center">
							<div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
								<FolderPlusIcon className="h-6 w-6" aria-hidden="true" />
							</div>
							<h2 className="mt-4 text-xl font-medium">No projects yet</h2>
							<p className="mt-2 max-w-sm text-muted-foreground">
								Get started by creating your first project to organize and
								collaborate on your files.
							</p>
							<Button className="mt-6" onClick={() => setCreateModalOpen(true)}>
								<PlusIcon className="mr-2 h-4 w-4" aria-hidden="true" />
								Create Project
							</Button>
						</div>
					)}
				</div>
			</main>
			<CreateProjectModal
				isOpen={isCreateModalOpen}
				setIsOpen={setCreateModalOpen}
				onProjectCreated={handleRefreshProjects}
			/>
			<ProjectSettingsModal
				isOpen={!!projectToEdit}
				onClose={() => setProjectToEdit(null)}
				project={projectToEdit}
				onProjectChanged={() => {
					handleRefreshProjects()
					setProjectToEdit(null)
				}}
			/>
			<AgentsModal isOpen={!!agentsProject} onClose={() => setAgentsProject(null)} project={agentsProject} />
			<ConfirmationModal
				isOpen={!!projectToDelete}
				onClose={() => setProjectToDelete(null)}
				onConfirm={handleDeleteProject}
				title="Delete Project"
				description={`Are you sure you want to delete "${projectToDelete?.name}"? This action cannot be undone.`}
				isConfirming={isDeleting}
			/>
		</div>
	)
}
