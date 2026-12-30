# BILLWISE AI — Firestore to Neon PostgreSQL migration

## Target architecture
- Firebase Authentication remains the identity provider. Browser sign-in continues to use Firebase Auth.
- The Express API verifies Firebase ID tokens with Firebase Admin (including revocation checks).
- PostgreSQL on Neon becomes the only source of truth for application data.
- The browser never receives a Neon connection string or database credentials. All reads and writes go through authenticated API routes.
- Every tenant-owned query is scoped by the authenticated Firebase UID and a server-verified workspace membership.

## Provisioned Neon project
- Project: billwise-ai
- Project ID: shy-heart-13241348
- Region: AWS ap-southeast-1 (Singapore)
- PostgreSQL: 17
- Default branch: main
- Database: billwise
- Compute: 0.25–1 CU
- No Firestore data has been copied or modified.
- No connection string or password is committed to this repository.

## Initial schema
The first SQL migration is `migrations/0001_initial_schema.sql`. It defines user profiles keyed by Firebase UID, workspaces, workspace memberships, invitations, vendors, financial documents, line items, extraction history, activity events, notifications, audit logs and app settings. Tenant relationships use composite foreign keys where appropriate and indexes support workspace-scoped queries.

## Migration sequence
1. Provision and validate Neon project and schema.
2. Add a server-only PostgreSQL pool and health probe; keep Firebase token verification.
3. Move workspace membership authorization from Firestore to PostgreSQL.
4. Introduce typed API endpoints for profile, workspace, membership, vendor, document, notification, audit and settings operations.
5. Replace the frontend Firestore repository with an API repository; preserve Firebase Auth.
6. Add integration tests for tenant isolation, role permissions, transactions, and CRUD behavior.
7. Build a one-time Firestore export/import utility with dry-run, idempotent upserts, checkpoints, counts and reconciliation. Do not switch production traffic until source/target counts and financial totals reconcile.
8. Perform staging cutover and rollback rehearsal. Retain Firestore read-only until sign-off.

## Important data migration notes
- Firebase UIDs remain text identifiers; no new password system is introduced.
- Dates are stored as PostgreSQL date or timestamptz according to meaning.
- Flexible extraction/validation payloads and confidence maps use JSONB.
- Monetary values use numeric, never floating-point columns.
- File bytes are not stored in PostgreSQL; existing storage URLs remain references until a separate storage decision.
- Firestore security rules do not protect PostgreSQL. API authorization and database constraints are mandatory.
- Existing Firestore documents may contain legacy shapes not fully represented by the current TypeScript types. The importer must report unmapped fields and must not silently discard them.

## Configuration (server only)
- `DATABASE_URL`: Neon pooled connection string for runtime.
- `DATABASE_URL_DIRECT`: optional direct connection string for migration tooling.
- Keep both in the backend secret manager only. Never prefix with `VITE_`.

## Cutover gate
Do not remove Firestore dependencies, delete Firestore data, disable Firestore, or deploy a production cutover until the API replacement, migration importer, reconciliation, staging tests, and rollback plan are verified.
