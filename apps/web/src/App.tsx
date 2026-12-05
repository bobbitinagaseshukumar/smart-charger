import React from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AdminProvider, useAdmin } from './context/AdminContext';
import { DashboardProvider } from './context/DashboardContext';
import { PublicLayout } from './components/layout/PublicLayout';
import { DashboardLayout } from './components/layout/DashboardLayout';
import { AdminLayout } from './components/layout/AdminLayout';
import { AppLoader } from './components';
import { HomePage } from './pages/public/HomePage';
import {
  CompatibilityPage,
  FaqPage,
  FeaturesPage,
  HowItWorksPage,
  ProductPage,
  SecurityPage as PublicSecurityPage,
} from './pages/public/ProductAndTechPages';
import { HelpArticleDetailPage, HelpCenterPage } from './pages/public/HelpCenterPages';
import { PrivacyPage, SupportPage, TermsPage } from './pages/public/SupportAndLegalPages';
import { ForgotPasswordPage, LoginPage, RegisterPage } from './pages/public/AuthPages';
import { OverviewPage } from './pages/dashboard/OverviewPage';
import { AddDevicePage, DeviceDetailPage, DevicesPage } from './pages/dashboard/DevicePages';
import { ChargingControlPage } from './pages/dashboard/ChargingControlPage';
import { AutomationPage, SchedulesPage } from './pages/dashboard/AutomationAndSchedulesPages';
import {
  AccountPreferencesPage,
  DashboardSupportPage,
  HistoryPage,
  NotificationsPage,
  ProfilePage,
  SecurityPage as DashboardSecurityPage,
} from './pages/dashboard/AccountAndHistoryPages';
import {
  CriticalAlertsPage,
  NotificationDetailPage,
  NotificationHistoryPage,
  NotificationSettingsPage,
} from './pages/dashboard/NotificationCenterPages';
import {
  AnalyticsDashboardPage,
  ReportsAndSettingsPage,
  SessionDetailPage,
} from './pages/dashboard/AnalyticsAndReportsPages';
import {
  DeviceFirmwarePage,
  FirmwareHistoryPage,
} from './pages/dashboard/FirmwarePages';
import { DeviceSafetyPage } from './pages/dashboard/DeviceSafetyPage';
import { DevicePdCapabilityPage } from './pages/dashboard/DevicePdCapabilityPage';
import { DeviceProtocolCompatibilityPage } from './pages/dashboard/DeviceProtocolCompatibilityPage';
import { ChargingOptimizationPage } from './pages/dashboard/ChargingOptimizationPage';
import { EnergyManagementPage } from './pages/dashboard/EnergyManagementPage';
import { TariffChargingPlannerPage } from './pages/dashboard/TariffChargingPlannerPage';
import { DeviceDiagnosticsPage } from './pages/dashboard/DeviceDiagnosticsPage';
import {
  AdminActivityPage,
  AdminDashboardPage,
  AdminLoginPage,
  AdminSystemHealthPage,
} from './pages/admin/AdminAuthAndOverviewPages';
import {
  AdminChargingPage,
  AdminDevicesPage,
  AdminUsersPage,
} from './pages/admin/AdminUsersAndDevicesPages';
import {
  AdminAuditLogsPage,
  AdminNotificationsPage,
  AdminSettingsPage,
  AdminSupportPage,
} from './pages/admin/AdminCommsSupportAuditPages';
import { AdminFirmwarePage } from './pages/admin/AdminFirmwarePage';
import { AdminSimulatorPage } from './pages/admin/AdminSimulatorPage';

const RequireAuth: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, otpVerified, isRestoringSession } = useAuth();
  if (isRestoringSession) {
    return <AppLoader fullScreen label="Initializing Smart Switch..." />;
  }
  if (!isAuthenticated || !otpVerified) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
};

const PublicHomeRoute: React.FC = () => {
  const { isAuthenticated, otpVerified, isRestoringSession } = useAuth();
  if (isRestoringSession) {
    return <AppLoader fullScreen label="Initializing Smart Switch..." />;
  }
  if (isAuthenticated && otpVerified) {
    return <Navigate to="/app" replace />;
  }
  return <HomePage />;
};

const GuestAuthRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, otpVerified, isRestoringSession } = useAuth();
  if (!isRestoringSession && isAuthenticated && otpVerified) {
    return <Navigate to="/app" replace />;
  }
  return <>{children}</>;
};

const RequireAdmin: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated } = useAuth();
  const { adminSession, checkingAdmin, adminDeniedMessage } = useAdmin();

  if (!isAuthenticated) {
    return <Navigate to="/admin/login" replace />;
  }

  if (checkingAdmin) {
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

export const AppRoutes: React.FC = () => (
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
      <Route index element={<OverviewPage />} />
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
      <Route index element={<Navigate to="/admin/dashboard" replace />} />
      <Route path="dashboard" element={<AdminDashboardPage />} />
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
