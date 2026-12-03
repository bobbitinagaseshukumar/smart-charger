import React from 'react';
import { Battery, BatteryWarning } from 'lucide-react';
import type { BatteryTelemetrySnapshot, RelayState } from '@smart-switch/shared-types';

export interface BatteryPercentageCardProps {
  telemetry: BatteryTelemetrySnapshot | null;
  hardwareRelayState: RelayState;
}

export const BatteryPercentageCard: React.FC<BatteryPercentageCardProps> = ({
  telemetry,
  hardwareRelayState,
}) => {
  const sourceLabels: Record<string, string> = {
    LIVE_OS: 'Live phone OS reading',
    LAST_REPORTED: 'Last reported phone reading',
    UNAVAILABLE: 'Phone battery reading unavailable',
  };

  const source = telemetry?.source ?? 'UNAVAILABLE';
  const pct = telemetry?.percentage;

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title">Battery Telemetry Provenance</h3>
          <p className="card-subtitle">{sourceLabels[source]}</p>
        </div>
        {pct !== null && pct !== undefined ? (
          <Battery size={22} color="var(--accent)" />
        ) : (
          <BatteryWarning size={22} color="var(--warning)" />
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, marginBottom: 10 }}>
        <span style={{ fontSize: 32, fontWeight: 700 }}>
          {pct !== null && pct !== undefined ? `${pct}%` : '—'}
        </span>
        <span className="badge badge-neutral">
          Hardware Switch State: {hardwareRelayState}
        </span>
      </div>

      <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
        {telemetry?.recordedAt
          ? `Reported at ${new Date(telemetry.recordedAt).toLocaleString()} (${telemetry.platform})`
          : 'Web browsers cannot read smartphone battery percentage directly. Live battery percentage is supplied by the SMART SWITCH mobile app when active.'}
      </p>
    </div>
  );
};
