import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../errors/AppError';
import logger from '../utils/logger';
import { sendError } from '../utils/response';
import { requestPathForLog } from '../utils/log-redaction';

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
    path: requestPathForLog(req.originalUrl || req.url),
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

  // Handle Prisma Validation Errors (e.g. invalid arguments or types in Prisma queries)
  if (err.name === 'PrismaClientValidationError' || err.constructor?.name === 'PrismaClientValidationError') {
    logger.warn('[PRISMA_VALIDATION_ERROR] Invalid database query arguments', logContext);

    const lines = err.message.split('\n');
    const argumentErrorLines = lines.filter(l => l.includes('Argument') || l.includes('Unknown argument') || l.includes('Expected') || l.includes('provided'));
    const cleanMessage = argumentErrorLines.length > 0
      ? argumentErrorLines.join(' ').trim()
      : (lines[lines.length - 1]?.trim() || err.message);

    const isProduction = process.env.NODE_ENV === 'production';

    res.status(400).json({
      success: false as const,
      error: {
        code: 'DATABASE_VALIDATION_ERROR',
        message: cleanMessage,
        ...(isProduction ? {} : { details: err.message }),
      },
    });
    return;
  }

  // Handle Prisma Known Request Errors (e.g. P2002, P2025, P2003)
  if (err.name === 'PrismaClientKnownRequestError' || (err as any).code?.startsWith?.('P')) {
    const prismaErr = err as any;
    logger.warn('[PRISMA_KNOWN_ERROR] Database request failed', { ...logContext, databaseCode: prismaErr.code });
    let statusCode = 400;
    let code = 'DATABASE_ERROR';
    let message = prismaErr.message;

    if (prismaErr.code === 'P2002') {
      statusCode = 409;
      code = 'UNIQUE_CONSTRAINT_VIOLATION';
      const targets = Array.isArray(prismaErr.meta?.target) ? prismaErr.meta.target.join(', ') : prismaErr.meta?.target;
      message = `A record with this ${targets || 'unique field'} already exists.`;
    } else if (prismaErr.code === 'P2025') {
      statusCode = 404;
      code = 'RECORD_NOT_FOUND';
      message = prismaErr.meta?.cause || 'Record not found';
    } else if (prismaErr.code === 'P2003') {
      statusCode = 400;
      code = 'FOREIGN_KEY_VIOLATION';
      message = `Foreign key constraint failed on field ${prismaErr.meta?.field_name || 'relation'}`;
    }

    const isProduction = process.env.NODE_ENV === 'production';

    res.status(statusCode).json({
      success: false as const,
      error: {
        code,
        message,
        ...(isProduction ? {} : { details: prismaErr.meta }),
      },
    });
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
      
      const statusCode = (err as any).statusCode || 500;
      const code = (err as any).code || 'INTERNAL_SERVER_ERROR';
      const isProduction = process.env.NODE_ENV === 'production';
      const message = isProduction ? 'An internal server error occurred' : (err.message || 'An unexpected error occurred');
      
      sendError(res, new AppError(statusCode, code, message, false));
    }
  }
}
