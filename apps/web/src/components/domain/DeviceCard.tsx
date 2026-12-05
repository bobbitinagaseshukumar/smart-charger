import React from 'react';
import { Bluetooth, ChevronRight, Cpu, FolderKanban, Wifi } from 'lucide-react';
import {
  formatBatterySourceLabel,
  formatTargetDeviceCategoryLabel,
  type SmartSwitchDevice,
} from '@smart-switch/shared-types';
import { DeviceStatusBadge } from './DeviceStatusBadge';
import { ConnectionIndicator } from './ConnectionIndicator';

export interface DeviceCardProps {
  device: SmartSwitchDevice;
  selected?: boolean;
  selectable?: boolean;
  onToggleSelect?: (deviceId: string) => void;
  onSelect?: (device: SmartSwitchDevice) => void;
}

function renderHealthPill(healthStatus?: string) {
  if (!healthStatus || healthStatus === 'HEALTHY') return null;
  if (healthStatus === 'CRITICAL') {
    return <span className="badge badge-danger">Critical Fault</span>;
  }
  if (healthStatus === 'WARNING') {
    return <span className="badge badge-warning">Warning</span>;
  }
  return null;
}

export const DeviceCard: React.FC<DeviceCardProps> = ({
  device,
  selected = false,
  selectable = false,
  onToggleSelect,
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
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
          {selectable && onToggleSelect && (
            <input
              type="checkbox"
              aria-label={`Select ${device.name}`}
              checked={selected}
              onClick={(e) => e.stopPropagation()}
              onChange={() => onToggleSelect(device.id)}
              style={{ marginTop: 4 }}
            />
          )}
          <div>
            <h3 className="card-title">{device.name}</h3>
            <p className="card-subtitle" style={{ fontFamily: 'monospace' }}>
              {device.publicDeviceId} • {device.model}
            </p>
          </div>
        </div>
        <DeviceStatusBadge relayState={device.relayState} isOnline={device.isOnline} />
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
        <ConnectionIndicator transport={device.transport} />
        {device.roomName && (
          <span className="badge badge-neutral" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <FolderKanban size={11} />
            {device.roomName}
          </span>
        )}
        <span className="badge badge-neutral">Mode: {device.activeMode}</span>
        {device.activeTargetProfile && (
          <span className="badge badge-neutral">
            Target: {device.activeTargetProfile.displayName} (
            {formatTargetDeviceCategoryLabel(device.activeTargetProfile.category)})
          </span>
        )}
        {device.latestBatteryPercent !== null &&
          device.latestBatteryPercent !== undefined &&
          !device.batteryTelemetryIsStale &&
          device.latestBatterySource !== 'UNAVAILABLE' && (
            <span className="badge badge-info">
              {device.latestBatterySource
                ? formatBatterySourceLabel(device.latestBatterySource)
                : 'Device battery'}
              : {device.latestBatteryPercent}%
            </span>
          )}
        {device.batteryTelemetryIsStale && (
          <span className="badge badge-warning">Battery Telemetry Stale</span>
        )}
        {renderHealthPill(device.healthStatus)}
      </div>

      <div style={{ display: 'flex', gap: 12, fontSize: 12, color: 'var(--text-secondary)', marginBottom: 10 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <Bluetooth size={12} /> BLE: {device.bluetoothState ?? 'disconnected'}
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <Wifi size={12} /> Wi-Fi: {device.wifiState ?? (device.isOnline ? 'connected' : 'disconnected')}
        </span>
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 12,
          color: 'var(--text-muted)',
          borderTop: '1px solid var(--border)',
          paddingTop: 10,
          gap: 8,
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Cpu size={14} />
          FW: {device.firmwareVersion ?? 'Not reported'} •{' '}
          {device.lastSeenAt ? new Date(device.lastSeenAt).toLocaleString() : 'Never seen'}
        </span>
        {onSelect && (
          <span style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--accent)', fontWeight: 600 }}>
            Manage <ChevronRight size={14} />
          </span>
        )}
      </div>
    </div>
  );
};
