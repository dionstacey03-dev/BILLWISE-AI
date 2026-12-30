# BILLWISE AI Security

## Backend workspace authorization

Protected workspace operations require a valid Firebase ID token with a verified email address and a matching workspace ID in the `X-Workspace-Id` request header. The header is only a selector. It does not grant access. The API reads the workspace and authenticated user's authoritative member document from `workspaces/{workspaceId}` and `workspaces/{workspaceId}/members/{uid}`.

The member document must match both the authenticated UID and requested workspace ID and contain one of the supported roles: Owner, Admin, Accountant, Member, or Viewer. An Owner membership must also match the workspace's `ownerId`. Missing or invalid membership fails closed. The server does not accept a workspace ID from the request body. If Firestore cannot be reached, the API returns `503 AUTHORIZATION_UNAVAILABLE` and does not continue.

## Route permissions

- Document extraction, reprocessing, and classification: Owner, Admin, Accountant, Member.
- Export authorization: Owner, Admin, Accountant, Member, Viewer.
- Financial intelligence, validation, and usage: any verified workspace member.
- Session and health endpoints retain their existing authentication/public behavior.

## Firebase Admin runtime permissions

Workspace authorization uses Firebase Admin SDK and Application Default Credentials. The backend service account needs minimum Firestore IAM access (typically `roles/datastore.user`) and Firebase Authentication Admin permissions for token revocation checks. Do not commit service-account JSON files or expose private keys in frontend configuration. Authorization infrastructure failures fail closed.

## HTTP and resource-exhaustion protections

- Firebase ID tokens are checked for revocation and disabled accounts.
- JSON request bodies are capped at 256 KB; oversized payloads receive a controlled 413 response.
- Financial API responses carry `Cache-Control: no-store` and related no-cache headers.
- Browser-facing responses include content-type, framing, referrer, and cross-origin resource policy headers. HSTS is emitted only for secure production requests.
- HTTP header and request timeouts are explicitly bounded.
- Document extraction, reprocessing, and classification share a per-process concurrency cap of four in-flight uploads. This remains an instance-local guard; configure Cloud Run instance and concurrency limits as a second layer.

## Distributed rate limits

Rate limiters use bounded in-memory buckets when Redis is not configured. For multi-instance production deployments, set both `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` to enable atomic shared fixed-window counters across instances. The implementation uses a Redis Lua script to increment and set expiry atomically, hashes limiter keys before sending them to Redis, and fails closed with `503 RATE_LIMIT_STORE_UNAVAILABLE` if Redis is configured but unreachable. Do not silently remove either secret to bypass a Redis outage. Store the token in the deployment secret manager, never in source control.

Document extraction, reprocessing, and classification use a shared Redis concurrency lease when both Redis settings are configured. Lease acquisition is atomic across instances using a Redis sorted set; expired leases are pruned during acquisition and response completion or client disconnect releases the lease. A ten-minute lease expiry recovers capacity after an instance crash. If Redis is configured but unavailable, upload processing fails closed with `503 UPLOAD_COORDINATION_UNAVAILABLE`. If Redis is not configured, the existing bounded per-instance concurrency limiter remains active; `/api/health` reports `uploadConcurrency: instance_local` rather than `shared_redis`. The global limit is four concurrent document-processing requests across all instances. Tune this limit and lease duration against observed Gemini processing times before production rollout.

## Global upload protection and staging readiness

- The shared upload semaphore uses the same Upstash REST URL and token as distributed rate limiting.
- Redis Lua scripts make lease acquisition and release atomic. Lease keys use a fixed service scope, not user or workspace identifiers.
- Leases expire after ten minutes to recover capacity if a process crashes before releasing a lease. Normal completion and client disconnect release capacity immediately.
- The API health response identifies whether upload concurrency is `shared_redis` or `instance_local`; it does not expose Redis hostnames or credentials.
- Run `STAGING_BASE_URL=https://your-staging-api.example REQUIRE_SHARED_UPLOAD_CONCURRENCY=true bun run smoke:staging` after deploying to staging. The script checks the API health response and expected backend metadata (it does not perform a live Firestore connectivity test) and, when required, confirms shared Redis coordination is active. It sends no credentials and does not mutate data.
- A passing CI build is not a substitute for staging verification. Do not enable production traffic until staging smoke checks, Redis failure behaviour, and multi-instance load tests pass.

