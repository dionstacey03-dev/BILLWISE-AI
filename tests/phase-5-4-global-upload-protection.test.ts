import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createUpstashConcurrencyStore } from '../server/src/middleware/rateLimitStore.ts';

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
    assert.match(acquireCommand[1], /ZREMRANGEBYSCORE/);
    assert.match(acquireCommand[1], /ZCARD/);
    assert.match(acquireCommand[1], /ZADD/);
    assert.equal(acquireCommand[4], '4');
    assert.equal(acquireCommand[5], '120000');

    await lease.release();
    const releaseCommand = JSON.parse(requests[1]) as string[];
    assert.match(releaseCommand[1], /ZREM/);
    assert.equal(releaseCommand[3], acquireCommand[3]);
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
