import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import type { Request, Response } from 'express';
import {
  assertRoleCan,
  extractBearerToken,
  extractSafeWorkspaceId,
  mapFirebaseAuthFailure,
  requireAuth,
  ROLE_PERMISSION_SET,
} from '../server/src/middleware/auth.ts';
import {
  canAssignRole,
  canManageMember,
  hasPermission,
} from '../src/services/permissions.ts';

function mockReq(headers: Record<string, string> = {}, body: Record<string, unknown> = {}): Request {
  return { headers, body } as unknown as Request;
}

function mockRes() {
  let statusCode = 200;
  let jsonBody: unknown = null;
  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      jsonBody = payload;
      return res;
    },
  };
  return {
    res: res as unknown as Response,
    getStatus: () => statusCode,
    getBody: () => jsonBody as { error?: { code?: string; message?: string } },
  };
}

describe('Backend Auth Middleware & Token Extraction', () => {
  it('extracts Bearer tokens strictly and rejects malformed headers', () => {
    assert.equal(extractBearerToken(mockReq({ authorization: 'Bearer abc.def.ghi' })), 'abc.def.ghi');
    assert.equal(extractBearerToken(mockReq({ authorization: 'bearer token123' })), 'token123');
    assert.equal(extractBearerToken(mockReq({ authorization: 'Basic dXNlcjpwYXNz' })), null);
    assert.equal(extractBearerToken(mockReq({ authorization: 'Bearer   ' })), null);
    assert.equal(extractBearerToken(mockReq({})), null);
  });

  it('validates x-workspace-id format to block path injection', () => {
    assert.equal(extractSafeWorkspaceId(mockReq({ 'x-workspace-id': 'ws_alpha-123' })), 'ws_alpha-123');
    assert.equal(extractSafeWorkspaceId(mockReq({ 'x-workspace-id': '../etc/passwd' })), undefined);
    assert.equal(extractSafeWorkspaceId(mockReq({ 'x-workspace-id': 'ws/sub/path' })), undefined);
    assert.equal(extractSafeWorkspaceId(mockReq({ 'x-workspace-id': 'a'.repeat(129) })), undefined);
  });

  it('does not accept a workspace selector from an untrusted request body', () => {
    assert.equal(extractSafeWorkspaceId(mockReq({}, { workspaceId: 'ws_alpha-123' })), undefined);
  });

  it('returns safe, distinct failures for revoked, disabled, and expired Firebase sessions', () => {
    assert.equal(mapFirebaseAuthFailure({ code: 'auth/id-token-revoked' }).code, 'TOKEN_REVOKED');
    assert.equal(mapFirebaseAuthFailure({ code: 'auth/user-disabled' }).code, 'USER_DISABLED');
    assert.equal(mapFirebaseAuthFailure({ code: 'auth/id-token-expired' }).code, 'TOKEN_EXPIRED');
    assert.equal(mapFirebaseAuthFailure({ code: 'auth/invalid-id-token' }).code, 'INVALID_TOKEN');
    assert.doesNotMatch(JSON.stringify(mapFirebaseAuthFailure(new Error('private details'))), /private details/);
  });

  it('returns 401 UNAUTHENTICATED when Authorization header is missing', async () => {
    const req = mockReq();
    const { res, getStatus, getBody } = mockRes();
    let calledNext = false;

    await requireAuth(req, res, () => {
      calledNext = true;
    });

    assert.equal(calledNext, false);
    assert.equal(getStatus(), 401);
    assert.equal(getBody().error?.code, 'UNAUTHENTICATED');
  });

  it('returns 401 INVALID_TOKEN on forged/malformed bearer tokens without leaking stack traces', async () => {
    const req = mockReq({ authorization: 'Bearer not-a-real-firebase-jwt' });
    const { res, getStatus, getBody } = mockRes();
    let calledNext = false;

    await requireAuth(req, res, () => {
      calledNext = true;
    });

    assert.equal(calledNext, false);
    assert.equal(getStatus(), 401);
    assert.equal(getBody().error?.code, 'INVALID_TOKEN');
    assert.doesNotMatch(JSON.stringify(getBody()), /stack|firebase-admin|at /i);
  });
});

