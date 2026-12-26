/**
 * Zero-dependency response compression middleware using Node's native zlib.
 * Automatically compresses JSON, HTML, CSS, JS, SVG, and XML payloads >= 1 KB
 * with Brotli (when supported) or Gzip for noticeably faster page & API loads.
 * Skips binary media streams (images/videos/audio/PDF) and Server-Sent Events.
 */
import zlib from 'node:zlib';
import type { NextFunction, Request, Response } from 'express';

const COMPRESSIBLE_RE =
  /^(text\/|application\/(json|javascript|xml|xhtml\+xml|manifest\+json)|image\/svg\+xml)/i;

export function compressionMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'HEAD' || req.headers.range) {
    next();
    return;
  }
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  const useBr = /\bbr\b/i.test(acceptEncoding);
  const useGzip = /\bgzip\b/i.test(acceptEncoding);
  if (!useBr && !useGzip) {
    next();
    return;
  }

  // Only buffer & compress small/medium JSON/text responses via res.send / res.json
  const originalSend = res.send.bind(res);
  res.send = function compressedSend(body?: unknown): Response {
    if (res.headersSent || res.getHeader('Content-Encoding')) {
      return originalSend(body as never);
    }
    const contentType = String(res.getHeader('Content-Type') || '');
    const inferredType =
      contentType || (typeof body === 'object' && body !== null && !Buffer.isBuffer(body) ? 'application/json' : '');
    if (!COMPRESSIBLE_RE.test(inferredType)) {
      return originalSend(body as never);
    }

    let raw: Buffer;
    if (Buffer.isBuffer(body)) {
      raw = body;
    } else if (typeof body === 'string') {
      raw = Buffer.from(body, 'utf8');
    } else if (body !== undefined && body !== null) {
      raw = Buffer.from(JSON.stringify(body), 'utf8');
      if (!contentType) res.setHeader('Content-Type', 'application/json; charset=utf-8');
    } else {
      return originalSend(body as never);
    }

    if (raw.length < 1024) {
      return originalSend(body as never);
    }

    try {
      res.setHeader('Vary', 'Accept-Encoding');
      if (useBr) {
        const compressed = zlib.brotliCompressSync(raw, {
          params: {
            [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
          },
        });
        if (compressed.length < raw.length) {
          res.setHeader('Content-Encoding', 'br');
          res.setHeader('Content-Length', String(compressed.length));
          return originalSend(compressed);
        }
      } else if (useGzip) {
        const compressed = zlib.gzipSync(raw, { level: 5 });
        if (compressed.length < raw.length) {
          res.setHeader('Content-Encoding', 'gzip');
          res.setHeader('Content-Length', String(compressed.length));
          return originalSend(compressed);
        }
      }
    } catch {
      // Fallback cleanly to uncompressed response
    }
    return originalSend(raw);
  } as Response['send'];

  next();
}
