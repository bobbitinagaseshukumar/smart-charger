import React, { useEffect, useState } from 'react';
import { History, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import type {
  AutomationHistoryEntry,
  AutomationRuleItem,
  AutomationRuleType,
} from '@smart-switch/shared-types';
import { AppButton } from '../ui/AppButton';
import { AppInput } from '../ui/AppInput';
import { webServices } from '../../services/webServices';

const RULE_TYPE_OPTIONS: { value: AutomationRuleType; label: string; defaultAction: string }[] = [
  { value: 'low_battery_auto_start', label: 'Low Battery Auto-Start', defaultAction: 'POWER_ON' },
  { value: 'high_battery_auto_stop', label: 'High Battery Auto-Stop', defaultAction: 'POWER_OFF' },
  { value: 'stale_telemetry_pause', label: 'Stale Telemetry Fallback', defaultAction: 'PAUSE_AUTOMATION' },
  { value: 'device_offline_fallback', label: 'Device Offline Fallback', defaultAction: 'HOLD_OFF' },
  { value: 'battery_threshold', label: 'Custom Battery Threshold', defaultAction: 'POWER_ON' },
  { value: 'time_schedule', label: 'Scheduled Window Rule', defaultAction: 'POWER_ON' },
  { value: 'charging_duration', label: 'Timed Duration Rule', defaultAction: 'POWER_OFF' },
  { value: 'manual_override', label: 'Manual Override Rule', defaultAction: 'POWER_OFF' },
];

export const AutomationRulesSection: React.FC<{ deviceId: string }> = ({ deviceId }) => {
  const [rules, setRules] = useState<AutomationRuleItem[]>([]);
  const [ruleName, setRuleName] = useState('');
  const [ruleType, setRuleType] = useState<AutomationRuleType>('low_battery_auto_start');
  const [thresholdPercent, setThresholdPercent] = useState(20);
  const [priority, setPriority] = useState(20);
  const [actionType, setActionType] = useState('POWER_ON');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const loadRules = async () => {
    const res = await webServices.automation.listCustomRules(deviceId);
    if (res.ok) setRules(res.data);
  };

  useEffect(() => {
    void loadRules();
  }, [deviceId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!ruleName.trim()) {
      setFeedback('Enter a name for the automation rule.');
      return;
    }
    setCreating(true);
    const res = await webServices.automation.createCustomRule(deviceId, {
      ruleName: ruleName.trim(),
      ruleType,
      triggerCondition: {
        thresholdPercent,
        staleTimeoutMinutes: 15,
      },
      action: { command: actionType },
      priority,
      enabled: true,
    });
    setCreating(false);
    if (res.ok) {
      setRules((prev) => [res.data, ...prev]);
      setRuleName('');
      setFeedback('Custom automation rule saved.');
    } else {
      setFeedback(res.error.message);
    }
  };

  return (
    <div className="card" style={{ marginTop: 20 }}>
      <div className="card-header">
        <div>
          <h2 className="card-title">Custom Automation Rules</h2>
          <p className="card-subtitle">
            Priority-ordered trigger &amp; fallback rules evaluated alongside hardware protections.
          </p>
        </div>
        <ShieldCheck size={18} color="var(--accent)" />
      </div>

      <form onSubmit={handleCreate} style={{ display: 'grid', gap: 12, marginBottom: 18 }}>
        <div className="grid-2">
          <AppInput
            label="Rule Name"
            placeholder="e.g. Nightly Low Battery Protection"
            value={ruleName}
            onChange={(e) => setRuleName(e.target.value)}
          />
          <div className="field">
            <label htmlFor="custom-rule-type" className="field-label">
              Condition Type
            </label>
            <select
              id="custom-rule-type"
              className="select"
              value={ruleType}
              onChange={(e) => {
                const next = e.target.value as AutomationRuleType;
                setRuleType(next);
                const opt = RULE_TYPE_OPTIONS.find((o) => o.value === next);
                if (opt) setActionType(opt.defaultAction);
              }}
            >
              {RULE_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid-3">
          <AppInput
            label="Trigger Battery (%)"
            type="number"
            min={0}
            max={100}
            value={thresholdPercent}
            onChange={(e) => setThresholdPercent(parseInt(e.target.value, 10) || 0)}
          />
          <div className="field">
            <label htmlFor="custom-rule-action" className="field-label">
              Action
            </label>
            <select
              id="custom-rule-action"
              className="select"
              value={actionType}
              onChange={(e) => setActionType(e.target.value)}
            >
              <option value="POWER_ON">Turn Charging ON</option>
              <option value="POWER_OFF">Turn Charging OFF</option>
              <option value="PAUSE_AUTOMATION">Pause Automation</option>
              <option value="HOLD_OFF">Hold Safe OFF State</option>
            </select>
          </div>
          <AppInput
            label="Priority (1-100)"
            type="number"
            min={1}
            max={100}
            value={priority}
            onChange={(e) => setPriority(parseInt(e.target.value, 10) || 10)}
          />
        </div>

        {feedback && <p style={{ margin: 0, fontSize: 13, color: 'var(--info)' }}>{feedback}</p>}
        <div>
          <AppButton type="submit" size="sm" loading={creating} icon={<Plus size={14} />}>
            Add Rule
          </AppButton>
        </div>
      </form>

      {rules.length === 0 ? (
        <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
          No custom trigger rules saved for this device yet.
        </p>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {rules.map((r) => (
            <div
              key={r.id}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
                padding: 12,
                borderRadius: 10,
                border: '1px solid var(--border)',
              }}
            >
              <div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                  <strong style={{ fontSize: 14 }}>{r.ruleName}</strong>
                  <span className={`badge ${r.enabled ? 'badge-success' : 'badge-neutral'}`}>
                    {r.enabled ? 'Active' : 'Disabled'}
                  </span>
                  <span className="badge badge-neutral">Priority {r.priority}</span>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                  Type: {r.ruleType.replace(/_/g, ' ')} • Action:{' '}
                  {String((r.action as { command?: string }).command ?? 'AUTO')}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <AppButton
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    const res = await webServices.automation.updateCustomRule(r.id, {
                      enabled: !r.enabled,
                    });
                    if (res.ok) {
                      setRules((prev) => prev.map((x) => (x.id === r.id ? res.data : x)));
                    }
                  }}
                >
                  {r.enabled ? 'Disable' : 'Enable'}
                </AppButton>
                <AppButton
                  size="sm"
                  variant="ghost"
                  aria-label={`Delete rule ${r.ruleName}`}
                  onClick={async () => {
                    const res = await webServices.automation.deleteCustomRule(r.id);
                    if (res.ok) {
                      setRules((prev) => prev.filter((x) => x.id !== r.id));
                    }
                  }}
                >
                  <Trash2 size={15} color="var(--danger)" />
                </AppButton>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const AutomationHistorySection: React.FC<{ deviceId: string }> = ({ deviceId }) => {
  const [entries, setEntries] = useState<AutomationHistoryEntry[]>([]);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState('');

  const loadHistory = async () => {
    const res = await webServices.automation.getAutomationHistory(deviceId, {
      category: categoryFilter || undefined,
      outcome: outcomeFilter || undefined,
      limit: 30,
    });
    if (res.ok) setEntries(res.data);
  };

  useEffect(() => {
    void loadHistory();
  }, [deviceId, categoryFilter, outcomeFilter]);

  return (
    <div className="card" style={{ marginTop: 20 }}>
      <div className="card-header">
        <div>
          <h2 className="card-title">Automation Execution History</h2>
          <p className="card-subtitle">
            Chronological log of commands, overrides, schedules, telemetry warnings, and safety stops.
          </p>
        </div>
        <History size={18} color="var(--accent)" />
      </div>

      <div className="grid-2" style={{ marginBottom: 14 }}>
        <div className="field">
          <label htmlFor="history-cat-filter" className="field-label">
            Category
          </label>
          <select
            id="history-cat-filter"
            className="select"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="">All Categories</option>
            <option value="COMMAND">Hardware Commands</option>
            <option value="AUTOMATION">Automation Events</option>
            <option value="OVERRIDE">Manual Overrides</option>
            <option value="SCHEDULE">Schedules</option>
            <option value="TELEMETRY">Battery Telemetry</option>
            <option value="SAFETY">Safety Protections</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="history-outcome-filter" className="field-label">
            Outcome
          </label>
          <select
            id="history-outcome-filter"
            className="select"
            value={outcomeFilter}
            onChange={(e) => setOutcomeFilter(e.target.value)}
          >
            <option value="">All Outcomes</option>
            <option value="SUCCESS">Confirmed / Success</option>
            <option value="PENDING">Pending ACK</option>
            <option value="FAILED">Failed / Rejected</option>
            <option value="WARNING">Warning / Safety</option>
          </select>
        </div>
      </div>

      {entries.length === 0 ? (
        <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
          No automation events recorded for the selected filters.
        </p>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {entries.map((entry) => (
            <div
              key={entry.id}
              style={{
                padding: 12,
                borderRadius: 10,
                border: '1px solid var(--border)',
                display: 'flex',
                justifyContent: 'space-between',
                gap: 12,
                alignItems: 'flex-start',
              }}
            >
              <div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                  <strong style={{ fontSize: 13 }}>{entry.title}</strong>
                  <span className="badge badge-neutral">{entry.category}</span>
                  <span
                    className={`badge ${
                      entry.outcome === 'SUCCESS'
                        ? 'badge-success'
                        : entry.outcome === 'FAILED'
                          ? 'badge-danger'
                          : entry.outcome === 'WARNING' || entry.outcome === 'PENDING'
                            ? 'badge-warning'
                            : 'badge-neutral'
                    }`}
                  >
                    {entry.outcome}
                  </span>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                  {entry.detail}
                </div>
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                {new Date(entry.createdAt).toLocaleString()}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
