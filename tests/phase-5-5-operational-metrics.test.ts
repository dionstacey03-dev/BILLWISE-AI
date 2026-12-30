import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { describe, it } from 'node:test';
import { createRequestMetrics } from '../server/src/middleware/operationalMetrics.ts';

describe('Operational request metrics', () => {
  it('counts completed requests and groups statuses without retaining URLs or identities', () => {
    const metrics = createRequestMetrics({ slowRequestMs: 1000, now: () => 10 });
    const req = { method: 'GET', path: '/api/health?private=value' };
    const res = Object.assign(new EventEmitter(), { statusCode: 200 });
    let nextCalled = false;
    metrics.middleware(req as never, res as never, () => { nextCalled = true; });
    assert.equal(nextCalled, true);
    res.emit('finish');
    assert.deepEqual(metrics.snapshot(), {
      totalRequests: 1,
      serverErrors: 0,
      slowRequests: 0,
      statusCounts: { '2xx': 1 },
    });
  });

  it('counts server errors and slow requests once per completed response', () => {
    let now = 100;
    const metrics = createRequestMetrics({ slowRequestMs: 500, now: () => now });
    const req = { method: 'POST', path: '/api/documents/extract' };
    const res = Object.assign(new EventEmitter(), { statusCode: 503 });
    metrics.middleware(req as never, res as never, () => undefined);
    now = 900;
    res.emit('finish');
    res.emit('finish');
    assert.deepEqual(metrics.snapshot(), {
      totalRequests: 1,
      serverErrors: 1,
      slowRequests: 1,
      statusCounts: { '5xx': 1 },
    });
  });

  it('emits privacy-minimised structured events for slow and failed API responses', () => {
    let now = 1;
    const events: Record<string, unknown>[] = [];
    const metrics = createRequestMetrics({ slowRequestMs: 50, now: () => now, log: (entry) => events.push(entry) });
    const req = { method: 'POST', path: '/api/workspaces/private-workspace/documents?token=secret' };
    const res = Object.assign(new EventEmitter(), { statusCode: 500 });
    metrics.middleware(req as never, res as never, () => undefined);
    now = 100;
    res.emit('finish');
    assert.equal(events.length, 1);
    assert.equal(events[0].event, 'api_server_error');
    assert.equal(events[0].severity, 'ERROR');
    assert.equal(events[0].durationMs, 99);
    assert.equal(JSON.stringify(events[0]).includes('private-workspace'), false);
    assert.equal(JSON.stringify(events[0]).includes('secret'), false);
  });

  it('rejects an invalid slow-request threshold', () => {
    assert.throws(() => createRequestMetrics({ slowRequestMs: Number.NaN }), /non-negative number/);
  });

  it('does not count non-API requests', () => {
    const metrics = createRequestMetrics({ now: () => 10 });
    const req = { method: 'GET', path: '/assets/app.js' };
    const res = Object.assign(new EventEmitter(), { statusCode: 200 });
    metrics.middleware(req as never, res as never, () => undefined);
    res.emit('finish');
    assert.equal(metrics.snapshot().totalRequests, 0);
  });
});
