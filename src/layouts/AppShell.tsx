import React, { useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  Building2,
  Calculator,
  Check,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  HelpCircle,
  LayoutDashboard,
  LineChart,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  ScanLine,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { HelpSupportModal } from '../components/HelpSupportModal';
import { useAppState } from '../hooks/useAppState';
import { useAuth } from '../hooks/useAuth';
import { hasPermission } from '../services/permissions';
import { RouteId } from '../types';
import { formatMoney, formatRelativeTime } from '../utils/format';

interface AppShellProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: { id: RouteId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'assistant', label: 'AI Assistant', icon: Sparkles },
  { id: 'documents', label: 'Documents', icon: FolderOpen },
  { id: 'scanner', label: 'AI Scanner', icon: ScanLine },
  { id: 'invoices', label: 'Invoices', icon: FileText },
  { id: 'receipts', label: 'Receipts', icon: Receipt },
  { id: 'vendors', label: 'Vendors', icon: Building2 },
  { id: 'insights', label: 'Expense Insights', icon: TrendingUp },
  { id: 'forecasting', label: 'Forecasting', icon: LineChart },
  { id: 'tax', label: 'Tax Intelligence', icon: Calculator },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'reports', label: 'Reports', icon: FileSpreadsheet },
  { id: 'team', label: 'Team & Access', icon: Users },
  { id: 'audit', label: 'Audit Log', icon: ShieldCheck },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const ROUTE_TITLES: Record<RouteId, { title: string; breadcrumb: string }> = {
  overview: { title: 'Overview', breadcrumb: 'Workspace / Overview' },
  assistant: { title: 'AI Assistant', breadcrumb: 'Intelligence / AI Assistant' },
  documents: { title: 'Documents', breadcrumb: 'Workspace / Documents' },
  scanner: { title: 'AI Scanner', breadcrumb: 'Workspace / AI Scanner' },
  extraction: { title: 'Extraction Results', breadcrumb: 'AI Scanner / Extraction Results' },
  invoices: { title: 'Invoices', breadcrumb: 'Workspace / Invoices' },
  receipts: { title: 'Receipts', breadcrumb: 'Workspace / Receipts' },
  vendors: { title: 'Vendors', breadcrumb: 'Workspace / Vendors' },
  insights: { title: 'Expense Insights', breadcrumb: 'Intelligence / Expense Insights' },
  forecasting: { title: 'Forecasting', breadcrumb: 'Intelligence / Forecasting' },
  tax: { title: 'Tax Intelligence', breadcrumb: 'Intelligence / Tax Intelligence' },
  analytics: { title: 'Analytics', breadcrumb: 'Workspace / Analytics' },
  reports: { title: 'Reports', breadcrumb: 'Workspace / Reports' },
  team: { title: 'Team & Access', breadcrumb: 'Workspace / Team & Access' },
  audit: { title: 'Audit Log', breadcrumb: 'Workspace / Audit Log' },
  settings: { title: 'Settings', breadcrumb: 'Workspace / Settings' },
};

