import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AdminProvider, useAdmin } from './context/AdminContext';
import { DashboardProvider } from './context/DashboardContext';
import { PublicLayout } from './components/layout/PublicLayout';
import { AppLoader } from './components';
import { HomePage } from './pages/public/HomePage';
import { HelpArticleDetailPage, HelpCenterPage } from './pages/public/HelpCenterPages';
import { PrivacyPage, SupportPage, TermsPage } from './pages/public/SupportAndLegalPages';
import { ForgotPasswordPage, LoginPage, RegisterPage } from './pages/public/AuthPages';
import { DashboardLayout } from './components/layout/DashboardLayout';
import { OverviewPage, SmartChargingHomePage } from './pages/dashboard/OverviewPage';
import { AdminLoginPage } from './pages/admin/AdminAuthAndOverviewPages';

// Code-split heavy secondary, dashboard, analytics, firmware, and admin chunks
// so initial landing and auth routes open immediately.
const ProductPage = lazy(() => import('./pages/public/ProductAndTechPages').then((m) => ({ default: m.ProductPage })));
const HowItWorksPage = lazy(() => import('./pages/public/ProductAndTechPages').then((m) => ({ default: m.HowItWorksPage })));
const FeaturesPage = lazy(() => import('./pages/public/ProductAndTechPages').then((m) => ({ default: m.FeaturesPage })));
const CompatibilityPage = lazy(() => import('./pages/public/ProductAndTechPages').then((m) => ({ default: m.CompatibilityPage })));
const FaqPage = lazy(() => import('./pages/public/ProductAndTechPages').then((m) => ({ default: m.FaqPage })));
const PublicSecurityPage = lazy(() => import('./pages/public/ProductAndTechPages').then((m) => ({ default: m.SecurityPage })));

const AdminLayout = lazy(() => import('./components/layout/AdminLayout').then((m) => ({ default: m.AdminLayout })));
const DevicesPage = lazy(() => import('./pages/dashboard/DevicePages').then((m) => ({ default: m.DevicesPage })));
const AddDevicePage = lazy(() => import('./pages/dashboard/DevicePages').then((m) => ({ default: m.AddDevicePage })));
const DeviceDetailPage = lazy(() => import('./pages/dashboard/DevicePages').then((m) => ({ default: m.DeviceDetailPage })));
const ChargingControlPage = lazy(() => import('./pages/dashboard/ChargingControlPage').then((m) => ({ default: m.ChargingControlPage })));
const AutomationPage = lazy(() => import('./pages/dashboard/AutomationAndSchedulesPages').then((m) => ({ default: m.AutomationPage })));
const SchedulesPage = lazy(() => import('./pages/dashboard/AutomationAndSchedulesPages').then((m) => ({ default: m.SchedulesPage })));
const HistoryPage = lazy(() => import('./pages/dashboard/AccountAndHistoryPages').then((m) => ({ default: m.HistoryPage })));
const NotificationsPage = lazy(() => import('./pages/dashboard/AccountAndHistoryPages').then((m) => ({ default: m.NotificationsPage })));
const ProfilePage = lazy(() => import('./pages/dashboard/AccountAndHistoryPages').then((m) => ({ default: m.ProfilePage })));
const DashboardSecurityPage = lazy(() => import('./pages/dashboard/AccountAndHistoryPages').then((m) => ({ default: m.SecurityPage })));
const AccountPreferencesPage = lazy(() => import('./pages/dashboard/AccountAndHistoryPages').then((m) => ({ default: m.AccountPreferencesPage })));
const DashboardSupportPage = lazy(() => import('./pages/dashboard/AccountAndHistoryPages').then((m) => ({ default: m.DashboardSupportPage })));
const CriticalAlertsPage = lazy(() => import('./pages/dashboard/NotificationCenterPages').then((m) => ({ default: m.CriticalAlertsPage })));
const NotificationDetailPage = lazy(() => import('./pages/dashboard/NotificationCenterPages').then((m) => ({ default: m.NotificationDetailPage })));
const NotificationHistoryPage = lazy(() => import('./pages/dashboard/NotificationCenterPages').then((m) => ({ default: m.NotificationHistoryPage })));
const NotificationSettingsPage = lazy(() => import('./pages/dashboard/NotificationCenterPages').then((m) => ({ default: m.NotificationSettingsPage })));
const AnalyticsDashboardPage = lazy(() => import('./pages/dashboard/AnalyticsAndReportsPages').then((m) => ({ default: m.AnalyticsDashboardPage })));
const ReportsAndSettingsPage = lazy(() => import('./pages/dashboard/AnalyticsAndReportsPages').then((m) => ({ default: m.ReportsAndSettingsPage })));
const SessionDetailPage = lazy(() => import('./pages/dashboard/AnalyticsAndReportsPages').then((m) => ({ default: m.SessionDetailPage })));
const DeviceFirmwarePage = lazy(() => import('./pages/dashboard/FirmwarePages').then((m) => ({ default: m.DeviceFirmwarePage })));
const FirmwareHistoryPage = lazy(() => import('./pages/dashboard/FirmwarePages').then((m) => ({ default: m.FirmwareHistoryPage })));
const DeviceSafetyPage = lazy(() => import('./pages/dashboard/DeviceSafetyPage').then((m) => ({ default: m.DeviceSafetyPage })));
const DevicePdCapabilityPage = lazy(() => import('./pages/dashboard/DevicePdCapabilityPage').then((m) => ({ default: m.DevicePdCapabilityPage })));
const DeviceProtocolCompatibilityPage = lazy(() => import('./pages/dashboard/DeviceProtocolCompatibilityPage').then((m) => ({ default: m.DeviceProtocolCompatibilityPage })));
const ChargingOptimizationPage = lazy(() => import('./pages/dashboard/ChargingOptimizationPage').then((m) => ({ default: m.ChargingOptimizationPage })));
const EnergyManagementPage = lazy(() => import('./pages/dashboard/EnergyManagementPage').then((m) => ({ default: m.EnergyManagementPage })));
const TariffChargingPlannerPage = lazy(() => import('./pages/dashboard/TariffChargingPlannerPage').then((m) => ({ default: m.TariffChargingPlannerPage })));
const DeviceDiagnosticsPage = lazy(() => import('./pages/dashboard/DeviceDiagnosticsPage').then((m) => ({ default: m.DeviceDiagnosticsPage })));

