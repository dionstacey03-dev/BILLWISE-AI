import React, { useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  MailPlus,
  RefreshCw,
  Shield,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useAppState } from '../hooks/useAppState';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import {
  canAssignRole,
  canManageMember,
  hasPermission,
  ROLE_DESCRIPTIONS,
} from '../services/permissions';
import type { WorkspaceMember, WorkspaceRole } from '../types';
import { formatRelativeTime } from '../utils/format';

const ASSIGNABLE_ROLES: Exclude<WorkspaceRole, 'Owner'>[] = [
  'Admin',
  'Accountant',
  'Member',
  'Viewer',
];

export function TeamPage() {
  const { user } = useAuth();
  const {
    activeWorkspace,
    currentRole,
    members,
    invitations,
    inviteMember,
    revokeInvite,
    acceptInvite,
    changeMemberRole,
    removeMember,
    refreshTeamData,
  } = useAppState();
  const { pushToast } = useToast();

  const canInvite = hasPermission(currentRole, 'members.invite');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<Exclude<WorkspaceRole, 'Owner'>>('Member');
  const [expiresDays, setExpiresDays] = useState(7);
  const [inviting, setInviting] = useState(false);

  const [generatedCode, setGeneratedCode] = useState<{
    code: string;
    email: string;
    role: string;
    expiresAt: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const [joinCode, setJoinCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  const [memberToRemove, setMemberToRemove] = useState<WorkspaceMember | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const inputCls =
    'w-full h-9 px-3 text-xs rounded-lg bg-[#F7F8FC] dark:bg-[#10121A] border border-[#E4E7F0] dark:border-[#2C3346] text-[#172033] dark:text-[#F5F6FA] focus:border-[#635BFF] focus:outline-none';

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setInviting(true);
    setGeneratedCode(null);
    try {
      const res = await inviteMember(inviteEmail.trim(), inviteRole, expiresDays);
      if (res) {
        const code = `${activeWorkspace.id}:${res.invitationId}:${res.rawToken}`;
        setGeneratedCode({
          code,
          email: inviteEmail.trim().toLowerCase(),
          role: inviteRole,
          expiresAt: res.expiresAt,
        });
        setInviteEmail('');
        pushToast({
          title: 'Invitation created',
          description: 'Share the one-time invite code with the recipient securely.',
          variant: 'success',
        });
      }
    } finally {
      setInviting(false);
    }
  };

  const handleCopy = async () => {
    if (!generatedCode) return;
    try {
      await navigator.clipboard.writeText(generatedCode.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      pushToast({ title: 'Invite code copied', variant: 'info' });
    } catch {
      pushToast({ title: 'Could not copy automatically', variant: 'warning' });
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinError(null);
    const parts = joinCode.trim().split(':');
    if (parts.length !== 3 || parts.some((p) => !p)) {
      setJoinError('Expected format: workspaceId:inviteId:token');
      return;
    }
    setJoining(true);
    try {
      await acceptInvite(parts[0], parts[1], parts[2]);
      setJoinCode('');
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Unable to accept invitation.');
    } finally {
      setJoining(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshTeamData();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-[#172033] dark:text-[#F5F6FA]">
            Team &amp; Access
          </h2>
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1">
            Manage members, role permissions, and expiring invitations for {activeWorkspace.name}.
          </p>
        </div>
        <button
          type="button"
          disabled={refreshing}
          onClick={() => void handleRefresh()}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] bg-white dark:bg-[#191D29] hover:bg-[#F7F8FC] dark:hover:bg-[#23293A] self-start"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Member Directory */}
      <section className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E4E7F0] dark:border-[#242A3B] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#635BFF] dark:text-[#8B83FF]" />
            <h3 className="text-sm font-semibold">Workspace members</h3>
          </div>
          <span className="text-xs font-mono tabular-nums text-[#737B8C] dark:text-[#A1A7B5]">
            {members.length} member{members.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="divide-y divide-[#ECEFF6] dark:divide-[#242A3B]">
          {members.map((m) => {
            const isSelf = m.uid === user?.uid;
            const manageable = canManageMember(currentRole, user?.uid, m.role, m.uid);
            return (
              <div
                key={m.uid}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {m.avatarUrl ? (
                    <img
                      src={m.avatarUrl}
                      alt={m.displayName}
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 rounded-full object-cover border border-[#E4E7F0] dark:border-[#2C3346] shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-[#635BFF]/10 text-[#635BFF] dark:text-[#8B83FF] flex items-center justify-center text-xs font-semibold shrink-0">
                      {(m.displayName || m.email || 'U').slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#172033] dark:text-[#F5F6FA] truncate">
                      {m.displayName || 'Workspace Member'}
                      {isSelf && <span className="text-[#737B8C] dark:text-[#A1A7B5] font-normal"> (You)</span>}
                    </p>
                    <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] truncate">
                      {m.email}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-end sm:self-center">
                  {manageable ? (
                    <>
                      <select
                        value={m.role}
                        aria-label={`Role for ${m.displayName}`}
                        onChange={(e) =>
                          void changeMemberRole(m.uid, e.target.value as Exclude<WorkspaceRole, 'Owner'>)
                        }
                        className="h-8 px-2.5 text-xs rounded-lg bg-[#F7F8FC] dark:bg-[#10121A] border border-[#E4E7F0] dark:border-[#2C3346] focus:border-[#635BFF] focus:outline-none"
                      >
                        {ASSIGNABLE_ROLES.filter((r) => canAssignRole(currentRole, r)).map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => setMemberToRemove(m)}
                        aria-label={`Remove ${m.displayName}`}
                        className="p-1.5 rounded-lg text-[#737B8C] hover:text-[#E05252] hover:bg-[#E05252]/10 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  ) : (
                    <span className="text-xs font-medium text-[#172033] dark:text-[#F5F6FA]">
                      {m.role}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Invite Member (Owner / Admin) */}
        <section className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <MailPlus className="w-4 h-4 text-[#635BFF] dark:text-[#8B83FF]" />
            <h3 className="text-sm font-semibold">Invite team member</h3>
          </div>

          {canInvite ? (
            <>
              <form onSubmit={(e) => void handleInvite(e)} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-6">
                  <label className="block text-[11px] font-medium mb-1">Email address</label>
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="colleague@company.com"
                    className={inputCls}
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-medium mb-1">Role</label>
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as Exclude<WorkspaceRole, 'Owner'>)}
                    className={inputCls}
                  >
                    {ASSIGNABLE_ROLES.filter((r) => canAssignRole(currentRole, r)).map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-medium mb-1">Expires in</label>
                  <select
                    value={expiresDays}
                    onChange={(e) => setExpiresDays(Number(e.target.value))}
                    className={inputCls}
                  >
                    <option value={1}>1 day</option>
                    <option value={3}>3 days</option>
                    <option value={7}>7 days</option>
                    <option value={14}>14 days</option>
                    <option value={30}>30 days</option>
                  </select>
                </div>
                <div className="sm:col-span-12">
                  <button
                    type="submit"
                    disabled={inviting}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] text-white disabled:opacity-60"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    {inviting ? 'Generating invite…' : 'Generate Expiring Invitation'}
                  </button>
                </div>
              </form>

              {generatedCode && (
                <div className="rounded-xl bg-[#F7F8FC] dark:bg-[#131622] border border-[#635BFF]/30 p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#172033] dark:text-[#F5F6FA]">
                      One-time invite code for {generatedCode.email} ({generatedCode.role})
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy()}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#635BFF] dark:text-[#8B83FF]"
                    >
                      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <p className="text-[11px] font-mono break-all bg-white dark:bg-[#10121A] border border-[#E4E7F0] dark:border-[#2C3346] rounded-lg px-3 py-2">
                    {generatedCode.code}
                  </p>
                  <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">
                    Only the SHA-256 hash is stored. Share this code privately with {generatedCode.email} — it cannot be retrieved again.
                  </p>
                </div>
              )}

              {invitations.length > 0 && (
                <div className="pt-3 border-t border-[#E4E7F0] dark:border-[#242A3B] space-y-2">
                  <p className="text-xs font-semibold">Recent invitations</p>
                  <div className="divide-y divide-[#ECEFF6] dark:divide-[#242A3B]">
                    {invitations.map((inv) => (
                      <div key={inv.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="font-medium truncate">{inv.invitedEmail}</p>
                          <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">
                            {inv.role} · {inv.status} · Created {formatRelativeTime(inv.createdAt)}
                          </p>
                        </div>
                        {inv.status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => void revokeInvite(inv.id)}
                            className="text-[11px] font-medium text-[#E05252] hover:underline shrink-0"
                          >
                            Revoke
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5]">
              Only workspace Owners and Admins can invite new members or revoke invitations.
            </p>
          )}
        </section>

        {/* Join Workspace via Code */}
        <section className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#635BFF] dark:text-[#8B83FF]" />
            <h3 className="text-sm font-semibold">Accept another invitation</h3>
          </div>
          <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] leading-relaxed">
            Paste a workspace invitation code issued to your verified email ({user?.email}).
          </p>
          <form onSubmit={(e) => void handleJoin(e)} className="space-y-3">
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              placeholder="workspaceId:inviteId:token"
              className={`${inputCls} font-mono`}
            />
            {joinError && <p className="text-[11px] text-[#E05252]">{joinError}</p>}
            <button
              type="submit"
              disabled={joining || !joinCode.trim()}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] hover:bg-[#F7F8FC] dark:hover:bg-[#23293A] disabled:opacity-60"
            >
              {joining ? 'Joining…' : 'Accept Invitation'}
            </button>
          </form>
        </section>
      </div>

      {/* Role Reference */}
      <section className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#635BFF] dark:text-[#8B83FF]" />
          <h3 className="text-sm font-semibold">Role permissions</h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
          {(['Owner', 'Admin', 'Accountant', 'Member', 'Viewer'] as WorkspaceRole[]).map((role) => (
            <div
              key={role}
              className="rounded-xl bg-[#F7F8FC] dark:bg-[#131622] border border-[#E4E7F0] dark:border-[#242A3B] p-3"
            >
              <p className="text-xs font-semibold text-[#172033] dark:text-[#F5F6FA]">{role}</p>
              <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] mt-1 leading-relaxed">
                {ROLE_DESCRIPTIONS[role]}
              </p>
            </div>
          ))}
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(memberToRemove)}
        onClose={() => setMemberToRemove(null)}
        onConfirm={() => {
          if (memberToRemove) {
            void removeMember(memberToRemove.uid);
          }
        }}
        title={`Remove ${memberToRemove?.displayName || 'member'}?`}
        message="They will immediately lose access to this workspace's documents, vendors, and reports."
        confirmLabel="Remove Member"
      />
    </div>
  );
}
