import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Appearance } from 'react-native';
import {
  darkPalette,
  lightPalette,
  type ApiError,
  type ApiResult,
  type AppNotification,
  type AuthUser,
  type BatteryTelemetrySnapshot,
  type CriticalAlertItem,
  type DashboardOverviewResponse,
  type LoginRequest,
  type LoginResponse,
  type RegisterRequest,
  type SmartSwitchDevice,
  type ThemeMode,
  type ThemePalette,
  type WebSocketConnectionState,
} from '@smart-switch/shared-types';
import {
  clearSecureTokens,
  loadStoredAccessToken,
  mobileServices,
  registerMobileUnauthorizedHandler,
  saveSecureTokens,
} from '../services/mobileServices';
import { batteryService } from '../services/batteryService';
import { pushRegistrationService } from '../services/pushRegistrationService';

interface MobileAppContextValue {
  theme: ThemeMode;
  palette: ThemePalette;
  setTheme: (mode: ThemeMode) => void;
  language: string;
  setLanguage: (lang: string) => void;
  user: AuthUser | null;
  isAuthenticated: boolean;
  bootstrapping: boolean;
  authLoading: boolean;
  overview: DashboardOverviewResponse | null;
  devices: SmartSwitchDevice[];
  selectedDevice: SmartSwitchDevice | null;
  selectDevice: (deviceId: string) => void;
  battery: BatteryTelemetrySnapshot | null;
  notifications: AppNotification[];
  unreadCount: number;
  criticalUnreadCount: number;
  criticalAlerts: CriticalAlertItem[];
  activeCriticalAlertsCount: number;
  wsState: WebSocketConnectionState;
  dashboardLoading: boolean;
  dashboardError: ApiError | null;
  login: (payload: LoginRequest) => Promise<ApiResult<LoginResponse>>;
  register: (payload: RegisterRequest) => Promise<ApiResult<{ message: string; requiresEmailVerification: boolean }>>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  refreshDashboard: () => Promise<void>;
  refreshNotifications: () => Promise<void>;
  refreshCriticalAlerts: () => Promise<void>;
  refreshBattery: () => Promise<void>;
}

const MobileAppContext = createContext<MobileAppContextValue | undefined>(undefined);

