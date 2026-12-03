import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Appearance } from 'react-native';
import {
  darkPalette,
  lightPalette,
  type ApiError,
  type ApiResult,
  type AppNotification,
  type AuthSession,
  type AuthUser,
  type BatteryTelemetrySnapshot,
  type DashboardOverviewResponse,
  type LoginRequest,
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
  wsState: WebSocketConnectionState;
  dashboardLoading: boolean;
  dashboardError: ApiError | null;
  login: (payload: LoginRequest) => Promise<ApiResult<AuthSession>>;
  register: (payload: RegisterRequest) => Promise<ApiResult<{ message: string; requiresEmailVerification: boolean }>>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  refreshDashboard: () => Promise<void>;
  refreshNotifications: () => Promise<void>;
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
  const [wsState, setWsState] = useState<WebSocketConnectionState>(
    mobileServices.websocket.getState()
  );
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState<ApiError | null>(null);

  const palette = theme === 'dark' ? darkPalette : lightPalette;

  const handleForceLogout = useCallback(() => {
    setUser(null);
    setOverview(null);
    setDevices([]);
    setNotifications([]);
    setUnreadCount(0);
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
    const res = await mobileServices.notification.listNotifications();
    if (res.ok) {
      setNotifications(res.data.items);
      setUnreadCount(res.data.unreadCount);
    }
  }, [user]);

  useEffect(() => {
    const unsubState = mobileServices.websocket.onStateChange(setWsState);
    const unsubEvent = mobileServices.websocket.onEvent((evt) => {
      if (evt.type === 'device.status_changed' || evt.type === 'device.connectivity') {
        void refreshDashboard();
      } else if (evt.type === 'notification.created') {
        void refreshNotifications();
      }
    });
    return () => {
      unsubState();
      unsubEvent();
    };
  }, [refreshDashboard, refreshNotifications]);

  useEffect(() => {
    if (user) {
      void refreshDashboard();
      void refreshNotifications();
    }
  }, [user, refreshDashboard, refreshNotifications]);

  const login = async (payload: LoginRequest) => {
    setAuthLoading(true);
    const res = await mobileServices.auth.login(payload);
    setAuthLoading(false);
    if (res.ok) {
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
    await mobileServices.auth.logout().catch(() => null);
    await clearSecureTokens();
    handleForceLogout();
  };

  const selectedDevice = devices.find((d) => d.id === selectedDeviceId) ?? null;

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
        wsState,
        dashboardLoading,
        dashboardError,
        login,
        register,
        logout,
        refreshProfile,
        refreshDashboard,
        refreshNotifications,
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
