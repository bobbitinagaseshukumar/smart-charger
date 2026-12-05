import React from 'react';
import { Power, RefreshCw, ShieldAlert } from 'lucide-react';
import type { CommandLifecycleStatus, SmartSwitchDevice } from '@smart-switch/shared-types';
import { DeviceStatusBadge } from './DeviceStatusBadge';
import { ConnectionIndicator } from './ConnectionIndicator';
import { AppButton } from '../ui/AppButton';

export interface ChargingStatusCardProps {
  device: SmartSwitchDevice | null;
  commandStatus: CommandLifecycleStatus;
  commandMessage?: string | null;
  onPowerOn: () => void;
  onPowerOff: () => void;
  onSetAuto: () => void;
}

export const ChargingStatusCard: React.FC<ChargingStatusCardProps> = ({
  device,
  commandStatus,
  commandMessage,
  onPowerOn,
  onPowerOff,
  onSetAuto,
}) => {
  if (!device) {
    return (
      <div className="card">
        <h3 className="card-title">Charging Control</h3>
        <p className="card-subtitle">Select or register a SMART SWITCH device to send power commands.</p>
      </div>
    );
  }

  const busy = commandStatus === 'SENDING' || commandStatus === 'AWAITING_ACK';
  const lastSeenMs = device.lastSeenAt ? new Date(device.lastSeenAt).getTime() : 0;
  const isStaleData =
    Boolean(device.lastSeenAt) &&
    Number.isFinite(lastSeenMs) &&
    Date.now() - lastSeenMs > 90_000;

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title">{device.name} — Power Control</h3>
          <p className="card-subtitle">
            Hardware-confirmed state:{' '}
            <strong>{device.relayState}</strong> • Last sync:{' '}
            {device.lastSynchronizedAt
              ? new Date(device.lastSynchronizedAt).toLocaleString()
              : 'Never synchronized'}
          </p>
        </div>
        <DeviceStatusBadge
          relayState={device.relayState}
          isOnline={device.isOnline}
          connectionState={device.connectionState}
        />
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 18 }}>
        <ConnectionIndicator transport={device.transport} />
        <span className="badge badge-neutral">
          Lifecycle: {device.chargingLifecycleState ?? (device.relayState === 'ON' ? 'CHARGING' : 'IDLE')}
        </span>
        <span className="badge badge-neutral">Active Mode: {device.activeMode}</span>
        {device.activeTargetProfile && (
          <span className="badge badge-neutral">Target: {device.activeTargetProfile.displayName}</span>
        )}
        <span className="badge badge-neutral">Command: {commandStatus}</span>
        {isStaleData && (
          <span className="badge badge-warning">Telemetry Stale (&gt;90s)</span>
        )}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
        <AppButton
          variant="success"
          disabled={!device.isOnline || busy}
          loading={busy}
          icon={<Power size={16} />}
          onClick={onPowerOn}
        >
          Turn Power ON
        </AppButton>
        <AppButton
          variant="danger"
          disabled={!device.isOnline || busy}
          loading={busy}
          icon={<Power size={16} />}
          onClick={onPowerOff}
        >
          Turn Power OFF
        </AppButton>
        <AppButton
          variant="outline"
          disabled={!device.isOnline || busy}
          icon={<RefreshCw size={16} />}
          onClick={onSetAuto}
        >
          Switch to AUTO
        </AppButton>
      </div>

      {!device.isOnline && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: 12,
            borderRadius: 10,
            background: 'var(--warning-soft)',
            color: 'var(--warning)',
            fontSize: 13,
          }}
        >
          <ShieldAlert size={16} />
          <span>
            Device is currently offline. Remote commands cannot be confirmed until the switch
            reconnects to Wi-Fi or local BLE on the mobile app.
          </span>
        </div>
      )}

      {commandMessage && (
        <p style={{ margin: '10px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
          {commandMessage}
        </p>
      )}
    </div>
  );
};
