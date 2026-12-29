import type { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import firebaseConfig from '../../../firebase-applet-config.json' with { type: 'json' };

const WORKSPACE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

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
}

function getAdminAuth() {
  const projectId = firebaseConfig.projectId;
  if (!projectId || projectId === 'remixed-project-id') {
    throw new Error('Firebase projectId is not configured.');
  }
  const app = getApps().length ? getApp() : initializeApp({ projectId });
  return getAuth(app);
}

/**
 * Cryptographically verifies the Firebase ID token sent via Authorization: Bearer <token>.
 * Uses zero-IAM signature verification so it works safely on all Firebase project tiers.
 */
export async function verifyBearerToken(token: string): Promise<AuthenticatedUser> {
  const decoded: DecodedIdToken = await getAdminAuth().verifyIdToken(token);
  return {
    uid: decoded.uid,
    email: typeof decoded.email === 'string' ? decoded.email : null,
    emailVerified: decoded.email_verified === true,
    authTime: typeof decoded.auth_time === 'number' ? decoded.auth_time : 0,
    name: typeof decoded.name === 'string' ? decoded.name : null,
  };
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

export function extractSafeWorkspaceId(req: Request): string | undefined {
  const rawHeader = req.headers['x-workspace-id'];
  const rawBody =
    req.body && typeof req.body === 'object' ? (req.body as { workspaceId?: unknown }).workspaceId : undefined;
  const candidate = typeof rawHeader === 'string' ? rawHeader.trim() : typeof rawBody === 'string' ? rawBody.trim() : '';
  if (!candidate) return undefined;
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

  try {
    const authUser = await verifyBearerToken(token);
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
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
    const isExpired = code.includes('expired');
    return res.status(401).json({
      error: {
        code: isExpired ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN',
        message: isExpired
          ? 'Your session has expired. Please sign in again.'
          : 'Invalid authentication credentials. Please sign in again.',
      },
    });
  }
}

export type WorkspaceRole = 'Owner' | 'Admin' | 'Accountant' | 'Member' | 'Viewer';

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