export const MobileAppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const sysScheme = Appearance.getColorScheme() === 'dark' ? 'dark' : 'light';
  const [theme, setTheme] = useState<ThemeMode>(sysScheme);
  const [language, setLanguage] = useState('en');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [bootstrapping, setBootstrapping] = useState(true);
  const [authLoading, setAuthLoading] = useState(false);

  const [overview, setOverview] = useState<DashboardOverviewResponse | null>(null);
  const [devices, setDevices] = useState<SmartSwitchDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [battery, setBattery] = useState<BatteryTelemetrySnapshot | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [criticalUnreadCount, setCriticalUnreadCount] = useState(0);
  const [criticalAlerts, setCriticalAlerts] = useState<CriticalAlertItem[]>([]);
  const [wsState, setWsState] = useState<WebSocketConnectionState>(
    mobileServices.websocket.getState()
  );
  const prevWsStateRef = useRef<WebSocketConnectionState>(wsState);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState<ApiError | null>(null);

  const palette = theme === 'dark' ? darkPalette : lightPalette;

  const handleForceLogout = useCallback(() => {
    setUser(null);
    setOverview(null);
    setDevices([]);
    setNotifications([]);
    setUnreadCount(0);
    setCriticalUnreadCount(0);
    setCriticalAlerts([]);
    mobileServices.websocket.disconnect();
  }, []);

  useEffect(() => {
    registerMobileUnauthorizedHandler(handleForceLogout);
    const bootstrap = async () => {
      const token = await loadStoredAccessToken();
      if (token) {
        const prof = await mobileServices.user.getProfile();
        if (prof.ok) {
          setUser(prof.data);
          void mobileServices.websocket.connect();
        } else if (prof.error.code === 'UNAUTHORIZED') {
          await clearSecureTokens();
        }
      }
      setBootstrapping(false);
    };
    void bootstrap();
  }, [handleForceLogout]);

  const refreshBattery = useCallback(async () => {
    const snap = await batteryService.readCurrentBattery();
    setBattery((prev) => {
      if (snap.source === 'UNAVAILABLE' && prev && prev.percentage !== null) {
        return { ...prev, source: 'LAST_REPORTED', isStale: true };
      }
      return snap;
    });
  }, []);

  useEffect(() => {
    void refreshBattery();
    const unsub = batteryService.subscribeBatteryUpdates((snap) => setBattery(snap));
    return unsub;
  }, [refreshBattery]);

  const refreshDashboard = useCallback(async () => {
    if (!user) return;
    setDashboardLoading(true);
    setDashboardError(null);
    const res = await mobileServices.device.getDashboardOverview();
    setDashboardLoading(false);
    if (res.ok) {
      setOverview(res.data);
      setDevices(res.data.devices);
      setUnreadCount(res.data.unreadNotifications);
      setSelectedDeviceId((prev) =>
        prev && res.data.devices.some((d) => d.id === prev)
          ? prev
          : res.data.devices[0]?.id ?? null
      );
    } else {
      setDashboardError(res.error);
    }
  }, [user]);

  const refreshNotifications = useCallback(async () => {
    if (!user) return;
    const res = await mobileServices.notification.listNotifications({ limit: 30 });
    if (res.ok) {
      setNotifications(res.data.items);
      setUnreadCount(res.data.unreadCount);
      setCriticalUnreadCount(
        res.data.criticalUnreadCount ??
          res.data.items.filter((n) => !n.isRead && n.severity === 'critical').length
      );
    }
  }, [user]);

  const refreshCriticalAlerts = useCallback(async () => {
    if (!user) return;
    const res = await mobileServices.notification.listCriticalAlerts({ status: 'ACTIVE' });
    if (res.ok) {
      setCriticalAlerts(res.data);
    }
  }, [user]);

  useEffect(() => {
    const unsubState = mobileServices.websocket.onStateChange(setWsState);
    const unsubEvent = mobileServices.websocket.onEvent((evt) => {
      if (
        evt.type === 'device.status_changed' ||
        evt.type === 'device.connectivity' ||
        evt.type === 'device.status.updated'
      ) {
        void refreshDashboard();
      } else if (
        evt.type === 'notification.created' ||
        evt.type === 'notification.updated' ||
        evt.type === 'notification.read' ||
        evt.type === 'notification.deleted'
      ) {
        void refreshNotifications();
      } else if (evt.type === 'critical_alert.created' || evt.type === 'critical_alert.updated') {
        void refreshCriticalAlerts();
        void refreshNotifications();
      }
    });
    return () => {
      unsubState();
      unsubEvent();
    };
  }, [refreshCriticalAlerts, refreshDashboard, refreshNotifications]);

  useEffect(() => {
    if (user && prevWsStateRef.current !== 'CONNECTED' && wsState === 'CONNECTED') {
      void refreshNotifications();
      void refreshCriticalAlerts();
    }
    prevWsStateRef.current = wsState;
  }, [user, wsState, refreshCriticalAlerts, refreshNotifications]);

  useEffect(() => {
    if (user) {
      void refreshDashboard();
      void refreshNotifications();
      void refreshCriticalAlerts();
    }
  }, [user, refreshCriticalAlerts, refreshDashboard, refreshNotifications]);

  const login = async (payload: LoginRequest) => {
    setAuthLoading(true);
    const res = await mobileServices.auth.login(payload);
    setAuthLoading(false);
    if (res.ok && 'accessToken' in res.data && res.data.accessToken && res.data.user) {
      await saveSecureTokens(res.data.accessToken, res.data.refreshToken);
      setUser(res.data.user);
      void mobileServices.websocket.connect();
    }
    return res;
  };

  const register = async (payload: RegisterRequest) => {
    setAuthLoading(true);
    const res = await mobileServices.auth.register(payload);
    setAuthLoading(false);
    return res;
  };

  const refreshProfile = useCallback(async () => {
    const prof = await mobileServices.user.getProfile();
    if (prof.ok) {
      setUser(prof.data);
      if (prof.data.themePreference === 'light' || prof.data.themePreference === 'dark') {
        setTheme(prof.data.themePreference);
      }
      if (prof.data.language) {
        setLanguage(prof.data.language);
      }
    }
  }, []);

  const logout = async () => {
    await pushRegistrationService.revokeOnLogout().catch(() => undefined);
    await mobileServices.auth.logout().catch(() => null);
    await clearSecureTokens();
    handleForceLogout();
  };

  const selectedDevice = devices.find((d) => d.id === selectedDeviceId) ?? null;
  const activeCriticalAlertsCount = criticalAlerts.filter((a) => a.status === 'ACTIVE').length;

  return (
    <MobileAppContext.Provider
      value={{
        theme,
        palette,
        setTheme,
        language,
        setLanguage,
        user,
        isAuthenticated: Boolean(user),
        bootstrapping,
        authLoading,
        overview,
        devices,
        selectedDevice,
        selectDevice: setSelectedDeviceId,
        battery,
        notifications,
        unreadCount,
        criticalUnreadCount,
        criticalAlerts,
        activeCriticalAlertsCount,
        wsState,
        dashboardLoading,
        dashboardError,
        login,
        register,
        logout,
        refreshProfile,
        refreshDashboard,
        refreshNotifications,
        refreshCriticalAlerts,
        refreshBattery,
      }}
    >
      {children}
    </MobileAppContext.Provider>
  );
};

export function useMobileApp() {
  const ctx = useContext(MobileAppContext);
  if (!ctx) throw new Error('useMobileApp must be used inside MobileAppProvider');
  return ctx;
}
