import { useState } from 'react';
import {
  Cloud,
  CloudOff,
  Database,
  LogIn,
  LogOut,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { useAppState } from '../hooks/useAppState';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { databaseService } from '../services/databaseService';
import type { MigrationProgress } from '../services/firestoreRepository';

export function CloudSyncPanel() {
  const { user, signingIn, authError, signInWithGoogle, signOutUser } = useAuth();
  const {
    storageMode,
    cloudLoading,
    currentRole,
    migrateLocalToCloud,
    seedSampleDataToCloud,
    reloadFromCloud,
    recordAuditEvent,
    documents,
    vendors,
  } = useAppState();
  const { pushToast } = useToast();

  const [progress, setProgress] = useState<MigrationProgress | null>(null);
  const [busy, setBusy] = useState(false);

  const hasLocal = databaseService.hasLocalOverrides();

  const handleMigrate = async () => {
    setBusy(true);
    setProgress(null);
    try {
      const result = await migrateLocalToCloud((p) => setProgress(p));
      if (result.failed === 0) {
        pushToast({
          title: 'Workspace synced to cloud',
          description: `${result.completed} records saved securely.`,
          variant: 'success',
        });
      } else {
        pushToast({
          title: 'Sync completed with warnings',
          description: `${result.failed} item(s) could not be saved. You can retry anytime.`,
          variant: 'warning',
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSeed = async () => {
    setBusy(true);
    setProgress(null);
    try {
      const result = await seedSampleDataToCloud((p) => setProgress(p));
      if (result.failed === 0) {
        pushToast({
          title: 'Sample workspace added',
          description: '25 sample documents and 10 vendors saved to your account.',
          variant: 'success',
        });
      } else {
        pushToast({
          title: 'Sample import had issues',
          description: `${result.failed} item(s) failed. Retry to finish importing.`,
          variant: 'warning',
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleReload = async () => {
    setBusy(true);
    try {
      await reloadFromCloud();
      pushToast({ title: 'Synced from cloud', variant: 'success' });
    } finally {
      setBusy(false);
    }
  };

  const pct =
    progress && progress.total > 0
      ? Math.min(100, Math.round(((progress.completed + progress.failed) / progress.total) * 100))
      : 0;

  return (
    <div className="rounded-xl bg-[#F7F8FC] dark:bg-[#131622] border border-[#E4E7F0] dark:border-[#242A3B] p-4 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#635BFF]/10 dark:bg-[#8B83FF]/15 text-[#635BFF] dark:text-[#8B83FF] flex items-center justify-center shrink-0">
            {user ? <Cloud className="w-4 h-4" /> : <CloudOff className="w-4 h-4" />}
          </div>
          <div>
            <p className="text-xs font-semibold text-[#172033] dark:text-[#F5F6FA]">
              {user ? 'Cloud Sync Active' : 'Not Signed In'}
            </p>
            <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] mt-0.5">
              {user
                ? `Signed in as ${user.email || user.displayName || 'Google Account'} · Role: ${currentRole || 'Pending'} · ${
                    storageMode === 'cloud_firestore' ? 'Synced to cloud' : 'Ready to sync'
                  }`
                : 'Sign in with Google to access your workspaces.'}
            </p>
          </div>
        </div>

        {user ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              void recordAuditEvent('sign_out', 'Signed out of workspace.').finally(() => {
                void signOutUser();
              });
            }}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] hover:bg-white dark:hover:bg-[#191D29] whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        ) : (
          <button
            type="button"
            disabled={signingIn}
            onClick={() => void signInWithGoogle()}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] text-white hover:opacity-95 whitespace-nowrap disabled:opacity-60"
          >
            <LogIn className="w-3.5 h-3.5" />
            {signingIn ? 'Signing in…' : 'Sign in with Google'}
          </button>
        )}
      </div>

      {authError && (
        <p className="text-xs text-[#E05252]">{authError}</p>
      )}

      {user && (
        <div className="pt-3 border-t border-[#E4E7F0] dark:border-[#242A3B] flex flex-wrap items-center gap-2">
          {hasLocal && (
            <button
              type="button"
              disabled={busy || cloudLoading}
              onClick={() => void handleMigrate()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] text-white hover:opacity-95 disabled:opacity-60"
            >
              <Upload className="w-3.5 h-3.5" />
              Import Saved Local Records
            </button>
          )}

          {documents.length === 0 && vendors.length === 0 && (
            <button
              type="button"
              disabled={busy || cloudLoading}
              onClick={() => void handleSeed()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] hover:bg-white dark:hover:bg-[#191D29] disabled:opacity-60"
            >
              <Database className="w-3.5 h-3.5" />
              Import 25 Sample Records
            </button>
          )}

          <button
            type="button"
            disabled={busy || cloudLoading}
            onClick={() => void handleReload()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] hover:bg-white dark:hover:bg-[#191D29] disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${cloudLoading || busy ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      )}

      {progress && (
        <div className="space-y-2 pt-2">
          <div className="flex items-center justify-between text-[11px] text-[#596275] dark:text-[#A1A7B5]">
            <span>{progress.stage}</span>
            <span className="font-mono tabular-nums">
              {progress.completed}/{progress.total}
              {progress.failed > 0 ? ` (${progress.failed} failed)` : ''}
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-[#E4E7F0] dark:bg-[#262C3D] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                progress.failed > 0 ? 'bg-[#E9A23B]' : 'bg-[#16A36A]'
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>
          {progress.errors.length > 0 && (
            <ul className="text-[11px] text-[#E05252] space-y-0.5 max-h-24 overflow-y-auto">
              {progress.errors.slice(0, 5).map((err, i) => (
                <li key={i}>{err}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
