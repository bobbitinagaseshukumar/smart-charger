import React from 'react';
import { Sliders } from 'lucide-react';
import type { ChargingRuleConfig } from '@smart-switch/shared-types';

export const AutomationCard: React.FC<{
  rule: ChargingRuleConfig | null;
  onEdit?: () => void;
}> = ({ rule, onEdit }) => {
  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title">Automation Profile</h3>
          <p className="card-subtitle">
            {rule ? `Mode: ${rule.mode}` : 'No automation profile loaded from backend'}
          </p>
        </div>
        <Sliders size={18} color="var(--accent)" />
      </div>

      {rule ? (
        <div className="grid-2" style={{ gap: 12 }}>
          <div style={{ padding: 12, borderRadius: 10, background: 'var(--surface-muted)' }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Start Charging</div>
            <div style={{ fontSize: 22, fontWeight: 700 }}>{rule.startPercent}%</div>
          </div>
          <div style={{ padding: 12, borderRadius: 10, background: 'var(--surface-muted)' }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Stop Charging</div>
            <div style={{ fontSize: 22, fontWeight: 700 }}>{rule.stopPercent}%</div>
          </div>
        </div>
      ) : (
        <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
          Connect a device and configure thresholds in Automation Settings.
        </p>
      )}

      {onEdit && (
        <div style={{ marginTop: 14 }}>
          <button type="button" className="btn btn-outline btn-sm" onClick={onEdit}>
            Configure Rules
          </button>
        </div>
      )}
    </div>
  );
};
