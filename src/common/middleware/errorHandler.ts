import { Request, Response, NextFunction } from 'express';
import { AppError } from '../errors/AppError';
import logger from '../utils/logger';
import { sendError } from '../utils/response';

/**
 * Global Express error handling middleware
 */
export function errorHandler(
  err: Error | AppError,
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