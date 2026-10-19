"use client"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select"
import { ParamField } from "./param-fields"

const SLIDER_MAX_RANGE = 200
const AXES = ["X", "Y", "Z"] as const

interface ParamInputProps {
	field: ParamField
	value: unknown
	onChange: (value: unknown) => void
	idPrefix: string
	playheadSeconds?: number | null
}

const numberOrUndefined = (raw: string): number | undefined => {
	if (raw.trim() === "") return undefined
	const parsed = Number(raw)
	return Number.isFinite(parsed) ? parsed : undefined
}

const TIME_KEYS = new Set(["start", "end"])

export function ParamInput({ field, value, onChange, idPrefix, playheadSeconds }: ParamInputProps) {
	const id = `${idPrefix}-${field.key}`
	const label = (
		<Label htmlFor={id} className="text-xs font-medium">
			{field.label}
			{field.required ? "" : " (optional)"}
		</Label>
	)
	const hint = field.description ? (
		<p id={`${id}-hint`} className="text-[11px] leading-snug text-muted-foreground">
			{field.description}
		</p>
	) : null

	if (field.kind === "number") {
		const current = typeof value === "number" ? value : undefined
		const bounded = field.min !== undefined && field.max !== undefined && field.max - field.min <= SLIDER_MAX_RANGE
		return (
			<div className="space-y-1">
				{label}
				<div className="flex items-center gap-2">
					{bounded && (
						<input
							type="range"
							aria-label={`${field.label} slider`}
							className="h-2 flex-1 cursor-pointer accent-primary"
							min={field.min}
							max={field.max}
							step={field.step}
							value={current ?? field.defaultValue ?? field.min}
							onChange={(event) => onChange(Number(event.target.value))}
						/>
					)}
					<Input
						id={id}
						type="number"
						inputMode="decimal"
						className={bounded ? "h-8 w-24" : "h-8"}
						min={field.min}
						max={field.max}
						step={field.step}
						value={current ?? ""}
						aria-describedby={hint ? `${id}-hint` : undefined}
						onChange={(event) => onChange(numberOrUndefined(event.target.value))}
					/>
					{TIME_KEYS.has(field.key) && typeof playheadSeconds === "number" && (
						<Button
							type="button"
							variant="outline"
							size="sm"
							className="h-8 shrink-0 px-2 text-xs"
							onClick={() => onChange(Number(playheadSeconds.toFixed(2)))}
						>
							Use playhead
						</Button>
					)}
				</div>
				{hint}
			</div>
		)
	}

	if (field.kind === "choice") {
		return (
			<div className="space-y-1">
				{label}
				<Select
					value={value === undefined ? undefined : String(value)}
					onValueChange={(next) => {
						const option = field.options.find((candidate) => String(candidate) === next)
						onChange(option)
					}}
				>
					<SelectTrigger id={id} className="h-8" aria-describedby={hint ? `${id}-hint` : undefined}>
						<SelectValue placeholder="Choose" />
					</SelectTrigger>
					<SelectContent>
						{field.options.map((option) => (
							<SelectItem key={String(option)} value={String(option)}>
								{String(option)}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
				{hint}
			</div>
		)
	}

	if (field.kind === "color") {
		const current = typeof value === "string" ? value : "#ffffff"
		return (
			<div className="space-y-1">
				{label}
				<div className="flex items-center gap-2">
					<input
						type="color"
						aria-label={`${field.label} picker`}
						className="h-8 w-10 cursor-pointer rounded border border-border bg-background"
						value={current}
						onChange={(event) => onChange(event.target.value)}
					/>
					<Input id={id} className="h-8 font-mono" value={current} maxLength={7} onChange={(event) => onChange(event.target.value)} />
				</div>
				{hint}
			</div>
		)
	}

	if (field.kind === "vector3") {
		const current = Array.isArray(value) ? (value as number[]) : field.defaultValue ?? [0, 0, 0]
		return (
			<fieldset className="space-y-1">
				<legend className="text-xs font-medium">{field.label}</legend>
				<div className="grid grid-cols-3 gap-2">
					{AXES.map((axis, index) => (
						<Input
							key={axis}
							type="number"
							inputMode="decimal"
							aria-label={`${field.label} ${axis}`}
							className="h-8"
							step={0.1}
							value={current[index] ?? 0}
							onChange={(event) => {
								const next = [...current]
								next[index] = numberOrUndefined(event.target.value) ?? 0
								onChange(next)
							}}
						/>
					))}
				</div>
				{hint}
			</fieldset>
		)
	}

	return (
		<div className="space-y-1">
			{label}
			<Input
				id={id}
				className="h-8"
				maxLength={field.maxLength}
				value={typeof value === "string" ? value : ""}
				aria-describedby={hint ? `${id}-hint` : undefined}
				onChange={(event) => onChange(event.target.value === "" ? undefined : event.target.value)}
			/>
			{hint}
		</div>
	)
}
