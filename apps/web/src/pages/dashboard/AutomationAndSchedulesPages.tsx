import React, { useEffect, useState } from 'react';
import {
  validateDurationMinutes,
  validateScheduleInput,
  validateThresholdRule,
} from '@smart-switch/shared-types';
import type {
  AutomationStatusSummary,
  ChargingMode,
  ChargingSchedule,
  ManualOverridePolicy,
  StaleTelemetryPolicy,
} from '@smart-switch/shared-types';
import {
  AppButton,
  AppHeader,
  AppInput,
  AutomationHistorySection,
  AutomationRulesSection,
  ChargingModeSelector,
  EmptyState,
  PercentageSlider,
  ScheduleCard,
} from '../../components';
import { useDashboard } from '../../context/DashboardContext';
import { webServices } from '../../services/webServices';

const TIMEZONE_OPTIONS = Array.from(
  new Set([
    Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    'UTC',
    'Asia/Kolkata',
    'America/New_York',
    'America/Los_Angeles',
    'Europe/London',
    'Asia/Tokyo',
  ])
);

export const AutomationPage: React.FC = () => {
  const { devices, selectedDevice, selectDevice } = useDashboard();
  const [mode, setMode] = useState<ChargingMode>('AUTO_SOC');
  const [startPercent, setStartPercent] = useState(20);
  const [stopPercent, setStopPercent] = useState(85);
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [autoRevert, setAutoRevert] = useState(true);
  const [stalePolicy, setStalePolicy] = useState<StaleTelemetryPolicy>('PAUSE_AUTOMATION');
  const [ruleVersion, setRuleVersion] = useState<number | undefined>(undefined);
  const [overridePolicy, setOverridePolicy] = useState<ManualOverridePolicy>('UNTIL_CANCELLED');
  const [overrideDurationMin, setOverrideDurationMin] = useState(30);
  const [statusSummary, setStatusSummary] = useState<AutomationStatusSummary | null>(null);
  const [saving, setSaving] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});

  const loadAutomation = async (deviceId: string) => {
    const [ruleRes, statusRes] = await Promise.all([
      webServices.automation.getRule(deviceId),
      webServices.automation.getAutomationStatus(deviceId),
    ]);
    if (ruleRes.ok) {
      setMode(ruleRes.data.mode);
      setStartPercent(ruleRes.data.startPercent);
      setStopPercent(ruleRes.data.stopPercent);
      setDurationMinutes(ruleRes.data.durationMinutes);
      setAutoRevert(ruleRes.data.autoRevertToAuto);
      setStalePolicy(ruleRes.data.staleTelemetryPolicy ?? 'PAUSE_AUTOMATION');
      setRuleVersion(ruleRes.data.ruleVersion);
    }
    if (statusRes.ok) {
      setStatusSummary(statusRes.data);
    }
  };

  useEffect(() => {
    if (!selectedDevice) return;
    void loadAutomation(selectedDevice.id);
  }, [selectedDevice?.id]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const errors: Record<string, string> = {};

    if (mode === 'AUTO_SOC') {
      const check = validateThresholdRule(startPercent, stopPercent);
      Object.assign(errors, check.errors);
    }
    if (mode === 'DURATION') {
      const durCheck = validateDurationMinutes(durationMinutes);
      Object.assign(errors, durCheck.errors);
    }

    setValidationErrors(errors);
    if (Object.keys(errors).length > 0 || !selectedDevice) return;

    setSaving(true);
    const res = await webServices.automation.updateRule(selectedDevice.id, {
      mode,
      startPercent,
      stopPercent,
      durationMinutes,
      autoRevertToAuto: autoRevert,
      staleTelemetryPolicy: stalePolicy,
      expectedVersion: ruleVersion,
    });
    setSaving(false);

    if (res.ok) {
      setRuleVersion(res.data.ruleVersion);
      setFeedback(`Automation rule v${res.data.ruleVersion} saved and queued for hardware sync.`);
      await loadAutomation(selectedDevice.id);
    } else {
      setFeedback(res.error.message);
    }
  };

  const handleEvaluateNow = async () => {
    if (!selectedDevice) return;
    setEvaluating(true);
    const res = await webServices.automation.evaluateAutomation(selectedDevice.id);
    setEvaluating(false);
    if (res.ok) {
      setFeedback('Automation rules evaluated against latest battery telemetry and safety state.');
      await loadAutomation(selectedDevice.id);
    } else {
      setFeedback(res.error.message);
    }
  };

  if (devices.length === 0) {
    return (
      <div>
        <AppHeader title="Automation Settings" />
        <EmptyState
          title="No registered device"
          description="Register a SMART SWITCH controller to configure automatic charging rules."
        />
      </div>
    );
  }

  return (
    <div>
      <AppHeader
        title="Automation Settings"
        subtitle="Configure battery thresholds, stale-telemetry fallback policies, timed charging, and custom trigger rules."
      />

      <form className="card" onSubmit={handleSave} style={{ display: 'grid', gap: 20 }}>
        <div style={{ maxWidth: 380 }}>
          <label htmlFor="auto-device-select" className="field-label">
            Device
          </label>
          <select
            id="auto-device-select"
            className="select"
            value={selectedDevice?.id ?? ''}
            onChange={(e) => selectDevice(e.target.value)}
          >
            {devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <div className="field-label" style={{ marginBottom: 8 }}>
            Charging Mode
          </div>
          <ChargingModeSelector value={mode} onChange={setMode} />
        </div>

        <div className="grid-2">
          <PercentageSlider
            label="Start Charging Percentage"
            value={startPercent}
            error={validationErrors.startPercent}
            onChange={setStartPercent}
          />
          <PercentageSlider
            label="Stop Charging Percentage"
            value={stopPercent}
            error={validationErrors.stopPercent}
            onChange={setStopPercent}
          />
        </div>

        <div className="grid-2">
          <AppInput
            label="Duration Timer (Minutes)"
            type="number"
            min={1}
            max={720}
            value={durationMinutes}
            error={validationErrors.durationMinutes}
            onChange={(e) => setDurationMinutes(parseInt(e.target.value, 10) || 1)}
            hint="Used in Duration mode; hardware automatically turns power OFF when elapsed."
          />

          <div className="field">
            <label htmlFor="stale-telemetry-policy" className="field-label">
              Stale or Unavailable Battery Telemetry Fallback
            </label>
            <select
              id="stale-telemetry-policy"
              className="select"
              value={stalePolicy}
              onChange={(e) => setStalePolicy(e.target.value as StaleTelemetryPolicy)}
            >
              <option value="PAUSE_AUTOMATION">Pause automatic charging safely</option>
              <option value="HOLD_OFF">Force relay OFF when telemetry expires</option>
              <option value="KEEP_LAST_SAFE_STATE">Preserve last safe state until safety timeout</option>
            </select>
          </div>
        </div>

        <div className="field">
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={autoRevert}
              onChange={(e) => setAutoRevert(e.target.checked)}
            />
            <span style={{ fontSize: 14 }}>
              Revert temporary manual overrides back to Automatic mode after expiry
            </span>
          </label>
        </div>

        {feedback && <p style={{ margin: 0, fontSize: 13, color: 'var(--info)' }}>{feedback}</p>}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <AppButton type="submit" loading={saving}>
            Save Configuration
          </AppButton>
          <AppButton
            type="button"
            variant="outline"
            loading={evaluating}
            onClick={() => void handleEvaluateNow()}
          >
            Evaluate Rules Now
          </AppButton>
        </div>
      </form>

      {selectedDevice && (
        <>
          <div className="grid-2" style={{ marginTop: 20 }}>
            <div className="card">
              <h2 className="card-title" style={{ marginBottom: 10 }}>
                Automation Engine &amp; Sync Status
              </h2>
              {statusSummary ? (
                <div style={{ display: 'grid', gap: 8, fontSize: 13 }}>
                  <div>
                    Desired State: <strong>{statusSummary.desiredState}</strong> • Confirmed Controller:{' '}
                    <strong>{statusSummary.actualRelayState}</strong>
                  </div>
                  <div>
                    Machine State: <span className="badge badge-neutral">{statusSummary.machineState}</span>{' '}
                    Sync:{' '}
                    <span
                      className={`badge ${
                        statusSummary.sync.syncStatus === 'SYNCHRONIZED'
                          ? 'badge-success'
                          : 'badge-warning'
                      }`}
                    >
                      {statusSummary.sync.syncStatus} (v{statusSummary.sync.appliedVersion}/v
                      {statusSummary.sync.configurationVersion})
                    </span>
                  </div>
                  <div>
                    Battery Telemetry: <strong>{statusSummary.telemetry.freshness}</strong> (
                    {statusSummary.telemetry.percentage !== null
                      ? `${statusSummary.telemetry.percentage}%`
                      : 'Unavailable'}
                    )
                  </div>
                  {statusSummary.safetyLocked && (
                    <div style={{ color: 'var(--danger)', fontWeight: 600 }}>
                      Safety Lock Active: {statusSummary.safetyLockReason ?? 'Charging disabled by protection guard'}
                    </div>
                  )}
                  {statusSummary.targetTelemetryBlocked && (
                    <div style={{ color: 'var(--warning)', fontWeight: 600 }}>
                      Target Battery Telemetry Unavailable/Stale: battery threshold auto-start is safely paused.
                    </div>
                  )}
                  {statusSummary.blockedReason && !statusSummary.safetyLocked && (
                    <div style={{ color: 'var(--warning)' }}>
                      Rule Notice: {statusSummary.blockedReason}
                    </div>
                  )}
                  {statusSummary.manualOverride && (
                    <div style={{ color: 'var(--info)', fontWeight: 600 }}>
                      Manual Override Active: Force {statusSummary.manualOverride.state} ({statusSummary.manualOverride.policy})
                    </div>
                  )}
                  {statusSummary.nextScheduledRunAt && (
                    <div style={{ color: 'var(--text-secondary)' }}>
                      Next Scheduled Run: {new Date(statusSummary.nextScheduledRunAt).toLocaleString()}
                    </div>
                  )}
                  <div style={{ color: 'var(--text-secondary)' }}>
                    Winning Rule: <strong>{statusSummary.winningRule}</strong> — {statusSummary.reason}
                  </div>
                </div>
              ) : (
                <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
                  Engine evaluation status will appear once connected to the backend automation API.
                </p>
              )}
            </div>

            <div className="card">
              <h2 className="card-title" style={{ marginBottom: 10 }}>
                Manual Override &amp; Duration Controls
              </h2>
              <div className="field">
                <label htmlFor="override-policy" className="field-label">
                  Override Expiry Policy
                </label>
                <select
                  id="override-policy"
                  className="select"
                  value={overridePolicy}
                  onChange={(e) => setOverridePolicy(e.target.value as ManualOverridePolicy)}
                >
                  <option value="UNTIL_CANCELLED">Until manually cancelled</option>
                  <option value="DURATION">For specified duration</option>
                  <option value="NEXT_SCHEDULE_TRANSITION">Until next schedule transition</option>
                </select>
              </div>
              {overridePolicy === 'DURATION' && (
                <AppInput
                  label="Override Duration (Minutes)"
                  type="number"
                  min={1}
                  max={1440}
                  value={overrideDurationMin}
                  onChange={(e) => setOverrideDurationMin(parseInt(e.target.value, 10) || 30)}
                />
              )}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <AppButton
                  size="sm"
                  variant="success"
                  onClick={async () => {
                    const res = await webServices.automation.setManualOverride(selectedDevice.id, {
                      state: 'ON',
                      policy: overridePolicy,
                      duration_minutes: overridePolicy === 'DURATION' ? overrideDurationMin : undefined,
                    });
                    setFeedback(
                      res.ok
                        ? 'Manual ON override dispatched (awaiting hardware ACK).'
                        : res.error.message
                    );
                    await loadAutomation(selectedDevice.id);
                  }}
                >
                  Override ON
                </AppButton>
                <AppButton
                  size="sm"
                  variant="danger"
                  onClick={async () => {
                    const res = await webServices.automation.setManualOverride(selectedDevice.id, {
                      state: 'OFF',
                      policy: overridePolicy,
                      duration_minutes: overridePolicy === 'DURATION' ? overrideDurationMin : undefined,
                    });
                    setFeedback(
                      res.ok
                        ? 'Manual OFF override dispatched (awaiting hardware ACK).'
                        : res.error.message
                    );
                    await loadAutomation(selectedDevice.id);
                  }}
                >
                  Override OFF
                </AppButton>
                <AppButton
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    const res = await webServices.automation.clearManualOverride(selectedDevice.id);
                    setFeedback(res.ok ? 'Manual override cancelled.' : res.error.message);
                    await loadAutomation(selectedDevice.id);
                  }}
                >
                  Cancel Override
                </AppButton>
                <AppButton
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    const res = await webServices.automation.startDuration(
                      selectedDevice.id,
                      durationMinutes
                    );
                    setFeedback(res.ok ? `Duration timer (${durationMinutes}m) started.` : res.error.message);
                    await loadAutomation(selectedDevice.id);
                  }}
                >
                  Start Duration ({durationMinutes}m)
                </AppButton>
                <AppButton
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    const res = await webServices.automation.cancelDuration(selectedDevice.id);
                    setFeedback(res.ok ? 'Duration session cancelled.' : res.error.message);
                    await loadAutomation(selectedDevice.id);
                  }}
                >
                  Cancel Duration
                </AppButton>
              </div>
            </div>
          </div>

          <AutomationRulesSection deviceId={selectedDevice.id} />
          <AutomationHistorySection deviceId={selectedDevice.id} />
        </>
      )}
    </div>
  );
};

