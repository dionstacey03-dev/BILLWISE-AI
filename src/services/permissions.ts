import type { WorkspaceRole } from '../types';

export type WorkspacePermission =
  | 'workspace.manage'
  | 'workspace.delete'
  | 'members.view'
  | 'members.invite'
  | 'members.invite_admin'
  | 'members.change_role'
  | 'members.remove'
  | 'vendors.manage'
  | 'documents.upload'
  | 'documents.edit_own'
  | 'documents.edit_any'
  | 'documents.verify'
  | 'documents.delete'
  | 'audit.view'
  | 'reports.export';

const MATRIX: Record<WorkspacePermission, ReadonlySet<WorkspaceRole>> = {
  'workspace.manage': new Set(['Owner']),
  'workspace.delete': new Set(['Owner']),
  'members.view': new Set(['Owner', 'Admin', 'Accountant', 'Member', 'Viewer']),
  'members.invite': new Set(['Owner', 'Admin']),
  'members.invite_admin': new Set(['Owner']),
  'members.change_role': new Set(['Owner', 'Admin']),
  'members.remove': new Set(['Owner', 'Admin']),
  'vendors.manage': new Set(['Owner', 'Admin', 'Accountant']),
  'documents.upload': new Set(['Owner', 'Admin', 'Accountant', 'Member']),
  'documents.edit_own': new Set(['Owner', 'Admin', 'Accountant', 'Member']),
  'documents.edit_any': new Set(['Owner', 'Admin', 'Accountant']),
  'documents.verify': new Set(['Owner', 'Admin', 'Accountant']),
  'documents.delete': new Set(['Owner', 'Admin', 'Accountant']),
  'audit.view': new Set(['Owner', 'Admin', 'Accountant']),
  'reports.export': new Set(['Owner', 'Admin', 'Accountant', 'Member', 'Viewer']),
};

/**
 * UI permission helper mirroring firestore.rules.
 * Always remember: UI checks improve UX; security is enforced in firestore.rules and Express middleware.
 */
export function hasPermission(
  role: WorkspaceRole | null | undefined,
  permission: WorkspacePermission
): boolean {
  if (!role) return false;
  return MATRIX[permission].has(role);
}

export function canAssignRole(
  actorRole: WorkspaceRole | null | undefined,
  targetRole: Exclude<WorkspaceRole, 'Owner'>
): boolean {
  if (actorRole === 'Owner') return true;
  if (actorRole === 'Admin') {
    return targetRole === 'Accountant' || targetRole === 'Member' || targetRole === 'Viewer';
  }
  return false;
}

export function canManageMember(
  actorRole: WorkspaceRole | null | undefined,
  actorUid: string | null | undefined,
  targetRole: WorkspaceRole,
  targetUid: string
): boolean {
  if (!actorRole || !actorUid) return false;
  if (targetUid === actorUid) return false;
  if (targetRole === 'Owner') return false;
  if (actorRole === 'Owner') return true;
  if (actorRole === 'Admin') {
    return targetRole === 'Accountant' || targetRole === 'Member' || targetRole === 'Viewer';
  }
  return false;
}

export const ROLE_DESCRIPTIONS: Record<WorkspaceRole, string> = {
  Owner: 'Full workspace control, settings, billing, member management, and deletion.',
  Admin: 'Manage Accountant/Member/Viewer roles, documents, vendors, analytics, and audit logs.',
  Accountant: 'Manage invoices, receipts, vendors, verifications, reports, and view audit logs.',
  Member: 'Upload documents, edit own uploads, and view workspace records.',
  Viewer: 'Read-only access to authorized documents, analytics, and reports.',
};
