import { Request, Response, NextFunction } from 'express';

/**
 * Wraps async Express route handlers to catch and forward errors to errorHandler middleware
 * Prevents need for try-catch blocks in every controller
 * 
 * @param fn - Async route handler function
 * @returns Wrapped handler that catches errors and passes to next()
 * 
 * @example
 * router.get('/sites', catchAsync(siteController.getAll));
 * 
 * @note Always wrap all async route handlers with this function
 */
export const catchAsync = (
  fn: (req: any, res: any, next: any) => any
): any => {
  return (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
};
