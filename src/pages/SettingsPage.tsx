import React, { useState } from 'react';
import {
  Bell,
  Building2,
  Check,
  CreditCard,
  Globe,
  Palette,
  Plus,
  RotateCcw,
  Shield,
  Sliders,
  Trash2,
  User,
} from 'lucide-react';
import { CloudSyncPanel } from '../components/CloudSyncPanel';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useAppState } from '../hooks/useAppState';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { hasPermission } from '../services/permissions';
import {
  DateFormatOption,
  DisplayCurrencyMode,
  ThemePreference,
  WorkspaceMode,
} from '../types';

type SettingsTab =
  | 'profile'
  | 'business'
  | 'workspace'
  | 'preferences'
  | 'notifications'
  | 'appearance'
  | 'security'
  | 'billing';

interface SettingsPageProps {
  themePreference: ThemePreference;
  onChangeThemePreference: (pref: ThemePreference) => void;
}

const TABS: { id: SettingsTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'profile', label: 'Personal Profile', icon: User },
  { id: 'business', label: 'Business Profile', icon: Building2 },
  { id: 'workspace', label: 'Workspace', icon: Sliders },
  { id: 'preferences', label: 'Currency & Dates', icon: Globe },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'security', label: 'Security', icon: Shield },
  { id: 'billing', label: 'Subscription & Billing', icon: CreditCard },
];

