import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  DEFAULT_SETTINGS,
  DEFAULT_WORKSPACES,
  DEMO_ACTIVITIES,
  DEMO_DOCUMENTS,
  DEMO_NOTIFICATIONS,
  DEMO_VENDORS,
} from '../data/demoData';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  ActivityEvent,
  AppSettings,
  AuditAction,
  AuditLogEntry,
  ExtractionHistoryEntry,
  FieldConfidenceMap,
  FinancialDocument,
  LineItem,
  NotificationItem,
  Vendor,
  Workspace,
  WorkspaceInvitation,
  WorkspaceMember,
  WorkspaceRole,
} from '../types';
import {
  buildActivityPayload,
  buildAuditLogPayload,
  buildDocumentPayload,
  buildExtractionHistoryPayload,
  buildLineItemPayload,
  buildNotificationPayload,
  buildSettingsPayload,
  buildVendorPayload,
  buildWorkspacePayload,
  clampStr,
  safeEmail,
  sanitizeId,
} from './firestoreSanitizer';

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

const DEFAULT_FIELD_CONFIDENCE: FieldConfidenceMap = {
  documentType: 90,
  vendorName: 90,
  invoiceNumber: 85,
  invoiceDate: 90,
  dueDate: 0,
  currency: 99,
  subtotal: 90,
  tax: 85,
  discount: 90,
  totalAmount: 92,
  paymentStatus: 85,
  paymentMethod: 85,
  vendorAddress: 75,
  taxId: 75,
};

export interface WorkspaceBundle {
  workspaces: Workspace[];
  activeWorkspace: Workspace | null;
  currentRole: WorkspaceRole | null;
  members: WorkspaceMember[];
  invitations: WorkspaceInvitation[];
  vendors: Vendor[];
  documents: FinancialDocument[];
  activities: ActivityEvent[];
  notifications: NotificationItem[];
  auditLogs: AuditLogEntry[];
  settings: AppSettings | null;
}

