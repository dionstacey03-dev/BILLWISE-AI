import crypto from 'node:crypto';

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface UpstashRateLimitStore {
  consume(key: string, windowMs: number, maxRequests: number): Promise<RateLimitDecision>;
}

type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

const RATE_LIMIT_SCRIPT = [
  "local count = redis.call('INCR', KEYS[1])",
  "if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end",
  "local ttl = redis.call('PTTL', KEYS[1])",
  "return {count, ttl}",
].join('\n');

export function createUpstashRateLimitStore(options: {
  url: string;
  token: string;
  fetchImpl?: FetchLike;
  keyPrefix?: string;
}): UpstashRateLimitStore {
  const endpoint = new URL(options.url);
  if (endpoint.protocol !== 'https:') {
    throw new Error('Upstash Redis REST endpoint must use HTTPS.');
  }
  if (!options.token.trim()) throw new Error('Upstash Redis REST token is required.');
  const fetchImpl = options.fetchImpl ?? fetch;
  const prefix = options.keyPrefix ?? 'billwise:rate-limit';

  return {
    async consume(key, windowMs, maxRequests) {
      if (!Number.isFinite(windowMs) || windowMs <= 0 || !Number.isInteger(maxRequests) || maxRequests <= 0) {
        throw new Error('Invalid distributed rate-limit configuration.');
      }
      const digest = crypto.createHash('sha256').update(key).digest('hex');
      const redisKey = `${prefix}:${digest}`;
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${options.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(['EVAL', RATE_LIMIT_SCRIPT, '1', redisKey, String(Math.ceil(windowMs)), String(maxRequests)]),
        signal: AbortSignal.timeout(2500),
      });
      if (!response.ok) throw new Error(`Upstash rate-limit request failed with status ${response.status}.`);
      const payload = await response.json() as { result?: unknown; error?: unknown };
      if (payload.error || !Array.isArray(payload.result) || payload.result.length < 2) {
        throw new Error('Upstash returned an invalid rate-limit response.');
      }
      const count = Number(payload.result[0]);
      const ttl = Number(payload.result[1]);
      if (!Number.isSafeInteger(count) || count < 1 || !Number.isFinite(ttl)) {
        throw new Error('Upstash returned invalid rate-limit counters.');
      }
      const retryAfterSeconds = Math.max(1, Math.ceil(Math.max(0, ttl) / 1000));
      return {
        allowed: count <= maxRequests,
        remaining: Math.max(0, maxRequests - count),
        retryAfterSeconds,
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