const DAYS = [
  { id: 0, label: 'Sun' },
  { id: 1, label: 'Mon' },
  { id: 2, label: 'Tue' },
  { id: 3, label: 'Wed' },
  { id: 4, label: 'Thu' },
  { id: 5, label: 'Fri' },
  { id: 6, label: 'Sat' },
];

export const SchedulesPage: React.FC = () => {
  const { devices, selectedDevice, selectDevice } = useDashboard();
  const [schedules, setSchedules] = useState<ChargingSchedule[]>([]);
  const [label, setLabel] = useState('Overnight Window');
  const [startTimeLocal, setStartTimeLocal] = useState('22:00');
  const [endTimeLocal, setEndTimeLocal] = useState('06:00');
  const [timezone, setTimezone] = useState(
    Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  );
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([1, 2, 3, 4, 5]);
  const [repeatWeekly, setRepeatWeekly] = useState(true);
  const [isOneTime, setIsOneTime] = useState(false);
  const [scheduledDate, setScheduledDate] = useState(new Date().toISOString().slice(0, 10));
  const [scheduleAction, setScheduleAction] = useState<'CHARGE_WINDOW' | 'START_ONLY' | 'STOP_ONLY'>(
    'CHARGE_WINDOW'
  );
  const [priority, setPriority] = useState(10);
  const [enabled, setEnabled] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const refreshSchedules = async (deviceId: string) => {
    const res = await webServices.automation.listSchedules(deviceId);
    if (res.ok) setSchedules(res.data);
  };

  useEffect(() => {
    if (!selectedDevice) return;
    void refreshSchedules(selectedDevice.id);
  }, [selectedDevice?.id]);

  const toggleDay = (dayId: number) => {
    setDaysOfWeek((prev) =>
      prev.includes(dayId) ? prev.filter((d) => d !== dayId) : [...prev, dayId].sort()
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const effectiveDays = isOneTime
      ? [new Date(`${scheduledDate}T12:00:00Z`).getUTCDay()]
      : daysOfWeek;
    const check = validateScheduleInput({ startTimeLocal, endTimeLocal, daysOfWeek: effectiveDays });
    setErrors(check.errors);
    if (!check.valid || !selectedDevice) return;

    const res = await webServices.automation.createSchedule(selectedDevice.id, {
      label: label.trim() || 'Scheduled Charging',
      startTimeLocal,
      endTimeLocal,
      daysOfWeek: effectiveDays,
      repeatWeekly: isOneTime ? false : repeatWeekly,
      isOneTime,
      scheduledDate: isOneTime ? scheduledDate : null,
      scheduleAction,
      priority,
      enabled,
      timezone,
    });
    if (res.ok) {
      await refreshSchedules(selectedDevice.id);
      setFeedback('Schedule saved and queued for device sync.');
    } else {
      setFeedback(res.error.message);
    }
  };

  const conflictCount = schedules.filter((s) => (s.conflictsWithIds?.length ?? 0) > 0).length;

  if (devices.length === 0) {
    return (
      <div>
        <AppHeader title="Charging Schedules" />
        <EmptyState
          title="No registered device"
          description="Register a SMART SWITCH controller to create recurring charging windows."
        />
      </div>
    );
  }

  return (
    <div>
      <AppHeader
        title="Charging Schedules"
        subtitle="Time-window, overnight, one-time, and priority charging schedules synced to hardware."
      />

      <div
        className="card"
        style={{
          marginBottom: 20,
          borderColor: 'var(--info)',
          background: 'var(--info-soft)',
          color: 'var(--text-primary)',
          fontSize: 13,
        }}
      >
        <strong>Important Notice:</strong> A scheduled charging window controls when power is
        supplied; hardware safety limits always take precedence.
      </div>

      <div className="grid-2" style={{ alignItems: 'start' }}>
        <form className="card" onSubmit={handleCreate}>
          <h2 className="card-title" style={{ marginBottom: 14 }}>Create Schedule</h2>

          <div className="field">
            <label htmlFor="sched-device-select" className="field-label">
              Device
            </label>
            <select
              id="sched-device-select"
              className="select"
              value={selectedDevice?.id ?? ''}
              onChange={(e) => selectDevice(e.target.value)}
            >
              {devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          <AppInput label="Label" value={label} onChange={(e) => setLabel(e.target.value)} />

          <div className="grid-2">
            <AppInput
              label="Start Time"
              type="time"
              value={startTimeLocal}
              error={errors.startTimeLocal}
              onChange={(e) => setStartTimeLocal(e.target.value)}
            />
            <AppInput
              label="End Time"
              type="time"
              value={endTimeLocal}
              error={errors.endTimeLocal}
              onChange={(e) => setEndTimeLocal(e.target.value)}
            />
          </div>

          {startTimeLocal > endTimeLocal && (
            <p style={{ margin: '0 0 12px', fontSize: 12, color: 'var(--info)' }}>
              Overnight schedule detected: window continues past midnight into the next day.
            </p>
          )}

          <div className="grid-2">
            <div className="field">
              <label htmlFor="sched-action" className="field-label">
                Schedule Action
              </label>
              <select
                id="sched-action"
                className="select"
                value={scheduleAction}
                onChange={(e) =>
                  setScheduleAction(e.target.value as 'CHARGE_WINDOW' | 'START_ONLY' | 'STOP_ONLY')
                }
              >
                <option value="CHARGE_WINDOW">Charge during window</option>
                <option value="START_ONLY">Start charging at start time</option>
                <option value="STOP_ONLY">Hold OFF during window</option>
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

          <div className="field">
            <label htmlFor="sched-timezone" className="field-label">
              Timezone (IANA)
            </label>
            <select
              id="sched-timezone"
              className="select"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
            >
              {TIMEZONE_OPTIONS.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 12, fontSize: 13 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                type="checkbox"
                checked={isOneTime}
                onChange={(e) => setIsOneTime(e.target.checked)}
              />
              One-time date schedule
            </label>
            {!isOneTime && (
              <>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setDaysOfWeek([0, 1, 2, 3, 4, 5, 6])}
                >
                  Daily
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setDaysOfWeek([1, 2, 3, 4, 5])}
                >
                  Weekdays
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setDaysOfWeek([0, 6])}
                >
                  Weekends
                </button>
              </>
            )}
          </div>

          {isOneTime ? (
            <AppInput
              label="Scheduled Date"
              type="date"
              value={scheduledDate}
              onChange={(e) => setScheduledDate(e.target.value)}
            />
          ) : (
            <div className="field">
              <span className="field-label">Days of Week</span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {DAYS.map((d) => {
                  const active = daysOfWeek.includes(d.id);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      aria-pressed={active}
                      className={`btn btn-sm ${active ? 'btn-primary' : 'btn-outline'}`}
                      onClick={() => toggleDay(d.id)}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
              {errors.daysOfWeek && <span className="field-error">{errors.daysOfWeek}</span>}
            </div>
          )}

          <div style={{ display: 'flex', gap: 16, marginBottom: 16, fontSize: 14 }}>
            {!isOneTime && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input
                  type="checkbox"
                  checked={repeatWeekly}
                  onChange={(e) => setRepeatWeekly(e.target.checked)}
                />
                Repeat weekly
              </label>
            )}
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              Enabled
            </label>
          </div>

          {feedback && <p style={{ fontSize: 13, color: 'var(--info)' }}>{feedback}</p>}
          <AppButton type="submit">Add Schedule</AppButton>
        </form>

        <div style={{ display: 'grid', gap: 12 }}>
          {conflictCount > 0 && (
            <div
              className="card"
              style={{
                borderColor: 'var(--warning)',
                background: 'var(--warning-soft)',
                color: 'var(--warning)',
                fontSize: 13,
              }}
            >
              {conflictCount} schedule window(s) overlap on shared days. Higher priority wins when
              multiple windows overlap.
            </div>
          )}
          {schedules.length === 0 ? (
            <EmptyState
              title="No schedules configured"
              description="Create a recurring or one-time charging window on the left."
            />
          ) : (
            schedules.map((s) => (
              <ScheduleCard
                key={s.id}
                schedule={s}
                onToggle={async (item) => {
                  if (!selectedDevice) return;
                  const res = await webServices.automation.updateSchedule(
                    selectedDevice.id,
                    item.id,
                    { enabled: !item.enabled }
                  );
                  if (res.ok) {
                    await refreshSchedules(selectedDevice.id);
                  }
                }}
                onDelete={async (item) => {
                  if (!selectedDevice) return;
                  const res = await webServices.automation.deleteSchedule(
                    selectedDevice.id,
                    item.id
                  );
                  if (res.ok) {
                    await refreshSchedules(selectedDevice.id);
                  }
                }}
              />
            ))
          )}
        </div>
      </div>
    </div>
  );
};
