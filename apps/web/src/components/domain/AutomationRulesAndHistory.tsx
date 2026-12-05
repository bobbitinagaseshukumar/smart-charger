import React, { useEffect, useState } from 'react';
import { Archive, Edit3, History, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import type {
  AutomationHistoryEntry,
  AutomationRuleExecutionRecord,
  AutomationRuleItem,
  AutomationRuleType,
  TargetDeviceProfile,
} from '@smart-switch/shared-types';
import { AppButton } from '../ui/AppButton';
import { AppInput } from '../ui/AppInput';
import { webServices } from '../../services/webServices';

const RULE_TYPE_OPTIONS: { value: AutomationRuleType; label: string; defaultAction: string }[] = [
  { value: 'BATTERY_THRESHOLD', label: 'Battery Threshold (AUTO_SOC)', defaultAction: 'POWER_ON' },
  { value: 'TIME_BASED', label: 'Time & Date Schedule Rule', defaultAction: 'POWER_ON' },
  { value: 'DURATION_BASED', label: 'Charging Duration Cap', defaultAction: 'POWER_OFF' },
  { value: 'TEMPERATURE_GUARD', label: 'Temperature Safety Guard', defaultAction: 'HOLD_OFF' },
  { value: 'DEVICE_CONNECTION', label: 'Device Connection / Power Guard', defaultAction: 'HOLD_OFF' },
  { value: 'MANUAL_OVERRIDE', label: 'Manual Override Policy', defaultAction: 'POWER_OFF' },
  { value: 'low_battery_auto_start', label: 'Low Battery Auto-Start', defaultAction: 'POWER_ON' },
  { value: 'high_battery_auto_stop', label: 'High Battery Auto-Stop', defaultAction: 'POWER_OFF' },
  { value: 'stale_telemetry_pause', label: 'Stale Telemetry Fallback', defaultAction: 'PAUSE_AUTOMATION' },
  { value: 'device_offline_fallback', label: 'Device Offline Fallback', defaultAction: 'HOLD_OFF' },
];

export const AutomationRulesSection: React.FC<{ deviceId: string }> = ({ deviceId }) => {
  const [rules, setRules] = useState<AutomationRuleItem[]>([]);
  const [profiles, setProfiles] = useState<TargetDeviceProfile[]>([]);
  const [executions, setExecutions] = useState<AutomationRuleExecutionRecord[]>([]);
  const [includeArchived, setIncludeArchived] = useState(false);

  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [ruleName, setRuleName] = useState('');
  const [description, setDescription] = useState('');
  const [targetProfileId, setTargetProfileId] = useState('');
  const [ruleType, setRuleType] = useState<AutomationRuleType>('BATTERY_THRESHOLD');
  const [thresholdPercent, setThresholdPercent] = useState(20);
  const [maxTempC, setMaxTempC] = useState(55);
  const [durationLimitMin, setDurationLimitMin] = useState(120);
  const [startTime, setStartTime] = useState('22:00');
  const [endTime, setEndTime] = useState('06:00');
  const [timezone, setTimezone] = useState(
    Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  );
  const [cooldownMinutes, setCooldownMinutes] = useState(15);
  const [priority, setPriority] = useState(20);
  const [actionType, setActionType] = useState('POWER_ON');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadAll = async () => {
    const [rulesRes, profilesRes, execRes] = await Promise.all([
      webServices.automation.listCustomRules(deviceId, { includeArchived }),
      webServices.device.listTargetProfiles(deviceId),
      webServices.automation.listRuleExecutions(deviceId, { limit: 15 }),
    ]);
    if (rulesRes.ok) setRules(rulesRes.data);
    if (profilesRes.ok) setProfiles(profilesRes.data);
    if (execRes.ok) setExecutions(execRes.data);
  };

  useEffect(() => {
    void loadAll();
  }, [deviceId, includeArchived]);

  const resetForm = () => {
    setEditingRuleId(null);
    setRuleName('');
    setDescription('');
    setTargetProfileId('');
    setRuleType('BATTERY_THRESHOLD');
    setActionType('POWER_ON');
    setPriority(20);
  };

  const buildConditionPayload = (): Record<string, unknown> => {
    if (ruleType === 'TEMPERATURE_GUARD' || ruleType === 'temperature_guard') {
      return { maxTempC };
    }
    if (ruleType === 'DURATION_BASED' || ruleType === 'charging_duration') {
      return { durationMinutes: durationLimitMin };
    }
    if (ruleType === 'TIME_BASED' || ruleType === 'time_schedule') {
      return { startTime, endTime, daysOfWeek: [0, 1, 2, 3, 4, 5, 6] };
    }
    if (ruleType === 'DEVICE_CONNECTION' || ruleType === 'device_offline_fallback') {
      return { whenOffline: true };
    }
    return { thresholdPercent, staleTimeoutMinutes: 15 };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!ruleName.trim()) {
      setFeedback('Enter a name for the automation rule.');
      return;
    }
    setSaving(true);
    const payload = {
      ruleName: ruleName.trim(),
      description: description.trim() || null,
      targetProfileId: targetProfileId || null,
      ruleType,
      triggerCondition: buildConditionPayload(),
      action: { command: actionType },
      priority,
      timezone,
      executionLimits: { cooldownMinutes, maxRetries: 3 },
      enabled: true,
    };

    const res = editingRuleId
      ? await webServices.automation.updateCustomRule(editingRuleId, payload)
      : await webServices.automation.createCustomRule(deviceId, payload);
    setSaving(false);

    if (res.ok) {
      await loadAll();
      setFeedback(editingRuleId ? 'Automation rule updated.' : 'Custom automation rule saved.');
      resetForm();
    } else {
      setFeedback(res.error.message);
    }
  };

  const startEdit = (r: AutomationRuleItem) => {
    setEditingRuleId(r.id);
    setRuleName(r.ruleName);
    setDescription(r.description ?? '');
    setTargetProfileId(r.targetProfileId ?? '');
    setRuleType(r.ruleType);
    setPriority(r.priority);
    setTimezone(r.timezone ?? 'UTC');
    setActionType(String((r.action as { command?: string }).command ?? 'POWER_ON'));
    const cond = r.triggerCondition ?? {};
    if (typeof cond.thresholdPercent === 'number') setThresholdPercent(cond.thresholdPercent);
    if (typeof cond.maxTempC === 'number') setMaxTempC(cond.maxTempC);
    if (typeof cond.durationMinutes === 'number') setDurationLimitMin(cond.durationMinutes);
    if (typeof cond.startTime === 'string') setStartTime(cond.startTime);
    if (typeof cond.endTime === 'string') setEndTime(cond.endTime);
    setCooldownMinutes(r.executionLimits?.cooldownMinutes ?? 15);
  };

  return (
    <div className="card" style={{ marginTop: 20 }}>
      <div className="card-header">
        <div>
          <h2 className="card-title">Custom Automation Rules &amp; Conflict Resolution</h2>
          <p className="card-subtitle">
            Priority-ordered composable trigger rules scoped to target device profiles. Hardware safety
            locks always enforce hard limits.
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => setIncludeArchived(e.target.checked)}
            />
            Show Archived
          </label>
          <ShieldCheck size={18} color="var(--accent)" />
        </div>
      </div>

      <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 12, marginBottom: 18 }}>
        <div className="grid-2">
          <AppInput
            label="Rule Name"
            placeholder="e.g. Laptop Night Charge Guard"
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

        <div className="grid-2">
          <AppInput
            label="Description (optional)"
            placeholder="Explain trigger & intended target behavior"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <div className="field">
            <label htmlFor="rule-target-profile" className="field-label">
              Target Device Profile Association
            </label>
            <select
              id="rule-target-profile"
              className="select"
              value={targetProfileId}
              onChange={(e) => setTargetProfileId(e.target.value)}
            >
              <option value="">Any Active Connected Device</option>
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.displayName} ({p.category}){p.isActive ? ' — Active' : ''}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid-3">
          {ruleType === 'TEMPERATURE_GUARD' ? (
            <AppInput
              label="Max Safe Temp (°C)"
              type="number"
              min={20}
              max={100}
              value={maxTempC}
              onChange={(e) => setMaxTempC(parseInt(e.target.value, 10) || 55)}
            />
          ) : ruleType === 'DURATION_BASED' || ruleType === 'charging_duration' ? (
            <AppInput
              label="Duration Limit (min)"
              type="number"
              min={1}
              max={720}
              value={durationLimitMin}
              onChange={(e) => setDurationLimitMin(parseInt(e.target.value, 10) || 60)}
            />
          ) : ruleType === 'TIME_BASED' || ruleType === 'time_schedule' ? (
            <div style={{ display: 'flex', gap: 8 }}>
              <AppInput label="Start (HH:MM)" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
              <AppInput label="End (HH:MM)" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
            </div>
          ) : (
            <AppInput
              label="Trigger Battery (%)"
              type="number"
              min={0}
              max={100}
              value={thresholdPercent}
              onChange={(e) => setThresholdPercent(parseInt(e.target.value, 10) || 0)}
            />
          )}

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
              <option value="NOTIFY_ONLY">Notify Only</option>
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

        <div className="grid-2">
          <AppInput
            label="Timezone (IANA)"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
          />
          <AppInput
            label="Cooldown (minutes)"
            type="number"
            min={0}
            max={1440}
            value={cooldownMinutes}
            onChange={(e) => setCooldownMinutes(parseInt(e.target.value, 10) || 0)}
          />
        </div>

        {feedback && <p style={{ margin: 0, fontSize: 13, color: 'var(--info)' }}>{feedback}</p>}
        <div style={{ display: 'flex', gap: 8 }}>
          <AppButton type="submit" size="sm" loading={saving} icon={<Plus size={14} />}>
            {editingRuleId ? 'Save Rule Changes' : 'Add Rule'}
          </AppButton>
          {editingRuleId && (
            <AppButton type="button" size="sm" variant="outline" onClick={resetForm}>
              Cancel Edit
            </AppButton>
          )}
        </div>
      </form>

      {rules.length === 0 ? (
        <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
          No custom trigger rules saved for this device yet.
        </p>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {rules.map((r) => {
            const prof = profiles.find((p) => p.id === r.targetProfileId);
            return (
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
                    <span
                      className={`badge ${
                        r.archivedAt
                          ? 'badge-neutral'
                          : r.enabled
                            ? 'badge-success'
                            : 'badge-neutral'
                      }`}
                    >
                      {r.archivedAt ? 'Archived' : r.enabled ? 'Active' : 'Disabled'}
                    </span>
                    <span className="badge badge-neutral">Priority {r.priority}</span>
                    {prof && <span className="badge badge-neutral">{prof.displayName}</span>}
                    {r.lastResult && (
                      <span
                        className={`badge ${
                          r.lastResult === 'FAILED'
                            ? 'badge-danger'
                            : r.lastResult === 'BLOCKED'
                              ? 'badge-warning'
                              : 'badge-neutral'
                        }`}
                      >
                        Last: {r.lastResult}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                    Type: {r.ruleType.replace(/_/g, ' ')} • Action:{' '}
                    {String((r.action as { command?: string }).command ?? 'AUTO')} • TZ:{' '}
                    {r.timezone ?? 'UTC'}
                  </div>
                  {(r.lastExecutedAt || r.nextExecutionAt || r.failureReason) && (
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }}>
                      {r.lastExecutedAt ? `Last run: ${new Date(r.lastExecutedAt).toLocaleString()} ` : ''}
                      {r.nextExecutionAt ? `• Next: ${new Date(r.nextExecutionAt).toLocaleString()} ` : ''}
                      {r.failureReason ? `• Reason: ${r.failureReason}` : ''}
                    </div>
                  )}
                </div>
                {!r.archivedAt && (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <AppButton size="sm" variant="outline" onClick={() => startEdit(r)}>
                      <Edit3 size={13} />
                    </AppButton>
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
                      aria-label={`Archive rule ${r.ruleName}`}
                      onClick={async () => {
                        const res = await webServices.automation.archiveCustomRule(r.id);
                        if (res.ok) await loadAll();
                      }}
                    >
                      <Archive size={15} color="var(--text-secondary)" />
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
                )}
              </div>
            );
          })}
        </div>
      )}

      {executions.length > 0 && (
        <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
          <h3 style={{ margin: '0 0 8px', fontSize: 14 }}>Recent Rule Executions</h3>
          <div style={{ display: 'grid', gap: 6 }}>
            {executions.slice(0, 6).map((ex) => (
              <div
                key={ex.id}
                style={{
                  fontSize: 12,
                  color: 'var(--text-secondary)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <span>
                  <strong>{ex.ruleName}</strong> → {ex.selectedAction} ({ex.executionResult})
                  {ex.failureReason ? ` — ${ex.failureReason}` : ''}
                </span>
                <span style={{ color: 'var(--text-muted)' }}>
                  {new Date(ex.executedAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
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
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {new Date(entry.createdAt).toLocaleString()}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
