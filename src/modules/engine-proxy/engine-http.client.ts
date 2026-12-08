import axios, { AxiosRequestConfig, Method } from 'axios';
import { AppError } from '../../common/errors/AppError';
import { ServiceUnavailableError } from '../../common/errors/HttpErrors';
import { env } from '../../config/env';
import logger from '../../common/utils/logger';
import { requestPathForLog } from '../../common/utils/log-redaction';

export interface EngineCallerContext {
  bearerToken?: string;
  serviceApiKey?: string;
  tenantId?: string;
  siteId?: number;
}

export interface EngineRequestOptions {
  engineName: 'CONFIG_ENGINE' | 'EVENT_ENGINE';
  baseUrl?: string;
  method: Method;
  path: string;
  query?: Record<string, unknown>;
  body?: unknown;
  ctx?: EngineCallerContext;
  timeoutMs?: number;
}

function buildQueryParams(query?: Record<string, unknown>): Record<string, string | number | boolean> | undefined {
  if (!query) return undefined;
  const clean: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === '') continue;
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      clean[k] = v;
    } else {
      clean[k] = String(v);
    }
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}

function unwrapEnvelope<T>(payload: unknown): T {
  if (payload && typeof payload === 'object' && ('success' in payload || 'requestId' in payload) && 'data' in payload) {
    return (payload as { data: T }).data;
  }
  return payload as T;
}

/**
 * Shared typed HTTP requester for independent Config Engine (/api/config/v1)
 * and Device Event Engine (/api/events/v1) upstream calls.
 */
export async function requestEngine<T>(opts: EngineRequestOptions): Promise<T> {
  const base = opts.baseUrl?.trim();
  if (!base) {
    throw new ServiceUnavailableError(
      `${opts.engineName} base URL is not configured`,
      'ENGINE_NOT_CONFIGURED'
    );
  }

  const normalizedBase = base.replace(/\/+$/, '');
  const normalizedPath = opts.path.startsWith('/') ? opts.path : `/${opts.path}`;
  const url = `${normalizedBase}${normalizedPath}`;

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (opts.ctx?.bearerToken) {
    headers.Authorization = opts.ctx.bearerToken.startsWith('Bearer ')
      ? opts.ctx.bearerToken
      : `Bearer ${opts.ctx.bearerToken}`;
  }
  if (opts.ctx?.serviceApiKey) {
    headers['X-API-Key'] = opts.ctx.serviceApiKey;
  }
  if (opts.ctx?.tenantId) {
    headers['X-Tenant-Id'] = opts.ctx.tenantId;
  }
  if (opts.ctx?.siteId !== undefined) {
    headers['X-Site-Id'] = String(opts.ctx.siteId);
  }

  const config: AxiosRequestConfig = {
    method: opts.method,
    url,
    params: buildQueryParams(opts.query),
    data: opts.body,
    headers,
    timeout: opts.timeoutMs ?? env.ENGINE_REQUEST_TIMEOUT_MS ?? 10000,
  };

  try {
    const response = await axios.request(config);
    return unwrapEnvelope<T>(response.data);
  } catch (error) {
    if (axios.isAxiosError(error)) {
      if (error.response) {
        const status = error.response.status;
        const errBody = error.response.data as any;
        const code = errBody?.error?.code || errBody?.code || 'UPSTREAM_ENGINE_ERROR';
        const message =
          errBody?.error?.message ||
          errBody?.message ||
          `${opts.engineName} request failed (${status})`;
        logger.warn(`[${opts.engineName}] Upstream HTTP error`, {
          method: opts.method,
          path: requestPathForLog(normalizedPath),
          status,
          code,
        });
        throw new AppError(status, code, message, true);
      }

      logger.error(`[${opts.engineName}] Upstream unreachable`, {
        method: opts.method,
        path: requestPathForLog(normalizedPath),
        error: error.message,
      });
      throw new ServiceUnavailableError(
        `${opts.engineName} service unavailable`,
        'ENGINE_UNAVAILABLE'
      );
    }
    throw error;
  }
}
