import React from 'react';
import type { DeviceConnectionState, RelayState } from '@smart-switch/shared-types';

export const DeviceStatusBadge: React.FC<{
  relayState: RelayState;
  isOnline: boolean;
  connectionState?: DeviceConnectionState;
}> = ({ relayState, isOnline, connectionState }) => {
  if (connectionState === 'CONNECTING') {
    return <span className="badge badge-info">Connecting...</span>;
  }
  if (connectionState === 'UNKNOWN' && !isOnline && relayState === 'UNKNOWN') {
    return <span className="badge badge-neutral">Unknown</span>;
  }
  if (!isOnline || connectionState === 'OFFLINE') {
    return <span className="badge badge-neutral">Offline</span>;
  }
  if (connectionState === 'DEGRADED') {
    return <span className="badge badge-warning">Online (Degraded)</span>;
  }
  switch (relayState) {
    case 'ON':
      return <span className="badge badge-success">Power ON</span>;
    case 'OFF':
      return <span className="badge badge-info">Power OFF</span>;
    case 'FAULT':
      return <span className="badge badge-danger">Safety Fault</span>;
    default:
      return <span className="badge badge-warning">State Unknown</span>;
  }
};
