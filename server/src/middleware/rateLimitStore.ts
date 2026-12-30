import crypto from 'node:crypto';

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface UpstashRateLimitStore {
  consume(key: string, windowMs: number, maxRequests: number): Promise<RateLimitDecision>;
}

export interface DistributedConcurrencyLease {
  release(): Promise<void>;
}

export interface UpstashConcurrencyStore {
  acquire(scope: string, maxConcurrent: number, leaseMs: number): Promise<DistributedConcurrencyLease | null>;
}

type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

const RATE_LIMIT_SCRIPT = [
  "local count = redis.call('INCR', KEYS[1])",
  "if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end",
  "local ttl = redis.call('PTTL', KEYS[1])",
  "return {count, ttl}",
].join('\n');

const ACQUIRE_CONCURRENCY_SCRIPT = [
  "local time = redis.call('TIME')",
  "local now = (tonumber(time[1]) * 1000) + math.floor(tonumber(time[2]) / 1000)",
  "redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now)",
  "if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[1]) then return 0 end",
  "redis.call('ZADD', KEYS[1], 'NX', now + tonumber(ARGV[2]), ARGV[3])",
  "redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[2]) + 1000)",
  "return 1",
].join('\\n');

const RELEASE_CONCURRENCY_SCRIPT = [
  "local removed = redis.call('ZREM', KEYS[1], ARGV[1])",
  "if redis.call('ZCARD', KEYS[1]) == 0 then redis.call('DEL', KEYS[1]) end",
  "return removed",
].join('\n');

async function sendUpstashCommand(
  endpoint: URL,
  token: string,
  fetchImpl: FetchLike,
  command: string[]
): Promise<unknown> {
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(2500),
  });
  if (!response.ok) throw new Error(`Upstash request failed with status ${response.status}.`);
  const payload = await response.json() as { result?: unknown; error?: unknown };
  if (payload.error || !('result' in payload)) throw new Error('Upstash returned an invalid response.');
  return payload.result;
}

export function createUpstashRateLimitStore(options: {
  url: string;
  token: string;
  fetchImpl?: FetchLike;
  keyPrefix?: string;
}): UpstashRateLimitStore {
  const endpoint = new URL(options.url);
  if (endpoint.protocol !== 'https:') throw new Error('Upstash Redis REST endpoint must use HTTPS.');
  if (!options.token.trim()) throw new Error('Upstash Redis REST token is required.');
  const fetchImpl = options.fetchImpl ?? fetch;
  const prefix = options.keyPrefix ?? 'billwise:rate-limit';

  return {
    async consume(key, windowMs, maxRequests) {
      if (!Number.isFinite(windowMs) || windowMs <= 0 || !Number.isInteger(maxRequests) || maxRequests <= 0) {
        throw new Error('Invalid distributed rate-limit configuration.');
      }
      const digest = crypto.createHash('sha256').update(key).digest('hex');
      const result = await sendUpstashCommand(endpoint, options.token, fetchImpl, [
        'EVAL', RATE_LIMIT_SCRIPT, '1', `${prefix}:${digest}`, String(Math.ceil(windowMs)), String(maxRequests),
      ]);
      if (!Array.isArray(result) || result.length < 2) throw new Error('Upstash returned an invalid rate-limit response.');
      const count = Number(result[0]);
      const ttl = Number(result[1]);
      if (!Number.isSafeInteger(count) || count < 1 || !Number.isFinite(ttl)) throw new Error('Upstash returned invalid rate-limit counters.');
      const retryAfterSeconds = Math.max(1, Math.ceil(Math.max(0, ttl) / 1000));
      return { allowed: count <= maxRequests, remaining: Math.max(0, maxRequests - count), retryAfterSeconds };
    },
  };
}

export function createUpstashConcurrencyStore(options: {
  url: string;
  token: string;
  fetchImpl?: FetchLike;
  keyPrefix?: string;
}): UpstashConcurrencyStore {
  const endpoint = new URL(options.url);
  if (endpoint.protocol !== 'https:') throw new Error('Upstash Redis REST endpoint must use HTTPS.');
  if (!options.token.trim()) throw new Error('Upstash Redis REST token is required.');
  const fetchImpl = options.fetchImpl ?? fetch;
  const prefix = options.keyPrefix ?? 'billwise:upload-concurrency';

  return {
    async acquire(scope, maxConcurrent, leaseMs) {
      if (!Number.isInteger(maxConcurrent) || maxConcurrent <= 0) throw new Error('Concurrency capacity must be a positive integer.');
      if (!Number.isInteger(leaseMs) || leaseMs <= 0) throw new Error('Concurrency lease duration must be a positive integer.');
      const scopeHash = crypto.createHash('sha256').update(scope).digest('hex');
      const key = `${prefix}:${scopeHash}`;
      const token = crypto.randomUUID();
      const result = await sendUpstashCommand(endpoint, options.token, fetchImpl, [
        'EVAL', ACQUIRE_CONCURRENCY_SCRIPT, '1', key, String(maxConcurrent), String(leaseMs), token,
      ]);
      if (Number(result) === 0) return null;
      if (Number(result) !== 1) throw new Error('Upstash returned an invalid concurrency lease response.');

      let released = false;
      return {
        async release() {
          if (released) return;
          released = true;
          await sendUpstashCommand(endpoint, options.token, fetchImpl, [
            'EVAL', RELEASE_CONCURRENCY_SCRIPT, '1', key, token,
          ]);
        },
      };
    },
  };
}

export function createConfiguredRateLimitStore(env: NodeJS.ProcessEnv = process.env): UpstashRateLimitStore | null {
  const url = env.UPSTASH_REDIS_REST_URL?.trim();
  const token = env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url && !token) return null;
  if (!url || !token) throw new Error('Both UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be configured.');
  return createUpstashRateLimitStore({ url, token });
}

export function createConfiguredConcurrencyStore(env: NodeJS.ProcessEnv = process.env): UpstashConcurrencyStore | null {
  const url = env.UPSTASH_REDIS_REST_URL?.trim();
  const token = env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url && !token) return null;
  if (!url || !token) throw new Error('Both UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be configured.');
  return createUpstashConcurrencyStore({ url, token });
}

export function isDistributedUploadConcurrencyConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.UPSTASH_REDIS_REST_URL?.trim() && env.UPSTASH_REDIS_REST_TOKEN?.trim());
}
