import { useMemo, useState } from 'react';
import { RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { useAppState } from '../hooks/useAppState';
import type { AuditAction } from '../types';
import { formatRelativeTime } from '../utils/format';

const ACTION_OPTIONS: { value: 'all' | AuditAction; label: string }[] = [
  { value: 'all', label: 'All actions' },
  { value: 'workspace_created', label: 'Workspace created' },
  { value: 'workspace_updated', label: 'Workspace updated' },
  { value: 'member_invited', label: 'Member invited' },
  { value: 'invite_revoked', label: 'Invite revoked' },
  { value: 'role_changed', label: 'Role changed' },
  { value: 'member_removed', label: 'Member removed' },
  { value: 'document_uploaded', label: 'Document uploaded' },
  { value: 'document_extracted', label: 'Document extracted' },
  { value: 'document_verified', label: 'Document verified' },
  { value: 'document_updated', label: 'Document updated' },
  { value: 'document_deleted', label: 'Document deleted' },
  { value: 'vendor_updated', label: 'Vendor updated' },
  { value: 'export_generated', label: 'Export generated' },
  { value: 'sign_out', label: 'Sign out' },
  { value: 'account_deletion_requested', label: 'Deletion requested' },
];

export function AuditLogPage() {
  const { auditLogs, refreshAuditLogs, activeWorkspace } = useAppState();
  const [actionFilter, setActionFilter] = useState<'all' | AuditAction>('all');
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return auditLogs.filter((entry) => {
      if (actionFilter !== 'all' && entry.action !== actionFilter) return false;
      if (!q) return true;
      return (
        entry.summary.toLowerCase().includes(q) ||
        entry.action.toLowerCase().includes(q) ||
        (entry.actorEmail || '').toLowerCase().includes(q) ||
        (entry.targetId || '').toLowerCase().includes(q)
      );
    });
  }, [auditLogs, actionFilter, search]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshAuditLogs();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-[#172033] dark:text-[#F5F6FA]">
            Audit Log
          </h2>
          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1">
            Append-only activity history for {activeWorkspace.name}. Entries cannot be edited or deleted.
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

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#737B8C] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by summary, email, action, or target ID…"
            className="w-full h-9 pl-9 pr-3 text-xs rounded-lg bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#2C3346] focus:border-[#635BFF] focus:outline-none"
          />
        </div>
        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value as 'all' | AuditAction)}
          className="h-9 px-3 text-xs rounded-lg bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#2C3346] focus:border-[#635BFF] focus:outline-none"
        >
          {ACTION_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <ShieldCheck className="w-6 h-6 text-[#737B8C] mx-auto" />
            <p className="text-xs font-medium">No matching audit entries</p>
            <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">
              Workspace actions such as uploads, verifications, exports, and role changes appear here automatically.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F7F8FC] dark:bg-[#131622] border-b border-[#E4E7F0] dark:border-[#242A3B] text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">
                <tr>
                  <th className="px-4 py-3 font-medium">Time</th>
                  <th className="px-4 py-3 font-medium">Action</th>
                  <th className="px-4 py-3 font-medium">Actor</th>
                  <th className="px-4 py-3 font-medium">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEFF6] dark:divide-[#242A3B]">
                {filtered.map((entry) => (
                  <tr key={entry.id} className="hover:bg-[#F7F8FC]/60 dark:hover:bg-[#1F2433]">
                    <td className="px-4 py-3 whitespace-nowrap text-[11px] text-[#737B8C] dark:text-[#A1A7B5] font-mono tabular-nums">
                      {formatRelativeTime(entry.timestamp)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px] text-[#172033] dark:text-[#F5F6FA]">
                      {entry.action}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <p className="font-medium text-[#172033] dark:text-[#F5F6FA]">
                        {entry.actorEmail || entry.actorUid}
                      </p>
                      <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">
                        {entry.actorRole}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-[#172033] dark:text-[#F5F6FA]">
                      {entry.summary}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
