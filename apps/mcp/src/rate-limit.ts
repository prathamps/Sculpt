const DEFAULT_MAX_TRACKED_KEYS = 50000

export interface RateLimitDecision {
	allowed: boolean
	retryAfterSeconds: number
}

export interface FixedWindowLimiter {
	take(key: string, now?: number): RateLimitDecision
}

export interface FixedWindowOptions {
	limit: number
	windowMs: number
	maxTrackedKeys?: number
}

interface Window {
	startedAt: number
	count: number
}

export const createFixedWindowLimiter = ({
	limit,
	windowMs,
	maxTrackedKeys = DEFAULT_MAX_TRACKED_KEYS,
}: FixedWindowOptions): FixedWindowLimiter => {
	const windows = new Map<string, Window>()

	const hasEnded = (window: Window, now: number): boolean => now - window.startedAt >= windowMs

	const makeRoom = (now: number): void => {
		if (windows.size < maxTrackedKeys) return
		for (const [key, window] of windows) {
			if (hasEnded(window, now)) windows.delete(key)
		}
		if (windows.size >= maxTrackedKeys) windows.clear()
	}

	return {
		take(key, now = Date.now()) {
			const current = windows.get(key)
			if (!current || hasEnded(current, now)) {
				if (!current) makeRoom(now)
				windows.set(key, { startedAt: now, count: 1 })
				return { allowed: true, retryAfterSeconds: 0 }
			}
			current.count += 1
			if (current.count <= limit) return { allowed: true, retryAfterSeconds: 0 }
			return {
				allowed: false,
				retryAfterSeconds: Math.max(1, Math.ceil((current.startedAt + windowMs - now) / 1000)),
			}
		},
	}
}
