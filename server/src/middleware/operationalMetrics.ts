import type { NextFunction, Request, Response } from 'express';

export interface RequestMetricsSnapshot {
  totalRequests: number;
  serverErrors: number;
  slowRequests: number;
  statusCounts: Record<string, number>;
}

export function createRequestMetrics(options: {
  slowRequestMs?: number;
  now?: () => number;
  log?: (entry: Record<string, unknown>) => void;
} = {}) {
  const slowRequestMs = options.slowRequestMs ?? 2_000;
  const now = options.now ?? Date.now;
  const log = options.log ?? ((entry: Record<string, unknown>) => console.warn(JSON.stringify(entry)));
  const statusCounts: Record<string, number> = {};
  let totalRequests = 0;
  let serverErrors = 0;
  let slowRequests = 0;

  if (!Number.isFinite(slowRequestMs) || slowRequestMs < 0) {
    throw new Error('Slow request threshold must be a non-negative number.');
  }

  const middleware = (req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api')) return next();
    const startedAt = now();
    let recorded = false;

    res.once('finish', () => {
      if (recorded) return;
      recorded = true;
      const durationMs = Math.max(0, now() - startedAt);
      const status = Math.floor(res.statusCode / 100);
      const statusGroup = `${status}xx`;
      totalRequests += 1;
      statusCounts[statusGroup] = (statusCounts[statusGroup] ?? 0) + 1;

      const isServerError = res.statusCode >= 500;
      const isSlow = durationMs >= slowRequestMs;
      if (isServerError) serverErrors += 1;
      if (isSlow) slowRequests += 1;

      if (isServerError || isSlow) {
        log({
          severity: isServerError ? 'ERROR' : 'WARNING',
          event: isServerError ? 'api_server_error' : 'api_slow_request',
          timestamp: new Date().toISOString(),
          method: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) ? req.method : 'OTHER',
          status: res.statusCode,
          durationMs,
        });
      }
    });
    next();
  };

  return {
    middleware,
    snapshot(): RequestMetricsSnapshot {
      return {
        totalRequests,
        serverErrors,
        slowRequests,
        statusCounts: { ...statusCounts },
      };
    },
  };
}
