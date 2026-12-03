import React from 'react';
import type { RelayState } from '@smart-switch/shared-types';

export const DeviceStatusBadge: React.FC<{
  relayState: RelayState;
  isOnline: boolean;
}> = ({ relayState, isOnline }) => {
  if (!isOnline) {
    return <span className="badge badge-neutral">Offline</span>;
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
