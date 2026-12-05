import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  BatteryCharging,
  Bluetooth,
  CalendarClock,
  Clock,
  Cpu,
  PlusCircle,
  Power,
  RefreshCw,
  Settings,
  ShieldAlert,
  Sliders,
  Timer,
  User,
  Wifi,
} from 'lucide-react';
import type {
  AnalyticsOverviewSummary,
  AutomationStatusSummary,
  ChargingMode,
  ChargingRuleConfig,
  ChargingSchedule,
  ChargingTrendsResponse,
  CommandLifecycleStatus,
  DeviceHealthSnapshotDto,
} from '@smart-switch/shared-types';
import {
  formatBatterySourceLabel,
  formatChargingProtocolLabel,
  validateDurationMinutes,
  validateThresholdRule,
} from '@smart-switch/shared-types';
import {
  AppButton,
  AppHeader,
  AppLoader,
  ConnectionIndicator,
  DeviceCard,
  DeviceConnectionWizard,
  EmptyState,
  ErrorState,
} from '../../components';
import { useDashboard } from '../../context/DashboardContext';
import { webServices } from '../../services/webServices';

function formatSyncTime(iso: string | null | undefined): string {
  if (!iso) return 'Not yet synchronized';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'Not yet synchronized' : d.toLocaleString();
}

