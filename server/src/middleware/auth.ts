import type { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import firebaseConfig from '../../../firebase-applet-config.json' with { type: 'json' };

const WORKSPACE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_WORKSPACE_ROLES = ['Owner', 'Admin', 'Accountant', 'Member', 'Viewer'] as const;

export type WorkspaceRole = (typeof VALID_WORKSPACE_ROLES)[number];

export interface AuthenticatedUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  authTime: number;
  name: string | null;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthenticatedUser;
  workspaceId?: string;
  workspaceRole?: WorkspaceRole;
}

function getAdminApp() {
  const projectId = firebaseConfig.projectId;
  if (!projectId || projectId === 'remixed-project-id') {
    throw new Error('Firebase projectId is not configured.');
  }
  return getApps().length ? getApp() : initializeApp({ projectId });
}

function getAdminAuth() {
  return getAuth(getAdminApp());
}

function getAdminFirestore() {
  const databaseId = firebaseConfig.firestoreDatabaseId;
  if (!databaseId || typeof databaseId !== 'string') {
    throw new Error('Firebase Firestore databaseId is not configured.');
  }
  return getFirestore(getAdminApp(), databaseId);
}

/**
 * Cryptographically verifies the Firebase ID token and checks whether the user or token has been revoked.
 * Revocation checking requires the backend runtime service account to have the required Firebase Authentication Admin permissions.
 */
export async function verifyBearerToken(token: string): Promise<AuthenticatedUser> {
  const decoded: DecodedIdToken = await getAdminAuth().verifyIdToken(token, true);
  return {
    uid: decoded.uid,
    email: typeof decoded.email === 'string' ? decoded.email : null,
    emailVerified: decoded.email_verified === true,
    authTime: typeof decoded.auth_time === 'number' ? decoded.auth_time : 0,
    name: typeof decoded.name === 'string' ? decoded.name : null,
  };
}

export function mapFirebaseAuthFailure(err: unknown): {
  status: 401;
  code: 'TOKEN_EXPIRED' | 'TOKEN_REVOKED' | 'USER_DISABLED' | 'INVALID_TOKEN';
  message: string;
} {
  const firebaseCode =
    err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
  if (firebaseCode.includes('revoked')) {
    return {
      status: 401,
      code: 'TOKEN_REVOKED',
      message: 'Your session is no longer valid. Please sign in again.',
    };
  }
  if (firebaseCode.includes('user-disabled')) {
    return {
      status: 401,
      code: 'USER_DISABLED',
      message: 'This account is disabled. Contact your workspace administrator.',
    };
  }
  if (firebaseCode.includes('expired')) {
    return {
      status: 401,
      code: 'TOKEN_EXPIRED',
      message: 'Your session has expired. Please sign in again.',
    };
  }
  return {
    status: 401,
    code: 'INVALID_TOKEN',
    message: 'Invalid authentication credentials. Please sign in again.',
  };
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

/** Only the dedicated header is accepted as a workspace selector. */
export function extractSafeWorkspaceId(req: Request): string | undefined {
  const rawHeader = req.headers['x-workspace-id'];
  if (typeof rawHeader !== 'string') return undefined;
  const candidate = rawHeader.trim();
  return WORKSPACE_ID_PATTERN.test(candidate) ? candidate : undefined;
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({
      error: {
        code: 'UNAUTHENTICATED',
        message: 'Authentication required. Please sign in to continue.',
      },
    });
  }

  let authUser: AuthenticatedUser;
  try {
    authUser = await verifyBearerToken(token);
  } catch (err) {
    const failure = mapFirebaseAuthFailure(err);
    return res.status(failure.status).json({
      error: {
        code: failure.code,
        message: failure.message,
      },
    });
  }

  if (!authUser.emailVerified) {
    return res.status(403).json({
      error: {
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Please verify your email address before accessing this resource.',
      },
    });
  }

  const authReq = req as AuthenticatedRequest;
  authReq.authUser = authUser;

  const rawWsHeader = req.headers['x-workspace-id'];
  if (typeof rawWsHeader === 'string' && rawWsHeader.trim().length > 0) {
    if (!WORKSPACE_ID_PATTERN.test(rawWsHeader.trim())) {
      return res.status(400).json({
        error: {
          code: 'INVALID_WORKSPACE_ID',
          message: 'Workspace identifier format is invalid.',
        },
      });
    }
    authReq.workspaceId = rawWsHeader.trim();
  }

  return next();
}

export const ROLE_PERMISSION_SET = {
  workspaceManage: new Set<WorkspaceRole>(['Owner']),
  memberManage: new Set<WorkspaceRole>(['Owner', 'Admin']),
  vendorManage: new Set<WorkspaceRole>(['Owner', 'Admin', 'Accountant']),
  documentDelete: new Set<WorkspaceRole>(['Owner', 'Admin', 'Accountant']),
  documentVerify: new Set<WorkspaceRole>(['Owner', 'Admin', 'Accountant']),
  documentUpload: new Set<WorkspaceRole>(['Owner', 'Admin', 'Accountant', 'Member']),
  auditRead: new Set<WorkspaceRole>(['Owner', 'Admin', 'Accountant']),
  exportData: new Set<WorkspaceRole>(['Owner', 'Admin', 'Accountant', 'Member', 'Viewer']),
} as const;

