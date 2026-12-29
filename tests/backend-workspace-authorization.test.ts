import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { authorizeWorkspaceMembership } from '../server/src/middleware/auth.ts';

const workspace = { id: 'ws-alpha', ownerId: 'owner-1' };

function member(uid: string, role: string, workspaceId = 'ws-alpha') {
  return { uid, workspaceId, role };
}

describe('authorizeWorkspaceMembership', () => {
  it('authorizes a verified workspace member and returns the stored role', () => {
    assert.deepEqual(
      authorizeWorkspaceMembership('owner-1', 'ws-alpha', workspace, member('owner-1', 'Owner')),
      { authorized: true, role: 'Owner' }
    );
  });

  it('rejects a user who has no membership document', () => {
    assert.deepEqual(
      authorizeWorkspaceMembership('outsider', 'ws-alpha', workspace, null),
      { authorized: false, reason: 'MEMBERSHIP_NOT_FOUND' }
    );
  });

  it('rejects a membership record belonging to another user', () => {
    assert.deepEqual(
      authorizeWorkspaceMembership('alice', 'ws-alpha', workspace, member('bob', 'Member')),
      { authorized: false, reason: 'INVALID_MEMBERSHIP' }
    );
  });

  it('rejects a membership record for a different workspace', () => {
    assert.deepEqual(
      authorizeWorkspaceMembership('alice', 'ws-alpha', workspace, member('alice', 'Member', 'ws-beta')),
      { authorized: false, reason: 'INVALID_MEMBERSHIP' }
    );
  });

  it('rejects unknown or client-injected roles', () => {
    assert.deepEqual(
      authorizeWorkspaceMembership('alice', 'ws-alpha', workspace, member('alice', 'SuperAdmin')),
      { authorized: false, reason: 'INVALID_MEMBERSHIP' }
    );
  });

  it('rejects an Owner membership when the workspace owner does not match', () => {
    assert.deepEqual(
      authorizeWorkspaceMembership('alice', 'ws-alpha', workspace, member('alice', 'Owner')),
      { authorized: false, reason: 'OWNER_MISMATCH' }
    );
  });

  it('rejects a workspace owner whose stored member role is not Owner', () => {
    assert.deepEqual(
      authorizeWorkspaceMembership('owner-1', 'ws-alpha', workspace, member('owner-1', 'Member')),
      { authorized: false, reason: 'OWNER_MISMATCH' }
    );
  });

  it('rejects explicitly disabled or revoked membership records', () => {
    assert.deepEqual(
      authorizeWorkspaceMembership('alice', 'ws-alpha', workspace, { ...member('alice', 'Member'), disabled: true }),
      { authorized: false, reason: 'INVALID_MEMBERSHIP' }
    );
    assert.deepEqual(
      authorizeWorkspaceMembership('alice', 'ws-alpha', workspace, { ...member('alice', 'Member'), status: 'revoked' }),
      { authorized: false, reason: 'INVALID_MEMBERSHIP' }
    );
  });

  it('rejects a missing workspace record', () => {
    assert.deepEqual(
      authorizeWorkspaceMembership('alice', 'ws-alpha', null, member('alice', 'Member')),
      { authorized: false, reason: 'WORKSPACE_NOT_FOUND' }
    );
  });

  it('accepts each supported non-owner role when the membership record matches', () => {
    for (const role of ['Admin', 'Accountant', 'Member', 'Viewer']) {
      assert.deepEqual(
        authorizeWorkspaceMembership('alice', 'ws-alpha', workspace, member('alice', role)),
        { authorized: true, role }
      );
    }
  });
});
