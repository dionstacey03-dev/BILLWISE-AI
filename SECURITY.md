# BILLWISE AI Security

## Backend workspace authorization

Protected workspace operations require both:
1. A valid Firebase ID token with a verified email address.
2. A matching workspace ID in the `X-Workspace-Id` request header.

The header is only a selector. It does not grant access. The API reads the workspace and the authenticated user's authoritative member document from the configured Firestore database:

- `workspaces/{workspaceId}`
- `workspaces/{workspaceId}/members/{uid}`

The member document must match both the authenticated UID and requested workspace ID and contain one of the supported roles: Owner, Admin, Accountant, Member, or Viewer. An Owner membership must also match the workspace's `ownerId`. Missing or invalid membership fails closed.

The server does not accept a workspace ID from the request body. Authorization failures return a generic workspace access denial to avoid disclosing whether another tenant exists. If Firestore cannot be reached, the API returns `503 AUTHORIZATION_UNAVAILABLE` and does not continue.

## Route permissions

- Document extraction, reprocessing, and classification: Owner, Admin, Accountant, Member.
- Export authorization: Owner, Admin, Accountant, Member, Viewer.
- Financial intelligence, validation, and usage: any verified workspace member.
- Session and health endpoints retain their existing authentication/public behavior.

## Firebase Admin runtime permissions

Workspace authorization uses the Firebase Admin SDK to read Firestore membership documents. The backend runtime must use Application Default Credentials and its runtime service account must have the minimum required Firestore IAM access (typically `roles/datastore.user`) on the Firebase project. Token signature verification alone does not grant Firestore data access.

For Cloud Run, assign the role to the service account attached to the service. Do not commit service-account JSON files or expose private keys in frontend configuration. If the runtime lacks credentials or IAM permission, protected workspace endpoints intentionally fail closed with `503 AUTHORIZATION_UNAVAILABLE`.

## HTTP and resource-exhaustion protections

- Firebase ID tokens are checked for revocation and disabled accounts, not only signature and expiry.
- JSON request bodies are capped at 256 KB; oversized payloads receive a controlled 413 response.
- Financial API responses carry `Cache-Control: no-store` and related no-cache headers.
- Browser-facing responses include content-type, framing, referrer, and cross-origin resource policy headers. HSTS is emitted only for secure production requests.
- HTTP header and request timeouts are explicitly bounded.
- Document extraction, reprocessing, and classification share a per-process concurrency cap of four in-flight uploads. Excess requests receive a retryable 503 response.

## Rate limits

Workspace-scoped rate limits remain in place. Additional per-user, per-endpoint limits prevent users from multiplying their allowance by switching between workspaces.

These in-memory limits are process-local. Multi-instance production deployments should use a shared rate-limit store (for example Redis) before relying on them as a global quota.

## Verification

Run the repository checks:

```bash
bun install --frozen-lockfile
bun run lint
bun run test
bun run build
```

The Firebase Rules Emulator suite requires the Firestore/Auth emulators and Java runtime; a skipped emulator suite is not evidence that the rules passed.

## Operational notes

- Keep Firebase Admin credentials and Gemini API keys server-side.
- Revocation checks require the Cloud Run service account to have the Firebase Authentication Admin permissions needed to read user/token state; verify this in staging before rollout.
- The upload concurrency cap is not a distributed lock and does not replace Cloud Run instance/concurrency configuration or a shared quota service.
- Do not deploy authorization changes until CI and a staging smoke test pass.
- Review any changes to workspace membership schema together with this middleware.
- Firestore Admin SDK bypasses client security rules, so every server-side read or write must be authorized explicitly.
