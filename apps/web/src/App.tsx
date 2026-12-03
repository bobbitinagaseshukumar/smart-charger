import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { DashboardProvider } from './context/DashboardContext';
import { PublicLayout } from './components/layout/PublicLayout';
import { DashboardLayout } from './components/layout/DashboardLayout';
import { HomePage } from './pages/public/HomePage';
import {
  CompatibilityPage,
  FaqPage,
  FeaturesPage,
  HowItWorksPage,
  ProductPage,
  SecurityPage as PublicSecurityPage,
} from './pages/public/ProductAndTechPages';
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

const RequireAuth: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated } = useAuth();
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
};

export const AppRoutes: React.FC = () => (
  <Routes>
    <Route element={<PublicLayout />}>
      <Route path="/" element={<HomePage />} />
      <Route path="/product" element={<ProductPage />} />
      <Route path="/how-it-works" element={<HowItWorksPage />} />
      <Route path="/features" element={<FeaturesPage />} />
      <Route path="/compatibility" element={<CompatibilityPage />} />
      <Route path="/security" element={<PublicSecurityPage />} />
      <Route path="/faq" element={<FaqPage />} />
      <Route path="/support" element={<SupportPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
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

    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>
);

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <AuthProvider>
        <DashboardProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </DashboardProvider>
      </AuthProvider>
    </ThemeProvider>
  );
};

export default App;