const AdminHomePage = lazy(() => import('./pages/admin/AdminAuthAndOverviewPages').then((m) => ({ default: m.AdminHomePage })));
const AdminDashboardPage = lazy(() => import('./pages/admin/AdminAuthAndOverviewPages').then((m) => ({ default: m.AdminPlatformOverviewPage })));
const AdminActivityPage = lazy(() => import('./pages/admin/AdminAuthAndOverviewPages').then((m) => ({ default: m.AdminActivityPage })));
const AdminSystemHealthPage = lazy(() => import('./pages/admin/AdminAuthAndOverviewPages').then((m) => ({ default: m.AdminSystemHealthPage })));
const AdminUsersPage = lazy(() => import('./pages/admin/AdminUsersAndDevicesPages').then((m) => ({ default: m.AdminUsersPage })));
const AdminDevicesPage = lazy(() => import('./pages/admin/AdminUsersAndDevicesPages').then((m) => ({ default: m.AdminDevicesPage })));
const AdminChargingPage = lazy(() => import('./pages/admin/AdminUsersAndDevicesPages').then((m) => ({ default: m.AdminChargingPage })));
const AdminNotificationsPage = lazy(() => import('./pages/admin/AdminCommsSupportAuditPages').then((m) => ({ default: m.AdminNotificationsPage })));
const AdminSupportPage = lazy(() => import('./pages/admin/AdminCommsSupportAuditPages').then((m) => ({ default: m.AdminSupportPage })));
const AdminSettingsPage = lazy(() => import('./pages/admin/AdminCommsSupportAuditPages').then((m) => ({ default: m.AdminSettingsPage })));
const AdminAuditLogsPage = lazy(() => import('./pages/admin/AdminCommsSupportAuditPages').then((m) => ({ default: m.AdminAuditLogsPage })));
const AdminFirmwarePage = lazy(() => import('./pages/admin/AdminFirmwarePage').then((m) => ({ default: m.AdminFirmwarePage })));
const AdminSimulatorPage = lazy(() => import('./pages/admin/AdminSimulatorPage').then((m) => ({ default: m.AdminSimulatorPage })));

