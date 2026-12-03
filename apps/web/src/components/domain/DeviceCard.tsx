import React from 'react';
import { ChevronRight, Cpu } from 'lucide-react';
import type { SmartSwitchDevice } from '@smart-switch/shared-types';
import { DeviceStatusBadge } from './DeviceStatusBadge';
import { ConnectionIndicator } from './ConnectionIndicator';

export interface DeviceCardProps {
  device: SmartSwitchDevice;
  selected?: boolean;
  onSelect?: (device: SmartSwitchDevice) => void;
}

export const DeviceCard: React.FC<DeviceCardProps> = ({
  device,
  selected = false,
  onSelect,
}) => {
  return (
    <div
      className="card"
      style={{
        borderColor: selected ? 'var(--accent)' : undefined,
        cursor: onSelect ? 'pointer' : 'default',
      }}
      onClick={() => onSelect?.(device)}
      role={onSelect ? 'button' : undefined}
      tabIndex={onSelect ? 0 : undefined}
      onKeyDown={(e) => {
        if (onSelect && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onSelect(device);
        }
      }}
    >
      <div className="card-header">
        <div>
          <h3 className="card-title">{device.name}</h3>
          <p className="card-subtitle" style={{ fontFamily: 'monospace' }}>
            {device.publicDeviceId}
          </p>
        </div>
        <DeviceStatusBadge relayState={device.relayState} isOnline={device.isOnline} />
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
        <ConnectionIndicator transport={device.transport} />
        <span className="badge badge-neutral">Mode: {device.activeMode}</span>
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 12,
          color: 'var(--text-muted)',
          borderTop: '1px solid var(--border)',
          paddingTop: 12,
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Cpu size={14} />
          FW: {device.firmwareVersion ?? 'Not reported'}
        </span>
        {onSelect && (
          <span style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--accent)' }}>
            Inspect <ChevronRight size={14} />
          </span>
        )}
      </div>
    </div>
  );
};
