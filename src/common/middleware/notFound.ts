import { Request, Response, NextFunction } from 'express';
import { NotFoundError } from '../errors/HttpErrors';
import { requestPathForLog } from '../utils/log-redaction';

/**
 * 404 handler for unmatched routes
 * Should be mounted after all route handlers
 * 
 * @param req - Express request
 * @param res - Express response
 * @param next - Express next function
 */
export function notFoundHandler(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  const error = new NotFoundError(
    `Cannot ${req.method} ${requestPathForLog(req.originalUrl || req.url)} - Resource not found`,
    'ROUTE_NOT_FOUND'
  );
  next(error);
}