export function SettingsPage({
  themePreference,
  onChangeThemePreference,
}: SettingsPageProps) {
  const { user, signOutUser } = useAuth();
  const {
    settings,
    updateSettings,
    activeWorkspace,
    currentRole,
    createWorkspace,
    updateWorkspace,
    deleteActiveWorkspace,
    requestAccountDeletion,
    resetDemoData,
    documents,
    storageMode,
  } = useAppState();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<SettingsTab>('profile');
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  const [newWsName, setNewWsName] = useState('');
  const [newWsMode, setNewWsMode] = useState<WorkspaceMode>('business');
  const [creatingWs, setCreatingWs] = useState(false);

  const [deleteWsConfirmText, setDeleteWsConfirmText] = useState('');
  const [deletingWs, setDeletingWs] = useState(false);

  const [deleteReason, setDeleteReason] = useState('');
  const [submittingDeletion, setSubmittingDeletion] = useState(false);

  const canManageWorkspace = hasPermission(currentRole, 'workspace.manage');
  const canDeleteWorkspace = hasPermission(currentRole, 'workspace.delete');

  const inputCls =
    'w-full h-9 px-3 text-xs rounded-lg bg-[#F7F8FC] dark:bg-[#10121A] border border-[#E4E7F0] dark:border-[#2C3346] text-[#172033] dark:text-[#F5F6FA] focus:border-[#635BFF] focus:outline-none';

  const notifySaved = (label: string) =>
    pushToast({
      title: `${label} saved`,
      description:
        storageMode === 'cloud_firestore'
          ? 'Synced to your cloud workspace.'
          : 'Stored locally in browser workspace.',
      variant: 'success',
    });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-[#172033] dark:text-[#F5F6FA]">
          Settings
        </h2>
        <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1">
          Configure workspace mode, currency formatting, notifications, appearance, and account preferences.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Settings Nav */}
        <nav className="lg:col-span-3 flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium whitespace-nowrap text-left transition-colors ${
                  active
                    ? 'bg-[#635BFF]/10 text-[#635BFF] dark:bg-[#8B83FF]/15 dark:text-[#8B83FF]'
                    : 'text-[#596275] dark:text-[#A1A7B5] hover:bg-[#ECEFF6] dark:hover:bg-[#191D29]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Active Panel */}
        <div className="lg:col-span-9 rounded-2xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#242A3B] p-6">
          {tab === 'profile' && (
            <div className="space-y-5">
              <div className="flex items-center gap-4 pb-5 border-b border-[#E4E7F0] dark:border-[#242A3B]">
                <img
                  src={settings.userProfile.avatarUrl}
                  alt={settings.userProfile.fullName}
                  referrerPolicy="no-referrer"
                  className="w-14 h-14 rounded-full object-cover border border-[#E4E7F0] dark:border-[#2C3346]"
                />
                <div>
                  <h3 className="text-sm font-semibold">{settings.userProfile.fullName}</h3>
                  <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5]">
                    {settings.userProfile.role} · {settings.userProfile.email}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1">Full Name</label>
                  <input
                    type="text"
                    value={settings.userProfile.fullName}
                    onChange={(e) =>
                      updateSettings({ userProfile: { ...settings.userProfile, fullName: e.target.value } })
                    }
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Email Address</label>
                  <input
                    type="email"
                    value={settings.userProfile.email}
                    onChange={(e) =>
                      updateSettings({ userProfile: { ...settings.userProfile, email: e.target.value } })
                    }
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Phone Number</label>
                  <input
                    type="text"
                    value={settings.userProfile.phone}
                    onChange={(e) =>
                      updateSettings({ userProfile: { ...settings.userProfile, phone: e.target.value } })
                    }
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Timezone</label>
                  <input
                    type="text"
                    value={settings.userProfile.timezone}
                    onChange={(e) =>
                      updateSettings({ userProfile: { ...settings.userProfile, timezone: e.target.value } })
                    }
                    className={inputCls}
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => notifySaved('Personal profile')}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] text-white"
              >
                Save Profile
              </button>
            </div>
          )}

          {tab === 'business' && (
            <div className="space-y-5">
              <div>
                <h3 className="text-sm font-semibold">Business profile</h3>
                <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-0.5">
                  Shown on exported financial reports and invoice summaries.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium mb-1">Company Name</label>
                  <input
                    type="text"
                    value={settings.businessProfile.companyName}
                    onChange={(e) =>
                      updateSettings({ businessProfile: { ...settings.businessProfile, companyName: e.target.value } })
                    }
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Registration Number</label>
                  <input
                    type="text"
                    value={settings.businessProfile.registrationNumber}
                    onChange={(e) =>
                      updateSettings({ businessProfile: { ...settings.businessProfile, registrationNumber: e.target.value } })
                    }
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">VAT / Tax ID</label>
                  <input
                    type="text"
                    value={settings.businessProfile.taxId}
                    onChange={(e) =>
                      updateSettings({ businessProfile: { ...settings.businessProfile, taxId: e.target.value } })
                    }
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Industry</label>
                  <input
                    type="text"
                    value={settings.businessProfile.industry}
                    onChange={(e) =>
                      updateSettings({ businessProfile: { ...settings.businessProfile, industry: e.target.value } })
                    }
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Billing Email</label>
                  <input
                    type="email"
                    value={settings.businessProfile.billingEmail}
                    onChange={(e) =>
                      updateSettings({ businessProfile: { ...settings.businessProfile, billingEmail: e.target.value } })
                    }
                    className={inputCls}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium mb-1">Registered Address</label>
                  <input
                    type="text"
                    value={settings.businessProfile.address}
                    onChange={(e) =>
                      updateSettings({ businessProfile: { ...settings.businessProfile, address: e.target.value } })
                    }
                    className={inputCls}
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => notifySaved('Business profile')}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] text-white"
              >
                Save Business Profile
              </button>
            </div>
          )}

          {tab === 'workspace' && (
            <div className="space-y-6">
              <div>
                <h3 className="text-sm font-semibold">Workspace settings</h3>
                <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-0.5">
                  Toggle between individual and business workspace modes, and sync records across devices.
                </p>
              </div>
              <CloudSyncPanel />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {([
                  { id: 'business', title: 'Business Mode', desc: 'Multi-vendor AP workflows, VAT tracking, and team accounting.' },
                  { id: 'individual', title: 'Individual Mode', desc: 'Streamlined personal expenses, freelance receipts, and tax prep.' },
                ] as { id: WorkspaceMode; title: string; desc: string }[]).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    disabled={!canManageWorkspace}
                    onClick={() => {
                      updateWorkspace({ mode: m.id });
                      pushToast({ title: `Workspace set to ${m.title}`, variant: 'info' });
                    }}
                    className={`text-left p-4 rounded-xl border transition-colors disabled:opacity-60 ${
                      activeWorkspace.mode === m.id
                        ? 'border-[#635BFF] bg-[#635BFF]/[0.06] dark:border-[#8B83FF] dark:bg-[#8B83FF]/10'
                        : 'border-[#E4E7F0] dark:border-[#2C3346]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold">{m.title}</span>
                      {activeWorkspace.mode === m.id && <Check className="w-4 h-4 text-[#635BFF] dark:text-[#8B83FF]" />}
                    </div>
                    <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] mt-1 leading-relaxed">{m.desc}</p>
                  </button>
                ))}
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Workspace Name</label>
                <input
                  type="text"
                  disabled={!canManageWorkspace}
                  value={activeWorkspace.name}
                  onChange={(e) => updateWorkspace({ name: e.target.value })}
                  className={`${inputCls} disabled:opacity-60`}
                />
                {!canManageWorkspace && (
                  <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] mt-1">
                    Only workspace Owners can edit workspace name, mode, or exchange rate.
                  </p>
                )}
              </div>

              {/* Create new workspace */}
              <div className="pt-4 border-t border-[#E4E7F0] dark:border-[#242A3B] space-y-3">
                <p className="text-xs font-semibold">Create a new workspace</p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={newWsName}
                    onChange={(e) => setNewWsName(e.target.value)}
                    placeholder="New workspace name"
                    maxLength={120}
                    className={`${inputCls} flex-1`}
                  />
                  <select
                    value={newWsMode}
                    onChange={(e) => setNewWsMode(e.target.value as WorkspaceMode)}
                    className="h-9 px-3 text-xs rounded-lg bg-[#F7F8FC] dark:bg-[#10121A] border border-[#E4E7F0] dark:border-[#2C3346]"
                  >
                    <option value="business">Business</option>
                    <option value="individual">Individual</option>
                  </select>
                  <button
                    type="button"
                    disabled={creatingWs || !newWsName.trim()}
                    onClick={async () => {
                      setCreatingWs(true);
                      try {
                        const created = await createWorkspace(newWsName, newWsMode);
                        if (created) setNewWsName('');
                      } finally {
                        setCreatingWs(false);
                      }
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 h-9 text-xs font-medium rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] text-white disabled:opacity-60 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {creatingWs ? 'Creating…' : 'Create'}
                  </button>
                </div>
              </div>

              {canDeleteWorkspace && (
                <div className="pt-4 border-t border-[#E05252]/30 space-y-3">
                  <div>
                    <p className="text-xs font-semibold text-[#E05252]">Delete workspace</p>
                    <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">
                      Permanently deletes &ldquo;{activeWorkspace.name}&rdquo;, its documents, vendors, invitations, and member links. Type the workspace name to confirm.
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={deleteWsConfirmText}
                      onChange={(e) => setDeleteWsConfirmText(e.target.value)}
                      placeholder={activeWorkspace.name}
                      className={`${inputCls} flex-1`}
                    />
                    <button
                      type="button"
                      disabled={deletingWs || deleteWsConfirmText.trim() !== activeWorkspace.name.trim()}
                      onClick={async () => {
                        setDeletingWs(true);
                        try {
                          const ok = await deleteActiveWorkspace();
                          if (ok) setDeleteWsConfirmText('');
                        } finally {
                          setDeletingWs(false);
                        }
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 h-9 text-xs font-medium rounded-lg bg-[#E05252] text-white disabled:opacity-40 whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {deletingWs ? 'Deleting…' : 'Delete Workspace'}
                    </button>
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-[#E4E7F0] dark:border-[#242A3B] flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold">Clear Local Browser Cache</p>
                  <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">
                    Clears any leftover local demo overrides. Cloud records are untouched.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setResetConfirmOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] hover:bg-[#F7F8FC] dark:hover:bg-[#23293A] whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Clear Cache
                </button>
              </div>
            </div>
          )}

          {tab === 'preferences' && (
            <div className="space-y-5">
              <div>
                <h3 className="text-sm font-semibold">Currency &amp; date preferences</h3>
                <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-0.5">
                  Control default reporting currency and date formatting across the app.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1">Default Display Currency</label>
                  <select
                    value={settings.baseCurrency}
                    onChange={(e) => updateSettings({ baseCurrency: e.target.value as DisplayCurrencyMode })}
                    className={inputCls}
                  >
                    <option value="LKR">LKR — Sri Lankan Rupee</option>
                    <option value="USD">USD — US Dollar</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Date Format</label>
                  <select
                    value={settings.dateFormat}
                    onChange={(e) => updateSettings({ dateFormat: e.target.value as DateFormatOption })}
                    className={inputCls}
                  >
                    <option value="MMM DD, YYYY">MMM DD, YYYY (Dec 29, 2026)</option>
                    <option value="DD/MM/YYYY">DD/MM/YYYY (29/12/2026)</option>
                    <option value="YYYY-MM-DD">YYYY-MM-DD (2026-12-29)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Reference Rate (1 USD to LKR)</label>
                  <input
                    type="number"
                    value={activeWorkspace.exchangeRateUsdToLkr}
                    onChange={(e) => updateWorkspace({ exchangeRateUsdToLkr: Math.max(1, Number(e.target.value)) })}
                    className={`${inputCls} font-mono tabular-nums`}
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => notifySaved('Preferences')}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] text-white"
              >
                Save Preferences
              </button>
            </div>
          )}

          {tab === 'notifications' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold">Notification preferences</h3>
                <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-0.5">
                  Alert settings are stored locally; email delivery activates in Phase 2 backend.
                </p>
              </div>
              <div className="divide-y divide-[#ECEFF6] dark:divide-[#242A3B]">
                {([
                  { key: 'invoiceDueReminders', title: 'Invoice due date reminders', desc: 'Alert 3 days before an unpaid invoice is due.' },
                  { key: 'overdueAlerts', title: 'Overdue invoice alerts', desc: 'Flag invoices immediately after passing due date.' },
                  { key: 'scanCompletionAlerts', title: 'Extraction completion notices', desc: 'Notify when document scanning finishes.' },
                  { key: 'failedExtractionAlerts', title: 'Failed extraction alerts', desc: 'Highlight low-contrast or unreadable scans.' },
                  { key: 'weeklyExpenseDigest', title: 'Weekly expense digest', desc: 'Summary of weekly LKR and USD spend (Phase 2 email).' },
                ] as const).map((item) => {
                  const checked = settings.notifications[item.key];
                  return (
                    <label
                      key={item.key}
                      className="flex items-center justify-between gap-4 py-3.5 cursor-pointer"
                    >
                      <div>
                        <p className="text-xs font-medium text-[#172033] dark:text-[#F5F6FA]">{item.title}</p>
                        <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">{item.desc}</p>
                      </div>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          updateSettings({
                            notifications: {
                              ...settings.notifications,
                              [item.key]: e.target.checked,
                            },
                          })
                        }
                        className="w-4 h-4 accent-[#635BFF]"
                      />
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'appearance' && (
            <div className="space-y-5">
              <div>
                <h3 className="text-sm font-semibold">Appearance</h3>
                <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-0.5">
                  Choose light, dark, or system-matched theme. Selection persists across reloads.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {([
                  { id: 'light', label: 'Light', desc: 'Clean #F7F8FC canvas with #635BFF accent.' },
                  { id: 'dark', label: 'Dark', desc: 'Deep #10121A canvas with #8B83FF accent.' },
                  { id: 'system', label: 'System', desc: 'Follows your operating system appearance.' },
                ] as { id: ThemePreference; label: string; desc: string }[]).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeThemePreference(opt.id)}
                    className={`text-left p-4 rounded-xl border transition-colors ${
                      themePreference === opt.id
                        ? 'border-[#635BFF] bg-[#635BFF]/[0.06] dark:border-[#8B83FF] dark:bg-[#8B83FF]/10'
                        : 'border-[#E4E7F0] dark:border-[#2C3346]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold">{opt.label}</span>
                      {themePreference === opt.id && <Check className="w-4 h-4 text-[#635BFF] dark:text-[#8B83FF]" />}
                    </div>
                    <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] mt-1">{opt.desc}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {tab === 'security' && (
            <div className="space-y-5">
              <div>
                <h3 className="text-sm font-semibold">Security &amp; access control</h3>
                <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-0.5">
                  Multi-tenant access controls, verified authentication, and account lifecycle options.
                </p>
              </div>
              <div className="rounded-xl bg-[#F7F8FC] dark:bg-[#131622] border border-[#E4E7F0] dark:border-[#242A3B] p-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-4">
                  <span className="font-medium">Identity Provider</span>
                  <span className="text-[#16A36A] font-medium">
                    Google Sign-In ({user?.emailVerified ? 'Verified' : 'Unverified'})
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="font-medium">Role-Based Access (RBAC)</span>
                  <span className="font-medium text-[#172033] dark:text-[#F5F6FA]">
                    Active · {currentRole || 'None'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="font-medium">Protected API Endpoints</span>
                  <span className="text-[#16A36A] font-medium">Verified bearer tokens</span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="font-medium">API Secrets Protection</span>
                  <span className="text-[#16A36A] font-medium">Server-side environment only</span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="font-medium">Multi-Factor Authentication (2FA)</span>
                  <span className="text-[#737B8C] dark:text-[#A1A7B5]">Managed by your Google account</span>
                </div>
              </div>

              <div className="pt-4 border-t border-[#E4E7F0] dark:border-[#242A3B] space-y-3">
                <div>
                  <p className="text-xs font-semibold">Request account deletion</p>
                  <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">
                    Logs a formal deletion request under your account profile. Owned workspaces must be deleted or transferred separately.
                  </p>
                </div>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={deleteReason}
                  onChange={(e) => setDeleteReason(e.target.value)}
                  placeholder="Optional reason for deletion request…"
                  className="w-full p-3 text-xs rounded-lg bg-[#F7F8FC] dark:bg-[#10121A] border border-[#E4E7F0] dark:border-[#2C3346] focus:border-[#635BFF] focus:outline-none"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={submittingDeletion}
                    onClick={async () => {
                      setSubmittingDeletion(true);
                      try {
                        const ok = await requestAccountDeletion(deleteReason.trim() || 'User requested deletion');
                        if (ok) setDeleteReason('');
                      } finally {
                        setSubmittingDeletion(false);
                      }
                    }}
                    className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#E05252]/40 text-[#E05252] hover:bg-[#E05252]/10 disabled:opacity-60"
                  >
                    {submittingDeletion ? 'Submitting…' : 'Submit Deletion Request'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void signOutUser()}
                    className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#2C3346] hover:bg-[#F7F8FC] dark:hover:bg-[#23293A]"
                  >
                    Sign out now
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'billing' && (
            <div className="space-y-5">
              <div>
                <h3 className="text-sm font-semibold">Subscription &amp; billing</h3>
                <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-0.5">
                  Active demonstration plan: {activeWorkspace.planName} ({activeWorkspace.planPriceLabel}) · {documents.length} of {activeWorkspace.monthlyDocsLimit} monthly documents used.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {[
                  { name: 'Starter', audience: 'For individuals & freelancers', price: 'USD 12 / mo', limit: '100 documents / month' },
                  { name: 'Growth', audience: 'For growing businesses', price: 'USD 49 / mo', limit: '500 documents / month' },
                  { name: 'Enterprise', audience: 'For finance & accounting teams', price: 'USD 149 / mo', limit: 'Unlimited + SSO & Audit Log' },
                ].map((plan) => {
                  const isCurrent = activeWorkspace.planName === plan.name;
                  return (
                    <div
                      key={plan.name}
                      className={`rounded-xl p-4 border flex flex-col justify-between gap-4 ${
                        isCurrent
                          ? 'border-[#635BFF] dark:border-[#8B83FF] bg-[#635BFF]/[0.04] dark:bg-[#8B83FF]/10'
                          : 'border-[#E4E7F0] dark:border-[#2C3346]'
                      }`}
                    >
                      <div>
                        <p className="text-sm font-semibold">{plan.name}</p>
                        <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] mt-0.5">{plan.audience}</p>
                        <p className="text-lg font-semibold font-mono tabular-nums mt-3">{plan.price}</p>
                        <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1">{plan.limit}</p>
                      </div>
                      <button
                        type="button"
                        disabled={isCurrent}
                        onClick={() =>
                          pushToast({
                            title: 'Billing is in demo mode',
                            description: `${plan.name} plan changes require Phase 2 payment backend.`,
                            variant: 'info',
                          })
                        }
                        className={`w-full py-2 text-xs font-medium rounded-lg ${
                          isCurrent
                            ? 'bg-[#635BFF]/10 text-[#635BFF] dark:text-[#8B83FF]'
                            : 'border border-[#E4E7F0] dark:border-[#2C3346] hover:bg-[#F7F8FC] dark:hover:bg-[#23293A]'
                        }`}
                      >
                        {isCurrent ? 'Current Plan' : 'Select Plan (Demo)'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={resetConfirmOpen}
        onClose={() => setResetConfirmOpen(false)}
        onConfirm={resetDemoData}
        title="Reset demonstration workspace?"
        message="This will clear local browser edits and restore the original 25 sample documents and 10 vendors."
        confirmLabel="Reset Demo Data"
      />
    </div>
  );
}
