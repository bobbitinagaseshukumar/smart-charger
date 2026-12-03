import React from 'react';
import type { ChargingMode } from '@smart-switch/shared-types';

const MODES: { value: ChargingMode; label: string; description: string }[] = [
  { value: 'AUTO_SOC', label: 'Automatic (%)', description: 'Start & stop via phone battery thresholds' },
  { value: 'MANUAL_ON', label: 'Manual ON', description: 'Keep power ON until changed or safety limit' },
  { value: 'MANUAL_OFF', label: 'Manual OFF', description: 'Keep power OFF until changed' },
  { value: 'SCHEDULE', label: 'Scheduled', description: 'Run during saved hardware time windows' },
  { value: 'DURATION', label: 'Duration Timer', description: 'Charge for a fixed number of minutes' },
  {
    value: 'PAUSED',
    label: 'Automation Paused',
    description: 'Suspend automatic starts while keeping hardware safety limits active',
  },
];

export const ChargingModeSelector: React.FC<{
  value: ChargingMode;
  onChange: (mode: ChargingMode) => void;
}> = ({ value, onChange }) => {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
      {MODES.map((m) => {
        const active = value === m.value;
        return (
          <button
            key={m.value}
            type="button"
            onClick={() => onChange(m.value)}
            aria-pressed={active}
            style={{
              textAlign: 'left',
              padding: 12,
              borderRadius: 12,
              border: `1.5px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
              background: active ? 'var(--accent-soft)' : 'var(--surface)',
              color: 'var(--text-primary)',
              cursor: 'pointer',
            }}
          >
            <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4 }}>{m.label}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{m.description}</div>
          </button>
        );
      })}
    </div>
  );
};