## Security observability

Authentication, workspace-access, and rate-limit security events are emitted as structured JSON to stdout for Cloud Logging ingestion. Events contain timestamps, route, safe reason codes, and HTTP status only; tokens, request bodies, email addresses, and raw user/workspace IDs are intentionally excluded. Configure Cloud Logging alert policies for sustained authentication failures, workspace denials, rate-limit spikes, and Redis protection-store outages. Retain logs according to the organisation's financial-data retention policy.


## Operational monitoring and reliability

- API responses are measured at completion. The process maintains bounded aggregate counters for completed API requests, 5xx responses, slow responses, and coarse HTTP status groups; it does not retain request URLs, query strings, user IDs, workspace IDs, or request bodies.
- Requests at or above `API_SLOW_REQUEST_MS` (default 2,000 ms) emit a structured `api_slow_request` warning. API 5xx responses emit a structured `api_server_error` error. These events include only the HTTP method, status, duration, timestamp, and event name.
- Metrics counters are process-local and reset on restart. They are diagnostic only, not a substitute for Cloud Monitoring's fleet-wide metrics. Use Cloud Logging log-based metrics to aggregate `api_server_error`, `api_slow_request`, and the existing security event names across instances.
- Recommended initial alert policies (tune against real traffic): page on any sustained `rate_limit_store_unavailable` or `upload_coordination_unavailable` event; alert when 5xx responses exceed 1% of API requests over five minutes; warn when p95 API latency exceeds five seconds for five minutes; and alert on repeated authentication/workspace denials that materially exceed the normal baseline.
- Configure Cloud Run minimum/maximum instances, request concurrency, CPU/memory limits, and a startup/liveness probe appropriate to the deployed service. Keep the application health endpoint public only if your platform requires it for probes; it reports process/API metadata and does not claim to prove Firestore or Redis availability.
- Redis coordination is fail-closed when configured. Monitor Redis errors and latency, and verify the service recovers after Redis becomes available again. Never remove Redis secrets as an incident workaround: doing so silently switches upload coordination and rate limiting to per-instance fallbacks.
- Before rollout, execute staging smoke checks, Redis outage/recovery checks, and multi-instance load tests. Record the deployed commit SHA, test results, Redis configuration status, and alert-policy validation in the release record. This repository change does not provision Cloud Monitoring policies or change deployment secrets.

## Verification

Run the repository checks:

```bash
bun install --frozen-lockfile
bun run lint
bun run test
bun run build
```

The Firebase Rules Emulator suite requires the Firestore/Auth emulators and Java runtime; a skipped emulator suite is not evidence that the rules passed.

## Operational rollout checklist

1. Provision an Upstash Redis database in the same region or nearest supported region to the API.
2. Add the REST URL and token to the backend secret manager; never expose them to the frontend.
3. Verify the service account's Firestore and Firebase Auth permissions in staging.
4. Trigger test authentication failures and rate-limit events, then confirm structured entries and alert policies in Cloud Logging.
5. Load-test multi-instance rate limits and upload concurrency; tune quotas, the global four-request cap, and lease duration before production rollout.
6. Run the staging smoke test with `REQUIRE_SHARED_UPLOAD_CONCURRENCY=true` and verify Redis-outage behaviour returns a controlled 503.
7. Keep Cloud Run instance and request concurrency caps configured as a secondary resource-exhaustion boundary.
8. Do not deploy authorization changes until CI, staging smoke checks, and multi-instance load tests pass.

Firestore Admin SDK bypasses client security rules, so every server-side read or write must be authorized explicitly.
