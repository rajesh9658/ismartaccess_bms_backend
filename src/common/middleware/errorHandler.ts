import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../errors/AppError';
import logger from '../utils/logger';
import { sendError } from '../utils/response';

/**
 * Global Express error handling middleware
 */
export function errorHandler(
  err: Error | AppError | ZodError,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const logContext = {
    method: req.method,
    url: req.url,
    ip: req.ip,
    userId: (req as any).user?.id,
  };

  if (err instanceof ZodError) {
    const details = err.issues.map(issue => ({
      field: issue.path.join('.'),
      message: issue.message,
    }));

    const message = err.issues
      .map(issue => `${issue.path.join('.') || 'request'}: ${issue.message}`)
      .join(', ');

    const response = {
      success: false as const,
      error: {
        code: 'VALIDATION_ERROR',
        message: `Validation failed: ${message}`,
        details,
      },
    };

    logger.warn(`[VALIDATION_ERROR] ${message}`, { ...logContext });
    res.status(400).json(response);
    return;
  }

  if (err instanceof AppError) {
    logger.warn(`[${err.code}] ${err.message}`, { ...logContext });
    sendError(res, err);
  } else {
    // Check for auth engine timeout or connection errors
    if (err.message?.includes('auth-engine') || err.message?.includes('UNAUTHORIZED')) {
      logger.error(`Auth error: ${err.message}`, { ...logContext, stack: err.stack });
      sendError(res, new AppError(401, 'AUTH_ERROR', 'Authentication failed', true));
    } else {
      logger.error(`Unhandled error: ${err.message}`, { ...logContext, stack: err.stack });
      
      const statusCode = 500;
      const code = 'INTERNAL_SERVER_ERROR';
      const message = process.env.NODE_ENV === 'production'
        ? 'An unexpected error occurred'
        : err.message;
      
      sendError(res, new AppError(statusCode, code, message, false));
    }
  }
}