import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  BatteryCharging,
  Bluetooth,
  CheckCircle2,
  Cpu,
  Flame,
  Gauge,
  PlusCircle,
  RefreshCw,
  ShieldAlert,
  Timer,
  Wifi,
  Zap,
} from 'lucide-react';
import type {
  AutomationStatusSummary,
  ChargingRuleConfig,
  CommandLifecycleStatus,
  DeviceHealthSnapshotDto,
  TimerUiStatus,
} from '@smart-switch/shared-types';
import {
  describeTimerExecutionState,
  formatChargingProtocolLabel,
  formatSwitchControlLabel,
  resolveSwitchControlState,
  validateDurationMinutes,
  validateLiveElectricalMetrics,
  validateTargetBatteryTelemetry,
  validateThresholdRule,
} from '@smart-switch/shared-types';
import { AppButton } from '../ui/AppButton';
import { ConnectionIndicator } from './ConnectionIndicator';
import { DeviceConnectionWizard } from './DeviceConnectionWizard';
import {
  AnimatedBatteryCapsule,
  SmartSwitch3DDeviceIllustration,
  SmartSwitch3DPowerOrb,
  type VisualDeviceState,
} from './SmartSwitch3DVisual';
import { useDashboard } from '../../context/DashboardContext';
import { webServices } from '../../services/webServices';

export interface SmartChargingHomeProps {
  portalMode?: 'admin' | 'user';
  addDevicePath: string;
  controlPath?: string;
  schedulesPath?: string;
  platformOverviewPath?: string;
}

const TARGET_PRESETS = [80, 85, 90, 95, 100] as const;
const TIMER_PRESETS = [15, 30, 60, 90] as const;

function formatSyncTime(iso: string | null | undefined): string {
  if (!iso) return 'Unavailable';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'Unavailable' : d.toLocaleString();
}

function formatCountdownSec(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || sec <= 0) return '0m 00s';
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  if (hrs > 0) return `${hrs}h ${String(mins).padStart(2, '0')}m ${String(rem).padStart(2, '0')}s`;
  return `${mins}m ${String(rem).padStart(2, '0')}s`;
}

function resolveStatusBadgeStyle(status: string): string {
  switch (status) {
    case 'ON':
    case 'ACTIVE':
    case 'COMPLETED':
      return 'badge-success';
    case 'SENDING_COMMAND':
    case 'WAITING_CONFIRMATION':
    case 'CANCELLED':
      return 'badge-warning';
    case 'COMMAND_FAILED':
    case 'HARDWARE_FAULT':
    case 'FAILED':
      return 'badge-danger';
    default:
      return 'badge-neutral';
  }
}

