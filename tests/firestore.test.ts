import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { DEFAULT_SETTINGS, DEFAULT_WORKSPACES, DEMO_DOCUMENTS, DEMO_VENDORS } from '../src/data/demoData.ts';
import {
  buildAuditLogPayload,
  buildDocumentPayload,
  buildLineItemPayload,
  buildSettingsPayload,
  buildVendorPayload,
  buildWorkspacePayload,
  ID_PATTERN,
  safeEmail,
  safeIsoDate,
  safePreviewUrl,
  sanitizeAccentColor,
  sanitizeId,
} from '../src/services/firestoreSanitizer.ts';

const ROOT = path.resolve(import.meta.dirname, '..');

describe('Multi-Tenant Firebase Blueprint & Hardened Security Rules', () => {
  const blueprint = JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase-blueprint.json'), 'utf8'));
  const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');

  it('declares all required multi-tenant entities and firestore paths', () => {
    const requiredPaths = [
      '/users/{userId}',
      '/users/{userId}/private/{docId}',
      '/users/{userId}/memberships/{workspaceId}',
      '/users/{userId}/deletionRequests/{requestId}',
      '/workspaces/{workspaceId}',
      '/workspaces/{workspaceId}/members/{memberUid}',
      '/workspaces/{workspaceId}/invitations/{inviteId}',
      '/workspaces/{workspaceId}/vendors/{vendorId}',
      '/workspaces/{workspaceId}/documents/{documentId}',
      '/workspaces/{workspaceId}/auditLogs/{logId}',
    ];
    for (const p of requiredPaths) {
      assert.ok(blueprint.firestore[p], `Missing blueprint path: ${p}`);
    }
  });

  it('enforces multi-tenant RBAC, immutable logs, default deny, and email verification', () => {
    assert.match(rules, /rules_version = '2';/);
    assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
    assert.doesNotMatch(rules, /allow\s+(read|write|list|get|create|update|delete)\s*:\s*if\s+true\s*;/);
    assert.doesNotMatch(rules, /allow\s+list\s*:\s*if\s+isSignedIn\(\)\s*;/);
    assert.match(rules, /request\.auth\.token\.email_verified == true/);
    assert.match(rules, /match \/workspaces\/\{wsId\}/);
    assert.match(rules, /allow list: if false;/);
    assert.match(rules, /getAfter\(memberPath\(wsId, request\.auth\.uid\)\)/);
    assert.match(rules, /tokenHash/);
    assert.match(rules, /expiresAt > request\.time/);

    const auditBlock = rules.slice(rules.indexOf('match /auditLogs/{logId}'));
    assert.match(auditBlock, /allow update, delete: if false;/);

    const historyBlock = rules.slice(rules.indexOf('match /extractionHistory/{entryId}'));
    assert.match(historyBlock, /allow update, delete: if false;/);
  });
});

describe('Firestore Multi-Tenant Payload Sanitizer', () => {
  const ts = { createdAt: 'SERVER_TS', updatedAt: 'SERVER_TS' };
  const actorUid = 'usr_test_123';
  const wsId = 'ws-business-01';

  it('strips base64/blob/oversized preview URLs to protect Firestore 1MB limit', () => {
    assert.equal(safePreviewUrl('data:image/jpeg;base64,AAAA'), undefined);
    assert.equal(safePreviewUrl('blob:https://example.com/123'), undefined);
    assert.equal(safePreviewUrl('https://example.com/' + 'a'.repeat(1100)), undefined);
    assert.equal(safePreviewUrl('/src/assets/images/sample.jpg'), '/src/assets/images/sample.jpg');
  });

  it('sanitizes malformed document IDs, emails, ISO dates, and accent colors', () => {
    assert.ok(ID_PATTERN.test(sanitizeId('bad/id$!@#with spaces')));
    assert.equal(sanitizeId('a'.repeat(200)).length, 128);
    assert.equal(sanitizeAccentColor('not-a-color'), '#635BFF');
    assert.equal(sanitizeAccentColor('#16A36A'), '#16A36A');
    assert.equal(safeEmail('Owner@Company.COM'), 'owner@company.com');
    assert.equal(safeEmail('not-an-email'), '');
    assert.equal(safeIsoDate('2026-12-29'), '2026-12-29');
    assert.equal(safeIsoDate('29/12/2026'), undefined);
  });

  it('serializes all 25 demo documents cleanly under multi-tenant schema', () => {
    assert.equal(DEMO_DOCUMENTS.length, 25);
    assert.equal(DEMO_DOCUMENTS.filter((d) => d.documentType === 'invoice').length, 12);
    assert.equal(DEMO_DOCUMENTS.filter((d) => d.documentType === 'receipt').length, 13);

    for (const d of DEMO_DOCUMENTS) {
      const payload = buildDocumentPayload(d, actorUid, wsId, ts);
      assert.equal(payload.createdByUid, actorUid);
      assert.equal(payload.workspaceId, wsId);
      assert.ok(['LKR', 'USD'].includes(String(payload.currency)));
      assert.equal(payload.totalAmount, d.totalAmount);
      assert.ok((payload.missingFields as string[]).length <= 20);
      assert.ok(Object.keys(payload.fieldConfidence as Record<string, number>).length <= 20);
      for (const [k, v] of Object.entries(payload)) {
        assert.notEqual(v, undefined, `Unexpected undefined field ${k} in ${d.id}`);
      }
      d.lineItems.forEach((li, idx) => {
        const liPayload = buildLineItemPayload(li, wsId, d.id, idx);
        assert.equal(liPayload.workspaceId, wsId);
        assert.equal(liPayload.documentId, d.id);
        assert.equal(liPayload.total, li.total);
      });
    }
  });

  it('serializes vendors, workspaces, settings, and bounded audit log entries cleanly', () => {
    assert.equal(DEMO_VENDORS.length, 10);
    for (const v of DEMO_VENDORS) {
      const payload = buildVendorPayload(v, actorUid, wsId, ts);
      assert.match(String(payload.accentColor), /^#[0-9a-fA-F]{6}$/);
      assert.equal(payload.createdByUid, actorUid);
      assert.equal(payload.workspaceId, wsId);
    }

    const wsPayload = buildWorkspacePayload(DEFAULT_WORKSPACES[0], actorUid, ts);
    assert.equal(wsPayload.ownerId, actorUid);
    assert.equal(wsPayload.exchangeRateUsdToLkr, 300);

    const settingsPayload = buildSettingsPayload(DEFAULT_SETTINGS, actorUid, 'SERVER_TS');
    assert.equal(settingsPayload.baseCurrency, 'LKR');

    const auditPayload = buildAuditLogPayload({
      id: 'aud-1',
      workspaceId: wsId,
      actorUid,
      actorEmail: 'Owner@Example.COM',
      actorRole: 'Owner',
      action: 'export_generated',
      targetType: 'report',
      targetId: 'expense_summary',
      summary: 'Exported expense summary CSV.',
      safeMeta: Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`k${i}`, i])),
      timestamp: 'SERVER_TS',
    });
    assert.equal(auditPayload.actorEmail, 'owner@example.com');
    assert.ok(Object.keys(auditPayload.safeMeta as Record<string, unknown>).length <= 10);
  });
});
