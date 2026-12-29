import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useMemo } from 'react';
import {
  DEFAULT_SETTINGS,
  DEFAULT_WORKSPACES,
} from '../data/demoData';
import { databaseService } from '../services/databaseService';
import {
  detectDuplicatePairs,
  detectDuplicates,
} from '../services/duplicateDetectionService';
import {
  detectSpendingAnomalies,
  generateSmartNotifications,
} from '../services/financialIntelligenceService';
import {
  acceptWorkspaceInvitation,
  addActivityToFirestore,
  createDocumentWithChildren,
  createMultiTenantWorkspace,
  createWorkspaceInvitation,
  deleteDocumentFromFirestore,
  deleteVendorFromFirestore,
  deleteWorkspaceSafely,
  fetchAuditLogs,
  fetchDocumentLineItems,
  fetchWorkspaceInvitations,
  fetchWorkspaceMembers,
  loadWorkspaceBundle,
  logAuditEvent,
  markNotificationReadInFirestore,
  migrateRecordsToMultiTenantWorkspace,
  removeWorkspaceMember,
  revokeWorkspaceInvitation,
  saveSettingsToFirestore,
  saveVendorToFirestore,
  seedDemoWorkspaceInFirestore,
  submitAccountDeletionRequest,
  updateDocumentInFirestore,
  updateMemberRole,
  updateWorkspaceSettings,
  type MigrationProgress,
} from '../services/firestoreRepository';
import { fetchAiBackendHealth } from '../services/geminiService';
import { hasPermission } from '../services/permissions';
import {
  ActivityEvent,
  AiBackendHealth,
  AppSettings,
  AuditAction,
  AuditLogEntry,
  DuplicateMatch,
  ExpenseCategory,
  FinancialDocument,
  NotificationItem,
  RouteId,
  ScanQueueItem,
  Vendor,
  Workspace,
  WorkspaceInvitation,
  WorkspaceMember,
  WorkspaceMode,
  WorkspaceRole,
} from '../types';
import type { AssistantMessage } from '../types/intelligence';
import { useAuth } from './useAuth';
import { useToast } from './useToast';

interface AppStateContextValue {
  activeRoute: RouteId;
  navigate: (route: RouteId, options?: { documentId?: string; vendorId?: string }) => void;
  selectedDocumentId: string | null;
  setSelectedDocumentId: (id: string | null) => void;
  selectedVendorId: string | null;
  setSelectedVendorId: (id: string | null) => void;
  extractionBatchIds: string[];
  setExtractionBatchIds: (ids: string[]) => void;

  storageMode: 'local_demo_storage' | 'cloud_firestore';
  hasCloudWorkspace: boolean;
  cloudLoading: boolean;
  reloadFromCloud: () => Promise<void>;
  migrateLocalToCloud: (onProgress?: (p: MigrationProgress) => void) => Promise<MigrationProgress>;
  seedSampleDataToCloud: (onProgress?: (p: MigrationProgress) => void) => Promise<MigrationProgress>;

  aiHealth: AiBackendHealth;
  refreshAiHealth: () => Promise<AiBackendHealth>;
  registerUploadedFile: (documentId: string, file: File) => void;
  getUploadedFile: (documentId: string) => File | undefined;
  checkDuplicates: (candidate: {
    id?: string;
    documentHash?: string;
    vendorName: string;
    invoiceNumber: string;
    invoiceDate: string;
    totalAmount: number;
    currency: string;
  }) => DuplicateMatch[];

  workspaces: Workspace[];
  activeWorkspace: Workspace;
  currentRole: WorkspaceRole | null;
  members: WorkspaceMember[];
  invitations: WorkspaceInvitation[];
  auditLogs: AuditLogEntry[];
  switchWorkspace: (workspaceId: string) => void;
  createWorkspace: (name: string, mode: WorkspaceMode) => Promise<Workspace | null>;
  updateWorkspace: (patch: Partial<Workspace>) => void;
  deleteActiveWorkspace: () => Promise<boolean>;

  inviteMember: (
    email: string,
    role: Exclude<WorkspaceRole, 'Owner'>,
    expiresInDays: number
  ) => Promise<{ invitationId: string; rawToken: string; expiresAt: string } | null>;
  revokeInvite: (inviteId: string) => Promise<void>;
  acceptInvite: (wsId: string, inviteId: string, rawToken: string) => Promise<void>;
  changeMemberRole: (memberUid: string, newRole: Exclude<WorkspaceRole, 'Owner'>) => Promise<void>;
  removeMember: (memberUid: string) => Promise<void>;
  refreshAuditLogs: () => Promise<void>;
  refreshTeamData: () => Promise<void>;
  recordAuditEvent: (
    action: AuditAction,
    summary: string,
    targetType?: string,
    targetId?: string,
    safeMeta?: Record<string, string | number | boolean>
  ) => Promise<void>;
  requestAccountDeletion: (reason: string) => Promise<boolean>;

  documents: FinancialDocument[];
  addDocument: (doc: FinancialDocument) => void;
  updateDocument: (id: string, patch: Partial<FinancialDocument>) => void;
  confirmDocumentCategory: (
    id: string,
    category: ExpenseCategory,
    confidence: number,
    reason: string
  ) => void;
  deleteDocument: (id: string) => void;

