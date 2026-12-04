import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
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
      setCriticalAlerts(res.data);
    }
  }, [isAuthenticated]);

  const lastEventWatermarkRef = useRef<Map<string, number>>(new Map());
  const prevWsStateRef = useRef<WebSocketConnectionState>(wsState);

  useEffect(() => {
    const unsubState = webServices.websocket.onStateChange((next) => {
      setWsState(next);
      setWsFailureReason(webServices.websocket.getLastFailureReason());
    });
    const unsubEvent = webServices.websocket.onEvent((evt) => {
      const eventMs = evt.timestamp ? new Date(evt.timestamp).getTime() : Date.now();
      const dedupKey = `${evt.deviceId ?? 'global'}:${evt.type}`;
      const prevMs = lastEventWatermarkRef.current.get(dedupKey) ?? 0;
      if (Number.isFinite(eventMs) && eventMs < prevMs) {
        return;
      }
      lastEventWatermarkRef.current.set(dedupKey, Number.isFinite(eventMs) ? eventMs : Date.now());

      if (
        evt.type === 'device.status_changed' ||
        evt.type === 'device.connectivity' ||
        evt.type === 'device.status.updated' ||
        evt.type === 'device.connected' ||
        evt.type === 'device.disconnected' ||
        evt.type === 'telemetry.received' ||
        evt.type === 'charging.configuration.updated'
      ) {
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
      void refreshNotifications();
      void refreshCriticalAlerts();
    }
    prevWsStateRef.current = wsState;
  }, [isAuthenticated, wsState, refreshNotifications, refreshCriticalAlerts]);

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

  const selectedDevice = devices.find((d) => d.id === selectedDeviceId) ?? null;
  const activeCriticalAlertsCount = criticalAlerts.filter((a) => a.status === 'ACTIVE').length;

  const retryRealtimeConnection = useCallback(() => {
    void webServices.websocket.retryConnect();
  }, []);

  return (
    <DashboardContext.Provider
      value={{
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
      }}
    >
      {children}
    </DashboardContext.Provider>
  );
};

export function useDashboard() {
  const ctx = useContext(DashboardContext);
  if (!ctx) throw new Error('useDashboard must be used inside DashboardProvider');
  return ctx;
}
