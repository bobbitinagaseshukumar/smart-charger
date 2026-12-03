import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type {
  ApiError,
  AppNotification,
  ChargingHistoryEntry,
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
  recentActivity: ChargingHistoryEntry[];
  wsState: WebSocketConnectionState;
  isLoading: boolean;
  error: ApiError | null;
  selectDevice: (deviceId: string | null) => void;
  refreshOverview: () => Promise<void>;
  refreshNotifications: () => Promise<void>;
}

const DashboardContext = createContext<DashboardContextValue | undefined>(undefined);

export const DashboardProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated } = useAuth();
  const [overview, setOverview] = useState<DashboardOverviewResponse | null>(null);
  const [devices, setDevices] = useState<SmartSwitchDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [recentActivity, setRecentActivity] = useState<ChargingHistoryEntry[]>([]);
  const [wsState, setWsState] = useState<WebSocketConnectionState>(
    webServices.websocket.getState()
  );
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const refreshOverview = useCallback(async () => {
    if (!isAuthenticated) return;
    setIsLoading(true);
    setError(null);
    const res = await webServices.device.getDashboardOverview();
    setIsLoading(false);

    if (res.ok) {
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
      setError(res.error);
    }
  }, [isAuthenticated]);

  const refreshNotifications = useCallback(async () => {
    if (!isAuthenticated) return;
    const res = await webServices.notification.listNotifications();
    if (res.ok) {
      setNotifications(res.data.items);
      setUnreadCount(res.data.unreadCount);
    }
  }, [isAuthenticated]);

  const lastEventWatermarkRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    const unsubState = webServices.websocket.onStateChange(setWsState);
    const unsubEvent = webServices.websocket.onEvent((evt) => {
      const eventMs = evt.timestamp ? new Date(evt.timestamp).getTime() : Date.now();
      const dedupKey = `${evt.deviceId ?? 'global'}:${evt.type}`;
      const prevMs = lastEventWatermarkRef.current.get(dedupKey) ?? 0;
      if (Number.isFinite(eventMs) && eventMs <= prevMs) {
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
      } else if (evt.type === 'notification.created') {
        void refreshNotifications();
      }
    });
    return () => {
      unsubState();
      unsubEvent();
    };
  }, [refreshNotifications, refreshOverview]);

  useEffect(() => {
    if (isAuthenticated) {
      void refreshOverview();
      void refreshNotifications();
    } else {
      setOverview(null);
      setDevices([]);
      setNotifications([]);
      setUnreadCount(0);
      setRecentActivity([]);
      setSelectedDeviceId(null);
    }
  }, [isAuthenticated, refreshNotifications, refreshOverview]);

  const selectedDevice = devices.find((d) => d.id === selectedDeviceId) ?? null;

  return (
    <DashboardContext.Provider
      value={{
        overview,
        devices,
        selectedDeviceId,
        selectedDevice,
        notifications,
        unreadCount,
        recentActivity,
        wsState,
        isLoading,
        error,
        selectDevice: setSelectedDeviceId,
        refreshOverview,
        refreshNotifications,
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
