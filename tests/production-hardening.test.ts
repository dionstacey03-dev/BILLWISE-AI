import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { describe, it } from 'node:test';
import type { Request, Response } from 'express';
import {
  createConcurrencyLimiter,
  pruneRateLimitBuckets,
  type RateLimitBucket,
} from '../server/src/middleware/uploadValidation.ts';
import { createSecurityHeadersMiddleware } from '../server/src/middleware/securityHeaders.ts';

describe('Rate-limit memory bounds', () => {
  it('removes expired buckets before enforcing the maximum size', () => {
    const buckets = new Map<string, RateLimitBucket>([
      ['expired-a', { count: 1, resetAt: 10 }],
      ['active-a', { count: 2, resetAt: 100 }],
      ['expired-b', { count: 1, resetAt: 20 }],
    ]);

    pruneRateLimitBuckets(buckets, 50, 10);

    assert.deepEqual([...buckets.keys()], ['active-a']);
  });

  it('evicts the oldest active bucket when the map remains above its configured bound', () => {
    const buckets = new Map<string, RateLimitBucket>([
      ['oldest', { count: 1, resetAt: 100 }],
      ['middle', { count: 2, resetAt: 110 }],
      ['newest', { count: 3, resetAt: 120 }],
    ]);

    pruneRateLimitBuckets(buckets, 50, 2);

    assert.deepEqual([...buckets.keys()], ['middle', 'newest']);
    assert.ok(buckets.size <= 2);
  });

  it('does not evict active entries when the map is already within its bound', () => {
    const buckets = new Map<string, RateLimitBucket>([
      ['one', { count: 1, resetAt: 100 }],
      ['two', { count: 2, resetAt: 100 }],
    ]);

    pruneRateLimitBuckets(buckets, 50, 2);

    assert.deepEqual([...buckets.keys()], ['one', 'two']);
  });
});

describe('Upload concurrency limiter', () => {
  function response() {
    const emitter = new EventEmitter();
    let statusCode = 200;
    let body: unknown;
    const res = Object.assign(emitter, {
      setHeader() { return res; },
      status(code: number) { statusCode = code; return res; },
      json(value: unknown) { body = value; return res; },
    });
    return {
      res: res as unknown as Response,
      finish: () => emitter.emit('finish'),
      close: () => emitter.emit('close'),
      status: () => statusCode,
      body: () => body as { error?: { code?: string } },
    };
  }

  it('rejects uploads after the configured number of active requests', () => {
    const limiter = createConcurrencyLimiter({ maxConcurrent: 1, retryAfterSeconds: 7 });
    const first = response();
    const second = response();
    let firstNext = false;
    let secondNext = false;

    limiter({} as Request, first.res, () => { firstNext = true; });
    limiter({} as Request, second.res, () => { secondNext = true; });

    assert.equal(firstNext, true);
    assert.equal(secondNext, false);
    assert.equal(second.status(), 503);
    assert.equal(second.body().error?.code, 'SERVER_BUSY');

    first.finish();
    const third = response();
    let thirdNext = false;
    limiter({} as Request, third.res, () => { thirdNext = true; });
    assert.equal(thirdNext, true);
  });

  it('releases capacity only once when both finish and close fire', () => {
    const limiter = createConcurrencyLimiter({ maxConcurrent: 1 });
    const first = response();
    limiter({} as Request, first.res, () => undefined);
    first.finish();
    first.close();

    const second = response();
    let nextCalled = false;
    limiter({} as Request, second.res, () => { nextCalled = true; });
    assert.equal(nextCalled, true);
  });

  it('releases capacity when a client connection closes before finish', () => {
    const limiter = createConcurrencyLimiter({ maxConcurrent: 1 });
    const first = response();
    limiter({} as Request, first.res, () => undefined);
    first.close();

    const second = response();
    let nextCalled = false;
    limiter({} as Request, second.res, () => { nextCalled = true; });
    assert.equal(nextCalled, true);
  });
});


describe('HTTP security headers', () => {
  function request(path: string, secure = false) {
    const headers = new Map<string, string>();
    const res = {
      setHeader(name: string, value: string) { headers.set(name.toLowerCase(), value); return res; },
    };
    return {
      req: { path, secure } as unknown as Request,
      res: res as unknown as Response,
      get: (name: string) => headers.get(name.toLowerCase()),
    };
  }

  it('prevents caching of financial API responses and sets browser security headers', () => {
    const fixture = request('/api/intelligence/assistant');
    let nextCalled = false;
    createSecurityHeadersMiddleware({ isProduction: false })(fixture.req, fixture.res, () => { nextCalled = true; });

    assert.equal(nextCalled, true);
    assert.equal(fixture.get('Cache-Control'), 'no-store, max-age=0');
    assert.equal(fixture.get('Pragma'), 'no-cache');
    assert.equal(fixture.get('X-Content-Type-Options'), 'nosniff');
    assert.equal(fixture.get('X-Frame-Options'), 'DENY');
    assert.equal(fixture.get('Cross-Origin-Resource-Policy'), 'same-origin');
  });

  it('does not add API no-store headers to static frontend assets', () => {
    const fixture = request('/assets/app.js');
    createSecurityHeadersMiddleware({ isProduction: true })(fixture.req, fixture.res, () => undefined);
    assert.equal(fixture.get('Cache-Control'), undefined);
  });

  it('adds HSTS only for secure production requests', () => {
    const secure = request('/api/health', true);
    createSecurityHeadersMiddleware({ isProduction: true })(secure.req, secure.res, () => undefined);
    assert.match(secure.get('Strict-Transport-Security') || '', /max-age=31536000/);

    const insecure = request('/api/health', false);
    createSecurityHeadersMiddleware({ isProduction: true })(insecure.req, insecure.res, () => undefined);
    assert.equal(insecure.get('Strict-Transport-Security'), undefined);
  });
});
