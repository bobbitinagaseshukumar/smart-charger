import React from 'react';
import { Battery, BatteryWarning } from 'lucide-react';
import {
  formatBatterySourceLabel,
  normalizeBatterySourceCategory,
  type BatteryTelemetrySnapshot,
  type RelayState,
  type StaleTelemetryPolicy,
  type TelemetryFreshnessState,
} from '@smart-switch/shared-types';

export interface BatteryPercentageCardProps {
  telemetry: BatteryTelemetrySnapshot | null;
  hardwareRelayState: RelayState;
  freshness?: TelemetryFreshnessState;
  stalePolicy?: StaleTelemetryPolicy;
}

export const BatteryPercentageCard: React.FC<BatteryPercentageCardProps> = ({
  telemetry,
  hardwareRelayState,
  freshness,
  stalePolicy,
}) => {
  const source = telemetry?.source ?? 'UNAVAILABLE';
  const sourceCategory = normalizeBatterySourceCategory(source);
  const sourceLabel = telemetry?.sourceLabel ?? formatBatterySourceLabel(source);
  const pct = telemetry?.percentage;
  const hasReading = pct !== null && pct !== undefined && sourceCategory !== 'UNAVAILABLE';
  const effectiveFreshness =
    freshness ??
    (telemetry?.isStale ? 'STALE' : hasReading ? 'FRESH' : 'UNAVAILABLE');

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title">Device Battery Telemetry</h3>
          <p className="card-subtitle">
            Source: {hasReading ? sourceLabel : 'Unavailable'}
          </p>
        </div>
        {hasReading ? (
          <Battery size={22} color="var(--accent)" />
        ) : (
          <BatteryWarning size={22} color="var(--warning)" />
        )}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 10, marginBottom: 10 }}>
        <span style={{ fontSize: 32, fontWeight: 700 }}>
          {hasReading ? `Device battery: ${pct}%` : 'Device battery unavailable'}
        </span>
        <span className="badge badge-neutral">
          Hardware Switch State: {hardwareRelayState}
        </span>
        <span
          className={`badge ${
            effectiveFreshness === 'FRESH'
              ? 'badge-success'
              : effectiveFreshness === 'STALE'
                ? 'badge-warning'
                : 'badge-neutral'
          }`}
        >
          Telemetry: {effectiveFreshness}
        </span>
        {stalePolicy && (
          <span className="badge badge-neutral">Fallback: {stalePolicy}</span>
        )}
      </div>

      <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
        {telemetry?.recordedAt && hasReading
          ? `Last updated: ${new Date(telemetry.recordedAt).toLocaleString()} • Source: ${sourceLabel}`
          : 'No genuine target device battery telemetry is currently available. Battery level is never estimated from charging time or voltage/current.'}
      </p>
    </div>
  );
};
