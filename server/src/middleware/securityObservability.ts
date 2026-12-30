import type { NextFunction, Request, Response } from 'express';

export type SecurityEventName =
  | 'authentication_failed'
  | 'workspace_access_denied'
  | 'rate_limit_exceeded'
  | 'rate_limit_store_unavailable'
  | 'upload_concurrency_exceeded'
  | 'upload_coordination_unavailable';

const counters = new Map<SecurityEventName, number>();

/** Emits structured, PII-minimised security events suitable for Cloud Logging ingestion. */
export function recordSecurityEvent(
  event: SecurityEventName,
  details: { route?: string; reason?: string; status?: number } = {}
): void {
  counters.set(event, (counters.get(event) ?? 0) + 1);
  const entry = {
    severity: event === 'authentication_failed' || event === 'workspace_access_denied'
      || event === 'rate_limit_store_unavailable' || event === 'upload_coordination_unavailable'
      ? 'WARNING'
      : 'NOTICE',
    event,
    timestamp: new Date().toISOString(),
    route: details.route?.slice(0, 120),
    reason: details.reason?.slice(0, 80),
    status: details.status,
  };
  // Never include tokens, request bodies, email addresses, or raw user/workspace IDs.
  console.warn(JSON.stringify(entry));
}

export function createSecurityAuditMiddleware() {
  return (req: Request, res: Response, next: NextFunction) => {
    res.once('finish', () => {
      if (!req.path.startsWith('/api')) return;
      if (res.statusCode === 401) {
        recordSecurityEvent('authentication_failed', { route: req.path, reason: 'unauthorized', status: 401 });
      } else if (res.statusCode === 403) {
        recordSecurityEvent('workspace_access_denied', { route: req.path, reason: 'forbidden', status: 403 });
      }
    });
    next();
  };
}

export function getSecurityEventCounts(): Record<string, number> {
  return Object.fromEntries(counters.entries());
}
