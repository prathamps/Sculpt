"use client"

import { useEffect, useState } from "react"
import { formatDistanceToNow } from "date-fns"
import { Bot, Loader2, Plus, X } from "lucide-react"
import { toast } from "sonner"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select"
import { CopyableLink } from "@/components/CopyableLink"
import { API_URL, api } from "@/lib/api"
import { describeError } from "@/lib/errors"
import { cn } from "@/lib/utils"
import { useAuth } from "@/context/AuthContext"
import { Agent, AgentRun, AgentRuntime, Project, ProjectRole } from "@/types"
import {
	AGENT_MODELS,
	HANDLE_PATTERN,
	RUNTIME_LABELS,
	RUN_STATUS_LABELS,
	bridgeCommand,
	bridgeCommandForPowerShell,
	isActiveRun,
} from "./agent-labels"
import { useProjectAgents } from "./useProjectAgents"

interface AgentsModalProps {
	isOpen: boolean
	onClose: () => void
	project: Project | null
}

interface Draft {
	handle: string
	runtime: AgentRuntime
	model: string
	apiKey: string
	instructions: string
}

const EMPTY_DRAFT: Draft = { handle: "", runtime: "LOCAL", model: AGENT_MODELS[0].id, apiKey: "", instructions: "" }

function CreateAgentForm({ projectId, onCreated }: { projectId: string; onCreated: () => void }) {
	const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)
	const [saving, setSaving] = useState(false)
	const handle = draft.handle.trim().toLowerCase()
	const handleValid = HANDLE_PATTERN.test(handle)
	const needsKey = draft.runtime === "HOSTED" && !draft.apiKey.trim()

	const submit = async (event: React.FormEvent) => {
		event.preventDefault()
		setSaving(true)
		try {
			await api.post(`/api/projects/${projectId}/agents`, {
				handle,
				runtime: draft.runtime,
				model: draft.runtime === "HOSTED" ? draft.model : null,
				apiKey: draft.runtime === "HOSTED" ? draft.apiKey.trim() : null,
				instructions: draft.instructions.trim() || null,
			})
			toast.success(`@${handle} joined the project`)
			setDraft(EMPTY_DRAFT)
			onCreated()
		} catch (error) {
			toast.error(describeError(error, "Could not add the agent."))
		} finally {
			setSaving(false)
		}
	}

	return (
		<form onSubmit={submit} className="space-y-3 rounded-md border border-border p-3">
			<h3 className="text-sm font-medium">Add an agent</h3>
			<div className="grid gap-3 sm:grid-cols-2">
				<div className="space-y-1">
					<Label htmlFor="agent-handle" className="text-xs">Handle</Label>
					<Input
						id="agent-handle"
						className="h-8"
						placeholder="fixer"
						value={draft.handle}
						aria-describedby="agent-handle-help"
						onChange={(event) => setDraft({ ...draft, handle: event.target.value })}
					/>
					<p id="agent-handle-help" className={cn("text-[11px]", handle && !handleValid ? "text-destructive" : "text-muted-foreground")}>
						People mention it as @{handle || "handle"}. 3–32 lowercase letters, digits or dashes.
					</p>
				</div>
				<div className="space-y-1">
					<Label htmlFor="agent-runtime" className="text-xs">Where it runs</Label>
					<Select value={draft.runtime} onValueChange={(value) => setDraft({ ...draft, runtime: value as AgentRuntime })}>
						<SelectTrigger id="agent-runtime" className="h-8">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="LOCAL">Your computer (Claude Code)</SelectItem>
							<SelectItem value="HOSTED">This server (Anthropic API key)</SelectItem>
						</SelectContent>
					</Select>
					<p className="text-[11px] text-muted-foreground">{RUNTIME_LABELS[draft.runtime]}</p>
				</div>
			</div>
			{draft.runtime === "HOSTED" && (
				<div className="grid gap-3 sm:grid-cols-2">
					<div className="space-y-1">
						<Label htmlFor="agent-model" className="text-xs">Model</Label>
						<Select value={draft.model} onValueChange={(value) => setDraft({ ...draft, model: value })}>
							<SelectTrigger id="agent-model" className="h-8">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{AGENT_MODELS.map((model) => (
									<SelectItem key={model.id} value={model.id}>{model.label}</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>
					<div className="space-y-1">
						<Label htmlFor="agent-key" className="text-xs">Anthropic API key</Label>
						<Input
							id="agent-key"
							type="password"
							autoComplete="off"
							className="h-8"
							placeholder="sk-ant-…"
							value={draft.apiKey}
							onChange={(event) => setDraft({ ...draft, apiKey: event.target.value })}
						/>
						<p className="text-[11px] text-muted-foreground">Stored encrypted and never shown again.</p>
					</div>
				</div>
			)}
			<div className="space-y-1">
				<Label htmlFor="agent-instructions" className="text-xs">Guidance (optional)</Label>
				<Textarea
					id="agent-instructions"
					rows={2}
					maxLength={4000}
					placeholder="House style, brand colours, what to avoid…"
					value={draft.instructions}
					onChange={(event) => setDraft({ ...draft, instructions: event.target.value })}
				/>
			</div>
			<div className="flex justify-end">
				<Button type="submit" size="sm" disabled={saving || !handleValid || needsKey}>
					{saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : <Plus className="mr-1 h-4 w-4" aria-hidden="true" />}
					Add agent
				</Button>
			</div>
		</form>
	)
}

function AgentRow({ agent, canManage, onChanged }: { agent: Agent; canManage: boolean; onChanged: () => void }) {
	const [busy, setBusy] = useState(false)

	const update = async (patch: Record<string, unknown>, success: string) => {
		setBusy(true)
		try {
			await api.patch(`/api/projects/${agent.projectId}/agents/${agent.id}`, patch)
			toast.success(success)
			onChanged()
		} catch (error) {
			toast.error(describeError(error, "Could not update the agent."))
		} finally {
			setBusy(false)
		}
	}

	return (
		<li className="space-y-2 rounded-md border border-border p-3">
			<div className="flex items-start justify-between gap-3">
				<div className="min-w-0">
					<p className="flex items-center gap-1.5 text-sm font-medium">
						<Bot className="h-4 w-4 text-primary" aria-hidden="true" />@{agent.handle}
						{!agent.enabled && <span className="rounded bg-muted px-1.5 text-[10px] text-muted-foreground">off</span>}
					</p>
					<p className="text-xs text-muted-foreground">
						{RUNTIME_LABELS[agent.runtime]}
						{agent.runtime === "HOSTED" && agent.model ? ` · ${agent.model}` : ""}
						{agent.runtime === "HOSTED" && !agent.hasApiKey ? " · no API key" : ""}
					</p>
				</div>
				{canManage && (
					<Switch
						checked={agent.enabled}
						disabled={busy}
						aria-label={agent.enabled ? `Turn @${agent.handle} off` : `Turn @${agent.handle} on`}
						onCheckedChange={(checked) => update({ enabled: checked }, checked ? `@${agent.handle} is on` : `@${agent.handle} is off`)}
					/>
				)}
			</div>
			{agent.instructions && <p className="whitespace-pre-wrap text-xs text-muted-foreground">{agent.instructions}</p>}
			{agent.runtime === "LOCAL" && canManage && (
				<div className="space-y-1">
					<p className="text-[11px] text-muted-foreground">
						On the computer where Claude Code is signed in, build the bridge in a Sculpt checkout (<code className="font-mono">cd apps/agent-bridge &amp;&amp; npm install &amp;&amp; npm run build</code>) and start it from the repository root with a personal access token that has the feedback permission (Account → AI &amp; integrations).
					</p>
					<CopyableLink url={bridgeCommand(API_URL)} label="Bridge command (macOS, Linux)" />
					<CopyableLink url={bridgeCommandForPowerShell(API_URL)} label="Bridge command (Windows PowerShell)" />
				</div>
			)}
		</li>
	)
}

function RunRow({ run, canCancel, onCancel }: { run: AgentRun; canCancel: boolean; onCancel: (run: AgentRun) => void }) {
	return (
		<li className="space-y-1 rounded-md border border-border p-2 text-xs">
			<div className="flex items-center justify-between gap-2">
				<span className="font-medium">@{run.agent.handle}</span>
				<span className={cn("rounded px-1.5 py-0.5 text-[10px]", run.status === "FAILED" ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground")}>
					{isActiveRun(run.status) && <Loader2 className="mr-1 inline h-3 w-3 animate-spin" aria-hidden="true" />}
					{RUN_STATUS_LABELS[run.status]}
				</span>
			</div>
			<p className="line-clamp-2 text-muted-foreground">{run.instruction}</p>
			{run.summary && <p className="whitespace-pre-wrap">{run.summary}</p>}
			{run.failureReason && run.status === "FAILED" && <p className="text-destructive">{run.failureReason}</p>}
			<div className="flex items-center justify-between text-muted-foreground">
				<span>
					{run.requestedBy?.name ?? "Someone"} · {formatDistanceToNow(new Date(run.createdAt), { addSuffix: true })}
					{run.proposals.length > 0 ? ` · ${run.proposals.length} proposal${run.proposals.length === 1 ? "" : "s"}` : ""}
				</span>
				{canCancel && isActiveRun(run.status) && (
					<Button type="button" size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => onCancel(run)}>
						<X className="mr-1 h-3 w-3" aria-hidden="true" />
						Cancel
					</Button>
				)}
			</div>
		</li>
	)
}

export function AgentsModal({ isOpen, onClose, project }: AgentsModalProps) {
	const { user } = useAuth()
	const [role, setRole] = useState<ProjectRole | null>(null)
	const { agents, runs, loading, refresh } = useProjectAgents(project?.id ?? null, isOpen)

	useEffect(() => {
		setRole(null)
		if (!isOpen || !project) return
		let cancelled = false
		api
			.get<{ role: ProjectRole }>(`/api/projects/${project.id}/my-role`)
			.then((result) => {
				if (!cancelled) setRole(result.role)
			})
			.catch(() => undefined)
		return () => {
			cancelled = true
		}
	}, [isOpen, project])

	if (!project) return null
	const isOwner = role === "OWNER"

	const cancel = async (run: AgentRun) => {
		try {
			await api.post(`/api/agent-runs/${run.id}/cancel`)
			await refresh()
		} catch (error) {
			toast.error(describeError(error, "Could not cancel the run."))
		}
	}

	return (
		<Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="flex max-h-[90dvh] w-[calc(100vw-2rem)] max-w-2xl sm:max-w-2xl flex-col gap-4 overflow-hidden">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2">
						<Bot className="h-4 w-4" aria-hidden="true" />
						Agents in {project.name}
					</DialogTitle>
					<DialogDescription>
						Mention an agent in a comment, like @fixer, and it looks at the file, replies and proposes edits. Agents can comment and propose; only editors accept changes.
					</DialogDescription>
				</DialogHeader>
				<div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
					{loading && agents.length === 0 ? (
						<Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" aria-hidden="true" />
					) : agents.length === 0 ? (
						<p className="text-sm text-muted-foreground">No agents yet.{isOwner ? " Add one below." : " A project owner can add one."}</p>
					) : (
						<ul className="space-y-2">
							{agents.map((agent) => (
								<AgentRow key={agent.id} agent={agent} canManage={isOwner} onChanged={() => void refresh().catch(() => undefined)} />
							))}
						</ul>
					)}
					{isOwner && <CreateAgentForm projectId={project.id} onCreated={() => void refresh().catch(() => undefined)} />}
					<section aria-label="Recent agent runs" className="space-y-2">
						<h3 className="text-sm font-medium">Recent runs</h3>
						{runs.length === 0 ? (
							<p className="text-xs text-muted-foreground">Nothing yet.</p>
						) : (
							<ul className="space-y-2">
								{runs.map((run) => (
									<RunRow key={run.id} run={run} canCancel={isOwner || run.requestedById === user?.id} onCancel={cancel} />
								))}
							</ul>
						)}
					</section>
				</div>
			</DialogContent>
		</Dialog>
	)
}
