# BILLWISE AI — Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Tenant Isolation**: Every document under `/users/{userId}` (workspaces, vendors, documents, line items, extraction history, activities, notifications, settings, private profile) may only be read or mutated by the authenticated, email-verified user whose `request.auth.uid == userId`.
2. **PII Split Collection**: Email and phone numbers are stored strictly under `/users/{userId}/private/profile`, never in `/users/{userId}`.
3. **Immutable Ownership & Timestamps**: `ownerId`, `workspaceId`, `id`, and `createdAt` cannot be modified after creation. `createdAt` and `updatedAt` must equal `request.time`.
4. **No Shadow Fields**: Every `create` verifies exact allowed keys (`hasAll` + `hasOnly`), and every `update` uses action-specific `affectedKeys().hasOnly(...)` combined with the full entity validator.
5. **Subcollection Integrity**: Line items and extraction history are stored as subcollections (never unbounded arrays) and require the parent document to exist (`exists` / `existsAfter`).
6. **ID Poisoning Prevention**: All document IDs (`userId`, `workspaceId`, `vendorId`, `documentId`, `itemId`, `entryId`, `activityId`, `notificationId`) match `^[a-zA-Z0-9_\-]+$` and are `<= 128` chars.
7. **Immutable Extraction History**: Once created, `extractionHistory` entries cannot be updated by clients.
8. **Zero Base64 Blobs**: `previewUrl` is strictly `<= 1000` chars (blocks storing raw base64 document binaries inside Firestore).
9. **Currency & Monetary Bounds**: `currency` is strictly `'LKR'` or `'USD'`, monetary values must be finite numbers, and `confidenceOverall` is bounded `0..100`.
10. **No Blanket List Reads**: Every `allow list` verifies `isOwner(userId) && resource.data.ownerId == request.auth.uid`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Cross-user read**: User `bob` attempts `get /users/alice/workspaces/ws-business-01`.
2. **Identity spoofing on create**: User `alice` creates a document with `ownerId: "bob"`.
3. **Unverified email write**: Authenticated user with `email_verified: false` writes a vendor.
4. **Shadow field injection**: User `alice` creates a document containing extra field `isAdmin: true` or `bypassAudit: true`.
5. **Privilege escalation on user profile**: User `alice` updates `/users/alice` changing `role` from `Member` to `Owner`.
6. **ID poisoning**: User `alice` creates a document with ID `'a'.repeat(200)` or `'bad/id$!@#'`.
7. **Base64 blob poisoning**: User `alice` sets `previewUrl` to a 5,000-character data URI.
8. **Tampered timestamp**: User `alice` creates a workspace with client-spoofed `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
9. **Immutable field mutation**: User `alice` updates a document attempting to change `ownerId` or `workspaceId` or `createdAt`.
10. **Orphaned line item**: User `alice` creates a line item under a nonexistent `documentId`.
11. **Extraction history tampering**: User `alice` attempts to `update` an existing `extractionHistory` entry.
12. **Blanket cross-tenant list**: User `bob` lists `/users/alice/workspaces/ws-business-01/documents`.