export function AppShell({ theme, onToggleTheme, children }: AppShellProps) {
  const { signOutUser } = useAuth();
  const {
    activeRoute,
    navigate,
    workspaces,
    activeWorkspace,
    currentRole,
    switchWorkspace,
    recordAuditEvent,
    settings,
    documents,
    vendors,
    notifications,
    markAllNotificationsRead,
    markNotificationRead,
    globalSearch,
    setGlobalSearch,
    storageMode,
  } = useAppState();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const searchResults = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return { docs: [], vendors: [] };
    return {
      docs: documents
        .filter(
          (d) =>
            d.vendorName.toLowerCase().includes(q) ||
            d.fileName.toLowerCase().includes(q) ||
            d.invoiceNumber.toLowerCase().includes(q) ||
            d.expenseCategory.toLowerCase().includes(q)
        )
        .slice(0, 5),
      vendors: vendors
        .filter(
          (v) =>
            v.name.toLowerCase().includes(q) ||
            v.email.toLowerCase().includes(q)
        )
        .slice(0, 3),
    };
  }, [globalSearch, documents, vendors]);

  const routeInfo = ROUTE_TITLES[activeRoute];
  const usagePct = Math.min(100, Math.round((documents.length / activeWorkspace.monthlyDocsLimit) * 100));

  const renderSidebarContent = (isMobile = false) => {
    const isNarrow = collapsed && !isMobile;

    return (
      <div className="flex flex-col h-full">
        {/* Brand header */}
        <div
          className={`flex items-center h-16 px-4 border-b border-[#E4E7F0] dark:border-[#242A3B] shrink-0 ${
            isNarrow ? 'justify-center' : 'justify-between'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              navigate('overview');
              setMobileOpen(false);
            }}
            className="focus:outline-none rounded-lg"
            aria-label="Go to BILLWISE AI overview"
          >
            <BrandLogo collapsed={isNarrow} />
          </button>
          {isMobile && (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="p-1.5 rounded-lg text-[#737B8C] dark:text-[#A1A7B5] hover:bg-[#F1F3F9] dark:hover:bg-[#23293A]"
              aria-label="Close navigation menu"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Navigation links */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Main navigation">
          {NAV_ITEMS.filter((item) => {
            if (item.id === 'audit') return hasPermission(currentRole, 'audit.view');
            if (item.id === 'scanner') return hasPermission(currentRole, 'documents.upload');
            return true;
          }).map((item) => {
            const Icon = item.icon;
            const isActive =
              activeRoute === item.id ||
              (item.id === 'scanner' && activeRoute === 'extraction');

            return (
              <button
                key={item.id}
                type="button"
                title={isNarrow ? item.label : undefined}
                onClick={() => {
                  navigate(item.id);
                  setMobileOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13.5px] font-medium transition-colors whitespace-nowrap ${
                  isNarrow ? 'justify-center' : ''
                } ${
                  isActive
                    ? 'bg-[#635BFF]/10 text-[#635BFF] dark:bg-[#8B83FF]/15 dark:text-[#8B83FF]'
                    : 'text-[#596275] dark:text-[#A1A7B5] hover:bg-[#F1F3F9] dark:hover:bg-[#222838] hover:text-[#172033] dark:hover:text-[#F5F6FA]'
                }`}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" />
                {!isNarrow && <span>{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {/* Bottom sidebar section */}
        <div className="px-3 pb-3 pt-2 border-t border-[#E4E7F0] dark:border-[#242A3B] space-y-2 shrink-0">
          {!isNarrow && (
            <div className="px-3 py-2.5 rounded-lg bg-[#F7F8FC] dark:bg-[#131622] border border-[#E4E7F0] dark:border-[#242A3B]">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#172033] dark:text-[#F5F6FA]">
                  {activeWorkspace.planName} Plan
                </span>
                <span className="font-mono tabular-nums text-[11px] text-[#737B8C] dark:text-[#A1A7B5]">
                  {documents.length}/{activeWorkspace.monthlyDocsLimit}
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full rounded-full bg-[#E4E7F0] dark:bg-[#262C3D] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#635BFF] dark:bg-[#8B83FF]"
                  style={{ width: `${usagePct}%` }}
                />
              </div>
              <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] mt-1.5">
                {storageMode === 'cloud_firestore'
                  ? `Cloud synced · ${currentRole || 'Member'}`
                  : 'Setting up workspace'}
              </p>
            </div>
          )}

          {/* Help & Support */}
          <button
            type="button"
            title={isNarrow ? 'Help & Support' : undefined}
            onClick={() => {
              setHelpOpen(true);
              setMobileOpen(false);
            }}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-[13px] font-medium text-[#596275] dark:text-[#A1A7B5] hover:bg-[#F1F3F9] dark:hover:bg-[#222838] hover:text-[#172033] dark:hover:text-[#F5F6FA] transition-colors whitespace-nowrap ${
              isNarrow ? 'justify-center' : ''
            }`}
          >
            <HelpCircle className="w-[17px] h-[17px] shrink-0" />
            {!isNarrow && <span>Help & Support</span>}
          </button>

          {/* Collapse toggle (desktop only) */}
          {!isMobile && (
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              className={`hidden lg:flex w-full items-center gap-3 px-3 py-2 rounded-lg text-[13px] font-medium text-[#596275] dark:text-[#A1A7B5] hover:bg-[#F1F3F9] dark:hover:bg-[#222838] hover:text-[#172033] dark:hover:text-[#F5F6FA] transition-colors whitespace-nowrap ${
                isNarrow ? 'justify-center' : ''
              }`}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? (
                <PanelLeftOpen className="w-[17px] h-[17px] shrink-0" />
              ) : (
                <>
                  <PanelLeftClose className="w-[17px] h-[17px] shrink-0" />
                  <span>Collapse</span>
                </>
              )}
            </button>
          )}

          {/* Workspace switcher */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setWorkspaceMenuOpen((o) => !o)}
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-[#F1F3F9] dark:hover:bg-[#222838] transition-colors text-left ${
                isNarrow ? 'justify-center' : ''
              }`}
              aria-label="Switch workspace"
            >
              <img
                src={settings.userProfile.avatarUrl}
                alt={settings.userProfile.fullName}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-cover shrink-0 border border-[#E4E7F0] dark:border-[#2C3346]"
              />
              {!isNarrow && (
                <>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#172033] dark:text-[#F5F6FA] truncate">
                      {settings.userProfile.fullName}
                    </p>
                    <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] truncate">
                      {activeWorkspace.name}
                    </p>
                  </div>
                  <ChevronDown className="w-3.5 h-3.5 text-[#737B8C] dark:text-[#A1A7B5] shrink-0" />
                </>
              )}
            </button>

            {workspaceMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setWorkspaceMenuOpen(false)}
                />
                <div
                  className={`absolute bottom-full mb-2 z-40 w-64 rounded-xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#2C3346] shadow-[0_12px_32px_rgba(23,32,51,0.12)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.45)] p-1.5 ${
                    isNarrow ? 'left-0' : 'left-0 right-0'
                  }`}
                >
                  <p className="px-2.5 py-1.5 text-[11px] font-medium text-[#737B8C] dark:text-[#A1A7B5]">
                    Switch workspace
                  </p>
                  {workspaces.map((ws) => {
                    const selected = ws.id === activeWorkspace.id;
                    return (
                      <button
                        key={ws.id}
                        type="button"
                        onClick={() => {
                          switchWorkspace(ws.id);
                          setWorkspaceMenuOpen(false);
                        }}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left hover:bg-[#F7F8FC] dark:hover:bg-[#23293A] transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-[#172033] dark:text-[#F5F6FA] truncate">
                            {ws.name}
                          </p>
                          <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] capitalize">
                            {ws.mode} · {ws.planName}
                          </p>
                        </div>
                        {selected && (
                          <Check className="w-4 h-4 text-[#635BFF] dark:text-[#8B83FF] shrink-0" />
                        )}
                      </button>
                    );
                  })}
                  <div className="my-1 border-t border-[#E4E7F0] dark:border-[#2C3346]" />
                  <button
                    type="button"
                    onClick={() => {
                      setWorkspaceMenuOpen(false);
                      navigate('settings');
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg text-xs font-medium text-left text-[#635BFF] dark:text-[#8B83FF] hover:bg-[#635BFF]/10 transition-colors"
                  >
                    Workspace &amp; account settings
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWorkspaceMenuOpen(false);
                      void recordAuditEvent('sign_out', 'Signed out of workspace.').finally(() => {
                        void signOutUser();
                      });
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-left text-[#E05252] hover:bg-[#E05252]/10 transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign out
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen flex bg-[#F7F8FC] dark:bg-[#10121A] text-[#172033] dark:text-[#F5F6FA]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex flex-col fixed top-0 left-0 bottom-0 z-30 bg-white dark:bg-[#191D29] border-r border-[#E4E7F0] dark:border-[#242A3B] transition-[width] duration-200 ${
          collapsed ? 'w-[72px]' : 'w-[252px]'
        }`}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#10121A]/50 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-[264px] max-w-[82vw] h-full bg-white dark:bg-[#191D29] border-r border-[#E4E7F0] dark:border-[#242A3B]">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-[padding] duration-200 ${
          collapsed ? 'lg:pl-[72px]' : 'lg:pl-[252px]'
        }`}
      >
        {/* Top Header */}
        <header className="sticky top-0 z-20 h-16 bg-white/90 dark:bg-[#191D29]/90 backdrop-blur-md border-b border-[#E4E7F0] dark:border-[#242A3B] px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-[#596275] dark:text-[#A1A7B5] hover:bg-[#F1F3F9] dark:hover:bg-[#23293A]"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-[16px] sm:text-[17px] font-semibold text-[#172033] dark:text-[#F5F6FA] leading-tight truncate">
                {routeInfo.title}
              </h1>
              <p className="hidden sm:block text-[11px] text-[#737B8C] dark:text-[#A1A7B5] truncate">
                {routeInfo.breadcrumb}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Global Search */}
            <div className="relative hidden md:block w-56 lg:w-72">
              <Search className="w-4 h-4 text-[#737B8C] dark:text-[#A1A7B5] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="search"
                value={globalSearch}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Search documents or vendors..."
                aria-label="Global search"
                className="w-full h-9 pl-9 pr-3 text-xs rounded-lg bg-[#F7F8FC] dark:bg-[#10121A] border border-[#E4E7F0] dark:border-[#2C3346] text-[#172033] dark:text-[#F5F6FA] placeholder-[#737B8C] dark:placeholder-[#7A8296] focus:border-[#635BFF] dark:focus:border-[#8B83FF] focus:outline-none transition-colors"
              />
              {searchFocused && globalSearch.trim().length > 0 && (
                <div className="absolute top-full mt-2 right-0 w-80 rounded-xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#2C3346] shadow-[0_12px_32px_rgba(23,32,51,0.12)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.45)] p-2 z-40">
                  {searchResults.docs.length === 0 && searchResults.vendors.length === 0 ? (
                    <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] px-2.5 py-3 text-center">
                      No matches for &ldquo;{globalSearch}&rdquo;
                    </p>
                  ) : (
                    <>
                      {searchResults.docs.length > 0 && (
                        <div>
                          <p className="px-2.5 py-1 text-[11px] font-medium text-[#737B8C] dark:text-[#A1A7B5]">
                            Documents
                          </p>
                          {searchResults.docs.map((doc) => (
                            <button
                              key={doc.id}
                              type="button"
                              onMouseDown={() => {
                                navigate('extraction', { documentId: doc.id });
                                setGlobalSearch('');
                              }}
                              className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left hover:bg-[#F7F8FC] dark:hover:bg-[#23293A]"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-[#172033] dark:text-[#F5F6FA] truncate">
                                  {doc.vendorName}
                                </p>
                                <p className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] font-mono truncate">
                                  {doc.invoiceNumber}
                                </p>
                              </div>
                              <span className="text-xs font-mono tabular-nums text-[#172033] dark:text-[#F5F6FA] shrink-0">
                                {formatMoney(doc.totalAmount, doc.currency)}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                      {searchResults.vendors.length > 0 && (
                        <div className="mt-1 pt-1 border-t border-[#E4E7F0] dark:border-[#2C3346]">
                          <p className="px-2.5 py-1 text-[11px] font-medium text-[#737B8C] dark:text-[#A1A7B5]">
                            Vendors
                          </p>
                          {searchResults.vendors.map((v) => (
                            <button
                              key={v.id}
                              type="button"
                              onMouseDown={() => {
                                navigate('vendors', { vendorId: v.id });
                                setGlobalSearch('');
                              }}
                              className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left hover:bg-[#F7F8FC] dark:hover:bg-[#23293A]"
                            >
                              <span className="text-xs font-medium text-[#172033] dark:text-[#F5F6FA] truncate">
                                {v.name}
                              </span>
                              <span className="text-[11px] text-[#737B8C] dark:text-[#A1A7B5] truncate">
                                {v.country}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="relative w-9 h-9 rounded-lg flex items-center justify-center text-[#596275] dark:text-[#A1A7B5] hover:bg-[#F1F3F9] dark:hover:bg-[#23293A] transition-colors"
                aria-label="Notifications"
              >
                <Bell className="w-[18px] h-[18px]" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#E05252] text-white text-[10px] font-semibold flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setNotifOpen(false)} />
                  <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl bg-white dark:bg-[#191D29] border border-[#E4E7F0] dark:border-[#2C3346] shadow-[0_12px_32px_rgba(23,32,51,0.14)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.48)] z-40 overflow-hidden">
                    <div className="flex items-center justify-between px-4 py-3 border-b border-[#E4E7F0] dark:border-[#2C3346]">
                      <span className="text-xs font-semibold text-[#172033] dark:text-[#F5F6FA]">
                        Notifications
                      </span>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={markAllNotificationsRead}
                          className="text-[11px] font-medium text-[#635BFF] dark:text-[#8B83FF] hover:underline"
                        >
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-[#E4E7F0] dark:divide-[#242A3B]">
                      {notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            markNotificationRead(n.id);
                            setNotifOpen(false);
                            if (n.route) navigate(n.route);
                          }}
                          className={`w-full text-left px-4 py-3 hover:bg-[#F7F8FC] dark:hover:bg-[#23293A] transition-colors ${
                            !n.read ? 'bg-[#635BFF]/[0.03] dark:bg-[#8B83FF]/[0.05]' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#172033] dark:text-[#F5F6FA]">
                              {n.title}
                            </span>
                            <span className="text-[10px] text-[#737B8C] dark:text-[#A1A7B5] whitespace-nowrap">
                              {formatRelativeTime(n.timestamp)}
                            </span>
                          </div>
                          <p className="text-xs text-[#737B8C] dark:text-[#A1A7B5] mt-1 leading-relaxed">
                            {n.message}
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Theme toggle */}
            <button
              type="button"
              onClick={onToggleTheme}
              className="w-9 h-9 rounded-lg flex items-center justify-center text-[#596275] dark:text-[#A1A7B5] hover:bg-[#F1F3F9] dark:hover:bg-[#23293A] transition-colors"
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {theme === 'dark' ? (
                <Sun className="w-[18px] h-[18px]" />
              ) : (
                <Moon className="w-[18px] h-[18px]" />
              )}
            </button>

            {/* Primary CTA */}
            {hasPermission(currentRole, 'documents.upload') && (
              <button
                type="button"
                onClick={() => navigate('scanner')}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#635BFF] dark:bg-[#8B83FF] hover:bg-[#5148E5] dark:hover:bg-[#7A71F5] text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <ScanLine className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Scan Document</span>
                <span className="sm:hidden">Scan</span>
              </button>
            )}

            {/* User Avatar */}
            <button
              type="button"
              onClick={() => navigate('settings')}
              className="hidden sm:block rounded-full focus:outline-none shrink-0"
              aria-label="Open profile settings"
            >
              <img
                src={settings.userProfile.avatarUrl}
                alt={settings.userProfile.fullName}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-cover border border-[#E4E7F0] dark:border-[#2C3346]"
              />
            </button>
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {children}
        </main>

        {/* Clean Minimal Footer */}
        <footer className="px-4 sm:px-6 lg:px-8 py-4 border-t border-[#E4E7F0] dark:border-[#242A3B] text-[11px] text-[#737B8C] dark:text-[#A1A7B5] flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>BILLWISE AI · Every Receipt. Every Detail. Intelligently Organised.</span>
          <span>
            {storageMode === 'cloud_firestore'
              ? 'Cloud synced · LKR & USD records'
              : 'Local workspace · Sign in via Settings to sync'}
          </span>
        </footer>
      </div>

      <HelpSupportModal open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
