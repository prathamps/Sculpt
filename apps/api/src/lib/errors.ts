export class AppError extends Error {
	readonly code?: string

	constructor(message: string, public readonly statusCode: number) {
		super(message)
		this.name = new.target.name
	}
}

export class NotFoundError extends AppError {
	constructor(message = "Resource not found") {
		super(message, 404)
	}
}

export class ForbiddenError extends AppError {
	constructor(message = "You are not allowed to perform this action") {
		super(message, 403)
	}
}

export class ValidationError extends AppError {
	constructor(message: string) {
		super(message, 400)
	}
}

export class TooManyAttemptsError extends AppError {
	constructor(message: string) {
		super(message, 429)
	}
}

export class ConflictError extends AppError {
	constructor(message: string) {
		super(message, 409)
	}
}
