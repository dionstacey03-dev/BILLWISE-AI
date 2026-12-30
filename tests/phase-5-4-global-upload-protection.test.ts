import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { describe, it } from 'node:test';
import { createUpstashConcurrencyStore } from '../server/src/middleware/rateLimitStore.ts';
import { createGlobalConcurrencyLimiter } from '../server/src/middleware/uploadValidation.ts';

describe('Upstash distributed upload concurrency store', () => {
  it('acquires a shared lease atomically and returns a release handle', async () => {
    const requests: string[] = [];
    const store = createUpstashConcurrencyStore({
      url: 'https://example.upstash.io',
      token: 'test-token',
      fetchImpl: async (_url, init) => {
        requests.push(String(init?.body));
        return new Response(JSON.stringify({ result: 1 }), { status: 200 });
      },
    });

    const lease = await store.acquire('uploads', 4, 120_000);
    assert.ok(lease);
    const acquireCommand = JSON.parse(requests[0]) as string[];
    assert.equal(acquireCommand[0], 'EVAL');
    assert.match(acquireCommand[1], /TIME/);
    assert.match(acquireCommand[1], /ZREMRANGEBYSCORE/);
    assert.match(acquireCommand[1], /ZCARD/);
    assert.match(acquireCommand[1], /ZADD/);
    assert.equal(acquireCommand[4], '4');
    assert.equal(acquireCommand[5], '120000');

    await lease.release();
    const releaseCommand = JSON.parse(requests[1]) as string[];
    assert.match(releaseCommand[1], /ZREM/);
    assert.equal(releaseCommand[4], acquireCommand[6]);
  });

  it('returns null when the global capacity is exhausted', async () => {
    const store = createUpstashConcurrencyStore({
      url: 'https://example.upstash.io',
      token: 'test-token',
      fetchImpl: async () => new Response(JSON.stringify({ result: 0 }), { status: 200 }),
    });
    assert.equal(await store.acquire('uploads', 4, 120_000), null);
  });

  it('rejects invalid capacity and lease settings', async () => {
    const store = createUpstashConcurrencyStore({
      url: 'https://example.upstash.io',
      token: 'test-token',
      fetchImpl: async () => new Response(JSON.stringify({ result: 1 }), { status: 200 }),
    });
    await assert.rejects(store.acquire('uploads', 0, 120_000), /positive integer/);
    await assert.rejects(store.acquire('uploads', 4, 0), /positive integer/);
  });

  it('fails closed when the shared store is unavailable', async () => {
    const store = createUpstashConcurrencyStore({
      url: 'https://example.upstash.io',
      token: 'test-token',
      fetchImpl: async () => new Response('unavailable', { status: 503 }),
    });
    await assert.rejects(store.acquire('uploads', 4, 120_000), /status 503/);
  });
});

describe('Global upload concurrency middleware', () => {
  function fixture() {
    const emitter = new EventEmitter();
    let statusCode = 200;
    let body: unknown;
    const res = Object.assign(emitter, {
      destroyed: false,
      setHeader() { return res; },
      status(code: number) { statusCode = code; return res; },
      json(value: unknown) { body = value; return res; },
    });
    const req = Object.assign(new EventEmitter(), { path: '/api/documents/extract', aborted: false });
    return {
      req: req as never,
      res: res as never,
      finish: () => emitter.emit('finish'),
      close: () => emitter.emit('close'),
      status: () => statusCode,
      body: () => body as { error?: { code?: string } },
    };
  }

  it('releases the distributed lease once when the response finishes', async () => {
    let releases = 0;
    const limiter = createGlobalConcurrencyLimiter({
      maxConcurrent: 4,
      leaseMs: 120_000,
      store: { acquire: async () => ({ release: async () => { releases += 1; } }) },
    });
    const request = fixture();
    let nextCalled = false;
    await limiter(request.req, request.res, () => { nextCalled = true; });
    assert.equal(nextCalled, true);
    request.finish();
    request.close();
    await Promise.resolve();
    assert.equal(releases, 1);
  });

  it('rejects a request when global capacity is exhausted', async () => {
    const limiter = createGlobalConcurrencyLimiter({
      maxConcurrent: 4,
      leaseMs: 120_000,
      store: { acquire: async () => null },
    });
    const request = fixture();
    let nextCalled = false;
    await limiter(request.req, request.res, () => { nextCalled = true; });
    assert.equal(nextCalled, false);
    assert.equal(request.status(), 503);
    assert.equal(request.body().error?.code, 'SERVER_BUSY');
  });

  it('fails closed when Redis cannot coordinate an upload', async () => {
    const limiter = createGlobalConcurrencyLimiter({
      maxConcurrent: 4,
      leaseMs: 120_000,
      store: { acquire: async () => { throw new Error('redis unavailable'); } },
    });
    const request = fixture();
    await limiter(request.req, request.res, () => undefined);
    assert.equal(request.status(), 503);
    assert.equal(request.body().error?.code, 'UPLOAD_COORDINATION_UNAVAILABLE');
  });
});
