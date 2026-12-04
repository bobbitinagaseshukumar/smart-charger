import React from 'react';
import { Bluetooth, Wifi, WifiOff } from 'lucide-react';
import type { ConnectionTransport, WebSocketConnectionState } from '@smart-switch/shared-types';

export const ConnectionIndicator: React.FC<{
  transport?: ConnectionTransport;
  wsState?: WebSocketConnectionState;
  onRetry?: () => void;
}> = ({ transport, wsState, onRetry }) => {
  if (wsState) {
    const map: Record<WebSocketConnectionState, { label: string; cls: string }> = {
      CONNECTED: { label: 'Realtime Connected', cls: 'badge-success' },
      CONNECTING: { label: 'Connecting...', cls: 'badge-info' },
      RECONNECTING: { label: 'Reconnecting...', cls: 'badge-warning' },
      FAILED: { label: 'Connection Failed', cls: 'badge-danger' },
      DISCONNECTED: { label: 'Realtime Offline', cls: 'badge-neutral' },
      UNCONFIGURED: { label: 'Backend Not Configured', cls: 'badge-warning' },
    };
    const item = map[wsState];
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <span className={`badge ${item.cls}`}>{item.label}</span>
        {(wsState === 'FAILED' || wsState === 'DISCONNECTED') && onRetry && (
          <button
            type="button"
            className="btn btn-outline btn-sm"
            style={{ padding: '2px 8px', minHeight: 26, fontSize: 11 }}
            onClick={onRetry}
          >
            Retry
          </button>
        )}
      </span>
    );
  }

  switch (transport) {
    case 'BOTH':
      return (
        <span className="badge badge-success">
          <Wifi size={12} /> Wi-Fi + <Bluetooth size={12} /> BLE
        </span>
      );
    case 'WIFI_CLOUD':
      return (
        <span className="badge badge-info">
          <Wifi size={12} /> Wi-Fi Cloud
        </span>
      );
    case 'BLE':
      return (
        <span className="badge badge-info">
          <Bluetooth size={12} /> Bluetooth
        </span>
      );
    default:
      return (
        <span className="badge badge-neutral">
          <WifiOff size={12} /> Disconnected
        </span>
      );
  }
};