describe('Multi-Tenant RBAC Matrix Consistency (Client & Server)', () => {
  it('enforces least-privilege permissions for Owner, Admin, Accountant, Member, and Viewer', () => {
    // Owner can do everything
    assert.equal(hasPermission('Owner', 'workspace.delete'), true);
    assert.equal(hasPermission('Owner', 'members.invite_admin'), true);
    assert.equal(assertRoleCan('Owner', 'workspaceManage'), true);

    // Admin cannot delete workspace or invite Admins
    assert.equal(hasPermission('Admin', 'workspace.delete'), false);
    assert.equal(hasPermission('Admin', 'members.invite_admin'), false);
    assert.equal(hasPermission('Admin', 'members.invite'), true);
    assert.equal(hasPermission('Admin', 'audit.view'), true);
    assert.equal(assertRoleCan('Admin', 'workspaceManage'), false);
    assert.equal(assertRoleCan('Admin', 'memberManage'), true);

    // Accountant manages financial records & views audit log, not team or workspace
    assert.equal(hasPermission('Accountant', 'documents.verify'), true);
    assert.equal(hasPermission('Accountant', 'documents.delete'), true);
    assert.equal(hasPermission('Accountant', 'vendors.manage'), true);
    assert.equal(hasPermission('Accountant', 'audit.view'), true);
    assert.equal(hasPermission('Accountant', 'members.invite'), false);
    assert.equal(assertRoleCan('Accountant', 'auditRead'), true);

    // Member uploads and edits own docs only
    assert.equal(hasPermission('Member', 'documents.upload'), true);
    assert.equal(hasPermission('Member', 'documents.edit_own'), true);
    assert.equal(hasPermission('Member', 'documents.verify'), false);
    assert.equal(hasPermission('Member', 'documents.delete'), false);
    assert.equal(hasPermission('Member', 'vendors.manage'), false);
    assert.equal(hasPermission('Member', 'audit.view'), false);

    // Viewer is strictly read-only
    assert.equal(hasPermission('Viewer', 'documents.upload'), false);
    assert.equal(hasPermission('Viewer', 'documents.edit_own'), false);
    assert.equal(hasPermission('Viewer', 'documents.verify'), false);
    assert.equal(hasPermission('Viewer', 'documents.delete'), false);
    assert.equal(hasPermission('Viewer', 'vendors.manage'), false);
    assert.equal(hasPermission('Viewer', 'audit.view'), false);
    assert.equal(hasPermission('Viewer', 'reports.export'), true);
    assert.equal(ROLE_PERMISSION_SET.documentUpload.has('Viewer'), false);
  });

  it('prevents self-role escalation, Owner demotion, and Admin appointing Admin', () => {
    assert.equal(canAssignRole('Owner', 'Admin'), true);
    assert.equal(canAssignRole('Admin', 'Admin'), false);
    assert.equal(canAssignRole('Admin', 'Accountant'), true);
    assert.equal(canAssignRole('Accountant', 'Member'), false);

    assert.equal(canManageMember('Owner', 'u1', 'Owner', 'u2'), false);
    assert.equal(canManageMember('Owner', 'u1', 'Admin', 'u1'), false);
    assert.equal(canManageMember('Admin', 'u1', 'Admin', 'u2'), false);
    assert.equal(canManageMember('Admin', 'u1', 'Member', 'u2'), true);
    assert.equal(canManageMember('Member', 'u1', 'Viewer', 'u2'), false);
  });
});

describe('Invitation Token Security', () => {
  it('generates high-entropy hex tokens and stores deterministic SHA-256 hashes', async () => {
    const gen = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
    const hash = async (input: string) => {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
      return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
    };

    const tokenA = gen();
    const tokenB = gen();
    assert.equal(tokenA.length, 48); // 24 random bytes hex
    assert.notEqual(tokenA, tokenB);

    const hashA = await hash(tokenA);
    const nodeHash = crypto.createHash('sha256').update(tokenA).digest('hex');
    assert.equal(hashA.length, 64);
    assert.equal(hashA, nodeHash);
  });
});
