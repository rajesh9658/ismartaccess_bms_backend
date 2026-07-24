import { Response } from 'express';
import { env } from '../../../config/env';

export interface CookieOptions {
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: 'strict' | 'lax' | 'none';
  maxAge?: number; // milliseconds
  path?: string;
  domain?: string;
}

export class CookieService {
  private readonly isProduction = env.NODE_ENV === 'production';
  private readonly cookieDomain = env.COOKIE_DOMAIN || undefined;
  private readonly cookiePath = '/api/v1/auth/refresh';

  /**
   * Set refresh token cookie
   */
  setRefreshToken(res: Response, token: string, maxAge: number = 7 * 24 * 60 * 60 * 1000): void {
    res.cookie('refresh_token', token, {
      httpOnly: true,
      secure: this.isProduction,
      sameSite: 'lax',
      maxAge,
      path: this.cookiePath,
      domain: this.cookieDomain,
    });
  }

  /**
   * Clear refresh token cookie
   */
  clearRefreshToken(res: Response): void {
    res.clearCookie('refresh_token', {
      httpOnly: true,
      secure: this.isProduction,
      sameSite: 'lax',
      path: this.cookiePath,
      domain: this.cookieDomain,
    });
  }

  /**
   * Get refresh token from cookies
   */
  getRefreshToken(req: any): string | null {
    return req.cookies?.refresh_token || null;
  }

  /**
   * Set access token in cookie (optional, for server-side rendering)
   */
  setAccessToken(res: Response, token: string, maxAge: number = 15 * 60 * 1000): void {
    res.cookie('access_token', token, {
      httpOnly: true,
      secure: this.isProduction,
      sameSite: 'lax',
      maxAge,
      path: '/',
      domain: this.cookieDomain,
    });
  }

  /**
   * Clear access token cookie
   */
  clearAccessToken(res: Response): void {
    res.clearCookie('access_token', {
      httpOnly: true,
      secure: this.isProduction,
      sameSite: 'lax',
      path: '/',
      domain: this.cookieDomain,
    });
  }
}

// Singleton instance
export const cookieService = new CookieService();