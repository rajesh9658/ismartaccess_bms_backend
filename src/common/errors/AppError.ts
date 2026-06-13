/**
 * Base application error class
 * All custom errors should extend this class
 * 
 * @property statusCode - HTTP status code
 * @property code - Error code for client identification
 * @property message - Human readable error message
 * @property isOperational - Whether error is operational (true) or programming (false)
 */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly isOperational: boolean;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    isOperational: boolean = true
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = isOperational;
    
    // Capture stack trace
    Error.captureStackTrace(this, this.constructor);
    
    // Set prototype explicitly for proper inheritance
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