const RequireAuth: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, otpVerified, isRestoringSession } = useAuth();
  const location = useLocation();
  if (isRestoringSession) {
    return <AppLoader fullScreen label="Restoring your session..." />;
  }
  if (!isAuthenticated || !otpVerified) {
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }
  return <>{children}</>;
};

const PublicHomeRoute: React.FC = () => {
  const { isAuthenticated, otpVerified, isRestoringSession } = useAuth();
  const { adminSession } = useAdmin();

  if (!isRestoringSession && isAuthenticated && otpVerified) {
    return <Navigate to={adminSession ? '/admin/home' : '/app'} replace />;
  }
  return <HomePage />;
};

const GuestAuthRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, otpVerified, isRestoringSession } = useAuth();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  const target = typeof from === 'string' && from.startsWith('/app/') ? from : '/app';
  if (!isRestoringSession && isAuthenticated && otpVerified) {
    return <Navigate to={target} replace />;
  }
  return <>{children}</>;
};

const RequireAdmin: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated } = useAuth();
  const { adminSession, checkingAdmin, hasCheckedAdmin, adminDeniedMessage, refreshAdminSession } = useAdmin();

  useEffect(() => {
    if (isAuthenticated && !adminSession && !hasCheckedAdmin && !checkingAdmin) {
      void refreshAdminSession();
    }
  }, [isAuthenticated, adminSession, hasCheckedAdmin, checkingAdmin, refreshAdminSession]);

  if (!isAuthenticated) {
    return <Navigate to="/admin/login" replace />;
  }

  if (checkingAdmin || (!hasCheckedAdmin && !adminSession)) {
    return (
      <div style={{ padding: 48 }}>
        <AppLoader label="Verifying administrative authorization..." />
      </div>
    );
  }

  if (!adminSession) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <div className="card" style={{ maxWidth: 460 }}>
          <h1 style={{ marginTop: 0, color: 'var(--danger)' }}>Access Denied</h1>
          <p style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
            {adminDeniedMessage || 'Your account does not hold administrative privileges to view this portal.'}
          </p>
          <div style={{ display: 'flex', gap: 10 }}>
            <Link to="/app" className="btn btn-outline btn-sm">Return to User Dashboard</Link>
            <Link to="/admin/login" className="btn btn-primary btn-sm">Admin Sign In</Link>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};

const RouteScrollReset: React.FC = () => {
  const { pathname, search, key } = useLocation();

  useEffect(() => {
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      try {
        window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      } catch {
        window.scrollTo(0, 0);
      }
    }
    if (typeof document !== 'undefined') {
      document.documentElement.scrollTop = 0;
      if (document.body) document.body.scrollTop = 0;
    }
  }, [pathname, search, key]);

  return null;
};

