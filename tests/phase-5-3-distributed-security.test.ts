import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { describe, it } from 'node:test';
import { createUpstashRateLimitStore, createConfiguredRateLimitStore } from '../server/src/middleware/rateLimitStore.ts';
import { createSecurityAuditMiddleware, getSecurityEventCounts, recordSecurityEvent } from '../server/src/middleware/securityObservability.ts';

describe('Upstash distributed rate-limit store', () => {
  it('uses an atomic Redis script and returns the remaining quota', async () => {
    let requestBody = '';
    let requestUrl = '';
    const store = createUpstashRateLimitStore({
      url: 'https://example.upstash.io',
      token: 'test-token',
      fetchImpl: async (url, init) => {
        requestUrl = String(url);
        requestBody = String(init?.body);
        return new Response(JSON.stringify({ result: [3, 42000] }), { status: 200 });
      },
    });
    const result = await store.consume('user:private-id', 60_000, 10);
    const command = JSON.parse(requestBody) as string[];
    assert.equal(requestUrl, 'https://example.upstash.io/');
    assert.equal(command[0], 'EVAL');
    assert.match(command[1], /INCR/);
    assert.match(command[1], /PEXPIRE/);
    assert.match(command[3], /^billwise:rate-limit:[a-f0-9]{64}$/);
    assert.equal(command[3].includes('private-id'), false);
    assert.deepEqual(result, { allowed: true, remaining: 7, retryAfterSeconds: 42 });
  });

  it('rejects requests after the shared counter exceeds the limit', async () => {
    const store = createUpstashRateLimitStore({
      url: 'https://example.upstash.io',
      token: 'test-token',
      fetchImpl: async () => new Response(JSON.stringify({ result: [11, 1000] }), { status: 200 }),
    });
    assert.deepEqual(await store.consume('key', 60_000, 10), { allowed: false, remaining: 0, retryAfterSeconds: 1 });
  });

  it('fails closed when Redis is unavailable', async () => {
    const store = createUpstashRateLimitStore({
      url: 'https://example.upstash.io',
      token: 'test-token',
      fetchImpl: async () => new Response('unavailable', { status: 503 }),
    });
    await assert.rejects(store.consume('key', 60_000, 10), /status 503/);
  });

  it('requires both Redis settings or neither', () => {
    assert.equal(createConfiguredRateLimitStore({}), null);
    assert.throws(() => createConfiguredRateLimitStore({ UPSTASH_REDIS_REST_URL: 'https://example.upstash.io' }), /Both/);
    assert.throws(() => createUpstashRateLimitStore({ url: 'http://example.upstash.io', token: 'x' }), /HTTPS/);
  });
});

describe('Security event observability', () => {
  it('counts security events without storing sensitive identifiers', () => {
    const before = getSecurityEventCounts().authentication_failed ?? 0;
    recordSecurityEvent('authentication_failed', { route: '/api/auth/session', reason: 'INVALID_TOKEN', status: 401 });
    assert.equal(getSecurityEventCounts().authentication_failed, before + 1);
  });

  it('records failed authentication and authorization responses from API routes', () => {
    const emitter = new EventEmitter();
    const req = { path: '/api/documents/extract' };
    const res = Object.assign(emitter, { statusCode: 401 });
    const before = getSecurityEventCounts().authentication_failed ?? 0;
    let nextCalled = false;
    createSecurityAuditMiddleware()(req as never, res as never, () => { nextCalled = true; });
    assert.equal(nextCalled, true);
    emitter.emit('finish');
    assert.equal(getSecurityEventCounts().authentication_failed, before + 1);
  });
});
