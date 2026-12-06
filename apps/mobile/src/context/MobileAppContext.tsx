import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Appearance, AppState, type AppStateStatus } from 'react-native';
import { darkPalette, lightPalette } from '@smart-switch/shared-types';
import type {
  ApiError,
  ApiResult,
  AppNotification,
  AuthSession,
  AuthUser,
  BatteryTelemetrySnapshot,
  CriticalAlertItem,
  DashboardOverviewResponse,
  LoginOtpChallengeResponse,
  LoginRequest,
  LoginResponse,
  RegisterRequest,
  RegisterResponse,
  SmartSwitchDevice,
  ThemeMode,
  ThemePalette,
  VerifyLoginOtpRequest,
  WebSocketConnectionState,
} from '@smart-switch/shared-types';
import {
  mobileServices,
  registerMobileUnauthorizedHandler,
  saveSecureTokens,
} from '../services/mobileServices';
import {
  executeMobileGoogleLogin,
  executeMobileLogin,
  executeMobileLogout,
  executeMobileRegister,
  executeMobileVerifyLoginOtp,
  isLoginOtpChallenge,
  restoreMobileSession,
} from '../services/mobileAuthController';
import { batteryService, getOrCreateMobileClientId } from '../services/batteryService';
import {
  pushRegistrationService,
  type PushNotificationTapTarget,
  type PushRegistrationOutcome,
} from '../services/pushRegistrationService';

interface MobileAppContextValue {
  theme: ThemeMode;
  palette: ThemePalette;
  setTheme: (mode: ThemeMode) => void;
  language: string;
  setLanguage: (lang: string) => void;
  user: AuthUser | null;
  otpVerified: boolean;
  isAuthenticated: boolean;
  bootstrapping: boolean;
  authLoading: boolean;
  pendingLoginChallenge: LoginOtpChallengeResponse | null;
  overview: DashboardOverviewResponse | null;
  devices: SmartSwitchDevice[];
  selectedDevice: SmartSwitchDevice | null;
  selectDevice: (deviceId: string) => void;
  battery: BatteryTelemetrySnapshot | null;
  mobileClientId: string | null;
  isSelectedDeviceBoundToPhone: boolean;
  bindPhoneToDevice: (deviceId: string) => Promise<ApiResult<SmartSwitchDevice>>;
  unbindPhoneFromDevice: (deviceId: string) => Promise<ApiResult<SmartSwitchDevice>>;
  pushStatus: PushRegistrationOutcome | null;
  pendingTapTarget: PushNotificationTapTarget | null;
  consumePendingTapTarget: () => void;
  enablePushNotifications: () => Promise<PushRegistrationOutcome>;
  notifications: AppNotification[];
  unreadCount: number;
  criticalUnreadCount: number;
  criticalAlerts: CriticalAlertItem[];
  activeCriticalAlertsCount: number;
  wsState: WebSocketConnectionState;
  lastCommandEvent: {
    type: string;
    deviceId?: string;
    payload?: Record<string, unknown>;
    timestamp?: string;
  } | null;
  dashboardLoading: boolean;
  dashboardError: ApiError | null;
  login: (payload: LoginRequest) => Promise<ApiResult<LoginResponse>>;
  loginWithGoogle: () => Promise<ApiResult<LoginResponse>>;
  verifyLoginOtp: (payload: VerifyLoginOtpRequest) => Promise<ApiResult<AuthSession>>;
  resendLoginOtp: () => Promise<ApiResult<LoginResponse> | null>;
  clearPendingLoginChallenge: () => void;
  applyAuthSession: (session: AuthSession) => Promise<void>;
  register: (payload: RegisterRequest) => Promise<ApiResult<RegisterResponse>>;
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
  const [otpVerified, setOtpVerified] = useState(false);
  const [pendingLoginChallenge, setPendingLoginChallenge] =
    useState<LoginOtpChallengeResponse | null>(null);
  const [bootstrapping, setBootstrapping] = useState(true);
  const [authLoading, setAuthLoading] = useState(false);

