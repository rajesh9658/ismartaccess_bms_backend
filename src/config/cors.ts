import { CorsOptions } from 'cors';

/**
 * Validates if an incoming request origin is allowed by CORS policy.
 * 
 * Permitted origins:
 * - Localhost and 127.0.0.1 on any port (for local frontend development)
 * - *.sochiot.com (bms.sochiot.com, bms1.sochiot.com, etc.)
 * - *.apptrueisense.in (apptrueisense.in, www.apptrueisense.in, etc.)
 * - Any origin configured in process.env.ALLOWED_ORIGINS (comma-separated)
 * - process.env.FRONTEND_URL (if provided)
 * - Requests without an Origin header (mobile apps, curl, Postman, server-to-server)
 */
export function isOriginAllowed(origin: string | undefined): boolean {
  if (!origin) {
    return true;
  }

  try {
    const url = new URL(origin);
    const hostname = url.hostname.toLowerCase();

    // 1. Localhost and 127.0.0.1 (any port, http / https)
    if (hostname === 'localhost' || hostname === '127.0.0.1') {
      return true;
    }

    // 2. sochiot.com and all subdomains (bms.sochiot.com, bms1.sochiot.com, etc.)
    if (hostname === 'sochiot.com' || hostname.endsWith('.sochiot.com')) {
      return true;
    }

    // 3. apptrueisense.in and all subdomains (apptrueisense.in, www.apptrueisense.in, etc.)
    if (hostname === 'apptrueisense.in' || hostname.endsWith('.apptrueisense.in')) {
      return true;
    }

    // 4. FRONTEND_URL env var
    if (process.env.FRONTEND_URL) {
      try {
        const frontendUrl = new URL(process.env.FRONTEND_URL);
        if (frontendUrl.origin.toLowerCase() === url.origin.toLowerCase()) {
          return true;
        }
      } catch {
        // Ignore invalid FRONTEND_URL
      }
    }

    // 5. Explicit ALLOWED_ORIGINS env var (comma-separated)
    if (process.env.ALLOWED_ORIGINS) {
      const allowedList = process.env.ALLOWED_ORIGINS
        .split(',')
        .map((item) => item.trim().toLowerCase())
        .filter(Boolean);

      if (
        allowedList.includes(origin.toLowerCase()) ||
        allowedList.includes(url.origin.toLowerCase()) ||
        allowedList.includes(hostname)
      ) {
        return true;
      }
    }

    return false;
  } catch {
    return false;
  }
}

/**
 * Shared CORS configuration for Express middleware and Socket.IO
 */
export const corsOptions: CorsOptions = {
  origin: (origin, callback) => {
    if (isOriginAllowed(origin)) {
      callback(null, true);
    } else {
      callback(null, false);
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Requested-With',
    'Accept',
    'Origin',
    'Access-Control-Request-Method',
    'Access-Control-Request-Headers',
  ],
  exposedHeaders: ['Set-Cookie'],
  maxAge: 86400, // 24 hours preflight cache
};
