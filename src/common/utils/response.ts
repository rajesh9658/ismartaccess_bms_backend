import { Response } from 'express';
import { AppError } from '../errors/AppError';

/**
 * Standard API response wrapper
 * All endpoints must use these helpers for consistent responses
 */

/**
 * Successful response envelope
 */
interface SuccessResponse<T = any> {
  success: true;
  message?: string;
  data: T;
  meta?: Record<string, any>;
}

/**
 * Error response envelope
 */
interface ErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: any;
  };
}

/**
 * Sends a successful API response
 * 
 * @param res - Express response object
 * @param data - Response data payload
 * @param meta - Optional metadata (pagination, etc.)
 * @param message - Optional message
 * 
 * @example
 * sendSuccess(res, { id: '123', name: 'Site A' });
 * sendSuccess(res, devices, { total: 50, page: 1, pageSize: 10 });
 */
export function sendSuccess<T>(
  res: Response,
  data: T,
  meta?: Record<string, any>,
  message?: string
): void {
  const response: SuccessResponse<T> = {
    success: true,
    data,
  };
  
  if (message) {
    response.message = message;
  }

  if (meta) {
    response.meta = meta;
  }
  
  res.status(200).json(response);
}

/**
 * Sends an error API response
 * 
 * @param res - Express response object
 * @param error - AppError instance or Error object
 * 
 * @example
 * sendError(res, new NotFoundError('Device not found'));
 */
export function sendError(res: Response, error: Error | AppError): void {
  if (error instanceof AppError) {
    const response: ErrorResponse = {
      success: false,
      error: {
        code: error.code,
        message: error.message,
        details: (error as any).details,
      },
    };
    res.status(error.statusCode).json(response);
  } else {
    // Fallback for non-AppError
    const response: ErrorResponse = {
      success: false,
      error: {
        code: (error as any).code || 'UNKNOWN_ERROR',
        message: error.message || 'An unknown error occurred',
        details: (error as any).details,
      },
    };
    res.status((error as any).statusCode || 500).json(response);
  }
}

