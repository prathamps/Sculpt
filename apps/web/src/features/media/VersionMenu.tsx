"use client"

import { Bot, ChevronDown, Trash2, Upload, Wand2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { AssetVersion } from "@/types"

const parentNameOf = (version: AssetVersion, versions: AssetVersion[]): string | null =>
	versions.find((candidate) => candidate.id === version.parentVersionId)?.versionName ?? null

function OriginBadge({ version, versions }: { version: AssetVersion; versions: AssetVersion[] }) {
	if (version.origin !== "EDIT" && version.origin !== "AGENT") return null
	const Icon = version.origin === "AGENT" ? Bot : Wand2
	const parent = parentNameOf(version, versions)
	const label = `${version.origin === "AGENT" ? "Made by an agent" : "Quick edit"}${parent ? ` of ${parent}` : ""}`
	return (
		<span className="ml-2 inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground" title={label}>
			<Icon className="h-3 w-3" aria-hidden="true" />
			<span className="sr-only">{label}</span>
			<span aria-hidden="true">{parent ? `from ${parent}` : version.origin === "AGENT" ? "agent" : "edit"}</span>
		</span>
	)
}

interface VersionMenuProps {
	versions: AssetVersion[]
	selectedVersion: AssetVersion | null
	canEdit: boolean
	onSelect: (version: AssetVersion) => void
	onRequestDelete: (version: AssetVersion) => void
	onRequestUpload: () => void
}

export function VersionMenu({
	versions,
	selectedVersion,
	canEdit,
	onSelect,
	onRequestDelete,
	onRequestUpload,
}: VersionMenuProps) {
	const canDeleteVersions = versions.length > 1 && canEdit

	return (
		<div className="flex items-center gap-2">
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<Button variant="outline" size="sm" className="max-w-[9rem] shrink-0 gap-1 sm:max-w-none">
						<span className="truncate">{selectedVersion?.versionName || "Select version"}</span>
						<ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
					</Button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end">
					{versions.map((version) => (
						<DropdownMenuItem
							key={version.id}
							onClick={() => onSelect(version)}
							className={selectedVersion?.id === version.id ? "bg-accent" : ""}
						>
							<div className="flex w-full justify-between items-center">
								<span className="flex items-center">
									{version.versionName}
									<OriginBadge version={version} versions={versions} />
								</span>
								{canDeleteVersions && (
									<Button
										variant="ghost"
										size="icon"
										className="h-6 w-6 ml-2 text-destructive"
										onClick={(event) => {
											event.stopPropagation()
											onRequestDelete(version)
										}}
										aria-label={`Delete ${version.versionName}`}
									>
										<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
									</Button>
								)}
							</div>
						</DropdownMenuItem>
					))}
					{canEdit && (
						<>
							<DropdownMenuSeparator />
							<DropdownMenuItem onClick={onRequestUpload}>
								<Upload className="mr-2 h-4 w-4" aria-hidden="true" />
								Upload new version
							</DropdownMenuItem>
						</>
					)}
				</DropdownMenuContent>
			</DropdownMenu>
		</div>
	)
}
