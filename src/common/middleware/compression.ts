import compression from 'compression';
import zlib from 'zlib';
import { Request, Response } from 'express';

/**
 * Production-grade HTTP compression middleware
 * 
 * - Supports Brotli ('br') where accepted by the client
 * - Falls back to Gzip ('gzip') or Deflate
 * - Negotiates encoding based on 'Accept-Encoding' request header
 * - Sets 'Vary: Accept-Encoding' for reverse proxy & CDN caching correctness
 * - Enforces 1KB (1024 bytes) threshold: avoids negative compression & CPU overhead on tiny responses
 * - Bypasses Server-Sent Events ('text/event-stream') and client override ('x-no-compression')
 */
export const httpCompression = compression({
  threshold: 1024, // 1KB threshold
  level: 6,        // Standard balanced gzip compression level
  filter: (req: Request, res: Response) => {
    // 1. Client explicitly opted out of compression
    if (req.headers['x-no-compression']) {
      return false;
    }

    // 2. Never buffer/compress Server-Sent Events (SSE) or streaming responses
    const contentType = res.getHeader('Content-Type');
    if (typeof contentType === 'string' && contentType.includes('text/event-stream')) {
      return false;
    }

    // 3. Fall back to standard compressible MIME-type check (skips images, archives, etc.)
    return compression.filter(req, res);
  },
  brotli: {
    params: {
      // Quality 4 provides the optimal balance between high compression ratio and low CPU overhead
      [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
    },
  },
});
