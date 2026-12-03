import React from 'react';
import { Bluetooth, Wifi, WifiOff } from 'lucide-react';
import type { ConnectionTransport, WebSocketConnectionState } from '@smart-switch/shared-types';

export const ConnectionIndicator: React.FC<{
  transport?: ConnectionTransport;
  wsState?: WebSocketConnectionState;
}> = ({ transport, wsState }) => {
  if (wsState) {
    const map: Record<WebSocketConnectionState, { label: string; cls: string }> = {
      CONNECTED: { label: 'Realtime Connected', cls: 'badge-success' },
      CONNECTING: { label: 'Connecting...', cls: 'badge-info' },
      RECONNECTING: { label: 'Reconnecting...', cls: 'badge-warning' },
      DISCONNECTED: { label: 'Realtime Offline', cls: 'badge-neutral' },
      UNCONFIGURED: { label: 'Backend Not Configured', cls: 'badge-warning' },
    };
    const item = map[wsState];
    return <span className={`badge ${item.cls}`}>{item.label}</span>;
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