  const [overview, setOverview] = useState<DashboardOverviewResponse | null>(null);
  const [devices, setDevices] = useState<SmartSwitchDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [battery, setBattery] = useState<BatteryTelemetrySnapshot | null>(null);
  const [mobileClientId, setMobileClientId] = useState<string | null>(null);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const lastSyncedBatteryRef = useRef<{
    deviceId: string;
    percentage: number;
    chargingState: string;
    atMs: number;
  } | null>(null);
  const lastEventWatermarkRef = useRef<Map<string, number>>(new Map());
  const [pushStatus, setPushStatus] = useState<PushRegistrationOutcome | null>(null);
  const [pendingTapTarget, setPendingTapTarget] = useState<PushNotificationTapTarget | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [criticalUnreadCount, setCriticalUnreadCount] = useState(0);
  const [criticalAlerts, setCriticalAlerts] = useState<CriticalAlertItem[]>([]);
  const [wsState, setWsState] = useState<WebSocketConnectionState>(
    mobileServices.websocket.getState()
  );
  const prevWsStateRef = useRef<WebSocketConnectionState>(wsState);
  const [lastCommandEvent, setLastCommandEvent] = useState<{
    type: string;
    deviceId?: string;
    payload?: Record<string, unknown>;
    timestamp?: string;
  } | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState<ApiError | null>(null);

  const palette = theme === 'dark' ? darkPalette : lightPalette;

  const handleForceLogout = useCallback(() => {
    setUser(null);
    setOtpVerified(false);
    setPendingLoginChallenge(null);
    setOverview(null);
    setDevices([]);
    setSelectedDeviceId(null);
    setNotifications([]);
    setUnreadCount(0);
    setCriticalUnreadCount(0);
    setCriticalAlerts([]);
    mobileServices.websocket.disconnect();
  }, []);

  const applyVerifiedSession = useCallback(async (session: AuthSession) => {
    await saveSecureTokens(session.accessToken, session.refreshToken);
    setUser(session.user);
    setOtpVerified(session.otpVerified !== false);
    setPendingLoginChallenge(null);
    void mobileServices.websocket.connect();
  }, []);

