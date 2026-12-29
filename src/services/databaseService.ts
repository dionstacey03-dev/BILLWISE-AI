import { AppSettings, FinancialDocument, Vendor, Workspace } from '../types';

/**
 * Persistence adapter contract preserved across Phase 1 -> Phase 3.
 * Supports local demo fallback (`local_demo_storage`) and Cloud Firestore (`cloud_firestore`).
 */
export interface DatabaseRepository {
  readonly adapterName: 'local_demo_storage' | 'cloud_firestore' | 'neon_postgres';
  loadDocuments(): FinancialDocument[] | null;
  saveDocuments(docs: FinancialDocument[]): void;
  loadVendors(): Vendor[] | null;
  saveVendors(vendors: Vendor[]): void;
  loadSettings(): AppSettings | null;
  saveSettings(settings: AppSettings): void;
  loadWorkspace(): Workspace | null;
  saveWorkspace(workspace: Workspace): void;
  hasLocalOverrides(): boolean;
  clearDemoOverrides(): void;
}

const KEYS = {
  docs: 'billwise_demo_documents_v1',
  vendors: 'billwise_demo_vendors_v1',
  settings: 'billwise_demo_settings_v1',
  workspace: 'billwise_demo_workspace_v1',
};

function safeRead<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function safeWrite<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors in demo mode
  }
}

export const databaseService: DatabaseRepository = {
  adapterName: 'local_demo_storage',
  loadDocuments: () => safeRead<FinancialDocument[]>(KEYS.docs),
  saveDocuments: (docs) => safeWrite(KEYS.docs, docs),
  loadVendors: () => safeRead<Vendor[]>(KEYS.vendors),
  saveVendors: (vendors) => safeWrite(KEYS.vendors, vendors),
  loadSettings: () => safeRead<AppSettings>(KEYS.settings),
  saveSettings: (settings) => safeWrite(KEYS.settings, settings),
  loadWorkspace: () => safeRead<Workspace>(KEYS.workspace),
  saveWorkspace: (workspace) => safeWrite(KEYS.workspace, workspace),
  hasLocalOverrides: () => {
    try {
      return Object.values(KEYS).some((k) => localStorage.getItem(k) !== null);
    } catch {
      return false;
    }
  },
  clearDemoOverrides: () => {
    try {
      Object.values(KEYS).forEach((k) => localStorage.removeItem(k));
    } catch {
      // Ignore
    }
  },
};
