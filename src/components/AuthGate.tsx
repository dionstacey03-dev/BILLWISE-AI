import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Database,
  Lock,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { useAppState } from '../hooks/useAppState';
import { useAuth } from '../hooks/useAuth';
import type { WorkspaceMode } from '../types';

export function AuthGate({ children }: { children: React.ReactNode }) {
  const {
    user,
    authReady,
    signingIn,
    authError,
    sessionExpired,
    signInWithGoogle,
    signOutUser,
    refreshSession,
  } = useAuth();
  const {
    hasCloudWorkspace,
    cloudLoading,
    createWorkspace,
    seedSampleDataToCloud,
    acceptInvite,
  } = useAppState();

  const [wsName, setWsName] = useState('My Finance Workspace');
  const [wsMode, setWsMode] = useState<WorkspaceMode>('business');
  const [creating, setCreating] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [inviteCode, setInviteCode] = useState('');
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F8FC] dark:bg-[#10121A] text-[#172033] dark:text-[#F5F6FA] px-4">
        <div className="flex flex-col items-center gap-4 text-center">
          <BrandLogo />
          <div className="flex items-center gap-2 text-xs text-[#737B8C] dark:text-[#A1A7B5]">
            <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#635BFF] dark:text-[#8B83FF]" />
            <span>Restoring your secure session…</span>
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F8FC] dark:bg-[#10121A] text-[#172033] dark:text-[#F5F6FA] px-4 py-10">
        <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-8 shadow-[0_16px_48px_rgba(23,32,51,0.08)] dark:shadow-[0_16px_48px_rgba(0,0,0,0.45)] space-y-6">
          <div className="flex flex-col items-center text-center gap-3">
            <BrandLogo />
            <div>
              <h1 className="text-xl font-semibold tracking-tight">
                Sign in to BILLWISE AI
              </h1>
              <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1.5 leading-relaxed">
                Every Receipt. Every Detail. Intelligently Organised. Sign in with your verified Google account to access your private workspaces, invoices, and receipts.
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-[#F7F8FC] dark:bg-[#131622] border border-[#E4E7F0] dark:border-[#242A3B] p-4 space-y-2.5 text-xs">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[#16A36A] shrink-0" />
              <span className="text-[#172033] dark:text-[#F5F6FA]">
                Private multi-tenant workspace isolation
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <Lock className="w-4 h-4 text-[#635BFF] dark:text-[#8B83FF] shrink-0" />
              <span className="text-[#172033] dark:text-[#F5F6FA]">
                Verified Google identity &amp; role-based access control
              </span>
            </div>
          </div>

          {authError && (
            <div className="flex items-start gap-2 rounded-lg bg-[#E05252]/10 border border-[#E05252]/30 p-3 text-xs text-[#E05252]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          <button
            type="button"
            disabled={signingIn}
            onClick={() => void signInWithGoogle()}
            className="w-full h-11 inline-flex items-center justify-center gap-2.5 rounded-xl bg-[#635BFF] dark:bg-[#8B83FF] hover:bg-[#5148E5] dark:hover:bg-[#7A71F5] text-white text-sm font-medium transition-colors disabled:opacity-60"
          >
            {signingIn ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <LogIn className="w-4 h-4" />
            )}
            <span>{signingIn ? 'Signing in…' : 'Continue with Google'}</span>
          </button>

          <p className="text-[11px] text-center text-[#737B8C] dark:text-[#A1A7B5]">
            Protected workspace access. Unauthenticated visitors cannot view financial records.
          </p>
        </div>
      </div>
    );
  }

  if (!user.emailVerified) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F8FC] dark:bg-[#10121A] text-[#172033] dark:text-[#F5F6FA] px-4">
        <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-8 space-y-5 text-center">
          <div className="w-11 h-11 rounded-xl bg-[#E9A23B]/15 text-[#E9A23B] mx-auto flex items-center justify-center">
            <AlertCircle className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold">Email verification required</h1>
            <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1.5 leading-relaxed">
              Your account ({user.email || 'unknown'}) must have a verified email address before accessing workspace records.
            </p>
          </div>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => void refreshSession()}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] text-white"
            >
              Re-check verification
            </button>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346]"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (sessionExpired) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F8FC] dark:bg-[#10121A] text-[#172033] dark:text-[#F5F6FA] px-4">
        <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-8 space-y-5 text-center">
          <div className="w-11 h-11 rounded-xl bg-[#E9A23B]/15 text-[#E9A23B] mx-auto flex items-center justify-center">
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold">Session expired</h1>
            <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1.5 leading-relaxed">
              For your security, please refresh your session or sign in again before continuing.
            </p>
          </div>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => void refreshSession()}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] text-white"
            >
              Refresh session
            </button>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346]"
            >
              Sign in again
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (cloudLoading && !hasCloudWorkspace) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F8FC] dark:bg-[#10121A] text-[#172033] dark:text-[#F5F6FA] px-4">
        <div className="flex flex-col items-center gap-4 text-center">
          <BrandLogo />
          <div className="flex items-center gap-2 text-xs text-[#737B8C] dark:text-[#A1A7B5]">
            <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#635BFF] dark:text-[#8B83FF]" />
            <span>Loading authorized workspaces…</span>
          </div>
        </div>
      </div>
    );
  }

  if (!hasCloudWorkspace) {
    const handleCreate = async (e: React.FormEvent) => {
      e.preventDefault();
      setCreating(true);
      try {
        await createWorkspace(wsName, wsMode);
      } finally {
        setCreating(false);
      }
    };

    const handleSeed = async () => {
      setSeeding(true);
      try {
        await seedSampleDataToCloud();
      } finally {
        setSeeding(false);
      }
    };

    const handleJoinInvite = async (e: React.FormEvent) => {
      e.preventDefault();
      setInviteError(null);
      const parts = inviteCode.trim().split(':');
      if (parts.length !== 3 || parts.some((p) => !p)) {
        setInviteError('Enter the full invitation code in format workspaceId:inviteId:token.');
        return;
      }
      setJoining(true);
      try {
        await acceptInvite(parts[0], parts[1], parts[2]);
      } catch (err) {
        setInviteError(err instanceof Error ? err.message : 'Unable to accept invitation.');
      } finally {
        setJoining(false);
      }
    };

    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F8FC] dark:bg-[#10121A] text-[#172033] dark:text-[#F5F6FA] px-4 py-10">
        <div className="w-full max-w-xl rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-6 sm:p-8 space-y-6">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <BrandLogo />
              <h1 className="text-lg font-semibold pt-2">Set up your workspace</h1>
              <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5]">
                Signed in as {user.email}. Create your first workspace, import sample records, or join a team invitation.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] hover:bg-[#F7F8FC] dark:hover:bg-[#23293A] shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>

          <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
            <div>
              <label className="block text-xs font-medium mb-1">Workspace Name</label>
              <input
                type="text"
                required
                maxLength={120}
                value={wsName}
                onChange={(e) => setWsName(e.target.value)}
                className="w-full h-10 px-3 text-xs rounded-lg bg-[#F7F8FC] dark:bg-[#10121A] border border-[#E4E7F0] dark:border-[#2C3346] focus:border-[#635BFF] focus:outline-none"
                placeholder="e.g., Horizon Digital Accounting"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              {([
                { id: 'business', label: 'Business', icon: Building2, desc: 'Teams, vendors & audits' },
                { id: 'individual', label: 'Individual', icon: UserIcon, desc: 'Personal & freelance' },
              ] as const).map((opt) => {
                const Icon = opt.icon;
                const active = wsMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setWsMode(opt.id)}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      active
                        ? 'border-[#635BFF] bg-[#635BFF]/[0.06] dark:border-[#8B83FF] dark:bg-[#8B83FF]/10'
                        : 'border-[#E4E7F0] dark:border-[#2C3346]'
                    }`}
                  >
                    <Icon className="w-4 h-4 text-[#635BFF] dark:text-[#8B83FF]" />
                    <p className="text-xs font-semibold mt-1.5">{opt.label}</p>
                    <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">{opt.desc}</p>
                  </button>
                );
              })}
            </div>

            <button
              type="submit"
              disabled={creating || seeding}
              className="w-full h-10 inline-flex items-center justify-center gap-2 rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] text-white text-xs font-medium hover:opacity-95 disabled:opacity-60"
            >
              <span>{creating ? 'Creating workspace…' : 'Create Empty Workspace'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </form>

          <div className="pt-4 border-t border-[#E4E7F0] dark:border-[#242A3B] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold">Explore with sample data</p>
              <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">
                Explicitly load 25 sample LKR/USD invoices &amp; receipts and 10 vendors.
              </p>
            </div>
            <button
              type="button"
              disabled={seeding || creating}
              onClick={() => void handleSeed()}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] hover:bg-[#F7F8FC] dark:hover:bg-[#23293A] whitespace-nowrap disabled:opacity-60"
            >
              <Database className="w-3.5 h-3.5" />
              {seeding ? 'Importing…' : 'Load Sample Workspace'}
            </button>
          </div>

          <form onSubmit={(e) => void handleJoinInvite(e)} className="pt-4 border-t border-[#E4E7F0] dark:border-[#242A3B] space-y-2.5">
            <label className="block text-xs font-semibold">Have a workspace invitation code?</label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                placeholder="workspaceId:inviteId:token"
                className="flex-1 h-9 px-3 text-xs font-mono rounded-lg bg-[#F7F8FC] dark:bg-[#10121A] border border-[#E4E7F0] dark:border-[#2C3346] focus:border-[#635BFF] focus:outline-none"
              />
              <button
                type="submit"
                disabled={joining || !inviteCode.trim()}
                className="h-9 px-4 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] hover:bg-[#F7F8FC] dark:hover:bg-[#23293A] disabled:opacity-60 whitespace-nowrap"
              >
                {joining ? 'Joining…' : 'Join Workspace'}
              </button>
            </div>
            {inviteError && <p className="text-[11px] text-[#E05252]">{inviteError}</p>}
          </form>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