  vendors: Vendor[];
  addVendor: (vendor: Vendor) => void;
  updateVendor: (id: string, patch: Partial<Vendor>) => void;
  deleteVendor: (id: string) => void;

  activities: ActivityEvent[];
  logActivity: (event: Omit<ActivityEvent, 'id' | 'workspaceId' | 'timestamp'>) => void;

  notifications: NotificationItem[];
  markAllNotificationsRead: () => void;
  markNotificationRead: (id: string) => void;

  assistantMessages: AssistantMessage[];
  setAssistantMessages: React.Dispatch<React.SetStateAction<AssistantMessage[]>>;

  settings: AppSettings;
  updateSettings: (patch: Partial<AppSettings>) => void;

  scanQueue: ScanQueueItem[];
  setScanQueue: React.Dispatch<React.SetStateAction<ScanQueueItem[]>>;

  globalSearch: string;
  setGlobalSearch: (q: string) => void;

  resetDemoData: () => void;
}

const EMPTY_WORKSPACE: Workspace = {
  id: 'ws-personal-setup',
  name: 'Personal Workspace',
  mode: 'individual',
  planName: 'Starter',
  planPriceLabel: 'USD 0 / month',
  monthlyDocsLimit: 100,
  exchangeRateUsdToLkr: 300,
  currentRole: 'Owner',
};

const AppStateContext = createContext<AppStateContextValue | null>(null);