function formatRemainingSec(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || sec <= 0) return 'Not active';
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${mins}m ${rem}s`;
}

export const OverviewPage: React.FC = () => {
  const {
    overview,
    devices,
    selectedDevice,
    recentActivity,
    notifications,
    unreadCount,
    activeCriticalAlertsCount,
    wsState,
    wsFailureReason,
    backendReachable,
    isLoading,
    error,
    refreshOverview,
    selectDevice,
    retryRealtimeConnection,
  } = useDashboard();
  const navigate = useNavigate();

  const [analytics, setAnalytics] = useState<AnalyticsOverviewSummary | null>(null);
  const [trends, setTrends] = useState<ChargingTrendsResponse | null>(null);
  const [activeRule, setActiveRule] = useState<ChargingRuleConfig | null>(null);
  const [activeStatus, setActiveStatus] = useState<AutomationStatusSummary | null>(null);
  const [activeHealth, setActiveHealth] = useState<DeviceHealthSnapshotDto | null>(null);
  const [schedules, setSchedules] = useState<ChargingSchedule[]>([]);

  const [cmdStatus, setCmdStatus] = useState<CommandLifecycleStatus>('IDLE');
  const [cmdMessage, setCmdMessage] = useState<string | null>(null);

  const [modeInput, setModeInput] = useState<ChargingMode>('AUTO_SOC');
  const [startPctInput, setStartPctInput] = useState(20);
  const [stopPctInput, setStopPctInput] = useState(80);
  const [durationMinInput, setDurationMinInput] = useState(60);
  const [savingConfig, setSavingConfig] = useState(false);
  const [configFeedback, setConfigFeedback] = useState<{ error?: boolean; text: string } | null>(null);

  const activeDevice = selectedDevice ?? devices[0] ?? null;

  const loadAnalytics = useCallback(async (signal?: AbortSignal) => {
    const [ovRes, trRes] = await Promise.all([
      webServices.analytics?.getOverview?.(undefined, signal),
      webServices.analytics?.getChargingTrends?.({ granularity: 'daily' }, signal),
    ]);
    if (signal?.aborted) return;
    if (ovRes?.ok) setAnalytics(ovRes.data);
    if (trRes?.ok) setTrends(trRes.data);
  }, []);

  const loadSelectedDeviceDetails = useCallback(async (deviceId: string, signal?: AbortSignal) => {
    const [ruleRes, statusRes, schedRes, healthRes] = await Promise.all([
      webServices.automation?.getRule?.(deviceId, signal),
      webServices.automation?.getAutomationStatus?.(deviceId, signal),
      webServices.automation?.listSchedules?.(deviceId, signal),
      webServices.monitoring?.getDeviceHealth?.(deviceId, signal),
    ]);
    if (signal?.aborted) return;
    if (ruleRes?.ok) {
      setActiveRule(ruleRes.data);
      setModeInput(ruleRes.data.mode);
      setStartPctInput(ruleRes.data.startPercent);
      setStopPctInput(ruleRes.data.stopPercent);
      setDurationMinInput(ruleRes.data.durationMinutes || 60);
    }
    if (statusRes?.ok) setActiveStatus(statusRes.data);
    if (schedRes?.ok) setSchedules(schedRes.data);
    if (healthRes?.ok) setActiveHealth(healthRes.data);
  }, []);

  // Defer secondary analytics until after core dashboard overview renders so initial control UI appears first
  useEffect(() => {
    if (!overview || devices.length === 0) return;
    const controller = new AbortController();
    void loadAnalytics(controller.signal);
    return () => controller.abort();
  }, [overview, devices.length, loadAnalytics]);

  useEffect(() => {
    if (!activeDevice?.id) {
      setActiveRule(null);
      setActiveStatus(null);
      setSchedules([]);
      return;
    }
    const controller = new AbortController();
    void loadSelectedDeviceDetails(activeDevice.id, controller.signal);
    return () => controller.abort();
  }, [activeDevice?.id, loadSelectedDeviceDetails]);

  const issueControlCommand = async (commandType: 'POWER_ON' | 'POWER_OFF' | 'SET_MODE', modeOverride?: ChargingMode) => {
    if (!activeDevice || cmdStatus === 'SENDING') return;
    setCmdStatus('SENDING');
    setCmdMessage('Sending command to hardware gateway...');

    const res = await webServices.charging.issueCommand({
      deviceId: activeDevice.id,
      commandType,
      mode: modeOverride ?? (commandType === 'SET_MODE' ? modeInput : undefined),
    });

    if (res.ok) {
      setCmdStatus(res.data.status);
      setCmdMessage(res.data.message);
      await Promise.all([refreshOverview(), loadSelectedDeviceDetails(activeDevice.id)]);
    } else {
      setCmdStatus('FAILED');
      setCmdMessage(res.error.message);
    }
  };

  const handleSaveThresholdsAndMode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDevice || savingConfig) return;
    setConfigFeedback(null);

    const check = validateThresholdRule(startPctInput, stopPctInput);
    if (!check.valid) {
      setConfigFeedback({
        error: true,
        text: Object.values(check.errors)[0] || 'Check restart and stop percentage bounds.',
      });
      return;
    }

    setSavingConfig(true);
    const res = await webServices.automation.updateRule(activeDevice.id, {
      mode: modeInput,
      startPercent: startPctInput,
      stopPercent: stopPctInput,
      durationMinutes: durationMinInput,
      autoRevertToAuto: activeRule?.autoRevertToAuto ?? true,
      staleTelemetryPolicy: activeRule?.staleTelemetryPolicy ?? 'PAUSE_AUTOMATION',
    });
    setSavingConfig(false);

    if (res.ok) {
      setActiveRule(res.data);
      setConfigFeedback({
        text: `Saved: Restart at ${res.data.startPercent}%, stop at ${res.data.stopPercent}% (${res.data.mode}).`,
      });
      await refreshOverview();
    } else {
      setConfigFeedback({ error: true, text: res.error.message });
    }
  };

  const handleStartChargingTimer = async () => {
    if (!activeDevice || cmdStatus === 'SENDING') return;
    const durCheck = validateDurationMinutes(durationMinInput);
    if (!durCheck.valid) {
      setConfigFeedback({
        error: true,
        text: Object.values(durCheck.errors)[0] || 'Enter valid timer minutes (1-720).',
      });
      return;
    }

    setCmdStatus('SENDING');
    setCmdMessage(`Starting ${durationMinInput}-minute charging timer...`);
    const res = await webServices.automation.startDuration(activeDevice.id, durationMinInput);
    if (res.ok) {
      setCmdStatus('AWAITING_ACK');
      setCmdMessage(`Timed charging (${durationMinInput} min) requested; awaiting hardware confirmation.`);
      await Promise.all([refreshOverview(), loadSelectedDeviceDetails(activeDevice.id)]);
    } else {
      setCmdStatus('FAILED');
      setCmdMessage(res.error.message);
    }
  };

  const enabledSchedules = schedules.filter((s) => s.enabled);
  const batteryPct = activeStatus?.telemetry?.percentage ?? activeDevice?.latestBatteryPercent ?? null;
  const remainingSec =
    activeStatus?.duration?.remainingSeconds ?? activeDevice?.remainingDurationSec ?? null;
  const lastSyncIso =
    activeStatus?.telemetry?.reportedAt ??
    activeDevice?.lastSynchronizedAt ??
    activeDevice?.lastSeenAt ??
    null;

  const isHardwareOnline = Boolean(activeDevice?.isOnline);
  const isChargingOn = isHardwareOnline && activeDevice?.relayState === 'ON';

  return (
    <div>
      <AppHeader
        title="SMART SWITCH"
        subtitle="Intelligent charging control, real device status, thresholds, timers, and connectivity."
        actions={
          <>
            <AppButton
              variant="outline"
              size="sm"
              icon={<RefreshCw size={14} />}
              loading={isLoading}
              onClick={() => {
                void refreshOverview();
                if (activeDevice) void loadSelectedDeviceDetails(activeDevice.id);
              }}
            >
              Refresh
            </AppButton>
            <Link to="/app/devices/add" className="btn btn-primary btn-sm">
              <PlusCircle size={14} /> Connect Device
            </Link>
            <Link to="/app/preferences" className="btn btn-outline btn-sm" aria-label="Settings">
              <Settings size={14} /> Settings
            </Link>
            <Link to="/app/profile" className="btn btn-outline btn-sm" aria-label="Account">
              <User size={14} /> Account
            </Link>
          </>
        }
      />

      {isLoading && !overview ? (
        <AppLoader label="Initializing Smart Switch..." />
      ) : error ? (
        <ErrorState
          title={backendReachable ? 'Unable to load dashboard data' : 'Server temporarily unavailable'}
          message={error.message}
          code={error.code}
          onRetry={() => void refreshOverview()}
        />
      ) : (
        <>
          {/* First-time or zero-hardware state: immediately guide user to Wi-Fi / Bluetooth connection */}
          {!activeDevice ? (
            <DeviceConnectionWizard compact onPairedRefresh={refreshOverview} />
          ) : (
            /* Primary SMART SWITCH Control Hero Card */
            <div className="card" style={{ marginBottom: 24 }}>
              <div className="card-header">
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                    <span className={`badge ${isHardwareOnline ? 'badge-success' : 'badge-warning'}`}>
                      {isHardwareOnline ? 'Device Connected' : 'Device Not Connected (Offline)'}
                    </span>
                    <span
                      className={`badge ${
                        !isHardwareOnline
                          ? 'badge-neutral'
                          : isChargingOn
                          ? 'badge-success'
                          : activeDevice.relayState === 'FAULT'
                          ? 'badge-danger'
                          : 'badge-neutral'
                      }`}
                    >
                      {!isHardwareOnline
                        ? 'Switch: Offline'
                        : isChargingOn
                        ? 'Charging: ON'
                        : activeDevice.relayState === 'FAULT'
                        ? 'Hardware Fault'
                        : 'Charging: OFF'}
                    </span>
                    <ConnectionIndicator transport={activeDevice.transport} />
                    {activeStatus?.safetyLocked && (
                      <span className="badge badge-danger">Safety Locked</span>
                    )}
                  </div>
                  <h2 className="card-title" style={{ fontSize: 20 }}>
                    {activeDevice.name}
                  </h2>
                  <p className="card-subtitle">
                    ID: {activeDevice.publicDeviceId} • Model: {activeDevice.model} • Mode:{' '}
                    <strong>{activeDevice.activeMode}</strong>
                  </p>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  {devices.length > 1 && (
                    <select
                      aria-label="Select Smart Switch controller"
                      className="input"
                      style={{ width: 'auto', minWidth: 180, padding: '6px 10px', fontSize: 13 }}
                      value={activeDevice.id}
                      onChange={(e) => selectDevice(e.target.value)}
                    >
                      {devices.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.isOnline ? 'Online' : 'Offline'})
                        </option>
                      ))}
                    </select>
                  )}
                  <Link to="/app/control" className="btn btn-outline btn-sm">
                    <Sliders size={14} /> Full Control
                  </Link>
                </div>
              </div>

              {/* Central Large Power Switch + Real Telemetry */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 24,
                  flexWrap: 'wrap',
                  padding: '20px 18px',
                  borderRadius: 14,
                  background: 'var(--surface-muted)',
                  marginBottom: 18,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    aria-label={isChargingOn ? 'Turn charging OFF' : 'Turn charging ON'}
                    className={`ss-power-hero-btn ${isChargingOn ? 'is-on' : 'is-off'}`}
                    disabled={cmdStatus === 'SENDING' || !isHardwareOnline || Boolean(activeStatus?.safetyLocked)}
                    onClick={() => void issueControlCommand(isChargingOn ? 'POWER_OFF' : 'POWER_ON')}
                  >
                    <Power size={34} />
                    <span>
                      {!isHardwareOnline
                        ? 'OFFLINE'
                        : isChargingOn
                        ? 'CHARGING ON'
                        : 'TURN ON'}
                    </span>
                  </button>

                  <div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      Main Charging Control
                    </div>
                    <div style={{ fontSize: 24, fontWeight: 800, marginTop: 2 }}>
                      {!isHardwareOnline
                        ? 'No Active Device Link'
                        : isChargingOn
                        ? 'Power Output ON'
                        : 'Power Output OFF'}
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4, maxWidth: 360 }}>
                      {!isHardwareOnline
                        ? 'Hardware controller is offline or disconnected. No live switching or battery data is simulated.'
                        : isChargingOn
                        ? 'Tap the main switch to stop charging immediately.'
                        : 'Tap the main switch to start charging on this controller.'}
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
                      <AppButton
                        size="sm"
                        variant="primary"
                        loading={cmdStatus === 'SENDING'}
                        disabled={cmdStatus === 'SENDING' || !isHardwareOnline || Boolean(activeStatus?.safetyLocked)}
                        onClick={() => void issueControlCommand('POWER_ON')}
                      >
                        Charging ON
                      </AppButton>
                      <AppButton
                        size="sm"
                        variant="danger"
                        loading={cmdStatus === 'SENDING'}
                        disabled={cmdStatus === 'SENDING' || !isHardwareOnline}
                        onClick={() => void issueControlCommand('POWER_OFF')}
                      >
                        Charging OFF
                      </AppButton>
                      <Link to="/app/devices/add" className="btn btn-outline btn-sm">
                        <Wifi size={13} /> Wi-Fi / <Bluetooth size={13} /> BLE Pair
                      </Link>
                    </div>
                  </div>
                </div>

                {/* Live Key Stats */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, flex: 1, minWidth: 260 }}>
                  <div style={{ padding: 12, borderRadius: 10, background: 'var(--surface)', border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <BatteryCharging size={14} /> Target Device Battery
                    </div>
                    <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>
                      {batteryPct !== null ? `Device battery: ${batteryPct}%` : 'Device battery unavailable'}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                      Source:{' '}
                      {batteryPct !== null
                        ? formatBatterySourceLabel(
                            activeStatus?.telemetry?.sourceCategory ??
                              activeDevice.latestBatterySource ??
                              'UNAVAILABLE'
                          )
                        : 'Unavailable'}
                      {activeDevice.batteryTelemetryIsStale ||
                      activeStatus?.telemetry?.freshness === 'STALE'
                        ? ' • Stale'
                        : ''}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                      {activeStatus?.telemetry?.reportedAt ?? activeDevice.batteryTelemetryReportedAt
                        ? `Last updated: ${formatSyncTime(
                            activeStatus?.telemetry?.reportedAt ?? activeDevice.batteryTelemetryReportedAt
                          )}`
                        : 'No verified target battery reading'}
                    </div>
                  </div>

                  <div style={{ padding: 12, borderRadius: 10, background: 'var(--surface)', border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Activity size={14} /> Live Electrical &amp; Thermal
                    </div>
                    {(() => {
                      const live = activeDevice.liveElectrical ?? activeHealth?.liveElectrical ?? null;
                      const volt = live?.voltageV ?? (activeHealth?.metrics?.outputVoltage?.available ? activeHealth.metrics.outputVoltage.value : null);
                      const curr = live?.currentA ?? (activeHealth?.metrics?.outputCurrent?.available ? activeHealth.metrics.outputCurrent.value : null);
                      const calcW = live?.calculatedPowerW ?? (activeHealth?.metrics?.computedOutputPower?.available ? activeHealth.metrics.computedOutputPower.value : null);
                      const tempC = live?.chargerTempC ?? (activeHealth?.metrics?.controllerTemperature?.available ? activeHealth.metrics.controllerTemperature.value : null);
                      const connTempC = live?.connectorTempC ?? null;
                      const isElecStale = Boolean(live?.isStale) || !isHardwareOnline;

                      return (
                        <>
                          <div style={{ fontSize: 15, fontWeight: 700, marginTop: 6 }}>
                            {volt !== null ? `${volt} V` : 'V N/A'} •{' '}
                            {curr !== null ? `${curr} A` : 'A N/A'} •{' '}
                            {calcW !== null ? `${calcW} W` : 'W N/A'}
                          </div>
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>
                            Verified Cap:{' '}
                            {activeDevice.chargingCapability?.maxVerifiedPowerW !== null &&
                            activeDevice.chargingCapability?.maxVerifiedPowerW !== undefined
                              ? `${activeDevice.chargingCapability.maxVerifiedPowerW} W`
                              : 'Unverified'}{' '}
                            • Protocol: {formatChargingProtocolLabel(activeDevice.chargingCapability?.detectedProtocol)}
                          </div>
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                            Energy:{' '}
                            {live?.energyWh !== null && live?.energyWh !== undefined
                              ? `${live.energyWh.toFixed(2)} Wh (${
                                  live.energyMethod === 'hardware_counter' ? 'HW Counter' : 'Calculated'
                                })`
                              : 'Unavailable'}{' '}
                            • Charger Temp: {tempC !== null ? `${tempC}°C` : 'Unavailable'}
                            {connTempC !== null ? ` • Connector: ${connTempC}°C` : ''}
                          </div>
                          <div style={{ fontSize: 11, color: live?.thermalState === 'CRITICAL' ? 'var(--danger)' : isElecStale ? 'var(--warning)' : 'var(--text-muted)', marginTop: 2 }}>
                            Thermal: {live?.thermalState ?? 'UNAVAILABLE'}
                            {isElecStale ? ' • Stale / Offline Link' : live?.lastTelemetryAt ? ` • ${formatSyncTime(live.lastTelemetryAt)}` : ''}
                          </div>
                        </>
                      );
                    })()}
                  </div>

                  <div style={{ padding: 12, borderRadius: 10, background: 'var(--surface)', border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <CalendarClock size={14} /> Charging Timer
                    </div>
                    <div style={{ fontSize: 18, fontWeight: 700, marginTop: 6 }}>
                      {remainingSec !== null && remainingSec > 0
                        ? formatRemainingSec(remainingSec)
                        : enabledSchedules.length > 0
                        ? `${enabledSchedules[0].startTimeLocal}–${enabledSchedules[0].endTimeLocal}`
                        : 'No active timer'}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      {enabledSchedules.length} enabled schedule(s)
                    </div>
                  </div>
                </div>
              </div>

              {cmdMessage && (
                <div
                  role="status"
                  style={{
                    padding: '10px 14px',
                    borderRadius: 8,
                    background: cmdStatus === 'FAILED' ? 'var(--danger-soft)' : 'var(--accent-soft)',
                    color: cmdStatus === 'FAILED' ? 'var(--danger)' : 'var(--text-primary)',
                    fontSize: 13,
                    marginBottom: 16,
                  }}
                >
                  <strong>{cmdStatus}:</strong> {cmdMessage}
                </div>
              )}

              {/* Direct Charging Automation, Stop/Restart Thresholds & Timer Setup */}
              <form
                onSubmit={handleSaveThresholdsAndMode}
                style={{
                  padding: 16,
                  borderRadius: 12,
                  border: '1px solid var(--border)',
                  display: 'grid',
                  gap: 14,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <strong style={{ fontSize: 14.5 }}>Charging Mode, Stop/Restart % &amp; Timer</strong>
                  <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Last Sync: {formatSyncTime(lastSyncIso)}
                  </span>
                </div>

                <div className="grid-4" style={{ gap: 12, alignItems: 'end' }}>
                  <div>
                    <label htmlFor="home-charging-mode" className="input-label">
                      Charging Mode
                    </label>
                    <select
                      id="home-charging-mode"
                      className="input"
                      value={modeInput}
                      onChange={(e) => setModeInput(e.target.value as ChargingMode)}
                    >
                      <option value="AUTO_SOC">Auto Battery % (AUTO_SOC)</option>
                      <option value="MANUAL_ON">Manual ON</option>
                      <option value="MANUAL_OFF">Manual OFF</option>
                      <option value="SCHEDULE">Scheduled</option>
                      <option value="DURATION">Timed Duration</option>
                      <option value="PAUSED">Automation Paused</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="home-stop-pct" className="input-label">
                      Stop Charging At (%)
                    </label>
                    <input
                      id="home-stop-pct"
                      type="number"
                      min={10}
                      max={100}
                      className="input"
                      value={stopPctInput}
                      onChange={(e) => setStopPctInput(Number(e.target.value))}
                    />
                  </div>

                  <div>
                    <label htmlFor="home-restart-pct" className="input-label">
                      Restart Charging At (%)
                    </label>
                    <input
                      id="home-restart-pct"
                      type="number"
                      min={0}
                      max={95}
                      className="input"
                      value={startPctInput}
                      onChange={(e) => setStartPctInput(Number(e.target.value))}
                    />
                  </div>

                  <div>
                    <label htmlFor="home-timer-min" className="input-label">
                      Charging Timer (Minutes)
                    </label>
                    <input
                      id="home-timer-min"
                      type="number"
                      min={1}
                      max={720}
                      className="input"
                      value={durationMinInput}
                      onChange={(e) => setDurationMinInput(Number(e.target.value))}
                    />
                  </div>
                </div>

                {configFeedback && (
                  <p
                    role={configFeedback.error ? 'alert' : 'status'}
                    style={{
                      margin: 0,
                      fontSize: 13,
                      color: configFeedback.error ? 'var(--danger)' : 'var(--success)',
                    }}
                  >
                    {configFeedback.text}
                  </p>
                )}

                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <AppButton type="submit" size="sm" loading={savingConfig} disabled={savingConfig}>
                    Save Mode &amp; Thresholds
                  </AppButton>
                  <AppButton
                    type="button"
                    size="sm"
                    variant="outline"
                    icon={<Timer size={14} />}
                    disabled={!isHardwareOnline || cmdStatus === 'SENDING'}
                    onClick={() => void handleStartChargingTimer()}
                  >
                    Start {durationMinInput}m Timer
                  </AppButton>
                  <Link to="/app/schedules" className="btn btn-outline btn-sm">
                    <Clock size={14} /> Manage Schedules
                  </Link>
                </div>
              </form>
            </div>
          )}

          {/* Connectivity & Notifications Overview */}
          <div className="grid-2" style={{ marginBottom: 24 }}>
            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Connection &amp; Pairing Status</h2>
                  <p className="card-subtitle">Cloud gateway sync, saved devices, and Wi-Fi / BLE transport</p>
                </div>
                <ConnectionIndicator wsState={wsState} onRetry={retryRealtimeConnection} />
              </div>
              <div style={{ display: 'grid', gap: 8, fontSize: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Website ↔ Backend API</span>
                  <span className={`badge ${backendReachable ? 'badge-success' : 'badge-danger'}`}>
                    {backendReachable ? 'Connected' : 'Unreachable'}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Saved Devices</span>
                  <span className="badge badge-neutral">{overview?.totalDevices ?? 0} total</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Hardware Controllers</span>
                  <span className={`badge ${(overview?.connectedDevices ?? 0) > 0 ? 'badge-success' : 'badge-neutral'}`}>
                    {(overview?.totalDevices ?? 0) === 0
                      ? 'Not Connected'
                      : (overview?.connectedDevices ?? 0) > 0
                      ? `${overview?.connectedDevices} Online`
                      : 'All Offline'}
                  </span>
                </div>
                {wsFailureReason && wsState === 'FAILED' && (
                  <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--warning)' }}>
                    {wsFailureReason}
                  </p>
                )}
              </div>
              {analytics && (
                <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border)', fontSize: 12.5, color: 'var(--text-muted)' }}>
                  Verified Sessions: <strong>{analytics.overview.totalChargingSessions}</strong> • Total Duration:{' '}
                  <strong>{Math.round(analytics.overview.totalDurationSeconds / 60)} min</strong>
                </div>
              )}
            </div>

            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Notifications &amp; Safety Alerts</h2>
                  <p className="card-subtitle">
                    {activeCriticalAlertsCount > 0
                      ? `${activeCriticalAlertsCount} active critical safety alert(s)`
                      : `${unreadCount} unread notification(s)`}
                  </p>
                </div>
                <Link to={activeCriticalAlertsCount > 0 ? '/app/alerts' : '/app/notifications'} className="btn btn-outline btn-sm">
                  {activeCriticalAlertsCount > 0 ? <ShieldAlert size={14} /> : <AlertTriangle size={14} />}
                  <span>{activeCriticalAlertsCount > 0 ? 'Review Alerts' : 'View All'}</span>
                </Link>
              </div>
              {notifications.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-muted)' }}>
                  No recent alerts or warnings on your account.
                </p>
              ) : (
                <div style={{ display: 'grid', gap: 8 }}>
                  {notifications.slice(0, 3).map((n) => (
                    <Link
                      key={n.id}
                      to={`/app/notifications/${encodeURIComponent(n.id)}`}
                      style={{
                        display: 'block',
                        padding: '8px 10px',
                        borderRadius: 8,
                        border: '1px solid var(--border)',
                        background: n.isRead ? 'transparent' : 'var(--accent-soft)',
                        fontSize: 13,
                      }}
                    >
                      <div style={{ fontWeight: 600 }}>{n.title}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {new Date(n.createdAt).toLocaleString()}
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>

          {trends && trends.series.length > 0 && (
            <div className="card" style={{ marginBottom: 24 }}>
              <div className="card-header">
                <div>
                  <h2 className="card-title">Daily Charging Activity</h2>
                  <p className="card-subtitle">Duration per day (seconds) across verified controller sessions</p>
                </div>
              </div>
              <svg viewBox="0 0 600 130" style={{ width: '100%', height: 'auto', minHeight: 110, maxHeight: 150 }} role="img" aria-label="Daily charging duration chart">
                {(() => {
                  const slice = trends.series.slice(-10);
                  const maxSec = Math.max(1, ...slice.map((b) => b.totalDurationSeconds));
                  return slice.map((item, idx) => {
                    const h = Math.round((item.totalDurationSeconds / maxSec) * 90);
                    const x = idx * 56 + 16;
                    return (
                      <g key={item.bucket}>
                        <rect x={x} y={102 - h} width={34} height={h} rx={4} fill="var(--accent)" />
                        <text x={x + 17} y={120} textAnchor="middle" fontSize="9" fill="var(--text-muted)">
                          {item.bucket.slice(5)}
                        </text>
                      </g>
                    );
                  });
                })()}
              </svg>
            </div>
          )}

          {devices.length > 0 && (
            <>
              <h2 style={{ fontSize: 18, margin: '0 0 12px' }}>Saved Devices</h2>
              <div className="grid-3" style={{ marginBottom: 28 }}>
                {devices.map((dev) => (
                  <DeviceCard
                    key={dev.id}
                    device={dev}
                    onSelect={(d) => {
                      selectDevice(d.id);
                      navigate(`/app/devices/${d.id}`);
                    }}
                  />
                ))}
              </div>
            </>
          )}

          <h2 style={{ fontSize: 18, margin: '24px 0 12px', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Activity size={18} /> Recent Charging Activity
          </h2>
          {recentActivity.length === 0 ? (
            <EmptyState
              title="No recent charging activity"
              description="Charging start/stop events, automation triggers, and connection transitions will appear here once hardware sessions are recorded."
              action={
                <Link to="/app/history" className="btn btn-outline btn-sm">
                  <Cpu size={14} /> View Full History
                </Link>
              }
            />
          ) : (
            <div className="card table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Device</th>
                    <th>Event</th>
                    <th>Trigger</th>
                  </tr>
                </thead>
                <tbody>
                  {recentActivity.map((item) => (
                    <tr key={item.id}>
                      <td>{new Date(item.startedAt).toLocaleString()}</td>
                      <td>{item.deviceName}</td>
                      <td>{item.eventType}</td>
                      <td>{item.triggerSource}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
};
