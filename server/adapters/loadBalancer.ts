import type { NextFunction, Request, Response } from 'express';

/**
 * Lightweight request load balancer & concurrency governor.
 *
 * - Supports horizontal upstream replica balancing when UPSTREAM_POOL_URLS is configured
 *   (least-connections + round-robin tie-breaker with automatic circuit breaker cooldown).
 * - Always protects the local Express event loop with an adaptive concurrency queue so
 *   heavy bursts stay smooth instead of stalling or dropping frames on clients.
 */

export interface UpstreamNode {
  url: string;
  activeConnections: number;
  failures: number;
  cooldownUntil: number;
}

const rawPool = (process.env.UPSTREAM_POOL_URLS || '')
  .split(',')
  .map((s) => s.trim().replace(/\/+$/, ''))
  .filter((s) => /^https?:\/\//i.test(s));

const upstreamNodes: UpstreamNode[] = rawPool.map((url) => ({
  url,
  activeConnections: 0,
  failures: 0,
  cooldownUntil: 0,
}));

let rrCursor = 0;

export function selectUpstreamNode(): UpstreamNode | null {
  if (upstreamNodes.length === 0) return null;
  const now = Date.now();
  const healthy = upstreamNodes.filter((n) => n.cooldownUntil <= now);
  const candidates = healthy.length > 0 ? healthy : upstreamNodes;

  // Least-connections selection with round-robin tie-breaking
  let chosen = candidates[rrCursor % candidates.length];
  for (let i = 1; i < candidates.length; i++) {
    const candidate = candidates[(rrCursor + i) % candidates.length];
    if (candidate.activeConnections < chosen.activeConnections) {
      chosen = candidate;
    }
  }
  rrCursor = (rrCursor + 1) % candidates.length;
  return chosen;
}

export function reportUpstreamResult(node: UpstreamNode, ok: boolean): void {
  if (ok) {
    node.failures = 0;
    node.cooldownUntil = 0;
    return;
  }
  node.failures += 1;
  if (node.failures >= 3) {
    // 15s circuit-breaker cooldown before re-entering the healthy pool
    node.cooldownUntil = Date.now() + 15_000;
  }
}

export function getLoadBalancerStatus() {
  return {
    mode: upstreamNodes.length > 0 ? 'upstream-least-connections' : 'local-concurrency-pool',
    nodeCount: Math.max(1, upstreamNodes.length),
    activeApiRequests: inFlightCount,
    queuedApiRequests: waitQueue.length,
    maxConcurrent: MAX_CONCURRENT_API,
  };
}

const MAX_CONCURRENT_API = Math.max(16, Number(process.env.MAX_CONCURRENT_API || 128));
const MAX_QUEUE_SIZE = 256;
let inFlightCount = 0;
const waitQueue: Array<() => void> = [];

function acquireSlot(): Promise<boolean> {
  if (inFlightCount < MAX_CONCURRENT_API) {
    inFlightCount += 1;
    return Promise.resolve(true);
  }
  if (waitQueue.length >= MAX_QUEUE_SIZE) {
    return Promise.resolve(false);
  }
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      const idx = waitQueue.indexOf(grant);
      if (idx >= 0) waitQueue.splice(idx, 1);
      resolve(false);
    }, 8_000);
    const grant = () => {
      clearTimeout(timer);
      inFlightCount += 1;
      resolve(true);
    };
    waitQueue.push(grant);
  });
}

function releaseSlot(): void {
  inFlightCount = Math.max(0, inFlightCount - 1);
  const next = waitQueue.shift();
  if (next) next();
}

/**
 * Express middleware that balances concurrent API load, optionally forwards read-heavy
 * cacheable requests to healthy upstream replicas when configured, and guarantees fast
 * event-loop responsiveness under burst traffic.
 */
export function loadBalancerMiddleware(req: Request, res: Response, next: NextFunction): void {
  // Never queue health probes or static assets
  if (!req.path.startsWith('/api/') || req.path === '/api/health') {
    next();
    return;
  }

  let released = false;
  const done = () => {
    if (released) return;
    released = true;
    releaseSlot();
  };

  void acquireSlot().then(async (granted) => {
    if (!granted) {
      res.status(503).json({ error: 'Server is busy. Please try again in a moment.' });
      return;
    }

    res.on('finish', done);
    res.on('close', done);

    // Optional upstream replica balancing for safe public GET requests when pool env is configured
    const isBalanceablePublicGet =
      req.method === 'GET' &&
      !req.headers.authorization &&
      (req.path === '/api/marketplace/products' ||
        req.path === '/api/work/services' ||
        req.path === '/api/stories' ||
        req.path === '/api/ebooks' ||
        req.path === '/api/work/showcase');

    if (isBalanceablePublicGet && upstreamNodes.length > 0 && !req.headers['x-vv-forwarded']) {
      const node = selectUpstreamNode();
      if (node) {
        node.activeConnections += 1;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 3_500);
        try {
          const upstreamRes = await fetch(`${node.url}${req.originalUrl}`, {
            headers: {
              Accept: 'application/json',
              'x-vv-forwarded': '1',
            },
            signal: controller.signal,
          });
          if (upstreamRes.ok) {
            reportUpstreamResult(node, true);
            const body = await upstreamRes.text();
            res.setHeader('Content-Type', upstreamRes.headers.get('content-type') || 'application/json');
            res.setHeader('Cache-Control', upstreamRes.headers.get('cache-control') || 'public, max-age=30, stale-while-revalidate=120');
            res.status(upstreamRes.status).send(body);
            return;
          }
          reportUpstreamResult(node, false);
        } catch {
          reportUpstreamResult(node, false);
        } finally {
          clearTimeout(timeout);
          node.activeConnections = Math.max(0, node.activeConnections - 1);
        }
      }
    }

    next();
  });
}