export const SmartChargingHome: React.FC<SmartChargingHomeProps> = ({
  portalMode = 'user',
  addDevicePath,
  platformOverviewPath,
}) => {
  const {
    devices,
    selectedDevice,
    wsState,
    backendReachable,
    isLoading,
    refreshOverview,
    selectDevice,
    retryRealtimeConnection,
  } = useDashboard();

  const [pairingMode, setPairingMode] = useState<'wifi' | 'bluetooth'>('wifi');
  const [connCheckBusy, setConnCheckBusy] = useState(false);
  const [connCheckBanner, setConnCheckBanner] = useState<{ ok?: boolean; text: string } | null>(null);
  const wizardSectionRef = useRef<HTMLDivElement>(null);

  const [activeRule, setActiveRule] = useState<ChargingRuleConfig | null>(null);
  const [activeStatus, setActiveStatus] = useState<AutomationStatusSummary | null>(null);
  const [activeHealth, setActiveHealth] = useState<DeviceHealthSnapshotDto | null>(null);

  const [cmdStatus, setCmdStatus] = useState<CommandLifecycleStatus>('IDLE');
  const [cmdMessage, setCmdMessage] = useState<string | null>(null);
  const [lastRequestedCmd, setLastRequestedCmd] = useState<'POWER_ON' | 'POWER_OFF' | null>(null);
  const [pendingExpiresAtMs, setPendingExpiresAtMs] = useState<number | null>(null);

  const [stopPctInput, setStopPctInput] = useState(80);
  const [startPctInput, setStartPctInput] = useState(20);
  const [durationMinInput, setDurationMinInput] = useState(60);
  const [durationInputText, setDurationInputText] = useState('60');
  const [savingTarget, setSavingTarget] = useState(false);
  const [targetFeedback, setTargetFeedback] = useState<{ error?: boolean; text: string } | null>(null);

  const [timerFeedback, setTimerFeedback] = useState<{ error?: boolean; text: string } | null>(null);
  const [timerBusy, setTimerBusy] = useState(false);
  const [liveRemainingSec, setLiveRemainingSec] = useState<number>(0);
  const [localTimerOutcome, setLocalTimerOutcome] = useState<TimerUiStatus>('IDLE');

  const activeDevice = selectedDevice ?? devices[0] ?? null;
  const isHardwareConnected = Boolean(activeDevice?.isOnline);
  const isSafetyLocked = Boolean(activeStatus?.safetyLocked || activeDevice?.relayState === 'FAULT');
  const relayStateRef = useRef(activeDevice?.relayState ?? 'OFF');
  relayStateRef.current = activeDevice?.relayState ?? 'OFF';

  const loadSelectedDeviceDetails = useCallback(async (deviceId: string, signal?: AbortSignal) => {
    const [ruleRes, statusRes, healthRes] = await Promise.all([
      webServices.automation?.getRule?.(deviceId, signal),
      webServices.automation?.getAutomationStatus?.(deviceId, signal),
      webServices.monitoring?.getDeviceHealth?.(deviceId, signal),
    ]);
    if (signal?.aborted) return;
    if (ruleRes?.ok && ruleRes.data && typeof ruleRes.data.stopPercent === 'number') {
      setActiveRule(ruleRes.data);
      if (typeof ruleRes.data.startPercent === 'number') {
        setStartPctInput(ruleRes.data.startPercent);
      }
      setStopPctInput(ruleRes.data.stopPercent);
      const syncedDur = ruleRes.data.durationMinutes || 60;
      setDurationMinInput(syncedDur);
      setDurationInputText(String(syncedDur));
    }
    if (statusRes?.ok) setActiveStatus(statusRes.data);
    if (healthRes?.ok) setActiveHealth(healthRes.data);
  }, []);

  useEffect(() => {
    if (!activeDevice?.id) {
      setActiveRule(null);
      setActiveStatus(null);
      setActiveHealth(null);
      setLiveRemainingSec(0);
      setLocalTimerOutcome('IDLE');
      setCmdStatus('IDLE');
      setCmdMessage(null);
      setPendingExpiresAtMs(null);
      return;
    }
    const controller = new AbortController();
    void loadSelectedDeviceDetails(activeDevice.id, controller.signal);
    return () => controller.abort();
  }, [activeDevice?.id, loadSelectedDeviceDetails]);

  // If device disconnects while waiting for command confirmation, fail safely immediately
  useEffect(() => {
    if (!isHardwareConnected && (cmdStatus === 'SENDING' || cmdStatus === 'AWAITING_ACK')) {
      setCmdStatus('FAILED');
      setPendingExpiresAtMs(null);
      setCmdMessage('Device went offline before confirming the command.');
    }
  }, [isHardwareConnected, cmdStatus]);

  // Listen to WebSocket command.acknowledged / command.executed / command.failed events
  useEffect(() => {
    if (typeof window === 'undefined' || !activeDevice?.id) return;
    const onCmdEvt = (event: Event) => {
      const detail = (event as CustomEvent<{
        type?: string;
        deviceId?: string;
        payload?: { relayState?: string; errorMessage?: string };
      }>).detail;
      if (!detail || (detail.deviceId && detail.deviceId !== activeDevice.id)) return;
      if (detail.type === 'command.ack' || detail.type === 'command.acknowledged') {
        setCmdStatus('AWAITING_ACK');
        setCmdMessage('Gateway acknowledged — waiting for device relay confirmation...');
      } else if (detail.type === 'command.executed') {
        setCmdStatus('CONFIRMED');
        setPendingExpiresAtMs(null);
        setCmdMessage(
          `Confirmed: controller reported output ${detail.payload?.relayState ?? relayStateRef.current}.`
        );
        void refreshOverview();
        void loadSelectedDeviceDetails(activeDevice.id);
      } else if (detail.type === 'command.failed') {
        setCmdStatus('FAILED');
        setPendingExpiresAtMs(null);
        setCmdMessage(detail.payload?.errorMessage || 'Hardware rejected or failed the command.');
      }
    };
    window.addEventListener('smartswitch:command-event', onCmdEvt);
    return () => window.removeEventListener('smartswitch:command-event', onCmdEvt);
  }, [activeDevice?.id, refreshOverview, loadSelectedDeviceDetails]);

  // Timeout & verification polling when waiting for hardware ACK
  useEffect(() => {
    if (cmdStatus !== 'AWAITING_ACK' || !activeDevice?.id) return;
    const deadlineMs = pendingExpiresAtMs ?? Date.now() + 30_000;
    const pollId = window.setInterval(() => {
      if (Date.now() >= deadlineMs) {
        setCmdStatus('EXPIRED');
        setPendingExpiresAtMs(null);
        setCmdMessage('Timed out waiting for device confirmation. Check hardware link and retry.');
        return;
      }
      void refreshOverview();
      void loadSelectedDeviceDetails(activeDevice.id);
    }, 4000);
    const timeoutId = window.setTimeout(() => {
      setCmdStatus((prev) => (prev === 'AWAITING_ACK' ? 'EXPIRED' : prev));
      setPendingExpiresAtMs(null);
      setCmdMessage('Timed out waiting for device confirmation. Check hardware link and retry.');
    }, Math.max(500, deadlineMs - Date.now()));

    return () => {
      window.clearInterval(pollId);
      window.clearTimeout(timeoutId);
    };
  }, [cmdStatus, activeDevice?.id, pendingExpiresAtMs, refreshOverview, loadSelectedDeviceDetails]);

  // Synchronize remaining countdown seconds cleanly with backend status
  useEffect(() => {
    const backendSec =
      activeStatus?.duration?.remainingSeconds ?? activeDevice?.remainingDurationSec ?? 0;
    const durationStatus = activeStatus?.duration?.status ?? 'NONE';

    if (backendSec && backendSec > 0) {
      setLiveRemainingSec(backendSec);
      setLocalTimerOutcome('ACTIVE');
    } else {
      setLiveRemainingSec(0);
      if (durationStatus === 'COMPLETED') {
        setLocalTimerOutcome('COMPLETED');
      } else if (durationStatus === 'CANCELLED') {
        setLocalTimerOutcome('CANCELLED');
      } else if (durationStatus === 'FAILED') {
        setLocalTimerOutcome('FAILED');
      } else if (localTimerOutcome !== 'CANCELLED' && localTimerOutcome !== 'FAILED') {
        setLocalTimerOutcome('IDLE');
      }
    }
  }, [
    activeStatus?.duration?.remainingSeconds,
    activeStatus?.duration?.status,
    activeDevice?.remainingDurationSec,
  ]);

  useEffect(() => {
    if (liveRemainingSec <= 0) return;
    const id = window.setInterval(() => {
      setLiveRemainingSec((prev) => {
        if (prev <= 1) {
          // Do NOT mark hardware stopped from local countdown alone — re-query backend
          if (activeDevice?.id) {
            void refreshOverview();
            void loadSelectedDeviceDetails(activeDevice.id);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [liveRemainingSec > 0, activeDevice?.id, refreshOverview, loadSelectedDeviceDetails]);

  const handleConnectFocus = (mode?: 'wifi' | 'bluetooth') => {
    if (mode) setPairingMode(mode);
    wizardSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  };

  const handleCheckConnection = async () => {
    setConnCheckBusy(true);
    setConnCheckBanner(null);
    await refreshOverview();
    if (activeDevice?.id) {
      const detailRes = await webServices.device.getDeviceDetail(activeDevice.id);
      if (detailRes.ok && detailRes.data.device.isOnline) {
        setConnCheckBanner({
          ok: true,
          text: `${detailRes.data.device.name} confirmed ONLINE and connected.`,
        });
      } else if (detailRes.ok) {
        setConnCheckBanner({
          ok: false,
          text: `${detailRes.data.device.name} is still OFFLINE. Power on hardware and verify Wi-Fi or Bluetooth pairing below.`,
        });
      } else {
        setConnCheckBanner({ ok: false, text: detailRes.error.message });
      }
    } else {
      setConnCheckBanner({
        ok: false,
        text: 'No paired SMART SWITCH hardware found yet. Select Wi-Fi or Bluetooth below to pair.',
      });
    }
    setConnCheckBusy(false);
  };

  const switchUiState = resolveSwitchControlState({
    device: activeDevice,
    safetyLocked: isSafetyLocked,
    cmdStatus,
  });

  const issueControlCommand = async (commandType: 'POWER_ON' | 'POWER_OFF') => {
    if (
      !activeDevice ||
      !isHardwareConnected ||
      switchUiState === 'HARDWARE_FAULT' ||
      switchUiState === 'SENDING_COMMAND' ||
      switchUiState === 'WAITING_CONFIRMATION'
    ) {
      return;
    }

    setLastRequestedCmd(commandType);
    setCmdStatus('SENDING');
    setPendingExpiresAtMs(null);
    setCmdMessage('Sending authenticated command...');

    const res = await webServices.charging.issueCommand({
      deviceId: activeDevice.id,
      commandType,
    });

    if (res.ok) {
      const status = res.data.status;
      setCmdStatus(status);
      setCmdMessage(res.data.message);
      if (status === 'AWAITING_ACK') {
        const rawExp = (res.data as { expiresAt?: string }).expiresAt ?? activeDevice.pendingCommand?.expiresAt;
        const expMs = rawExp ? new Date(rawExp).getTime() : Date.now() + 30_000;
        setPendingExpiresAtMs(Number.isFinite(expMs) ? expMs : Date.now() + 30_000);
      } else {
        setPendingExpiresAtMs(null);
      }
      await Promise.all([refreshOverview(), loadSelectedDeviceDetails(activeDevice.id)]);
    } else {
      setCmdStatus('FAILED');
      setPendingExpiresAtMs(null);
      setCmdMessage(res.error.message || 'Command failed. Verify controller safety state and retry.');
    }
  };

  const handleSaveTarget = async (targetPct: number, e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activeDevice || savingTarget) return;
    setTargetFeedback(null);

    const targetValidation = validateTargetBatteryTelemetry({
      device: activeDevice,
      status: activeStatus,
      staleTimeoutSec: activeRule?.staleTelemetryTimeoutSec,
    });
    if (!targetValidation.eligible) {
      setTargetFeedback({ error: true, text: targetValidation.reason });
      return;
    }

    const safeStart = Math.min(startPctInput, Math.max(0, targetPct - 5));
    const check = validateThresholdRule(safeStart, targetPct);
    if (!check.valid) {
      setTargetFeedback({
        error: true,
        text: Object.values(check.errors)[0] || 'Check restart and target percentage limits.',
      });
      return;
    }

    setSavingTarget(true);
    const res = await webServices.automation.updateRule(activeDevice.id, {
      mode: 'AUTO_SOC',
      startPercent: safeStart,
      stopPercent: targetPct,
      durationMinutes: durationMinInput,
      autoRevertToAuto: activeRule?.autoRevertToAuto ?? true,
      staleTelemetryPolicy: activeRule?.staleTelemetryPolicy ?? 'PAUSE_AUTOMATION',
    });
    setSavingTarget(false);

    if (res.ok) {
      setActiveRule(res.data);
      setStopPctInput(res.data.stopPercent);
      setStartPctInput(res.data.startPercent);
      setTargetFeedback({
        text: `Charging target saved: stop at ${res.data.stopPercent}% (restart at ${res.data.startPercent}%).`,
      });
      await Promise.all([refreshOverview(), loadSelectedDeviceDetails(activeDevice.id)]);
    } else {
      setTargetFeedback({
        error: true,
        text: res.error.message || 'Backend rejected target rule update.',
      });
    }
  };

  const parsedDurationInput =
    durationInputText.trim() === '' ? NaN : Number(durationInputText.trim());
  const durationValidation = validateDurationMinutes(parsedDurationInput);

  const handleStartTimer = async (minutes = parsedDurationInput) => {
    if (!activeDevice || !isHardwareConnected || timerBusy || isSafetyLocked) return;
    setTimerFeedback(null);
    const check = validateDurationMinutes(minutes);
    if (!check.valid) {
      setTimerFeedback({
        error: true,
        text: Object.values(check.errors)[0] || 'Duration must be between 1 and 720 minutes.',
      });
      return;
    }

    setTimerBusy(true);
    const res = await webServices.automation.startDuration(activeDevice.id, minutes);
    setTimerBusy(false);

    if (res.ok) {
      setDurationMinInput(minutes);
      setDurationInputText(String(minutes));
      setLocalTimerOutcome('ACTIVE');
      setLiveRemainingSec(minutes * 60);
      setTimerFeedback({
        text: `${minutes}-minute timer submitted — awaiting controller confirmation.`,
      });
      await Promise.all([refreshOverview(), loadSelectedDeviceDetails(activeDevice.id)]);
    } else {
      setLocalTimerOutcome('FAILED');
      setTimerFeedback({ error: true, text: res.error.message || 'Failed to start charging timer.' });
    }
  };

  const handleCancelTimer = async () => {
    if (!activeDevice || timerBusy) return;
    setTimerBusy(true);
    setTimerFeedback(null);
    const res = await webServices.automation.cancelDuration(activeDevice.id);
    setTimerBusy(false);

    if (res.ok) {
      setLiveRemainingSec(0);
      setLocalTimerOutcome('CANCELLED');
      setTimerFeedback({ text: 'Cancellation sent — verifying hardware output OFF state.' });
      await Promise.all([refreshOverview(), loadSelectedDeviceDetails(activeDevice.id)]);
    } else {
      setLocalTimerOutcome('FAILED');
      setTimerFeedback({ error: true, text: res.error.message || 'Failed to cancel active timer.' });
    }
  };

  // ============================================================================
  // STATE 1: DEVICE NOT CONNECTED — Connection-First 3D Home (Preserved from 1/3)
  // ============================================================================
  if (!isHardwareConnected) {
    const visualState: VisualDeviceState = connCheckBusy ? 'connecting' : 'disconnected';
    return (
      <div>
        <section className="ss-hero-connect-card" aria-label="Connect Your Smart Switch">
          <div className="ss-hero-grid">
            <SmartSwitch3DDeviceIllustration
              state={visualState}
              label={activeDevice ? `${activeDevice.name} — Device Offline` : 'No Smart Switch Connected'}
              sublabel={
                activeDevice
                  ? `Status: Offline (${activeDevice.publicDeviceId})`
                  : 'Pair via Wi-Fi or Bluetooth Low Energy'
              }
            />

            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                <span className="badge badge-warning">
                  {activeDevice ? 'Device Not Connected (Offline)' : 'No Active Device Connected'}
                </span>
                <ConnectionIndicator wsState={wsState} onRetry={retryRealtimeConnection} />
                {portalMode === 'admin' && (
                  <span className="badge badge-info">Admin Control Ready</span>
                )}
              </div>

              <h1 style={{ margin: '0 0 10px', fontSize: 'clamp(24px, 4vw, 34px)', letterSpacing: '-0.02em' }}>
                Connect Your Smart Switch
              </h1>
              <p style={{ margin: '0 0 18px', fontSize: 15, color: 'var(--text-secondary)', lineHeight: 1.6, maxWidth: 620 }}>
                Connect your physical Smart Charging Switch hardware via authenticated Wi-Fi cloud pairing or
                Bluetooth Low Energy before turning charging ON/OFF or reading real electrical telemetry.
              </p>

              {(connCheckBusy || isLoading) && (
                <div role="progressbar" aria-label="Checking device connection" className="ss-connect-progress-wrap">
                  <div className="ss-connect-progress-bar" />
                </div>
              )}

              {connCheckBanner && (
                <div
                  role={connCheckBanner.ok ? 'status' : 'alert'}
                  style={{
                    padding: '10px 14px',
                    borderRadius: 10,
                    marginBottom: 14,
                    fontSize: 13.5,
                    background: connCheckBanner.ok ? 'var(--success-soft)' : 'var(--danger-soft)',
                    color: connCheckBanner.ok ? 'var(--success)' : 'var(--danger)',
                    border: `1px solid ${connCheckBanner.ok ? 'var(--success)' : 'var(--danger)'}`,
                  }}
                >
                  {connCheckBanner.text}
                </div>
              )}

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
                <AppButton
                  type="button"
                  size="lg"
                  icon={<Zap size={16} />}
                  onClick={() => handleConnectFocus()}
                >
                  Connect Device
                </AppButton>
                <AppButton
                  type="button"
                  size="md"
                  variant={pairingMode === 'wifi' ? 'secondary' : 'outline'}
                  icon={<Wifi size={16} />}
                  onClick={() => handleConnectFocus('wifi')}
                >
                  Wi-Fi Connection
                </AppButton>
                <AppButton
                  type="button"
                  size="md"
                  variant={pairingMode === 'bluetooth' ? 'secondary' : 'outline'}
                  icon={<Bluetooth size={16} />}
                  onClick={() => handleConnectFocus('bluetooth')}
                >
                  Bluetooth Connection
                </AppButton>
                <AppButton
                  type="button"
                  size="md"
                  variant="outline"
                  loading={connCheckBusy}
                  icon={<RefreshCw size={15} />}
                  onClick={() => void handleCheckConnection()}
                >
                  {activeDevice ? 'Retry Connection' : 'Check Connection'}
                </AppButton>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, fontSize: 12.5, color: 'var(--text-muted)', alignItems: 'center' }}>
                <span>
                  Backend Sync:{' '}
                  <strong style={{ color: backendReachable ? 'var(--success)' : 'var(--danger)' }}>
                    {backendReachable ? 'Connected' : 'Unavailable'}
                  </strong>
                </span>
                <span>•</span>
                <span>Registered Units: <strong>{devices.length}</strong></span>
                {devices.length > 1 && (
                  <>
                    <span>•</span>
                    <select
                      aria-label="Select offline device"
                      className="input"
                      style={{ width: 'auto', padding: '4px 8px', fontSize: 12 }}
                      value={activeDevice?.id ?? ''}
                      onChange={(e) => selectDevice(e.target.value)}
                    >
                      {devices.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.isOnline ? 'Online' : 'Offline'})
                        </option>
                      ))}
                    </select>
                  </>
                )}
                {platformOverviewPath && (
                  <Link to={platformOverviewPath} style={{ color: 'var(--accent)', fontWeight: 600 }}>
                    View Platform Overview →
                  </Link>
                )}
              </div>
            </div>
          </div>
        </section>

        {activeDevice && (
          <section className="card" style={{ marginBottom: 20 }} aria-label="Registered Offline Device Status">
            <div className="card-header">
              <div>
                <h2 className="card-title" style={{ marginBottom: 4 }}>{activeDevice.name}</h2>
                <p className="card-subtitle">
                  ID: {activeDevice.publicDeviceId} • Registered device offline — No Active Device Link
                </p>
              </div>
              <span className="badge badge-warning">DEVICE OFFLINE</span>
            </div>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13, color: 'var(--text-secondary)' }}>
              <span>Device battery unavailable</span>
              <span>• Voltage / Current / Power / Temperature / Energy: Unavailable</span>
            </div>
          </section>
        )}

        <div ref={wizardSectionRef}>
          <DeviceConnectionWizard
            compact
            mode={pairingMode}
            onModeChange={setPairingMode}
            onPairedRefresh={refreshOverview}
          />
        </div>
      </div>
    );
  }

  // ============================================================================
  // STATE 2: DEVICE CONNECTED — Minimal Focused Charging Control Home
  // ============================================================================
  const targetValidation = validateTargetBatteryTelemetry({
    device: activeDevice,
    status: activeStatus,
    staleTimeoutSec: activeRule?.staleTelemetryTimeoutSec,
  });
  const liveTelemetry = validateLiveElectricalMetrics({
    device: activeDevice,
    health: activeHealth,
    wsConnected: wsState !== 'FAILED',
  });

  const confirmedOn = switchUiState === 'ON';
  const isBusySwitch =
    switchUiState === 'SENDING_COMMAND' || switchUiState === 'WAITING_CONFIRMATION';
  const isFault = switchUiState === 'HARDWARE_FAULT';
  const syncHealthy = backendReachable && wsState !== 'FAILED' && wsState !== 'DISCONNECTED';

  const visualState: VisualDeviceState = isFault
    ? 'fault'
    : isBusySwitch
    ? 'switching'
    : confirmedOn
    ? 'on'
    : 'off';

  const hysteresisPct =
    activeRule && typeof activeRule.stopPercent === 'number' && typeof activeRule.startPercent === 'number'
      ? activeRule.stopPercent - activeRule.startPercent
      : stopPctInput - startPctInput;

  const isAutoTargetConfirmedActive = Boolean(
    activeRule?.mode === 'AUTO_SOC' &&
      targetValidation.eligible &&
      !isSafetyLocked &&
      activeRule?.syncStatus !== 'FAILED'
  );

  const timerExecutionText = describeTimerExecutionState({
    status: localTimerOutcome,
    remainingSec: liveRemainingSec,
    relayState: activeDevice.relayState,
    syncHealthy,
  });

  return (
    <div className="ss-connected-focus-shell">
      {/* 1. Smart Charging Switch ON/OFF + 2. Current Charging Status */}
      <section className="ss-hero-charging-card" aria-label="Smart Charging Switch Control">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12, marginBottom: 18 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
              <span className="badge badge-success">Device Connected</span>
              <span className={`badge ${resolveStatusBadgeStyle(switchUiState)}`}>
                Switch: {formatSwitchControlLabel(switchUiState)}
              </span>
              <span className={`badge ${confirmedOn ? 'badge-success' : 'badge-neutral'}`}>
                {confirmedOn ? 'Charging' : 'Not Charging'}
              </span>
              <ConnectionIndicator transport={activeDevice.transport} wsState={wsState} onRetry={retryRealtimeConnection} />
            </div>
            <h1 style={{ margin: '0 0 4px', fontSize: 'clamp(22px, 3.4vw, 30px)' }}>
              {activeDevice.name}
            </h1>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
              Confirmed Relay: <strong>{activeDevice.relayState}</strong> • Mode:{' '}
              <strong>{activeDevice.activeMode}</strong> • Last Updated:{' '}
              {formatSyncTime(liveTelemetry.lastUpdatedAt ?? activeDevice.lastSynchronizedAt ?? activeDevice.lastSeenAt)}
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {devices.length > 1 && (
              <select
                aria-label="Select Smart Switch controller"
                className="input"
                style={{ width: 'auto', minWidth: 170, padding: '6px 10px', fontSize: 13 }}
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
            <Link to={addDevicePath} className="btn btn-outline btn-sm">
              <PlusCircle size={14} /> Pair Device
            </Link>
            <AppButton
              size="sm"
              variant="outline"
              loading={isLoading}
              icon={<RefreshCw size={14} />}
              onClick={() => {
                void refreshOverview();
                void loadSelectedDeviceDetails(activeDevice.id);
              }}
            >
              Refresh
            </AppButton>
          </div>
        </div>

        <div className="ss-hero-grid">
          <SmartSwitch3DDeviceIllustration
            state={visualState}
            label={
              isFault
                ? 'Hardware Safety Lockout'
                : isBusySwitch
                ? 'Awaiting Device Confirmation'
                : confirmedOn
                ? 'Confirmed Electric Output Active'
                : 'Connected • Output Idle'
            }
            sublabel={`Confirmed State: ${activeDevice.relayState}`}
          />

          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div className="ss-hero-orb-row">
              <SmartSwitch3DPowerOrb
                switchState={switchUiState}
                confirmedRelayState={activeDevice.relayState}
                onToggle={() => void issueControlCommand(confirmedOn ? 'POWER_OFF' : 'POWER_ON')}
              />

              <div style={{ flex: 1, minWidth: 220 }}>
                <div style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)', fontWeight: 700 }}>
                  Smart Charging Switch
                </div>
                <div style={{ fontSize: 24, fontWeight: 800, margin: '4px 0' }}>
                  {confirmedOn
                    ? 'Charging ON (Confirmed)'
                    : isFault
                    ? 'Hardware Fault'
                    : isBusySwitch
                    ? `Switching (${activeDevice.relayState} Currently)`
                    : 'Charging OFF'}
                </div>
                <p style={{ margin: '0 0 12px', fontSize: 13.5, color: 'var(--text-secondary)' }}>
                  {switchUiState === 'WAITING_CONFIRMATION'
                    ? `Waiting for device confirmation — displayed state remains ${activeDevice.relayState} until hardware acknowledgement arrives.`
                    : switchUiState === 'SENDING_COMMAND'
                    ? 'Sending signed command through backend gateway...'
                    : isFault
                    ? 'Hardware safety interlock engaged. Power ON is blocked until cleared.'
                    : switchUiState === 'COMMAND_FAILED'
                    ? 'Last command was not confirmed by hardware. Verify link and retry.'
                    : confirmedOn
                    ? 'Charging power output is confirmed active on this switch.'
                    : 'Switch is online and OFF. Tap Turn ON or the 3D switch to begin charging.'}
                </p>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <AppButton
                    size="sm"
                    variant="primary"
                    loading={isBusySwitch && lastRequestedCmd === 'POWER_ON'}
                    disabled={isBusySwitch || isFault}
                    onClick={() => void issueControlCommand('POWER_ON')}
                  >
                    Turn ON
                  </AppButton>
                  <AppButton
                    size="sm"
                    variant="danger"
                    loading={isBusySwitch && lastRequestedCmd === 'POWER_OFF'}
                    disabled={isBusySwitch}
                    onClick={() => void issueControlCommand('POWER_OFF')}
                  >
                    Turn OFF
                  </AppButton>
                  {switchUiState === 'COMMAND_FAILED' && lastRequestedCmd && (
                    <AppButton
                      size="sm"
                      variant="outline"
                      icon={<RefreshCw size={13} />}
                      onClick={() => void issueControlCommand(lastRequestedCmd)}
                    >
                      Retry Command
                    </AppButton>
                  )}
                </div>
              </div>
            </div>

            {cmdMessage && (
              <div
                role={switchUiState === 'COMMAND_FAILED' ? 'alert' : 'status'}
                aria-live="polite"
                style={{
                  padding: '10px 14px',
                  borderRadius: 10,
                  fontSize: 13,
                  background:
                    switchUiState === 'COMMAND_FAILED'
                      ? 'var(--danger-soft)'
                      : cmdStatus === 'CONFIRMED'
                      ? 'var(--success-soft)'
                      : 'var(--accent-soft)',
                  color: switchUiState === 'COMMAND_FAILED' ? 'var(--danger)' : 'var(--text-primary)',
                }}
              >
                <strong>{formatSwitchControlLabel(switchUiState)}:</strong> {cmdMessage}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 3. Target Charging Stop Percentage & 4. Charging Timer */}
      <div className="grid-2">
        {/* 3. Target Charging Percentage */}
        <section className="card" aria-label="Charging Target">
          <div className="card-header">
            <div>
              <h2 className="card-title">Target Charging Stop %</h2>
              <p className="card-subtitle">
                Automatic cutoff activates only with verified target-device battery telemetry.
              </p>
            </div>
            <span className={`badge ${isAutoTargetConfirmedActive ? 'badge-success' : targetValidation.eligible ? 'badge-info' : 'badge-warning'}`}>
              {isAutoTargetConfirmedActive
                ? `Auto Stop Active (${activeRule?.stopPercent}%)`
                : targetValidation.eligible
                ? `Telemetry Verified (${targetValidation.percentage}%)`
                : 'Automation Unavailable'}
            </span>
          </div>

          {!targetValidation.eligible && (
            <div
              role="note"
              style={{
                padding: 12,
                borderRadius: 10,
                background: 'var(--surface-muted)',
                border: '1px solid var(--border)',
                fontSize: 13,
                color: 'var(--text-secondary)',
                marginBottom: 14,
              }}
            >
              <ShieldAlert size={15} style={{ verticalAlign: 'middle', marginRight: 6, color: 'var(--warning)' }} />
              {targetValidation.reason}
            </div>
          )}

          <form onSubmit={(e) => void handleSaveTarget(stopPctInput, e)}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
              {TARGET_PRESETS.map((preset) => (
                <AppButton
                  key={preset}
                  type="button"
                  size="sm"
                  variant={stopPctInput === preset ? 'primary' : 'outline'}
                  disabled={!targetValidation.eligible || savingTarget || isFault}
                  onClick={() => {
                    setStopPctInput(preset);
                    if (startPctInput > preset - 5) setStartPctInput(Math.max(0, preset - 10));
                  }}
                >
                  Target {preset}%
                </AppButton>
              ))}
            </div>

            <div style={{ marginBottom: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
                <label htmlFor="target-slider" className="input-label" style={{ margin: 0 }}>
                  Stop Target Slider
                </label>
                <strong>{stopPctInput}%</strong>
              </div>
              <input
                id="target-slider"
                type="range"
                min={50}
                max={100}
                step={5}
                aria-label="Target charging stop percentage"
                aria-valuemin={50}
                aria-valuemax={100}
                aria-valuenow={Math.max(50, Math.min(100, stopPctInput))}
                aria-valuetext={`${stopPctInput} percent`}
                className="ss-range-slider"
                disabled={!targetValidation.eligible || savingTarget || isFault}
                value={Math.max(50, Math.min(100, stopPctInput))}
                onChange={(e) => setStopPctInput(Number(e.target.value))}
              />
            </div>

            <div
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                background: 'var(--surface-muted)',
                fontSize: 12.5,
                color: 'var(--text-secondary)',
                marginBottom: 12,
                display: 'flex',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 8,
              }}
            >
              <span>Restart threshold: <strong>{activeRule?.startPercent ?? startPctInput}%</strong></span>
              <span>Hysteresis gap: <strong>{hysteresisPct}%</strong></span>
              <span>Rule sync: <strong>{activeRule?.syncStatus ?? (activeRule ? 'Saved' : 'Not Configured')}</strong></span>
            </div>

            {targetFeedback && (
              <p
                role={targetFeedback.error ? 'alert' : 'status'}
                aria-live="polite"
                style={{
                  fontSize: 13,
                  margin: '0 0 12px',
                  color: targetFeedback.error ? 'var(--danger)' : 'var(--success)',
                }}
              >
                {targetFeedback.text}
              </p>
            )}

            <AppButton
              type="submit"
              size="sm"
              loading={savingTarget}
              disabled={!targetValidation.eligible || savingTarget || isFault}
            >
              Save Target Rule
            </AppButton>
          </form>
        </section>

        {/* 4. Charging Timer */}
        <section className="card" aria-label="Charging Timer">
          <div className="card-header">
            <div>
              <h2 className="card-title">Charging Timer</h2>
              <p className="card-subtitle">
                App countdown reflects server duration; hardware stop requires controller confirmation.
              </p>
            </div>
            <span className={`badge ${resolveStatusBadgeStyle(localTimerOutcome)}`}>
              Status: {localTimerOutcome}
            </span>
          </div>

          <div
            style={{
              padding: 14,
              borderRadius: 12,
              background: 'var(--surface-muted)',
              border: '1px solid var(--border)',
              marginBottom: 14,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>App-Side Remaining Display</div>
                <div style={{ fontSize: 24, fontWeight: 800 }}>
                  {liveRemainingSec > 0 ? formatCountdownSec(liveRemainingSec) : 'No Active Timer'}
                </div>
              </div>
              <span className="badge badge-neutral">
                {syncHealthy ? 'Backend Synced' : 'Sync Interrupted'}
              </span>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 6 }}>
              {timerExecutionText}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            {TIMER_PRESETS.map((mins) => (
              <AppButton
                key={mins}
                type="button"
                size="sm"
                variant={durationMinInput === mins ? 'primary' : 'outline'}
                disabled={timerBusy}
                onClick={() => {
                  setDurationMinInput(mins);
                  setDurationInputText(String(mins));
                  setTimerFeedback(null);
                }}
              >
                {mins}m
              </AppButton>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: 12 }}>
            <div style={{ flex: '1 1 130px', minWidth: 120 }}>
              <label htmlFor="home-timer-min" className="input-label">
                Custom Duration (1–720 min)
              </label>
              <input
                id="home-timer-min"
                type="number"
                min={1}
                max={720}
                aria-invalid={!durationValidation.valid}
                aria-describedby={!durationValidation.valid ? 'home-timer-error' : undefined}
                className="input"
                value={durationInputText}
                onChange={(e) => {
                  const val = e.target.value;
                  setDurationInputText(val);
                  const n = Number(val);
                  if (Number.isInteger(n) && n >= 1 && n <= 720) {
                    setDurationMinInput(n);
                  }
                }}
              />
            </div>
            <AppButton
              type="button"
              size="sm"
              loading={timerBusy}
              disabled={!isHardwareConnected || timerBusy || isFault || !durationValidation.valid}
              icon={<Timer size={14} />}
              onClick={() => void handleStartTimer(parsedDurationInput)}
            >
              {durationValidation.valid ? `Start ${parsedDurationInput}m Timer` : 'Start Timer'}
            </AppButton>
            {liveRemainingSec > 0 && (
              <AppButton
                type="button"
                size="sm"
                variant="danger"
                loading={timerBusy}
                disabled={timerBusy}
                onClick={() => void handleCancelTimer()}
              >
                Cancel Timer
              </AppButton>
            )}
          </div>

          {!durationValidation.valid && (
            <div id="home-timer-error" role="alert" style={{ fontSize: 12.5, color: 'var(--danger)', marginBottom: 8 }}>
              Enter a custom duration between 1 and 720 minutes.
            </div>
          )}

          {timerFeedback && (
            <div
              role={timerFeedback.error ? 'alert' : 'status'}
              aria-live="polite"
              style={{
                fontSize: 13,
                color: timerFeedback.error ? 'var(--danger)' : 'var(--success)',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              {timerFeedback.error ? (
                <ShieldAlert size={15} aria-hidden="true" />
              ) : (
                <CheckCircle2 size={15} aria-hidden="true" />
              )}
              <span>{timerFeedback.text}</span>
            </div>
          )}
        </section>
      </div>

      {/* 5. Essential Live Device Readings */}
      <section className="card" aria-label="Charging Status">
        <div className="card-header">
          <div>
            <h2 className="card-title">Live Device Readings &amp; Charging Status</h2>
            <p className="card-subtitle">
              Valid hardware measurements only — missing, stale, invalid, or simulated metrics never appear as live values.
            </p>
          </div>
          <span className="badge badge-neutral">
            Protocol: {formatChargingProtocolLabel(activeDevice.chargingCapability?.detectedProtocol)}
          </span>
        </div>

        {liveTelemetry.isSimulated && (
          <div
            role="note"
            style={{
              padding: 10,
              borderRadius: 8,
              background: 'var(--warning-soft)',
              color: 'var(--warning)',
              fontSize: 12.5,
              marginBottom: 12,
            }}
          >
            Simulator telemetry detected and isolated — never presented as live physical hardware telemetry.
          </div>
        )}

        <div className="ss-telemetry-grid">
          <div className="ss-telemetry-tile ss-telemetry-tile-wide">
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
              <BatteryCharging size={14} /> Target Device Battery
            </div>
            <AnimatedBatteryCapsule
              percentage={targetValidation.percentage}
              verifiedAvailable={targetValidation.eligible}
              chargingActive={confirmedOn}
              statusText={
                targetValidation.status === 'stale'
                  ? 'Stale'
                  : targetValidation.status === 'simulated'
                  ? 'Simulator Isolated'
                  : 'Unavailable'
              }
              sourceLabel={targetValidation.sourceLabel}
            />
          </div>

          <div className="ss-telemetry-tile">
            <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Zap size={14} /> Charging Status
            </div>
            <div style={{ fontSize: 18, fontWeight: 800, marginTop: 6 }}>
              {confirmedOn ? 'Charging' : 'Not Charging'}
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
              Confirmed Relay: {activeDevice.relayState}
            </div>
          </div>

          <div className="ss-telemetry-tile">
            <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Gauge size={14} /> Voltage (V)
            </div>
            <div style={{ fontSize: 18, fontWeight: 800, marginTop: 6 }}>
              {liveTelemetry.voltage.display}
            </div>
          </div>

          <div className="ss-telemetry-tile">
            <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Activity size={14} /> Current (A)
            </div>
            <div style={{ fontSize: 18, fontWeight: 800, marginTop: 6 }}>
              {liveTelemetry.current.display}
            </div>
          </div>

          <div className="ss-telemetry-tile">
            <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Cpu size={14} /> Power (W)
            </div>
            <div style={{ fontSize: 18, fontWeight: 800, marginTop: 6 }}>
              {liveTelemetry.power.display}
            </div>
          </div>

          <div className="ss-telemetry-tile">
            <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Flame size={14} /> Temperature (°C)
            </div>
            <div style={{ fontSize: 18, fontWeight: 800, marginTop: 6 }}>
              {liveTelemetry.chargerTemp.display}
            </div>
            {liveTelemetry.connectorTemp.status === 'valid' && (
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                Connector: {liveTelemetry.connectorTemp.display}
              </div>
            )}
          </div>

          <div className="ss-telemetry-tile">
            <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Zap size={14} /> Energy (Wh)
            </div>
            <div style={{ fontSize: 18, fontWeight: 800, marginTop: 6 }}>
              {liveTelemetry.energy.display}
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
              Updated: {formatSyncTime(liveTelemetry.lastUpdatedAt)}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
