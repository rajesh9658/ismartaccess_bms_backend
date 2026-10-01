import { AppError } from './AppError';

/**
 * HTTP 400 - Bad Request
 * Used for validation errors, malformed requests
 */
export class BadRequestError extends AppError {
  constructor(message: string = 'Bad request', code: string = 'BAD_REQUEST') {
    super(400, code, message, true);
  }
}

/**
 * HTTP 401 - Unauthorized
 * Used when authentication is required but missing/invalid
 */
export class UnauthorizedError extends AppError {
  constructor(message: string = 'Authentication required', code: string = 'UNAUTHORIZED') {
    super(401, code, message, true);
  }
}

/**
 * HTTP 403 - Forbidden
 * Used when user lacks permission for the resource
 */
export class ForbiddenError extends AppError {
  constructor(message: string = 'Access forbidden', code: string = 'FORBIDDEN') {
    super(403, code, message, true);
  }
}

/**
 * HTTP 404 - Not Found
 * Used when requested resource does not exist
 */
export class NotFoundError extends AppError {
  constructor(message: string = 'Resource not found', code: string = 'NOT_FOUND') {
    super(404, code, message, true);
  }
}

/**
 * HTTP 409 - Conflict
 * Used when request conflicts with current state (duplicate, invalid transition)
 */
export class ConflictError extends AppError {
  constructor(message: string = 'Resource conflict', code: string = 'CONFLICT') {
    super(409, code, message, true);
  }
}

/**
 * HTTP 422 - Unprocessable Entity
 * Used for semantic errors in request data
 */
export class UnprocessableEntityError extends AppError {
  constructor(message: string = 'Unprocessable entity', code: string = 'UNPROCESSABLE_ENTITY') {
    super(422, code, message, true);
  }
}

/**
 * HTTP 500 - Internal Server Error
 * Used for unexpected errors not handled by business logic
 */
export class InternalServerError extends AppError {
  constructor(message: string = 'Internal server error', code: string = 'INTERNAL_ERROR') {
    super(500, code, message, false);
  }
}

/**
 * HTTP 429 - Too Many Requests
 * Used for rate limiting
 */
export class TooManyRequestsError extends AppError {
  constructor(message: string = 'Too many requests', code: string = 'RATE_LIMIT_EXCEEDED') {
    super(429, code, message, true);
  }
}

/**
 * HTTP 503 - Service Unavailable
 * Used when a required downstream service (e.g. Redis for token revocation checks) is unavailable
 */
export class ServiceUnavailableError extends AppError {
  constructor(message: string = 'Service temporarily unavailable', code: string = 'SERVICE_UNAVAILABLE') {
    super(503, code, message, true);
  }
}