export function assertRoleCan(role: WorkspaceRole, permission: keyof typeof ROLE_PERMISSION_SET): boolean {
  return ROLE_PERMISSION_SET[permission].has(role);
}

export type WorkspaceAuthorizationFailure =
  | 'WORKSPACE_NOT_FOUND'
  | 'MEMBERSHIP_NOT_FOUND'
  | 'INVALID_MEMBERSHIP'
  | 'OWNER_MISMATCH';

/**
 * Pure validation for the authoritative workspace and member documents.
 * The caller must fetch these documents from the configured Firestore database.
 */
export function authorizeWorkspaceMembership(
  uid: string,
  workspaceId: string,
  workspaceData: Record<string, unknown> | null,
  memberData: Record<string, unknown> | null
): { authorized: true; role: WorkspaceRole } | { authorized: false; reason: WorkspaceAuthorizationFailure } {
  if (
    !workspaceData ||
    workspaceData.id !== workspaceId ||
    typeof workspaceData.ownerId !== 'string' ||
    workspaceData.ownerId.length === 0
  ) {
    return { authorized: false, reason: 'WORKSPACE_NOT_FOUND' };
  }
  if (!memberData) {
    return { authorized: false, reason: 'MEMBERSHIP_NOT_FOUND' };
  }

  const role = memberData.role;
  if (
    memberData.uid !== uid ||
    memberData.workspaceId !== workspaceId ||
    typeof role !== 'string' ||
    !VALID_WORKSPACE_ROLES.includes(role as WorkspaceRole) ||
    memberData.disabled === true ||
    memberData.revoked === true ||
    ('status' in memberData && memberData.status !== 'active')
  ) {
    return { authorized: false, reason: 'INVALID_MEMBERSHIP' };
  }

  if (
    (role === 'Owner' && workspaceData.ownerId !== uid) ||
    (workspaceData.ownerId === uid && role !== 'Owner')
  ) {
    return { authorized: false, reason: 'OWNER_MISMATCH' };
  }

  return { authorized: true, role: role as WorkspaceRole };
}

/**
 * Resolves membership from the authoritative workspace member document.
 * A client-provided workspace ID is only a selector; it never grants access.
 */
export function requireWorkspaceAccess(
  ...allowedRoles: WorkspaceRole[]
) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const authReq = req as AuthenticatedRequest;
    const uid = authReq.authUser?.uid;
    const workspaceId = authReq.workspaceId;

    if (!uid) {
      return res.status(401).json({
        error: { code: 'UNAUTHENTICATED', message: 'Authentication required.' },
      });
    }
    if (!workspaceId) {
      return res.status(400).json({
        error: { code: 'WORKSPACE_REQUIRED', message: 'Select a workspace to continue.' },
      });
    }

    let workspaceData: Record<string, unknown> | null = null;
    let memberData: Record<string, unknown> | null = null;
    try {
      const db = getAdminFirestore();
      const workspaceRef = db.collection('workspaces').doc(workspaceId);
      const memberRef = workspaceRef.collection('members').doc(uid);
      const [workspaceSnap, memberSnap] = await Promise.all([workspaceRef.get(), memberRef.get()]);
      workspaceData = workspaceSnap.exists
        ? (workspaceSnap.data() as Record<string, unknown>)
        : null;
      memberData = memberSnap.exists
        ? (memberSnap.data() as Record<string, unknown>)
        : null;
    } catch {
      // Fail closed: authorization infrastructure failures must never grant access.
      return res.status(503).json({
        error: {
          code: 'AUTHORIZATION_UNAVAILABLE',
          message: 'Workspace access could not be verified. Please retry shortly.',
        },
      });
    }

    const authorization = authorizeWorkspaceMembership(uid, workspaceId, workspaceData, memberData);
    if (!authorization.authorized) {
      return res.status(403).json({
        error: {
          code: 'WORKSPACE_ACCESS_DENIED',
          message: 'You do not have access to this workspace.',
        },
      });
    }

    if (allowedRoles.length > 0 && !allowedRoles.includes(authorization.role)) {
      return res.status(403).json({
        error: {
          code: 'INSUFFICIENT_WORKSPACE_ROLE',
          message: 'Your workspace role does not permit this action.',
        },
      });
    }

    authReq.workspaceRole = authorization.role;
    return next();
  };
}

export function requireWorkspacePermission(
  permission: keyof typeof ROLE_PERMISSION_SET
) {
  return requireWorkspaceAccess(...VALID_WORKSPACE_ROLES.filter((role) => assertRoleCan(role, permission)));
}