  useEffect(() => {
    registerMobileUnauthorizedHandler(handleForceLogout);
    let cancelled = false;
    const bootstrap = async () => {
      const outcome = await restoreMobileSession();
      if (!cancelled && outcome.restored && outcome.user) {
        setUser(outcome.user);
        setOtpVerified(outcome.otpVerified);
        void mobileServices.websocket.connect();
      }
      if (!cancelled) setBootstrapping(false);
    };
    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [handleForceLogout]);

  useEffect(() => {
    void getOrCreateMobileClientId().then(setMobileClientId).catch(() => undefined);
  }, []);

  const refreshBattery = useCallback(async () => {
    const snap = await batteryService.readCurrentBattery();
    setBattery((prev) => {
      if (snap.source === 'UNAVAILABLE' && prev && prev.percentage !== null) {
        return {
          ...prev,
          source: 'LAST_REPORTED',
          sourceCategory: 'MOBILE_LOCAL',
          sourceLabel: 'Mobile Phone (Local • Stale)',
          isValid: false,
          isStale: true,
        };
      }
      return snap;
    });
  }, []);

  useEffect(() => {
    let unsubBattery: (() => void) | null = null;
    const startWatching = () => {
      if (unsubBattery) return;
      void refreshBattery();
      unsubBattery = batteryService.subscribeBatteryUpdates((snap) => setBattery(snap));
    };
    const stopWatching = () => {
      if (!unsubBattery) return;
      unsubBattery();
      unsubBattery = null;
    };

    if (appStateRef.current === 'active') {
      startWatching();
    } else {
      void refreshBattery();
    }

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      const prevState = appStateRef.current;
      appStateRef.current = nextState;
      if (nextState === 'active' && prevState !== 'active') {
        startWatching();
      } else if (nextState !== 'active') {
        stopWatching();
      }
    });

    return () => {
      stopWatching();
      appStateSub.remove();
    };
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
    const lastSeqByDevice = new Map<string, number>();
    const lastRefreshByDevice = new Map<string, number>();

    const unsubState = mobileServices.websocket.onStateChange((next) => {
      setWsState(next);
      if (
        next === 'FAILED' ||
        (prevWsStateRef.current === 'CONNECTED' &&
          (next === 'DISCONNECTED' || next === 'RECONNECTING'))
      ) {
        setDevices((prev) =>
          prev.map((d) =>
            d.liveElectrical ? { ...d, liveElectrical: { ...d.liveElectrical, isStale: true } } : d
          )
        );
      }
    });
    const unsubEvent = mobileServices.websocket.onEvent((evt) => {
      const eventMs = evt.timestamp ? new Date(evt.timestamp).getTime() : Date.now();
      const dedupKey = `${evt.deviceId ?? 'global'}:${evt.type}`;
      const prevMs = lastEventWatermarkRef.current.get(dedupKey) ?? 0;
      if (Number.isFinite(eventMs) && eventMs < prevMs) {
        return;
      }
      lastEventWatermarkRef.current.set(dedupKey, Number.isFinite(eventMs) ? eventMs : Date.now());

      if (evt.type === 'telemetry.received' && evt.deviceId) {
        const ctrl = (evt.payload as { controllerTelemetry?: Record<string, unknown> } | undefined)
          ?.controllerTelemetry;
        if (ctrl) {
          const seq = typeof ctrl.telemetrySeq === 'number' ? ctrl.telemetrySeq : null;
          if (seq !== null) {
            const prevSeq = lastSeqByDevice.get(evt.deviceId) ?? -1;
            if (seq <= prevSeq) return;
            lastSeqByDevice.set(evt.deviceId, seq);
          }

          setDevices((prev) =>
            prev.map((d) =>
              d.id === evt.deviceId
                ? {
                    ...d,
                    isOnline: true,
                    relayState: (ctrl.actualSwitchState as SmartSwitchDevice['relayState']) ?? d.relayState,
                    lastSeenAt: typeof ctrl.reportedAt === 'string' ? ctrl.reportedAt : d.lastSeenAt,
                    liveElectrical: {
                      voltageV: typeof ctrl.outputVoltageV === 'number' ? ctrl.outputVoltageV : null,
                      currentA: typeof ctrl.outputCurrentA === 'number' ? ctrl.outputCurrentA : null,
                      calculatedPowerW:
                        typeof ctrl.calculatedPowerW === 'number'
                          ? ctrl.calculatedPowerW
                          : typeof ctrl.powerW === 'number'
                          ? ctrl.powerW
                          : null,
                      reportedPowerW: typeof ctrl.reportedPowerW === 'number' ? ctrl.reportedPowerW : null,
                      energyWh: typeof ctrl.energyWh === 'number' ? ctrl.energyWh : null,
                      energyMethod:
                        (ctrl.energyMethod as NonNullable<SmartSwitchDevice['liveElectrical']>['energyMethod']) ??
                        'unavailable',
                      chargerTempC: typeof ctrl.temperatureC === 'number' ? ctrl.temperatureC : null,
                      connectorTempC:
                        typeof ctrl.connectorTemperatureC === 'number' ? ctrl.connectorTemperatureC : null,
                      thermalState:
                        (ctrl.thermalState as NonNullable<SmartSwitchDevice['liveElectrical']>['thermalState']) ??
                        'UNAVAILABLE',
                      sensorId: typeof ctrl.sensorId === 'string' ? ctrl.sensorId : null,
                      calibrationStatus:
                        (ctrl.calibrationStatus as NonNullable<
                          SmartSwitchDevice['liveElectrical']
                        >['calibrationStatus']) ?? 'unknown',
                      measurementValid: ctrl.measurementValid !== false,
                      telemetrySeq: seq,
                      targetProfileId: typeof ctrl.targetProfileId === 'string' ? ctrl.targetProfileId : null,
                      chargingSessionId:
                        typeof ctrl.chargingSessionId === 'string' ? ctrl.chargingSessionId : null,
                      lastTelemetryAt:
                        typeof ctrl.reportedAt === 'string' ? ctrl.reportedAt : evt.timestamp ?? null,
                      isStale: false,
                    },
                  }
                : d
            )
          );

          const isCriticalSafety =
            ctrl.safetyLocked === true ||
            ctrl.actualSwitchState === 'FAULT' ||
            ctrl.thermalState === 'CRITICAL' ||
            Boolean(ctrl.faultState);
          const nowMs = Date.now();
          const lastRefresh = lastRefreshByDevice.get(evt.deviceId) ?? 0;
          if (isCriticalSafety || nowMs - lastRefresh >= 3000) {
            lastRefreshByDevice.set(evt.deviceId, nowMs);
            void refreshDashboard();
          }
          return;
        }
        void refreshDashboard();
      } else if (
        evt.type === 'device.status_changed' ||
        evt.type === 'device.connectivity' ||
        evt.type === 'device.status.updated' ||
        evt.type === 'device.connected' ||
        evt.type === 'device.disconnected' ||
        evt.type === 'charging.started' ||
        evt.type === 'charging.stopped' ||
        evt.type === 'charging.configuration.updated' ||
        evt.type === 'session.updated' ||
        evt.type === 'command.ack' ||
        evt.type === 'command.acknowledged' ||
        evt.type === 'command.executed' ||
        evt.type === 'command.failed'
      ) {
        if (evt.type === 'device.disconnected' && evt.deviceId) {
          setDevices((prev) =>
            prev.map((d) =>
              d.id === evt.deviceId
                ? {
                    ...d,
                    isOnline: false,
                    transport: 'DISCONNECTED',
                    liveElectrical: d.liveElectrical ? { ...d.liveElectrical, isStale: true } : d.liveElectrical,
                  }
                : d
            )
          );
        }
        if (
          evt.type === 'command.ack' ||
          evt.type === 'command.acknowledged' ||
          evt.type === 'command.executed' ||
          evt.type === 'command.failed'
        ) {
          setLastCommandEvent({
            type: evt.type,
            deviceId: evt.deviceId,
            payload: evt.payload,
            timestamp: evt.timestamp,
          });
        }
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
      void refreshDashboard();
      void refreshNotifications();
      void refreshCriticalAlerts();
    }
    prevWsStateRef.current = wsState;
  }, [user, wsState, refreshCriticalAlerts, refreshDashboard, refreshNotifications]);

  useEffect(() => {
    if (user) {
      void refreshDashboard();
      void refreshNotifications();
      void refreshCriticalAlerts();
    }
  }, [user, refreshCriticalAlerts, refreshDashboard, refreshNotifications]);

  const login = async (payload: LoginRequest) => {
    setAuthLoading(true);
    const outcome = await executeMobileLogin(payload);
    setAuthLoading(false);
    if (outcome.challenge) {
      setUser(null);
      setOtpVerified(false);
      setPendingLoginChallenge(outcome.challenge);
    } else if (outcome.session) {
      setUser(outcome.session.user);
      setOtpVerified(outcome.session.otpVerified !== false);
      setPendingLoginChallenge(null);
      void mobileServices.websocket.connect();
    }
    return outcome.result;
  };

  const loginWithGoogle = async () => {
    setAuthLoading(true);
    const outcome = await executeMobileGoogleLogin();
    setAuthLoading(false);
    if (outcome.challenge) {
      setUser(null);
      setOtpVerified(false);
      setPendingLoginChallenge(outcome.challenge);
    } else if (outcome.session) {
      setUser(outcome.session.user);
      setOtpVerified(outcome.session.otpVerified !== false);
      setPendingLoginChallenge(null);
      void mobileServices.websocket.connect();
    }
    return outcome.result;
  };

  const verifyLoginOtp = async (payload: VerifyLoginOtpRequest) => {
    setAuthLoading(true);
    const outcome = await executeMobileVerifyLoginOtp(payload);
    setAuthLoading(false);
    if (outcome.session) {
      setUser(outcome.session.user);
      setOtpVerified(outcome.session.otpVerified !== false);
      setPendingLoginChallenge(null);
      void mobileServices.websocket.connect();
    }
    return outcome.result;
  };

  const resendLoginOtp = async (): Promise<ApiResult<LoginResponse> | null> => {
    if (!pendingLoginChallenge) return null;
    setAuthLoading(true);
    const res = await mobileServices.auth.resendLoginOtp({
      email: pendingLoginChallenge.email,
      challengeToken: pendingLoginChallenge.challengeToken,
    });
    setAuthLoading(false);
    if (res.ok && isLoginOtpChallenge(res.data)) {
      setPendingLoginChallenge(res.data);
    }
    return res;
  };

  const clearPendingLoginChallenge = useCallback(() => {
    setPendingLoginChallenge(null);
    setOtpVerified(false);
  }, []);

  const applyAuthSession = useCallback(
    async (session: AuthSession) => {
      await applyVerifiedSession(session);
    },
    [applyVerifiedSession]
  );

  const register = async (payload: RegisterRequest) => {
    setAuthLoading(true);
    const res = await executeMobileRegister(payload);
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
    lastSyncedBatteryRef.current = null;
    await executeMobileLogout();
    handleForceLogout();
  };

  const selectedDevice = useMemo(
    () => devices.find((d) => d.id === selectedDeviceId) ?? null,
    [devices, selectedDeviceId]
  );
  const isSelectedDeviceBoundToPhone = Boolean(
    selectedDevice &&
      mobileClientId &&
      selectedDevice.targetDeviceKind === 'controller_phone' &&
      selectedDevice.pairedPhoneClientId === mobileClientId
  );

  useEffect(() => {
    if (
      !user ||
      !otpVerified ||
      !selectedDevice ||
      !isSelectedDeviceBoundToPhone ||
      !mobileClientId ||
      !battery ||
      battery.isValid === false ||
      battery.source !== 'MOBILE_LOCAL' ||
      battery.percentage === null ||
      appStateRef.current !== 'active'
    ) {
      return;
    }

    const chargingState = battery.chargingState ?? 'unknown';
    const prev = lastSyncedBatteryRef.current;
    const nowMs = Date.now();
    if (
      prev &&
      prev.deviceId === selectedDevice.id &&
      prev.percentage === battery.percentage &&
      prev.chargingState === chargingState &&
      nowMs - prev.atMs < 60_000
    ) {
      return;
    }

    lastSyncedBatteryRef.current = {
      deviceId: selectedDevice.id,
      percentage: battery.percentage,
      chargingState,
      atMs: nowMs,
    };

    void mobileServices.charging.reportPhoneBattery(selectedDevice.id, {
      batteryPercentage: battery.percentage,
      chargingState: chargingState === 'fault' ? 'unknown' : chargingState,
      platform: battery.platform === 'IOS' ? 'IOS' : 'ANDROID',
      source: battery.platform === 'IOS' ? 'phone_os_ios' : 'phone_os_android',
      clientDeviceId: mobileClientId,
      recordedAt: battery.recordedAt ?? new Date().toISOString(),
    });
  }, [
    user,
    otpVerified,
    selectedDevice,
    isSelectedDeviceBoundToPhone,
    mobileClientId,
    battery,
  ]);

  const bindPhoneToDevice = useCallback(
    async (deviceId: string): Promise<ApiResult<SmartSwitchDevice>> => {
      const clientId = mobileClientId ?? (await getOrCreateMobileClientId());
      setMobileClientId(clientId);
      const res = await mobileServices.device.updateDevice(deviceId, {
        targetDeviceKind: 'controller_phone',
        pairedPhoneClientId: clientId,
      });
      if (res.ok) {
        lastSyncedBatteryRef.current = null;
        await refreshDashboard();
      }
      return res;
    },
    [mobileClientId, refreshDashboard]
  );

  const unbindPhoneFromDevice = useCallback(
    async (deviceId: string): Promise<ApiResult<SmartSwitchDevice>> => {
      const res = await mobileServices.device.updateDevice(deviceId, {
        targetDeviceKind: 'unverified',
        pairedPhoneClientId: null,
      });
      if (res.ok) {
        lastSyncedBatteryRef.current = null;
        await refreshDashboard();
      }
      return res;
    },
    [refreshDashboard]
  );

  const activeCriticalAlertsCount = useMemo(
    () => criticalAlerts.filter((a) => a.status === 'ACTIVE').length,
    [criticalAlerts]
  );

  const enablePushNotifications = useCallback(async (): Promise<PushRegistrationOutcome> => {
    const outcome = await pushRegistrationService.registerForPushNotifications({
      userId: user?.id,
    });
    setPushStatus(outcome);
    return outcome;
  }, [user?.id]);

  useEffect(() => {
    if (!user || !otpVerified) {
      setPushStatus(null);
      return;
    }
    let cancelled = false;
    void pushRegistrationService
      .registerForPushNotifications({ userId: user.id })
      .then((outcome) => {
        if (!cancelled) setPushStatus(outcome);
      })
      .catch(() => undefined);

    const unsubRefresh = pushRegistrationService.subscribePushTokenRefresh((outcome) => {
      if (!cancelled) setPushStatus(outcome);
    });

    return () => {
      cancelled = true;
      unsubRefresh();
    };
  }, [user, otpVerified]);

  useEffect(() => {
    return pushRegistrationService.subscribeNotificationResponses((target) => {
      setPendingTapTarget(target);
    });
  }, []);

  const consumePendingTapTarget = useCallback(() => {
    setPendingTapTarget(null);
  }, []);

  return (
    <MobileAppContext.Provider
      value={{
        theme,
        palette,
        setTheme,
        language,
        setLanguage,
        user,
        otpVerified,
        isAuthenticated: Boolean(user) && otpVerified,
        bootstrapping,
        authLoading,
        pendingLoginChallenge,
        overview,
        devices,
        selectedDevice,
        selectDevice: setSelectedDeviceId,
        battery,
        mobileClientId,
        isSelectedDeviceBoundToPhone,
        bindPhoneToDevice,
        unbindPhoneFromDevice,
        pushStatus,
        pendingTapTarget,
        consumePendingTapTarget,
        enablePushNotifications,
        notifications,
        unreadCount,
        criticalUnreadCount,
        criticalAlerts,
        activeCriticalAlertsCount,
        wsState,
        lastCommandEvent,
        dashboardLoading,
        dashboardError,
        login,
        loginWithGoogle,
        verifyLoginOtp,
        resendLoginOtp,
        clearPendingLoginChallenge,
        applyAuthSession,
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
