import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ApiError,
  AppNotification,
  ChargingHistoryEntry,
  CriticalAlertItem,
  DashboardOverviewResponse,
  SmartSwitchDevice,
  WebSocketConnectionState,
} from '@smart-switch/shared-types';
import { webServices } from '../services/webServices';
import { useAuth } from './AuthContext';

interface DashboardContextValue {
  overview: DashboardOverviewResponse | null;
  devices: SmartSwitchDevice[];
  selectedDeviceId: string | null;
  selectedDevice: SmartSwitchDevice | null;
  notifications: AppNotification[];
  unreadCount: number;
  criticalUnreadCount: number;
  criticalAlerts: CriticalAlertItem[];
  activeCriticalAlertsCount: number;
  recentActivity: ChargingHistoryEntry[];
  wsState: WebSocketConnectionState;
  wsFailureReason: string | null;
  backendReachable: boolean;
  isLoading: boolean;
  error: ApiError | null;
  selectDevice: (deviceId: string | null) => void;
  refreshOverview: () => Promise<void>;
  refreshNotifications: () => Promise<void>;
  refreshCriticalAlerts: () => Promise<void>;
  retryRealtimeConnection: () => void;
}

const DashboardContext = createContext<DashboardContextValue | undefined>(undefined);

export const DashboardProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated } = useAuth();
  const [overview, setOverview] = useState<DashboardOverviewResponse | null>(null);
  const [devices, setDevices] = useState<SmartSwitchDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [criticalUnreadCount, setCriticalUnreadCount] = useState(0);
  const [criticalAlerts, setCriticalAlerts] = useState<CriticalAlertItem[]>([]);
  const [recentActivity, setRecentActivity] = useState<ChargingHistoryEntry[]>([]);
  const [wsState, setWsState] = useState<WebSocketConnectionState>(
    webServices.websocket.getState()
  );
  const [wsFailureReason, setWsFailureReason] = useState<string | null>(
    webServices.websocket.getLastFailureReason()
  );
  const [backendReachable, setBackendReachable] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const overviewInFlightRef = useRef<Promise<void> | null>(null);

  const refreshOverview = useCallback(async () => {
    if (!isAuthenticated) return;
    if (overviewInFlightRef.current) return overviewInFlightRef.current;

    const run = (async () => {
      setIsLoading(true);
      setError(null);
      const res = await webServices.device.getDashboardOverview();
      setIsLoading(false);

      if (res.ok) {
        setBackendReachable(true);
        setOverview(res.data);
        setDevices(res.data.devices);
        setRecentActivity(res.data.recentActivity);
        setUnreadCount(res.data.unreadNotifications);
        setSelectedDeviceId((prev) =>
          prev && res.data.devices.some((d) => d.id === prev)
            ? prev
            : res.data.devices[0]?.id ?? null
        );
      } else {
        if (res.error.code === 'NETWORK_UNAVAILABLE' || res.error.code === 'BACKEND_NOT_CONFIGURED') {
          setBackendReachable(false);
        }
        setError(res.error);
      }
    })();

    overviewInFlightRef.current = run;
    try {
      await run;
    } finally {
      overviewInFlightRef.current = null;
    }
  }, [isAuthenticated]);

  const refreshNotifications = useCallback(async () => {
    if (!isAuthenticated) return;
    const res = await webServices.notification.listNotifications({ limit: 30 });
    if (res.ok) {
      setNotifications(res.data.items);
      setUnreadCount(res.data.unreadCount);
      setCriticalUnreadCount(
        res.data.criticalUnreadCount ??
          res.data.items.filter((n) => !n.isRead && n.severity === 'critical').length
      );
    }
  }, [isAuthenticated]);

  const refreshCriticalAlerts = useCallback(async () => {
    if (!isAuthenticated) return;
    const res = await webServices.notification.listCriticalAlerts({ status: 'ACTIVE' });
    if (res.ok) {
      setCriticalAlerts(Array.isArray(res.data) ? res.data : []);
    }
  }, [isAuthenticated]);

  const lastEventWatermarkRef = useRef<Map<string, number>>(new Map());
  const lastTelemetrySeqRef = useRef<Map<string, number>>(new Map());
  const lastTelemetryRefreshMsRef = useRef<Map<string, number>>(new Map());
  const prevWsStateRef = useRef<WebSocketConnectionState>(wsState);

  useEffect(() => {
    const unsubState = webServices.websocket.onStateChange((next) => {
      setWsState(next);
      setWsFailureReason(webServices.websocket.getLastFailureReason());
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
    const unsubEvent = webServices.websocket.onEvent((evt) => {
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
            const prevSeq = lastTelemetrySeqRef.current.get(evt.deviceId) ?? -1;
            if (seq <= prevSeq) return;
            lastTelemetrySeqRef.current.set(evt.deviceId, seq);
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
          const lastRefresh = lastTelemetryRefreshMsRef.current.get(evt.deviceId) ?? 0;
          if (isCriticalSafety || nowMs - lastRefresh >= 3000) {
            lastTelemetryRefreshMsRef.current.set(evt.deviceId, nowMs);
            void refreshOverview();
          }
          return;
        }
        void refreshOverview();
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
          typeof window !== 'undefined' &&
          (evt.type === 'command.ack' ||
            evt.type === 'command.acknowledged' ||
            evt.type === 'command.executed' ||
            evt.type === 'command.failed')
        ) {
          window.dispatchEvent(new CustomEvent('smartswitch:command-event', { detail: evt }));
        }
        void refreshOverview();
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
  }, [refreshCriticalAlerts, refreshNotifications, refreshOverview]);

  // Re-synchronize missed notifications & alerts upon WebSocket reconnect
  useEffect(() => {
    if (
      isAuthenticated &&
      prevWsStateRef.current !== 'CONNECTED' &&
      wsState === 'CONNECTED'
    ) {
      void refreshOverview();
      void refreshNotifications();
      void refreshCriticalAlerts();
    }
    prevWsStateRef.current = wsState;
  }, [isAuthenticated, wsState, refreshOverview, refreshNotifications, refreshCriticalAlerts]);

  useEffect(() => {
    if (isAuthenticated) {
      void refreshOverview();
      void refreshNotifications();
      void refreshCriticalAlerts();
    } else {
      setOverview(null);
      setDevices([]);
      setNotifications([]);
      setUnreadCount(0);
      setCriticalUnreadCount(0);
      setCriticalAlerts([]);
      setRecentActivity([]);
      setSelectedDeviceId(null);
    }
  }, [isAuthenticated, refreshCriticalAlerts, refreshNotifications, refreshOverview]);

  useEffect(() => {
    if (!isAuthenticated || typeof window === 'undefined') return;
    const handleRefreshEvent = () => {
      void refreshOverview();
      void refreshNotifications();
      void refreshCriticalAlerts();
    };
    window.addEventListener('smartswitch:refresh-dashboard', handleRefreshEvent);
    return () => window.removeEventListener('smartswitch:refresh-dashboard', handleRefreshEvent);
  }, [isAuthenticated, refreshCriticalAlerts, refreshNotifications, refreshOverview]);

  const selectedDevice = useMemo(
    () => devices.find((d) => d.id === selectedDeviceId) ?? null,
    [devices, selectedDeviceId]
  );
  const activeCriticalAlertsCount = useMemo(
    () => criticalAlerts.filter((a) => a.status === 'ACTIVE').length,
    [criticalAlerts]
  );

  const retryRealtimeConnection = useCallback(() => {
    void webServices.websocket.retryConnect();
  }, []);

  const value = useMemo<DashboardContextValue>(
    () => ({
      overview,
      devices,
      selectedDeviceId,
      selectedDevice,
      notifications,
      unreadCount,
      criticalUnreadCount,
      criticalAlerts,
      activeCriticalAlertsCount,
      recentActivity,
      wsState,
      wsFailureReason,
      backendReachable,
      isLoading,
      error,
      selectDevice: setSelectedDeviceId,
      refreshOverview,
      refreshNotifications,
      refreshCriticalAlerts,
      retryRealtimeConnection,
    }),
    [
      overview,
      devices,
      selectedDeviceId,
      selectedDevice,
      notifications,
      unreadCount,
      criticalUnreadCount,
      criticalAlerts,
      activeCriticalAlertsCount,
      recentActivity,
      wsState,
      wsFailureReason,
      backendReachable,
      isLoading,
      error,
      refreshOverview,
      refreshNotifications,
      refreshCriticalAlerts,
      retryRealtimeConnection,
    ]
  );

  return <DashboardContext.Provider value={value}>{children}</DashboardContext.Provider>;
};

export function useDashboard() {
  const ctx = useContext(DashboardContext);
  if (!ctx) throw new Error('useDashboard must be used inside DashboardProvider');
  return ctx;
}
