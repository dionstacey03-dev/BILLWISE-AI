/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AccessDenied } from './components/AccessDenied';
import { AuthGate } from './components/AuthGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastContainer } from './components/ToastContainer';
import { AppStateProvider, useAppState } from './hooks/useAppState';
import { AuthProvider } from './hooks/useAuth';
import { useTheme } from './hooks/useTheme';
import { ToastProvider } from './hooks/useToast';
import { AppShell } from './layouts/AppShell';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { AssistantPage } from './pages/AssistantPage';
import { AuditLogPage } from './pages/AuditLogPage';
import { DocumentsPage } from './pages/DocumentsPage';
import { ExtractionResultsPage } from './pages/ExtractionResultsPage';
import { ForecastingPage } from './pages/ForecastingPage';
import { InsightsPage } from './pages/InsightsPage';
import { InvoicesPage } from './pages/InvoicesPage';
import { OverviewPage } from './pages/OverviewPage';
import { ReceiptsPage } from './pages/ReceiptsPage';
import { ReportsPage } from './pages/ReportsPage';
import { ScannerPage } from './pages/ScannerPage';
import { SettingsPage } from './pages/SettingsPage';
import { TaxIntelligencePage } from './pages/TaxIntelligencePage';
import { TeamPage } from './pages/TeamPage';
import { VendorsPage } from './pages/VendorsPage';
import { hasPermission } from './services/permissions';

function BillwiseRouter({
  theme,
  themePreference,
  onToggleTheme,
  onChangeThemePreference,
}: {
  theme: 'light' | 'dark';
  themePreference: 'light' | 'dark' | 'system';
  onToggleTheme: () => void;
  onChangeThemePreference: (pref: 'light' | 'dark' | 'system') => void;
}) {
  const { activeRoute, currentRole } = useAppState();

  const renderPage = () => {
    switch (activeRoute) {
      case 'overview':
        return <OverviewPage theme={theme} />;
      case 'documents':
        return <DocumentsPage />;
      case 'scanner':
        return hasPermission(currentRole, 'documents.upload') ? (
          <ScannerPage />
        ) : (
          <AccessDenied
            title="Read-only workspace access"
            description="Viewers cannot upload or scan new documents. Ask a workspace Owner or Admin to update your role."
          />
        );
      case 'extraction':
        return <ExtractionResultsPage />;
      case 'invoices':
        return <InvoicesPage />;
      case 'receipts':
        return <ReceiptsPage />;
      case 'vendors':
        return <VendorsPage />;
      case 'analytics':
        return <AnalyticsPage theme={theme} />;
      case 'assistant':
        return <AssistantPage />;
      case 'insights':
        return <InsightsPage />;
      case 'forecasting':
        return <ForecastingPage theme={theme} />;
      case 'tax':
        return <TaxIntelligencePage theme={theme} />;
      case 'reports':
        return <ReportsPage />;
      case 'team':
        return <TeamPage />;
      case 'audit':
        return hasPermission(currentRole, 'audit.view') ? (
          <AuditLogPage />
        ) : (
          <AccessDenied
            title="Audit log restricted"
            description="Only workspace Owners, Admins, and Accountants can view the immutable audit trail."
          />
        );
      case 'settings':
        return (
          <SettingsPage
            themePreference={themePreference}
            onChangeThemePreference={onChangeThemePreference}
          />
        );
      default:
        return <OverviewPage theme={theme} />;
    }
  };

  return (
    <AppShell theme={theme} onToggleTheme={onToggleTheme}>
      {renderPage()}
    </AppShell>
  );
}

export default function App() {
  const { theme, preference, setPreference, toggleTheme } = useTheme();

  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <AppStateProvider>
            <AuthGate>
              <BillwiseRouter
                theme={theme}
                themePreference={preference}
                onToggleTheme={toggleTheme}
                onChangeThemePreference={setPreference}
              />
            </AuthGate>
            <ToastContainer />
          </AppStateProvider>
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