export interface MigrationProgress {
  total: number;
  completed: number;
  failed: number;
  stage: string;
  errors: string[];
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generateInviteToken(): string {
  const buf = new Uint8Array(24);
  crypto.getRandomValues(buf);
  return Array.from(buf)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function syncUserProfileToFirestore(user: User): Promise<void> {
  const uid = sanitizeId(user.uid, 'usr');
  const publicPath = `users/${uid}`;
  const privatePath = `users/${uid}/private/profile`;

  try {
    const publicRef = doc(db, 'users', uid);
    const snap = await getDoc(publicRef);
    const displayName = clampStr(
      user.displayName || user.email?.split('@')[0] || 'Billwise User',
      120
    );
    const avatarUrl =
      user.photoURL && user.photoURL.length <= 1000 && !user.photoURL.startsWith('data:')
        ? user.photoURL
        : undefined;

    if (!snap.exists()) {
      await setDoc(publicRef, {
        uid,
        displayName,
        ...(avatarUrl ? { avatarUrl } : {}),
        role: 'Member',
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Colombo',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(publicRef, {
        displayName,
        ...(avatarUrl ? { avatarUrl } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, publicPath);
  }

  try {
    const privateRef = doc(db, 'users', uid, 'private', 'profile');
    const privSnap = await getDoc(privateRef);
    const email = clampStr(user.email || 'user@billwise.local', 254);
    if (!privSnap.exists()) {
      await setDoc(privateRef, {
        ownerId: uid,
        email,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(privateRef, {
        email,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, privatePath);
  }
}

export async function fetchAuthorizedWorkspaces(uid: string): Promise<Workspace[]> {
  const path = `users/${uid}/memberships`;
  try {
    const q = query(
      collection(db, 'users', uid, 'memberships'),
      where('userId', '==', uid),
      limit(50)
    );
    const snap = await getDocs(q);
    const results: Workspace[] = [];
    for (const mDoc of snap.docs) {
      const mData = mDoc.data();
      const wsId = String(mData.workspaceId);
      const wsSnap = await getDoc(doc(db, 'workspaces', wsId));
      if (!wsSnap.exists()) continue;
      const data = wsSnap.data();
      results.push({
        id: String(data.id),
        ownerId: String(data.ownerId),
        currentRole: mData.role as WorkspaceRole,
        name: String(data.name),
        mode: data.mode === 'individual' ? 'individual' : 'business',
        planName:
          data.planName === 'Starter' || data.planName === 'Enterprise' ? data.planName : 'Growth',
        planPriceLabel: String(data.planPriceLabel ?? 'USD 49 / month'),
        monthlyDocsLimit: Number(data.monthlyDocsLimit ?? 500),
        exchangeRateUsdToLkr: Number(data.exchangeRateUsdToLkr ?? 300),
      });
    }
    return results;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Atomically creates a multi-tenant workspace, registers creator as Owner in members + membership index,
 * and writes an immutable `workspace_created` audit log entry.
 */
export async function createMultiTenantWorkspace(
  user: User,
  ws: Workspace
): Promise<Workspace> {
  const uid = sanitizeId(user.uid, 'usr');
  const wsId = sanitizeId(ws.id, 'ws');
  const path = `workspaces/${wsId}`;

  try {
    const existingWs = await getDoc(doc(db, 'workspaces', wsId));
    if (existingWs.exists()) {
      return {
        ...ws,
        id: wsId,
        ownerId: String(existingWs.data().ownerId),
      };
    }

    const batch = writeBatch(db);
    const wsRef = doc(db, 'workspaces', wsId);
    const memberRef = doc(db, 'workspaces', wsId, 'members', uid);
    const indexRef = doc(db, 'users', uid, 'memberships', wsId);
    const auditId = `aud-${Date.now()}`;
    const auditRef = doc(db, 'workspaces', wsId, 'auditLogs', auditId);

    const displayName = clampStr(user.displayName || user.email?.split('@')[0] || 'Owner', 120);
    const email = clampStr(user.email || 'owner@billwise.local', 254).toLowerCase();
    const avatarUrl =
      user.photoURL && user.photoURL.length <= 1000 && !user.photoURL.startsWith('data:')
        ? user.photoURL
        : undefined;

    batch.set(
      wsRef,
      buildWorkspacePayload(ws, uid, {
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    batch.set(memberRef, {
      uid,
      workspaceId: wsId,
      displayName,
      email,
      ...(avatarUrl ? { avatarUrl } : {}),
      role: 'Owner',
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(indexRef, {
      workspaceId: wsId,
      userId: uid,
      role: 'Owner',
      workspaceName: clampStr(ws.name, 120) || 'Workspace',
      mode: ws.mode === 'individual' ? 'individual' : 'business',
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(
      auditRef,
      buildAuditLogPayload({
        id: auditId,
        workspaceId: wsId,
        actorUid: uid,
        actorEmail: email,
        actorRole: 'Owner',
        action: 'workspace_created',
        targetType: 'workspace',
        targetId: wsId,
        summary: `Created ${ws.mode} workspace "${ws.name}".`,
        timestamp: serverTimestamp(),
      })
    );

    await batch.commit();
    return { ...ws, id: wsId, ownerId: uid, currentRole: 'Owner' };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateWorkspaceSettings(
  wsId: string,
  actor: { uid: string; email?: string | null; role: WorkspaceRole },
  patch: Pick<Workspace, 'name' | 'mode' | 'exchangeRateUsdToLkr'>
): Promise<void> {
  const safeWsId = sanitizeId(wsId, 'ws');
  const path = `workspaces/${safeWsId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'workspaces', safeWsId), {
      name: clampStr(patch.name, 120) || 'Workspace',
      mode: patch.mode === 'individual' ? 'individual' : 'business',
      exchangeRateUsdToLkr: Math.min(100000, Math.max(0.01, Number(patch.exchangeRateUsdToLkr) || 300)),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', actor.uid, 'memberships', safeWsId), {
      workspaceName: clampStr(patch.name, 120) || 'Workspace',
      mode: patch.mode === 'individual' ? 'individual' : 'business',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    await logAuditEvent(safeWsId, actor, 'workspace_updated', 'workspace', safeWsId, 'Updated workspace settings.');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteWorkspaceSafely(
  wsId: string,
  ownerUid: string
): Promise<void> {
  const safeWsId = sanitizeId(wsId, 'ws');
  const path = `workspaces/${safeWsId}`;
  try {
    // Delete documents and their line items in bounded batches
    const docsSnap = await getDocs(
      query(collection(db, 'workspaces', safeWsId, 'documents'), where('workspaceId', '==', safeWsId), limit(200))
    );
    for (const d of docsSnap.docs) {
      const items = await fetchDocumentLineItems(safeWsId, d.id);
      const batch = writeBatch(db);
      items.forEach((li) =>
        batch.delete(doc(db, 'workspaces', safeWsId, 'documents', d.id, 'lineItems', sanitizeId(li.id, 'li')))
      );
      batch.delete(doc(db, 'workspaces', safeWsId, 'documents', d.id));
      await batch.commit();
    }

    // Delete vendors, invitations, notifications
    const [vendorsSnap, invitesSnap, notifsSnap, membersSnap] = await Promise.all([
      getDocs(query(collection(db, 'workspaces', safeWsId, 'vendors'), where('workspaceId', '==', safeWsId), limit(200))),
      getDocs(query(collection(db, 'workspaces', safeWsId, 'invitations'), where('workspaceId', '==', safeWsId), limit(100))),
      getDocs(query(collection(db, 'workspaces', safeWsId, 'notifications'), where('workspaceId', '==', safeWsId), limit(100))),
      getDocs(query(collection(db, 'workspaces', safeWsId, 'members'), where('workspaceId', '==', safeWsId), limit(100))),
    ]);

    const cleanBatch = writeBatch(db);
    vendorsSnap.docs.forEach((d) => cleanBatch.delete(d.ref));
    invitesSnap.docs.forEach((d) => cleanBatch.delete(d.ref));
    notifsSnap.docs.forEach((d) => cleanBatch.delete(d.ref));
    await cleanBatch.commit();

    // Remove non-owner members and their membership index
    for (const m of membersSnap.docs) {
      const uid = String(m.data().uid);
      if (uid === ownerUid) continue;
      const mBatch = writeBatch(db);
      mBatch.delete(doc(db, 'users', uid, 'memberships', safeWsId));
      mBatch.delete(m.ref);
      await mBatch.commit();
    }

    // Delete workspace first while Owner member doc still grants permission, then owner membership index
    await deleteDoc(doc(db, 'workspaces', safeWsId));
    await deleteDoc(doc(db, 'users', ownerUid, 'memberships', safeWsId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function submitAccountDeletionRequest(uid: string, reason: string): Promise<void> {
  const safeUid = sanitizeId(uid, 'usr');
  const reqId = `del-${Date.now()}`;
  const path = `users/${safeUid}/deletionRequests/${reqId}`;
  try {
    await setDoc(doc(db, 'users', safeUid, 'deletionRequests', reqId), {
      id: reqId,
      ownerId: safeUid,
      reason: clampStr(reason, 500),
      status: 'requested',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadSettingsFromFirestore(uid: string): Promise<AppSettings | null> {
  const path = `users/${uid}/settings/app`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'settings', 'app'));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      ...DEFAULT_SETTINGS,
      baseCurrency: data.baseCurrency === 'USD' ? 'USD' : 'LKR',
      dateFormat:
        data.dateFormat === 'DD/MM/YYYY' || data.dateFormat === 'YYYY-MM-DD'
          ? data.dateFormat
          : 'MMM DD, YYYY',
      autoDetectCurrency: Boolean(data.autoDetectCurrency),
      requireVerificationBeforeExport: Boolean(data.requireVerificationBeforeExport),
      businessProfile: {
        ...DEFAULT_SETTINGS.businessProfile,
        ...(data.businessProfile || {}),
      },
      notifications: {
        ...DEFAULT_SETTINGS.notifications,
        ...(data.notifications || {}),
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveSettingsToFirestore(uid: string, settings: AppSettings): Promise<void> {
  const path = `users/${uid}/settings/app`;
  try {
    const ref = doc(db, 'users', uid, 'settings', 'app');
    const existing = await getDoc(ref);
    const payload = buildSettingsPayload(settings, uid, serverTimestamp());
    if (!existing.exists()) {
      await setDoc(ref, payload);
    } else {
      const { ownerId: _o, ...patch } = payload;
      await updateDoc(ref, patch);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadWorkspaceBundle(
  uid: string,
  preferredWorkspaceId?: string
): Promise<WorkspaceBundle> {
  const workspaces = await fetchAuthorizedWorkspaces(uid);
  const activeWorkspace =
    workspaces.find((w) => w.id === preferredWorkspaceId) ?? workspaces[0] ?? null;

  const settings = await loadSettingsFromFirestore(uid);

  if (!activeWorkspace) {
    return {
      workspaces: [],
      activeWorkspace: null,
      currentRole: null,
      members: [],
      invitations: [],
      vendors: [],
      documents: [],
      activities: [],
      notifications: [],
      auditLogs: [],
      settings,
    };
  }

  const wsId = activeWorkspace.id;
  const currentRole = activeWorkspace.currentRole ?? 'Viewer';

  const canManageTeam = currentRole === 'Owner' || currentRole === 'Admin';
  const canViewAudit = currentRole === 'Owner' || currentRole === 'Admin' || currentRole === 'Accountant';

  const [members, invitations, vendors, documents, activities, notifications, auditLogs] =
    await Promise.all([
      fetchWorkspaceMembers(wsId),
      canManageTeam ? fetchWorkspaceInvitations(wsId) : Promise.resolve([]),
      fetchVendors(wsId),
      fetchDocuments(wsId),
      fetchActivities(wsId),
      fetchNotifications(wsId),
      canViewAudit ? fetchAuditLogs(wsId) : Promise.resolve([]),
    ]);

  return {
    workspaces,
    activeWorkspace,
    currentRole,
    members,
    invitations,
    vendors,
    documents,
    activities,
    notifications,
    auditLogs,
    settings,
  };
}

export async function fetchWorkspaceMembers(wsId: string): Promise<WorkspaceMember[]> {
  const path = `workspaces/${wsId}/members`;
  try {
    const q = query(
      collection(db, 'workspaces', wsId, 'members'),
      where('workspaceId', '==', wsId),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: String(data.uid),
        workspaceId: String(data.workspaceId),
        displayName: String(data.displayName ?? ''),
        email: String(data.email ?? ''),
        ...(data.avatarUrl ? { avatarUrl: String(data.avatarUrl) } : {}),
        role: data.role as WorkspaceRole,
        ...(data.inviteId ? { inviteId: String(data.inviteId) } : {}),
        joinedAt: toIsoString(data.joinedAt),
        updatedAt: toIsoString(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateMemberRole(
  wsId: string,
  memberUid: string,
  newRole: Exclude<WorkspaceRole, 'Owner'>,
  actor: { uid: string; email?: string | null; role: WorkspaceRole }
): Promise<void> {
  const path = `workspaces/${wsId}/members/${memberUid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'workspaces', wsId, 'members', memberUid), {
      role: newRole,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', memberUid, 'memberships', wsId), {
      role: newRole,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    await logAuditEvent(wsId, actor, 'role_changed', 'member', memberUid, `Changed member role to ${newRole}.`, {
      newRole,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeWorkspaceMember(
  wsId: string,
  memberUid: string,
  actor: { uid: string; email?: string | null; role: WorkspaceRole }
): Promise<void> {
  const path = `workspaces/${wsId}/members/${memberUid}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'users', memberUid, 'memberships', wsId));
    batch.delete(doc(db, 'workspaces', wsId, 'members', memberUid));
    await batch.commit();
    await logAuditEvent(wsId, actor, 'member_removed', 'member', memberUid, 'Removed member from workspace.');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchWorkspaceInvitations(wsId: string): Promise<WorkspaceInvitation[]> {
  const path = `workspaces/${wsId}/invitations`;
  try {
    const q = query(
      collection(db, 'workspaces', wsId, 'invitations'),
      where('workspaceId', '==', wsId),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      const expiresIso = toIsoString(data.expiresAt);
      const isExpired = data.status === 'pending' && Date.now() > new Date(expiresIso).getTime();
      return {
        id: String(data.id),
        workspaceId: String(data.workspaceId),
        invitedEmail: String(data.invitedEmail),
        role: data.role as Exclude<WorkspaceRole, 'Owner'>,
        status: isExpired ? 'expired' : data.status,
        invitedByUid: String(data.invitedByUid),
        expiresAt: expiresIso,
        createdAt: toIsoString(data.createdAt),
        ...(data.acceptedByUid ? { acceptedByUid: String(data.acceptedByUid) } : {}),
        ...(data.acceptedAt ? { acceptedAt: toIsoString(data.acceptedAt) } : {}),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createWorkspaceInvitation(
  wsId: string,
  invitedEmail: string,
  role: Exclude<WorkspaceRole, 'Owner'>,
  expiresInDays: number,
  actor: { uid: string; email?: string | null; role: WorkspaceRole }
): Promise<{ invitationId: string; rawToken: string; expiresAt: string }> {
  const cleanEmail = safeEmail(invitedEmail);
  if (!cleanEmail) {
    throw new Error('Please enter a valid email address.');
  }
  const inviteId = `inv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const rawToken = generateInviteToken();
  const tokenHash = await sha256Hex(rawToken);
  const clampedDays = Math.min(30, Math.max(1, Math.round(expiresInDays)));
  const expiresDate = new Date(Date.now() + clampedDays * 86_400_000);
  const path = `workspaces/${wsId}/invitations/${inviteId}`;

  try {
    await setDoc(doc(db, 'workspaces', wsId, 'invitations', inviteId), {
      id: inviteId,
      workspaceId: wsId,
      tokenHash,
      invitedEmail: cleanEmail,
      role,
      status: 'pending',
      invitedByUid: actor.uid,
      expiresAt: Timestamp.fromDate(expiresDate),
      createdAt: serverTimestamp(),
    });
    await logAuditEvent(
      wsId,
      actor,
      'member_invited',
      'invitation',
      inviteId,
      `Invited ${cleanEmail} as ${role} (expires in ${clampedDays}d).`,
      { role, expiresInDays: clampedDays }
    );
    return { invitationId: inviteId, rawToken, expiresAt: expiresDate.toISOString() };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function revokeWorkspaceInvitation(
  wsId: string,
  inviteId: string,
  actor: { uid: string; email?: string | null; role: WorkspaceRole }
): Promise<void> {
  const path = `workspaces/${wsId}/invitations/${inviteId}`;
  try {
    await updateDoc(doc(db, 'workspaces', wsId, 'invitations', inviteId), {
      status: 'revoked',
    });
    await logAuditEvent(wsId, actor, 'invite_revoked', 'invitation', inviteId, 'Revoked pending workspace invitation.');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function acceptWorkspaceInvitation(
  wsId: string,
  inviteId: string,
  rawToken: string,
  user: User
): Promise<void> {
  const safeWsId = sanitizeId(wsId, 'ws');
  const safeInviteId = sanitizeId(inviteId, 'inv');
  const inviteRef = doc(db, 'workspaces', safeWsId, 'invitations', safeInviteId);
  const snap = await getDoc(inviteRef);
  if (!snap.exists()) {
    throw new Error('Invitation not found or inaccessible.');
  }
  const data = snap.data();
  if (data.status !== 'pending') {
    throw new Error('This invitation is no longer active.');
  }
  const expiresAtMs = data.expiresAt instanceof Timestamp ? data.expiresAt.toMillis() : 0;
  if (Date.now() > expiresAtMs) {
    throw new Error('This invitation has expired.');
  }
  const submittedHash = await sha256Hex(rawToken.trim());
  if (submittedHash !== data.tokenHash) {
    throw new Error('Invalid invitation token.');
  }

  const uid = sanitizeId(user.uid, 'usr');
  const email = (user.email || '').toLowerCase();
  const displayName = clampStr(user.displayName || email.split('@')[0] || 'Member', 120);
  const role = data.role as Exclude<WorkspaceRole, 'Owner'>;

  const wsSnap = await getDoc(doc(db, 'workspaces', safeWsId));
  const workspaceName = wsSnap.exists() ? String(wsSnap.data().name) : 'Workspace';
  const mode = wsSnap.exists() && wsSnap.data().mode === 'individual' ? 'individual' : 'business';

  const batch = writeBatch(db);
  batch.update(inviteRef, {
    status: 'accepted',
    acceptedByUid: uid,
    acceptedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'workspaces', safeWsId, 'members', uid), {
    uid,
    workspaceId: safeWsId,
    displayName,
    email,
    ...(user.photoURL && user.photoURL.length <= 1000 ? { avatarUrl: user.photoURL } : {}),
    role,
    inviteId: safeInviteId,
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'users', uid, 'memberships', safeWsId), {
    workspaceId: safeWsId,
    userId: uid,
    role,
    workspaceName,
    mode,
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function fetchVendors(wsId: string): Promise<Vendor[]> {
  const path = `workspaces/${wsId}/vendors`;
  try {
    const q = query(
      collection(db, 'workspaces', wsId, 'vendors'),
      where('workspaceId', '==', wsId),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id),
        workspaceId: String(data.workspaceId),
        name: String(data.name ?? ''),
        email: String(data.email ?? ''),
        phone: String(data.phone ?? ''),
        address: String(data.address ?? ''),
        taxId: String(data.taxId ?? ''),
        defaultCategory: data.defaultCategory ?? 'Other',
        country: String(data.country ?? ''),
        accentColor: String(data.accentColor ?? '#635BFF'),
        ...(data.website ? { website: String(data.website) } : {}),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveVendorToFirestore(
  wsId: string,
  actorUid: string,
  vendor: Vendor
): Promise<void> {
  const vId = sanitizeId(vendor.id, 'vnd');
  const path = `workspaces/${wsId}/vendors/${vId}`;
  try {
    const ref = doc(db, 'workspaces', wsId, 'vendors', vId);
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(
        ref,
        buildVendorPayload(vendor, actorUid, wsId, {
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    } else {
      const full = buildVendorPayload(vendor, String(existing.data().createdByUid || actorUid), wsId, {
        createdAt: existing.data().createdAt,
        updatedAt: serverTimestamp(),
      });
      const { id: _id, workspaceId: _w, createdByUid: _cb, createdAt: _c, ...patch } = full;
      await updateDoc(ref, patch);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteVendorFromFirestore(wsId: string, vendorId: string): Promise<void> {
  const vId = sanitizeId(vendorId, 'vnd');
  const path = `workspaces/${wsId}/vendors/${vId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', wsId, 'vendors', vId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchDocumentLineItems(
  wsId: string,
  documentId: string
): Promise<LineItem[]> {
  const docId = sanitizeId(documentId, 'doc');
  const path = `workspaces/${wsId}/documents/${docId}/lineItems`;
  try {
    const q = query(
      collection(db, 'workspaces', wsId, 'documents', docId, 'lineItems'),
      where('workspaceId', '==', wsId),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: String(data.id),
          description: String(data.description ?? ''),
          quantity: Number(data.quantity ?? 0),
          unitPrice: Number(data.unitPrice ?? 0),
          tax: Number(data.tax ?? 0),
          ...(data.discount !== undefined ? { discount: data.discount } : {}),
          total: Number(data.total ?? 0),
          _sort: Number(data.sortOrder ?? 0),
        };
      })
      .sort((a, b) => a._sort - b._sort)
      .map(({ _sort: _ignored, ...item }) => item);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchDocuments(wsId: string): Promise<FinancialDocument[]> {
  const path = `workspaces/${wsId}/documents`;
  try {
    const q = query(
      collection(db, 'workspaces', wsId, 'documents'),
      where('workspaceId', '==', wsId),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: String(data.id),
          workspaceId: String(data.workspaceId),
          fileName: String(data.fileName ?? ''),
          fileSizeBytes: Number(data.fileSizeBytes ?? 0),
          mimeType: String(data.mimeType ?? 'application/octet-stream'),
          documentType: data.documentType === 'receipt' ? 'receipt' : 'invoice',
          ...(data.classification ? { classification: data.classification } : {}),
          ...(data.documentHash ? { documentHash: String(data.documentHash) } : {}),
          ...(data.vendorId ? { vendorId: String(data.vendorId) } : {}),
          vendorName: String(data.vendorName ?? ''),
          vendorAddress: String(data.vendorAddress ?? ''),
          taxId: String(data.taxId ?? ''),
          invoiceNumber: String(data.invoiceNumber ?? ''),
          invoiceDate: String(data.invoiceDate ?? ''),
          ...(data.dueDate ? { dueDate: String(data.dueDate) } : {}),
          currency: data.currency === 'USD' ? 'USD' : 'LKR',
          subtotal: Number(data.subtotal ?? 0),
          tax: Number(data.tax ?? 0),
          discount: Number(data.discount ?? 0),
          ...(data.serviceCharge !== undefined ? { serviceCharge: data.serviceCharge } : {}),
          ...(data.shippingCost !== undefined ? { shippingCost: data.shippingCost } : {}),
          totalAmount: Number(data.totalAmount ?? 0),
          paymentStatus: data.paymentStatus ?? 'unpaid',
          paymentMethod: data.paymentMethod ?? 'Bank Transfer',
          expenseCategory: data.expenseCategory ?? 'Other',
          ...(typeof data.categoryConfirmed === 'boolean'
            ? { categoryConfirmed: data.categoryConfirmed }
            : {}),
          ...(data.suggestedCategory ? { suggestedCategory: data.suggestedCategory } : {}),
          ...(typeof data.suggestedCategoryConfidence === 'number'
            ? { suggestedCategoryConfidence: data.suggestedCategoryConfidence }
            : {}),
          ...(data.suggestedCategoryReason
            ? { suggestedCategoryReason: String(data.suggestedCategoryReason) }
            : {}),
          processingStatus: data.processingStatus ?? 'processed',
          verified: Boolean(data.verified),
          ...(data.verifiedAt ? { verifiedAt: String(data.verifiedAt) } : {}),
          ...(typeof data.rejected === 'boolean' ? { rejected: data.rejected } : {}),
          extractionSource: data.extractionSource ?? 'mock_demo',
          ...(data.extractionModel ? { extractionModel: String(data.extractionModel) } : {}),
          ...(data.extractedAt ? { extractedAt: String(data.extractedAt) } : {}),
          confidenceOverall: Number(data.confidenceOverall ?? 0),
          fieldConfidence: {
            ...DEFAULT_FIELD_CONFIDENCE,
            ...(data.fieldConfidence || {}),
          },
          missingFields: Array.isArray(data.missingFields) ? data.missingFields : [],
          lineItems: [],
          ...(data.previewUrl ? { previewUrl: String(data.previewUrl) } : {}),
          ...(data.notes ? { notes: String(data.notes) } : {}),
          ...(data.errorMessage ? { errorMessage: String(data.errorMessage) } : {}),
          ...(data.unsupportedReason ? { unsupportedReason: String(data.unsupportedReason) } : {}),
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
        } as FinancialDocument;
      })
      .sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createDocumentWithChildren(
  wsId: string,
  actorUid: string,
  document: FinancialDocument
): Promise<void> {
  const docId = sanitizeId(document.id, 'doc');
  const path = `workspaces/${wsId}/documents/${docId}`;
  try {
    const batch = writeBatch(db);
    const docRef = doc(db, 'workspaces', wsId, 'documents', docId);
    batch.set(
      docRef,
      buildDocumentPayload(document, actorUid, wsId, {
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    const items = Array.isArray(document.lineItems) ? document.lineItems.slice(0, 100) : [];
    items.forEach((item, idx) => {
      const itemId = sanitizeId(item.id || `${docId}-li-${idx + 1}`, 'li');
      batch.set(
        doc(db, 'workspaces', wsId, 'documents', docId, 'lineItems', itemId),
        buildLineItemPayload({ ...item, id: itemId }, wsId, docId, idx)
      );
    });

    const history = Array.isArray(document.extractionHistory)
      ? document.extractionHistory.slice(0, 10)
      : [];
    history.forEach((entry: ExtractionHistoryEntry, idx) => {
      const entryId = sanitizeId(entry.id || `${docId}-eh-${idx + 1}`, 'eh');
      batch.set(
        doc(db, 'workspaces', wsId, 'documents', docId, 'extractionHistory', entryId),
        buildExtractionHistoryPayload({ ...entry, id: entryId }, actorUid, wsId, docId, serverTimestamp())
      );
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateDocumentInFirestore(
  wsId: string,
  actorUid: string,
  documentId: string,
  mergedDoc: FinancialDocument,
  replaceLineItems = false,
  verifiedByUid?: string
): Promise<void> {
  const docId = sanitizeId(documentId, 'doc');
  const path = `workspaces/${wsId}/documents/${docId}`;
  try {
    const docRef = doc(db, 'workspaces', wsId, 'documents', docId);
    const full = buildDocumentPayload(
      mergedDoc,
      actorUid,
      wsId,
      {
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      verifiedByUid
    );
    const { id: _id, workspaceId: _w, createdByUid: _cb, createdAt: _c, ...patch } = full;

    if (!replaceLineItems) {
      await updateDoc(docRef, patch);
      return;
    }

    const existingItems = await fetchDocumentLineItems(wsId, docId);
    const batch = writeBatch(db);
    batch.update(docRef, patch);

    existingItems.forEach((item) => {
      batch.delete(
        doc(db, 'workspaces', wsId, 'documents', docId, 'lineItems', sanitizeId(item.id, 'li'))
      );
    });

    mergedDoc.lineItems.slice(0, 100).forEach((item, idx) => {
      const itemId = sanitizeId(item.id || `${docId}-li-${idx + 1}`, 'li');
      batch.set(
        doc(db, 'workspaces', wsId, 'documents', docId, 'lineItems', itemId),
        buildLineItemPayload({ ...item, id: itemId }, wsId, docId, idx)
      );
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteDocumentFromFirestore(wsId: string, documentId: string): Promise<void> {
  const docId = sanitizeId(documentId, 'doc');
  const path = `workspaces/${wsId}/documents/${docId}`;
  try {
    const existingItems = await fetchDocumentLineItems(wsId, docId);
    const batch = writeBatch(db);
    existingItems.forEach((item) => {
      batch.delete(
        doc(db, 'workspaces', wsId, 'documents', docId, 'lineItems', sanitizeId(item.id, 'li'))
      );
    });
    batch.delete(doc(db, 'workspaces', wsId, 'documents', docId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchActivities(wsId: string): Promise<ActivityEvent[]> {
  const path = `workspaces/${wsId}/activities`;
  try {
    const q = query(
      collection(db, 'workspaces', wsId, 'activities'),
      where('workspaceId', '==', wsId),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: String(data.id),
          workspaceId: String(data.workspaceId),
          title: String(data.title ?? ''),
          description: String(data.description ?? ''),
          timestamp: toIsoString(data.timestamp),
          type: data.type ?? 'upload',
          ...(data.documentId ? { documentId: String(data.documentId) } : {}),
        } as ActivityEvent;
      })
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addActivityToFirestore(
  wsId: string,
  actorUid: string,
  event: ActivityEvent
): Promise<void> {
  const aId = sanitizeId(event.id, 'act');
  const path = `workspaces/${wsId}/activities/${aId}`;
  try {
    await setDoc(
      doc(db, 'workspaces', wsId, 'activities', aId),
      buildActivityPayload(event, actorUid, wsId, serverTimestamp())
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchNotifications(wsId: string): Promise<NotificationItem[]> {
  const path = `workspaces/${wsId}/notifications`;
  try {
    const q = query(
      collection(db, 'workspaces', wsId, 'notifications'),
      where('workspaceId', '==', wsId),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: String(data.id),
          title: String(data.title ?? ''),
          message: String(data.message ?? ''),
          timestamp: toIsoString(data.timestamp),
          read: Boolean(data.read),
          severity: data.severity ?? 'info',
          ...(data.route ? { route: data.route } : {}),
        } as NotificationItem;
      })
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function markNotificationReadInFirestore(
  wsId: string,
  notificationId: string
): Promise<void> {
  const nId = sanitizeId(notificationId, 'ntf');
  const path = `workspaces/${wsId}/notifications/${nId}`;
  try {
    await updateDoc(doc(db, 'workspaces', wsId, 'notifications', nId), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchAuditLogs(wsId: string): Promise<AuditLogEntry[]> {
  const path = `workspaces/${wsId}/auditLogs`;
  try {
    const q = query(
      collection(db, 'workspaces', wsId, 'auditLogs'),
      where('workspaceId', '==', wsId),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: String(data.id),
          workspaceId: String(data.workspaceId),
          actorUid: String(data.actorUid),
          ...(data.actorEmail ? { actorEmail: String(data.actorEmail) } : {}),
          actorRole: data.actorRole as WorkspaceRole,
          action: data.action as AuditAction,
          ...(data.targetType ? { targetType: String(data.targetType) } : {}),
          ...(data.targetId ? { targetId: String(data.targetId) } : {}),
          summary: String(data.summary ?? ''),
          ...(data.safeMeta ? { safeMeta: data.safeMeta } : {}),
          timestamp: toIsoString(data.timestamp),
        } as AuditLogEntry;
      })
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function logAuditEvent(
  wsId: string,
  actor: { uid: string; email?: string | null; role: WorkspaceRole },
  action: AuditAction,
  targetType: string | undefined,
  targetId: string | undefined,
  summary: string,
  safeMeta?: Record<string, string | number | boolean>
): Promise<void> {
  const safeWsId = sanitizeId(wsId, 'ws');
  const id = `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const path = `workspaces/${safeWsId}/auditLogs/${id}`;
  try {
    await setDoc(
      doc(db, 'workspaces', safeWsId, 'auditLogs', id),
      buildAuditLogPayload({
        id,
        workspaceId: safeWsId,
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action,
        targetType,
        targetId,
        summary,
        safeMeta,
        timestamp: serverTimestamp(),
      })
    );
  } catch (error) {
    // Do not break user flows if audit write fails, but record structured context
    console.error('Audit log write skipped:', path, error instanceof Error ? error.message : String(error));
  }
}

/**
 * Explicit user-triggered provisioning & import of records into a multi-tenant workspace.
 */
export async function migrateRecordsToMultiTenantWorkspace(
  user: User,
  workspace: Workspace,
  records: {
    vendors: Vendor[];
    documents: FinancialDocument[];
    activities?: ActivityEvent[];
    notifications?: NotificationItem[];
    settings?: AppSettings;
  },
  onProgress?: (progress: MigrationProgress) => void
): Promise<MigrationProgress> {
  const uid = sanitizeId(user.uid, 'usr');
  const wsId = sanitizeId(workspace.id, 'ws');
  const activities = records.activities ?? [];
  const notifications = records.notifications ?? [];
  const total =
    1 +
    records.vendors.length +
    records.documents.length +
    activities.length +
    notifications.length +
    (records.settings ? 1 : 0);

  const progress: MigrationProgress = {
    total,
    completed: 0,
    failed: 0,
    stage: 'Creating workspace…',
    errors: [],
  };
  const report = () => onProgress?.({ ...progress, errors: [...progress.errors] });
  report();

  try {
    await createMultiTenantWorkspace(user, { ...workspace, id: wsId });
    progress.completed += 1;
    report();
  } catch (e) {
    progress.failed += 1;
    progress.errors.push(`Workspace: ${e instanceof Error ? e.message : String(e)}`);
    report();
    return progress;
  }

  progress.stage = 'Saving vendors…';
  report();
  for (const vendor of records.vendors) {
    try {
      await saveVendorToFirestore(wsId, uid, vendor);
      progress.completed += 1;
    } catch (e) {
      progress.failed += 1;
      progress.errors.push(`Vendor ${vendor.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
    report();
  }

  progress.stage = 'Saving documents & line items…';
  report();
  for (const d of records.documents) {
    try {
      await createDocumentWithChildren(wsId, uid, { ...d, workspaceId: wsId });
      progress.completed += 1;
    } catch (e) {
      progress.failed += 1;
      progress.errors.push(`Document ${d.fileName}: ${e instanceof Error ? e.message : String(e)}`);
    }
    report();
  }

  progress.stage = 'Saving activity history…';
  report();
  for (const act of activities) {
    try {
      await addActivityToFirestore(wsId, uid, { ...act, workspaceId: wsId });
      progress.completed += 1;
    } catch (e) {
      progress.failed += 1;
      progress.errors.push(`Activity ${act.title}: ${e instanceof Error ? e.message : String(e)}`);
    }
    report();
  }

  progress.stage = 'Saving notifications…';
  report();
  for (const ntf of notifications) {
    const nId = sanitizeId(ntf.id, 'ntf');
    try {
      await setDoc(
        doc(db, 'workspaces', wsId, 'notifications', nId),
        buildNotificationPayload({ ...ntf, id: nId }, wsId, serverTimestamp())
      );
      progress.completed += 1;
    } catch (e) {
      progress.failed += 1;
      progress.errors.push(`Notification ${ntf.title}: ${e instanceof Error ? e.message : String(e)}`);
    }
    report();
  }

  if (records.settings) {
    progress.stage = 'Saving preferences…';
    report();
    try {
      await saveSettingsToFirestore(uid, records.settings);
      progress.completed += 1;
    } catch (e) {
      progress.failed += 1;
      progress.errors.push(`Settings: ${e instanceof Error ? e.message : String(e)}`);
    }
    report();
  }

  progress.stage = progress.failed === 0 ? 'Sync complete' : 'Sync completed with errors';
  report();
  return progress;
}

export async function seedDemoWorkspaceInFirestore(
  user: User,
  onProgress?: (progress: MigrationProgress) => void
): Promise<MigrationProgress> {
  const wsId = `ws-${sanitizeId(user.uid.slice(0, 10), 'usr')}-demo`;
  const ws: Workspace = {
    ...DEFAULT_WORKSPACES[0],
    id: wsId,
  };
  return migrateRecordsToMultiTenantWorkspace(
    user,
    ws,
    {
      vendors: DEMO_VENDORS,
      documents: DEMO_DOCUMENTS,
      activities: DEMO_ACTIVITIES,
      notifications: DEMO_NOTIFICATIONS,
      settings: DEFAULT_SETTINGS,
    },
    onProgress
  );
}
