import { User } from './common';

/**
 * Type definitions for Express Request augmentation
 * Adds user property after authentication middleware
 */

declare global {
  namespace Express {
    interface Request {
      /**
       * Authenticated user information
       * Attached by authenticate middleware
       * undefined before authentication
       */
      user?: User;
      
      /**
       * Site ID for multi-tenant isolation
       * Can be set by middleware or available from params
       */
      siteId?: string;
    }
  }
}

// Export empty to make this a module
export {};