export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const { pushToast } = useToast();
  const { user, authReady } = useAuth();

  const [activeRoute, setActiveRoute] = useState<RouteId>('overview');
  const [selectedDocumentId, setSelectedDocumentId] = useState<string | null>(null);
  const [selectedVendorId, setSelectedVendorId] = useState<string | null>(null);
  const [extractionBatchIds, setExtractionBatchIds] = useState<string[]>([]);
  const [globalSearch, setGlobalSearch] = useState('');

  const [storageMode, setStorageMode] = useState<'local_demo_storage' | 'cloud_firestore'>(
    'local_demo_storage'
  );
  const [hasCloudWorkspace, setHasCloudWorkspace] = useState(false);
  const [cloudLoading, setCloudLoading] = useState(false);

  const [aiHealth, setAiHealth] = useState<AiBackendHealth>({
    status: 'offline',
    geminiConfigured: false,
    model: 'gemini-helium',
    maxUploadMb: 10,
    supportedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
  });

  // In-memory map of original File binaries for reprocessing (never persisted to browser storage or Firestore)
  const uploadedFilesRef = useRef<Map<string, File>>(new Map());
  const hydratedLineItemsRef = useRef<Set<string>>(new Set());
  const settingsSaveTimerRef = useRef<number | null>(null);
  const workspaceSaveTimerRef = useRef<number | null>(null);

  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspace, setActiveWorkspace] = useState<Workspace>(EMPTY_WORKSPACE);
  const [currentRole, setCurrentRole] = useState<WorkspaceRole | null>(null);
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [invitations, setInvitations] = useState<WorkspaceInvitation[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  const [documents, setDocuments] = useState<FinancialDocument[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [activities, setActivities] = useState<ActivityEvent[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [readSmartNotifIds, setReadSmartNotifIds] = useState<Set<string>>(() => new Set());
  const [assistantMessages, setAssistantMessages] = useState<AssistantMessage[]>([]);
  const [scanQueue, setScanQueue] = useState<ScanQueueItem[]>([]);

  const refreshAiHealth = useCallback(async () => {
    const next = await fetchAiBackendHealth();
    setAiHealth(next);
    return next;
  }, []);

  useEffect(() => {
    void refreshAiHealth();
  }, [refreshAiHealth]);

  const reportSyncError = useCallback(
    (action: string, error: unknown) => {
      const msg = error instanceof Error ? error.message : String(error);
      let description = 'Check your connection or permissions and try again.';
      if (msg.includes('Quota exceeded')) {
        description = 'Daily cloud database quota exceeded.';
      } else if (msg.includes('Missing or insufficient permissions')) {
        description = 'Your workspace role does not allow this action.';
      }
      pushToast({
        title: `Could not ${action}`,
        description,
        variant: 'error',
      });
    },
    [pushToast]
  );

  const buildActor = useCallback(() => {
    if (!user || !currentRole) return null;
    return {
      uid: user.uid,
      email: user.email,
      role: currentRole,
    };
  }, [user, currentRole]);

  const recordAuditEvent = useCallback(
    async (
      action: AuditAction,
      summary: string,
      targetType?: string,
      targetId?: string,
      safeMeta?: Record<string, string | number | boolean>
    ) => {
      const actor = buildActor();
      if (storageMode !== 'cloud_firestore' || !hasCloudWorkspace || !actor) return;
      await logAuditEvent(
        activeWorkspace.id,
        actor,
        action,
        targetType,
        targetId,
        summary,
        safeMeta
      );
      if (hasPermission(actor.role, 'audit.view')) {
        const refreshed = await fetchAuditLogs(activeWorkspace.id).catch(() => null);
        if (refreshed) setAuditLogs(refreshed);
      }
    },
    [buildActor, storageMode, hasCloudWorkspace, activeWorkspace.id]
  );

  const loadCloudWorkspace = useCallback(
    async (uid: string, preferredWorkspaceId?: string) => {
      setCloudLoading(true);
      try {
        hydratedLineItemsRef.current.clear();
        const bundle = await loadWorkspaceBundle(uid, preferredWorkspaceId);
        if (bundle.workspaces.length > 0 && bundle.activeWorkspace) {
          setWorkspaces(bundle.workspaces);
          setActiveWorkspace(bundle.activeWorkspace);
          setCurrentRole(bundle.currentRole ?? 'Viewer');
          setMembers(bundle.members);
          setInvitations(bundle.invitations);
          setVendors(bundle.vendors);
          setDocuments(bundle.documents);
          setActivities(bundle.activities);
          setNotifications(bundle.notifications);
          setAuditLogs(bundle.auditLogs);
          setHasCloudWorkspace(true);
          setStorageMode('cloud_firestore');
          setSelectedDocumentId(bundle.documents[0]?.id ?? null);
          setSettings({
            ...(bundle.settings ?? DEFAULT_SETTINGS),
            userProfile: {
              ...(bundle.settings?.userProfile ?? DEFAULT_SETTINGS.userProfile),
              id: uid,
              fullName:
                user?.displayName ||
                bundle.settings?.userProfile.fullName ||
                'Billwise User',
              email: user?.email || bundle.settings?.userProfile.email || '',
              avatarUrl:
                user?.photoURL ||
                bundle.settings?.userProfile.avatarUrl ||
                DEFAULT_SETTINGS.userProfile.avatarUrl,
            },
          });
        } else {
          // Authenticated user with zero workspaces yet — stay clean without auto-seeding
          setWorkspaces([]);
          setActiveWorkspace({
            ...EMPTY_WORKSPACE,
            id: `ws-${uid.slice(0, 10)}-main`,
            ownerId: uid,
            currentRole: 'Owner',
          });
          setCurrentRole(null);
          setMembers([]);
          setInvitations([]);
          setVendors([]);
          setDocuments([]);
          setActivities([]);
          setNotifications([]);
          setAuditLogs([]);
          setHasCloudWorkspace(false);
          setStorageMode('local_demo_storage');
          setSettings({
            ...(bundle.settings ?? DEFAULT_SETTINGS),
            userProfile: {
              ...(bundle.settings?.userProfile ?? DEFAULT_SETTINGS.userProfile),
              id: uid,
              fullName: user?.displayName || 'Billwise User',
              email: user?.email || '',
              avatarUrl: user?.photoURL || DEFAULT_SETTINGS.userProfile.avatarUrl,
            },
          });
        }
      } catch (err) {
        reportSyncError('load workspace', err);
      } finally {
        setCloudLoading(false);
      }
    },
    [reportSyncError, user?.displayName, user?.email, user?.photoURL]
  );

  useEffect(() => {
    if (!authReady) return;
    if (user) {
      void loadCloudWorkspace(user.uid);
    } else {
      // Wipe all tenant data from memory on sign-out so no records bleed between accounts
      if (settingsSaveTimerRef.current) window.clearTimeout(settingsSaveTimerRef.current);
      if (workspaceSaveTimerRef.current) window.clearTimeout(workspaceSaveTimerRef.current);
      uploadedFilesRef.current.clear();
      hydratedLineItemsRef.current.clear();
      setStorageMode('local_demo_storage');
      setHasCloudWorkspace(false);
      setWorkspaces([]);
      setActiveWorkspace(EMPTY_WORKSPACE);
      setCurrentRole(null);
      setMembers([]);
      setInvitations([]);
      setAuditLogs([]);
      setDocuments([]);
      setVendors([]);
      setActivities([]);
      setNotifications([]);
      setReadSmartNotifIds(new Set());
      setAssistantMessages([]);
      setScanQueue([]);
      setSelectedDocumentId(null);
      setSelectedVendorId(null);
      setActiveRoute('overview');
    }
    // Re-run only when authenticated identity changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user?.uid]);

  // Lazy-load line items subcollection when viewing a cloud document
  useEffect(() => {
    if (storageMode !== 'cloud_firestore' || !hasCloudWorkspace || !user || !selectedDocumentId) return;
    if (hydratedLineItemsRef.current.has(selectedDocumentId)) return;
    const target = documents.find((d) => d.id === selectedDocumentId);
    if (!target || target.lineItems.length > 0) return;

    hydratedLineItemsRef.current.add(selectedDocumentId);
    void fetchDocumentLineItems(activeWorkspace.id, selectedDocumentId)
      .then((items) => {
        if (items.length === 0) return;
        setDocuments((prev) =>
          prev.map((d) => (d.id === selectedDocumentId ? { ...d, lineItems: items } : d))
        );
      })
      .catch(() => {
        hydratedLineItemsRef.current.delete(selectedDocumentId);
      });
  }, [storageMode, hasCloudWorkspace, user, selectedDocumentId, activeWorkspace.id, documents]);

  const reloadFromCloud = useCallback(async () => {
    if (!user) return;
    await loadCloudWorkspace(user.uid, hasCloudWorkspace ? activeWorkspace.id : undefined);
  }, [user, hasCloudWorkspace, activeWorkspace.id, loadCloudWorkspace]);

  const refreshTeamData = useCallback(async () => {
    if (!hasCloudWorkspace || storageMode !== 'cloud_firestore') return;
    try {
      const nextMembers = await fetchWorkspaceMembers(activeWorkspace.id);
      setMembers(nextMembers);
      if (hasPermission(currentRole, 'members.invite')) {
        const nextInvites = await fetchWorkspaceInvitations(activeWorkspace.id);
        setInvitations(nextInvites);
      }
    } catch (err) {
      reportSyncError('refresh team members', err);
    }
  }, [hasCloudWorkspace, storageMode, activeWorkspace.id, currentRole, reportSyncError]);

  const refreshAuditLogs = useCallback(async () => {
    if (!hasCloudWorkspace || storageMode !== 'cloud_firestore' || !hasPermission(currentRole, 'audit.view')) {
      return;
    }
    try {
      const nextLogs = await fetchAuditLogs(activeWorkspace.id);
      setAuditLogs(nextLogs);
    } catch (err) {
      reportSyncError('load audit logs', err);
    }
  }, [hasCloudWorkspace, storageMode, currentRole, activeWorkspace.id, reportSyncError]);

  const createWorkspace = useCallback(
    async (name: string, mode: WorkspaceMode): Promise<Workspace | null> => {
      if (!user) return null;
      const trimmed = name.trim();
      if (!trimmed) {
        pushToast({ title: 'Workspace name required', variant: 'warning' });
        return null;
      }
      const wsId = `ws-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const candidate: Workspace = {
        id: wsId,
        name: trimmed.slice(0, 120),
        mode,
        planName: mode === 'business' ? 'Growth' : 'Starter',
        planPriceLabel: mode === 'business' ? 'USD 49 / month' : 'USD 12 / month',
        monthlyDocsLimit: mode === 'business' ? 500 : 100,
        exchangeRateUsdToLkr: 300,
      };
      try {
        const created = await createMultiTenantWorkspace(user, candidate);
        await loadCloudWorkspace(user.uid, created.id);
        pushToast({
          title: `Created "${created.name}"`,
          description: `${mode === 'business' ? 'Business' : 'Individual'} workspace is ready.`,
          variant: 'success',
        });
        return created;
      } catch (err) {
        reportSyncError('create workspace', err);
        return null;
      }
    },
    [user, loadCloudWorkspace, pushToast, reportSyncError]
  );

  const deleteActiveWorkspace = useCallback(async (): Promise<boolean> => {
    if (!user || !hasCloudWorkspace) return false;
    if (!hasPermission(currentRole, 'workspace.delete')) {
      pushToast({ title: 'Only workspace owners can delete a workspace.', variant: 'error' });
      return false;
    }
    try {
      await deleteWorkspaceSafely(activeWorkspace.id, user.uid);
      pushToast({
        title: 'Workspace deleted',
        description: `"${activeWorkspace.name}" and its records were removed.`,
        variant: 'success',
      });
      await loadCloudWorkspace(user.uid);
      setActiveRoute('overview');
      return true;
    } catch (err) {
      reportSyncError('delete workspace', err);
      return false;
    }
  }, [user, hasCloudWorkspace, currentRole, activeWorkspace.id, activeWorkspace.name, pushToast, loadCloudWorkspace, reportSyncError]);

  const inviteMember = useCallback(
    async (email: string, role: Exclude<WorkspaceRole, 'Owner'>, expiresInDays: number) => {
      const actor = buildActor();
      if (!hasCloudWorkspace || !actor || !hasPermission(actor.role, 'members.invite')) {
        pushToast({ title: 'Permission denied', description: 'You cannot invite members.', variant: 'error' });
        return null;
      }
      try {
        const result = await createWorkspaceInvitation(
          activeWorkspace.id,
          email,
          role,
          expiresInDays,
          actor
        );
        await refreshTeamData();
        return result;
      } catch (err) {
        reportSyncError('create invitation', err);
        return null;
      }
    },
    [buildActor, hasCloudWorkspace, activeWorkspace.id, refreshTeamData, pushToast, reportSyncError]
  );

  const revokeInvite = useCallback(
    async (inviteId: string) => {
      const actor = buildActor();
      if (!hasCloudWorkspace || !actor || !hasPermission(actor.role, 'members.invite')) return;
      try {
        await revokeWorkspaceInvitation(activeWorkspace.id, inviteId, actor);
        await refreshTeamData();
        pushToast({ title: 'Invitation revoked', variant: 'info' });
      } catch (err) {
        reportSyncError('revoke invitation', err);
      }
    },
    [buildActor, hasCloudWorkspace, activeWorkspace.id, refreshTeamData, pushToast, reportSyncError]
  );

  const acceptInvite = useCallback(
    async (wsId: string, inviteId: string, rawToken: string) => {
      if (!user) return;
      await acceptWorkspaceInvitation(wsId, inviteId, rawToken, user);
      await loadCloudWorkspace(user.uid, wsId);
      pushToast({ title: 'Joined workspace', description: 'Your role has been activated.', variant: 'success' });
    },
    [user, loadCloudWorkspace, pushToast]
  );

  const changeMemberRole = useCallback(
    async (memberUid: string, newRole: Exclude<WorkspaceRole, 'Owner'>) => {
      const actor = buildActor();
      if (!hasCloudWorkspace || !actor || !hasPermission(actor.role, 'members.change_role')) return;
      try {
        await updateMemberRole(activeWorkspace.id, memberUid, newRole, actor);
        await refreshTeamData();
        pushToast({ title: `Role updated to ${newRole}`, variant: 'success' });
      } catch (err) {
        reportSyncError('update member role', err);
      }
    },
    [buildActor, hasCloudWorkspace, activeWorkspace.id, refreshTeamData, pushToast, reportSyncError]
  );

  const removeMember = useCallback(
    async (memberUid: string) => {
      const actor = buildActor();
      if (!hasCloudWorkspace || !actor || !hasPermission(actor.role, 'members.remove')) return;
      try {
        await removeWorkspaceMember(activeWorkspace.id, memberUid, actor);
        await refreshTeamData();
        pushToast({ title: 'Member removed', variant: 'info' });
      } catch (err) {
        reportSyncError('remove member', err);
      }
    },
    [buildActor, hasCloudWorkspace, activeWorkspace.id, refreshTeamData, pushToast, reportSyncError]
  );

  const requestAccountDeletion = useCallback(
    async (reason: string): Promise<boolean> => {
      if (!user) return false;
      try {
        await submitAccountDeletionRequest(user.uid, reason);
        await recordAuditEvent('account_deletion_requested', 'Submitted account deletion request.', 'user', user.uid);
        pushToast({
          title: 'Deletion request submitted',
          description: 'Your request has been logged for processing.',
          variant: 'success',
        });
        return true;
      } catch (err) {
        reportSyncError('submit deletion request', err);
        return false;
      }
    },
    [user, recordAuditEvent, pushToast, reportSyncError]
  );

  const migrateLocalToCloud = useCallback(
    async (onProgress?: (p: MigrationProgress) => void): Promise<MigrationProgress> => {
      if (!user) {
        return { total: 0, completed: 0, failed: 1, stage: 'Sign in required', errors: ['Please sign in with Google first.'] };
      }
      const localDocs = databaseService.loadDocuments() ?? [];
      const localVendors = databaseService.loadVendors() ?? [];
      const localSettings = databaseService.loadSettings() ?? settings;
      const localWs = databaseService.loadWorkspace() ?? {
        ...DEFAULT_WORKSPACES[0],
        id: `ws-${user.uid.slice(0, 10)}-migrated`,
      };

      const targetWs: Workspace = hasCloudWorkspace
        ? activeWorkspace
        : { ...localWs, id: `ws-${user.uid.slice(0, 10)}-migrated` };

      const result = await migrateRecordsToMultiTenantWorkspace(
        user,
        targetWs,
        {
          vendors: localVendors,
          documents: localDocs,
          activities,
          notifications,
          settings: localSettings,
        },
        onProgress
      );

      if (result.completed > 0) {
        databaseService.clearDemoOverrides();
        await loadCloudWorkspace(user.uid, targetWs.id);
      }
      return result;
    },
    [user, hasCloudWorkspace, activeWorkspace, settings, activities, notifications, loadCloudWorkspace]
  );

  const seedSampleDataToCloud = useCallback(
    async (onProgress?: (p: MigrationProgress) => void): Promise<MigrationProgress> => {
      if (!user) {
        return { total: 0, completed: 0, failed: 1, stage: 'Sign in required', errors: ['Please sign in with Google first.'] };
      }
      const result = await seedDemoWorkspaceInFirestore(user, onProgress);
      if (result.completed > 0) {
        const wsId = `ws-${user.uid.slice(0, 10).replace(/[^a-zA-Z0-9_-]/g, '')}-demo`;
        await loadCloudWorkspace(user.uid, wsId);
      }
      return result;
    },
    [user, loadCloudWorkspace]
  );

  const registerUploadedFile = useCallback((documentId: string, file: File) => {
    uploadedFilesRef.current.set(documentId, file);
  }, []);

  const getUploadedFile = useCallback((documentId: string) => {
    return uploadedFilesRef.current.get(documentId);
  }, []);

  const checkDuplicates = useCallback(
    (candidate: {
      id?: string;
      documentHash?: string;
      vendorName: string;
      invoiceNumber: string;
      invoiceDate: string;
      totalAmount: number;
      currency: string;
    }) => detectDuplicates(candidate, documents),
    [documents]
  );

  const navigate = useCallback(
    (route: RouteId, options?: { documentId?: string; vendorId?: string }) => {
      if (options?.documentId) {
        setSelectedDocumentId(options.documentId);
      }
      if (options?.vendorId !== undefined) {
        setSelectedVendorId(options.vendorId);
      } else if (route !== 'vendors') {
        setSelectedVendorId(null);
      }
      setActiveRoute(route);
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    []
  );

  const logActivity = useCallback(
    (event: Omit<ActivityEvent, 'id' | 'workspaceId' | 'timestamp'>) => {
      const nextEvent: ActivityEvent = {
        ...event,
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        workspaceId: activeWorkspace.id,
        timestamp: new Date().toISOString(),
      };
      setActivities((prev) => [nextEvent, ...prev]);
      if (storageMode === 'cloud_firestore' && hasCloudWorkspace && user && currentRole !== 'Viewer') {
        void addActivityToFirestore(activeWorkspace.id, user.uid, nextEvent).catch(() => {});
      }
    },
    [activeWorkspace.id, storageMode, hasCloudWorkspace, user, currentRole]
  );

  const addDocument = useCallback(
    (doc: FinancialDocument) => {
      if (!hasCloudWorkspace) {
        pushToast({ title: 'Create a workspace first', description: 'Create a workspace in Settings or the sidebar to save documents.', variant: 'warning' });
        return;
      }
      if (!hasPermission(currentRole, 'documents.upload')) {
        pushToast({ title: 'Permission denied', description: 'Your role has read-only access.', variant: 'error' });
        return;
      }
      const scopedDoc: FinancialDocument = { ...doc, workspaceId: activeWorkspace.id };
      setDocuments((prev) => [scopedDoc, ...prev]);
      if (storageMode === 'cloud_firestore' && user) {
        void createDocumentWithChildren(activeWorkspace.id, user.uid, scopedDoc).catch((err) => {
          reportSyncError('save document', err);
        });
      }
      void recordAuditEvent(
        scopedDoc.extractionSource === 'gemini_api' ? 'document_extracted' : 'document_uploaded',
        `${scopedDoc.vendorName || scopedDoc.fileName} (${scopedDoc.currency} ${scopedDoc.totalAmount}) added.`,
        'document',
        scopedDoc.id,
        { documentType: scopedDoc.documentType, currency: scopedDoc.currency }
      );
      logActivity({
        title:
          scopedDoc.extractionSource === 'gemini_api'
            ? `Extracted ${scopedDoc.documentType}`
            : scopedDoc.documentType === 'invoice'
              ? 'Invoice added'
              : 'Receipt added',
        description: `${scopedDoc.vendorName || scopedDoc.fileName} (${scopedDoc.currency} ${scopedDoc.totalAmount.toLocaleString()}) added for review.`,
        type: 'upload',
        documentId: scopedDoc.id,
      });
    },
    [hasCloudWorkspace, currentRole, activeWorkspace.id, storageMode, user, pushToast, reportSyncError, recordAuditEvent, logActivity]
  );

  const updateDocument = useCallback(
    (id: string, patch: Partial<FinancialDocument>) => {
      if (!hasCloudWorkspace || !user) return;
      const canVerify = hasPermission(currentRole, 'documents.verify');
      const isVerifyAttempt = Object.prototype.hasOwnProperty.call(patch, 'verified');
      if (isVerifyAttempt && !canVerify) {
        pushToast({ title: 'Permission denied', description: 'Only Owner, Admin, or Accountant can verify records.', variant: 'error' });
        return;
      }
      if (!hasPermission(currentRole, 'documents.edit_own')) {
        pushToast({ title: 'Permission denied', description: 'Your role has read-only access.', variant: 'error' });
        return;
      }

      let merged: FinancialDocument | null = null;
      setDocuments((prev) =>
        prev.map((d) => {
          if (d.id !== id) return d;
          merged = { ...d, ...patch, updatedAt: new Date().toISOString() };
          return merged;
        })
      );
      if (storageMode === 'cloud_firestore' && merged) {
        const replaceLineItems = Object.prototype.hasOwnProperty.call(patch, 'lineItems');
        const verifiedByUid = patch.verified ? user.uid : undefined;
        void updateDocumentInFirestore(
          activeWorkspace.id,
          user.uid,
          id,
          merged,
          replaceLineItems,
          verifiedByUid
        ).catch((err) => reportSyncError('update document', err));
        void recordAuditEvent(
          patch.verified ? 'document_verified' : 'document_updated',
          patch.verified ? `Verified document ${id}.` : `Updated document ${id}.`,
          'document',
          id
        );
      }
    },
    [hasCloudWorkspace, user, currentRole, storageMode, activeWorkspace.id, pushToast, reportSyncError, recordAuditEvent]
  );

  const confirmDocumentCategory = useCallback(
    (id: string, category: ExpenseCategory, confidence: number, reason: string) => {
      updateDocument(id, {
        expenseCategory: category,
        categoryConfirmed: true,
        suggestedCategory: category,
        suggestedCategoryConfidence: Math.round(Math.min(100, Math.max(0, confidence))),
        suggestedCategoryReason: reason.slice(0, 300),
      });
      void recordAuditEvent(
        'document_updated',
        `Confirmed category "${category}" for document ${id}.`,
        'document',
        id,
        { category }
      );
    },
    [updateDocument, recordAuditEvent]
  );

  const deleteDocument = useCallback(
    (id: string) => {
      if (!hasPermission(currentRole, 'documents.delete')) {
        pushToast({ title: 'Permission denied', description: 'Only Owner, Admin, or Accountant can delete documents.', variant: 'error' });
        return;
      }
      const target = documents.find((d) => d.id === id);
      uploadedFilesRef.current.delete(id);
      hydratedLineItemsRef.current.delete(id);
      setDocuments((prev) => prev.filter((d) => d.id !== id));
      if (selectedDocumentId === id) setSelectedDocumentId(null);
      if (storageMode === 'cloud_firestore' && user) {
        void deleteDocumentFromFirestore(activeWorkspace.id, id).catch((err) =>
          reportSyncError('delete document', err)
        );
        void recordAuditEvent(
          'document_deleted',
          `Deleted document "${target?.fileName || id}".`,
          'document',
          id
        );
      }
      if (target) {
        logActivity({
          title: 'Document deleted',
          description: `${target.fileName} removed from workspace.`,
          type: 'error',
        });
      }
    },
    [currentRole, documents, selectedDocumentId, storageMode, user, activeWorkspace.id, pushToast, reportSyncError, recordAuditEvent, logActivity]
  );

  const addVendor = useCallback(
    (vendor: Vendor) => {
      if (!hasCloudWorkspace || !hasPermission(currentRole, 'vendors.manage')) {
        pushToast({ title: 'Permission denied', description: 'Only Owner, Admin, or Accountant can manage vendors.', variant: 'error' });
        return;
      }
      const scopedVendor: Vendor = { ...vendor, workspaceId: activeWorkspace.id };
      setVendors((prev) => [scopedVendor, ...prev]);
      if (storageMode === 'cloud_firestore' && user) {
        void saveVendorToFirestore(activeWorkspace.id, user.uid, scopedVendor).catch((err) =>
          reportSyncError('save vendor', err)
        );
        void recordAuditEvent('vendor_updated', `Created vendor "${scopedVendor.name}".`, 'vendor', scopedVendor.id);
      }
      logActivity({
        title: 'Vendor created',
        description: `${scopedVendor.name} added to vendor directory.`,
        type: 'upload',
      });
    },
    [hasCloudWorkspace, currentRole, activeWorkspace.id, storageMode, user, pushToast, reportSyncError, recordAuditEvent, logActivity]
  );

  const updateVendor = useCallback(
    (id: string, patch: Partial<Vendor>) => {
      if (!hasCloudWorkspace || !hasPermission(currentRole, 'vendors.manage')) {
        pushToast({ title: 'Permission denied', description: 'Only Owner, Admin, or Accountant can edit vendors.', variant: 'error' });
        return;
      }
      let merged: Vendor | null = null;
      setVendors((prev) =>
        prev.map((v) => {
          if (v.id !== id) return v;
          merged = { ...v, ...patch };
          return merged;
        })
      );
      if (storageMode === 'cloud_firestore' && user && merged) {
        void saveVendorToFirestore(activeWorkspace.id, user.uid, merged).catch((err) =>
          reportSyncError('update vendor', err)
        );
        void recordAuditEvent('vendor_updated', `Updated vendor ${id}.`, 'vendor', id);
      }
    },
    [hasCloudWorkspace, currentRole, storageMode, user, activeWorkspace.id, pushToast, reportSyncError, recordAuditEvent]
  );

  const deleteVendor = useCallback(
    (id: string) => {
      if (!hasPermission(currentRole, 'vendors.manage')) {
        pushToast({ title: 'Permission denied', description: 'Only Owner, Admin, or Accountant can delete vendors.', variant: 'error' });
        return;
      }
      setVendors((prev) => prev.filter((v) => v.id !== id));
      if (selectedVendorId === id) setSelectedVendorId(null);
      if (storageMode === 'cloud_firestore' && user) {
        void deleteVendorFromFirestore(activeWorkspace.id, id).catch((err) =>
          reportSyncError('delete vendor', err)
        );
        void recordAuditEvent('vendor_updated', `Deleted vendor ${id}.`, 'vendor', id);
      }
    },
    [currentRole, selectedVendorId, storageMode, user, activeWorkspace.id, pushToast, reportSyncError, recordAuditEvent]
  );

  const switchWorkspace = useCallback(
    (workspaceId: string) => {
      const next = workspaces.find((w) => w.id === workspaceId);
      if (!next || !user) return;
      setActiveWorkspace(next);
      void loadCloudWorkspace(user.uid, next.id);
      pushToast({
        title: `Switched to ${next.name}`,
        description: `${next.mode === 'business' ? 'Business' : 'Individual'} workspace active.`,
        variant: 'info',
      });
    },
    [workspaces, user, loadCloudWorkspace, pushToast]
  );

  const updateWorkspace = useCallback(
    (patch: Partial<Workspace>) => {
      if (!hasPermission(currentRole, 'workspace.manage')) {
        pushToast({ title: 'Only workspace owners can modify workspace settings.', variant: 'error' });
        return;
      }
      setActiveWorkspace((prev) => {
        const next = { ...prev, ...patch };
        const actor = buildActor();
        if (storageMode === 'cloud_firestore' && hasCloudWorkspace && actor) {
          if (workspaceSaveTimerRef.current) window.clearTimeout(workspaceSaveTimerRef.current);
          workspaceSaveTimerRef.current = window.setTimeout(() => {
            void updateWorkspaceSettings(next.id, actor, {
              name: next.name,
              mode: next.mode,
              exchangeRateUsdToLkr: next.exchangeRateUsdToLkr,
            }).catch((err) => reportSyncError('save workspace settings', err));
          }, 900);
        }
        return next;
      });
    },
    [currentRole, buildActor, storageMode, hasCloudWorkspace, pushToast, reportSyncError]
  );

  const updateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        if (user) {
          if (settingsSaveTimerRef.current) window.clearTimeout(settingsSaveTimerRef.current);
          settingsSaveTimerRef.current = window.setTimeout(() => {
            void saveSettingsToFirestore(user.uid, next).catch((err) =>
              reportSyncError('save preferences', err)
            );
          }, 900);
        }
        return next;
      });
    },
    [user, reportSyncError]
  );

  const mergedNotifications = useMemo<NotificationItem[]>(() => {
    if (documents.length === 0) return notifications;
    const anomalies = detectSpendingAnomalies(documents);
    const dupPairs = detectDuplicatePairs(documents);
    const smartItems = generateSmartNotifications(documents, anomalies, dupPairs).map((item) => ({
      ...item,
      workspaceId: activeWorkspace.id,
      read: readSmartNotifIds.has(item.id),
    }));
    const existingIds = new Set(notifications.map((n) => n.id));
    const uniqueSmart = smartItems.filter((item) => !existingIds.has(item.id));
    return [...uniqueSmart, ...notifications].slice(0, 30);
  }, [documents, notifications, activeWorkspace.id, readSmartNotifIds]);

  const markAllNotificationsRead = useCallback(() => {
    setReadSmartNotifIds((prev) => {
      const next = new Set(prev);
      mergedNotifications.forEach((n) => {
        if (n.id.startsWith('smart-')) next.add(n.id);
      });
      return next;
    });
    setNotifications((prev) => {
      const unread = prev.filter((n) => !n.read);
      if (storageMode === 'cloud_firestore' && hasCloudWorkspace && user && currentRole !== 'Viewer') {
        unread.forEach((n) => {
          void markNotificationReadInFirestore(activeWorkspace.id, n.id).catch(() => {});
        });
      }
      return prev.map((n) => ({ ...n, read: true }));
    });
  }, [mergedNotifications, storageMode, hasCloudWorkspace, user, currentRole, activeWorkspace.id]);

  const markNotificationRead = useCallback(
    (id: string) => {
      if (id.startsWith('smart-')) {
        setReadSmartNotifIds((prev) => {
          const next = new Set(prev);
          next.add(id);
          return next;
        });
        return;
      }
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
      if (storageMode === 'cloud_firestore' && hasCloudWorkspace && user && currentRole !== 'Viewer') {
        void markNotificationReadInFirestore(activeWorkspace.id, id).catch(() => {});
      }
    },
    [storageMode, hasCloudWorkspace, user, currentRole, activeWorkspace.id]
  );

  const resetDemoData = useCallback(() => {
    databaseService.clearDemoOverrides();
    uploadedFilesRef.current.clear();
    hydratedLineItemsRef.current.clear();
    setScanQueue([]);
    pushToast({
      title: 'Local demo cache cleared',
      description: 'Cloud workspace records remain untouched.',
      variant: 'info',
    });
  }, [pushToast]);

  return (
    <AppStateContext.Provider
      value={{
        activeRoute,
        navigate,
        selectedDocumentId,
        setSelectedDocumentId,
        selectedVendorId,
        setSelectedVendorId,
        extractionBatchIds,
        setExtractionBatchIds,
        storageMode,
        hasCloudWorkspace,
        cloudLoading,
        reloadFromCloud,
        migrateLocalToCloud,
        seedSampleDataToCloud,
        aiHealth,
        refreshAiHealth,
        registerUploadedFile,
        getUploadedFile,
        checkDuplicates,
        workspaces,
        activeWorkspace,
        currentRole,
        members,
        invitations,
        auditLogs,
        switchWorkspace,
        createWorkspace,
        updateWorkspace,
        deleteActiveWorkspace,
        inviteMember,
        revokeInvite,
        acceptInvite,
        changeMemberRole,
        removeMember,
        refreshAuditLogs,
        refreshTeamData,
        recordAuditEvent,
        requestAccountDeletion,
        documents,
        addDocument,
        updateDocument,
        confirmDocumentCategory,
        deleteDocument,
        vendors,
        addVendor,
        updateVendor,
        deleteVendor,
        activities,
        logActivity,
        notifications: mergedNotifications,
        markAllNotificationsRead,
        markNotificationRead,
        assistantMessages,
        setAssistantMessages,
        settings,
        updateSettings,
        scanQueue,
        setScanQueue,
        globalSearch,
        setGlobalSearch,
        resetDemoData,
      }}
    >
      {children}
    </AppStateContext.Provider>
  );
}

export function useAppState() {
  const ctx = useContext(AppStateContext);
  if (!ctx) throw new Error('useAppState must be used within AppStateProvider');
  return ctx;
}