export const AppRoutes: React.FC = () => (
  <Suspense fallback={<AppLoader fullScreen label="Loading page..." />}>
    <RouteScrollReset />
    <Routes>
    <Route element={<PublicLayout />}>
      <Route path="/" element={<PublicHomeRoute />} />
      <Route path="/product" element={<ProductPage />} />
      <Route path="/how-it-works" element={<HowItWorksPage />} />
      <Route path="/features" element={<FeaturesPage />} />
      <Route path="/compatibility" element={<CompatibilityPage />} />
      <Route path="/security" element={<PublicSecurityPage />} />
      <Route path="/help" element={<HelpCenterPage />} />
      <Route path="/help/articles/:slug" element={<HelpArticleDetailPage />} />
      <Route path="/faq" element={<FaqPage />} />
      <Route path="/support" element={<SupportPage />} />
      <Route
        path="/login"
        element={
          <GuestAuthRoute>
            <LoginPage />
          </GuestAuthRoute>
        }
      />
      <Route
        path="/register"
        element={
          <GuestAuthRoute>
            <RegisterPage />
          </GuestAuthRoute>
        }
      />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/privacy" element={<PrivacyPage />} />
      <Route path="/terms" element={<TermsPage />} />
    </Route>

    <Route
      path="/app"
      element={
        <RequireAuth>
          <DashboardLayout />
        </RequireAuth>
      }
    >
      <Route index element={<SmartChargingHomePage />} />
      <Route path="dashboard" element={<OverviewPage />} />
      <Route path="help" element={<HelpCenterPage />} />
      <Route path="devices" element={<DevicesPage />} />
      <Route path="devices/add" element={<AddDevicePage />} />
      <Route path="devices/:deviceId" element={<DeviceDetailPage />} />
      <Route path="devices/:deviceId/safety" element={<DeviceSafetyPage />} />
      <Route path="devices/:deviceId/usb-pd" element={<DevicePdCapabilityPage />} />
      <Route path="devices/:deviceId/protocols" element={<DeviceProtocolCompatibilityPage />} />
      <Route path="devices/:deviceId/optimization" element={<ChargingOptimizationPage />} />
      <Route path="optimization" element={<ChargingOptimizationPage />} />
      <Route path="energy" element={<EnergyManagementPage />} />
      <Route path="tariff-planner" element={<TariffChargingPlannerPage />} />
      <Route path="devices/:deviceId/tariff-planner" element={<TariffChargingPlannerPage />} />
      <Route path="diagnostics" element={<DeviceDiagnosticsPage />} />
      <Route path="devices/:deviceId/diagnostics" element={<DeviceDiagnosticsPage />} />
      <Route path="devices/:deviceId/firmware" element={<DeviceFirmwarePage />} />
      <Route path="firmware/history" element={<FirmwareHistoryPage />} />
      <Route path="control" element={<ChargingControlPage />} />
      <Route path="automation" element={<AutomationPage />} />
      <Route path="schedules" element={<SchedulesPage />} />
      <Route path="history" element={<HistoryPage />} />
      <Route path="history/:deviceId/:sessionId" element={<SessionDetailPage />} />
      <Route path="analytics" element={<AnalyticsDashboardPage />} />
      <Route path="reports" element={<ReportsAndSettingsPage />} />
      <Route path="notifications" element={<NotificationsPage />} />
      <Route path="notifications/history" element={<NotificationHistoryPage />} />
      <Route path="notifications/settings" element={<NotificationSettingsPage />} />
      <Route path="notifications/:notificationId" element={<NotificationDetailPage />} />
      <Route path="alerts" element={<CriticalAlertsPage />} />
      <Route path="profile" element={<ProfilePage />} />
      <Route path="security" element={<DashboardSecurityPage />} />
      <Route path="preferences" element={<AccountPreferencesPage />} />
      <Route path="support" element={<DashboardSupportPage />} />
    </Route>

    <Route path="/admin/login" element={<AdminLoginPage />} />
    <Route
      path="/admin"
      element={
        <RequireAdmin>
          <AdminLayout />
        </RequireAdmin>
      }
    >
      <Route index element={<Navigate to="/admin/home" replace />} />
      <Route path="home" element={<AdminHomePage />} />
      <Route path="dashboard" element={<AdminDashboardPage />} />
      <Route path="overview" element={<Navigate to="/admin/dashboard" replace />} />
      <Route path="help" element={<HelpCenterPage />} />
      <Route path="users" element={<AdminUsersPage />} />
      <Route path="devices" element={<AdminDevicesPage />} />
      <Route path="charging" element={<AdminChargingPage />} />
      <Route path="notifications" element={<AdminNotificationsPage />} />
      <Route path="support" element={<AdminSupportPage />} />
      <Route path="firmware" element={<AdminFirmwarePage />} />
      <Route path="simulator" element={<AdminSimulatorPage />} />
      <Route path="activity" element={<AdminActivityPage />} />
      <Route path="system-health" element={<AdminSystemHealthPage />} />
      <Route path="settings" element={<AdminSettingsPage />} />
      <Route path="audit-logs" element={<AdminAuditLogsPage />} />
    </Route>

    <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  </Suspense>
);

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AdminProvider>
          <DashboardProvider>
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </DashboardProvider>
        </AdminProvider>
      </AuthProvider>
    </ThemeProvider>
  );
};

export default App;
