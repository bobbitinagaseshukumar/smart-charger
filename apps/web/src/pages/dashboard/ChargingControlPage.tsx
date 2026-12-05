import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PauseCircle, PlayCircle, RefreshCw, ShieldAlert, Timer } from 'lucide-react';
import {
  formatBatterySourceLabel,
  formatChargingLifecycleLabel,
  formatChargingProtocolLabel,
  type AutomationStatusSummary,
  type BatteryTelemetrySnapshot,
  type ChargingRuleConfig,
  type CommandLifecycleStatus,
  type SmartSwitchDevice,
} from '@smart-switch/shared-types';
import {
  AppButton,
  AppHeader,
  BatteryPercentageCard,
  ChargingStatusCard,
  EmptyState,
} from '../../components';
import { useDashboard } from '../../context/DashboardContext';
import { webServices } from '../../services/webServices';

function deriveSmartChargingBadge(
  device: SmartSwitchDevice,
  status: AutomationStatusSummary | null
): { label: string; tone: 'badge-success' | 'badge-warning' | 'badge-danger' | 'badge-neutral' } {
  const lifecycle = status?.chargingLifecycleState ?? device.chargingLifecycleState;
  if (!device.isOnline || lifecycle === 'DISCONNECTED') {
    return { label: 'Disconnected', tone: 'badge-neutral' };
  }
  if (device.relayState === 'FAULT' || status?.safetyLocked || lifecycle === 'SAFETY_LOCKED') {
    return { label: 'Safety Locked', tone: 'badge-danger' };
  }
  if (lifecycle === 'STARTING' || lifecycle === 'AWAITING_HARDWARE_ACK') {
    return { label: 'Awaiting Hardware ACK', tone: 'badge-warning' };
  }
  if (lifecycle === 'STOPPING') {
    return { label: 'Stopping', tone: 'badge-warning' };
  }
  if (lifecycle === 'FAILED') {
    return { label: 'Command Failed', tone: 'badge-danger' };
  }
  if (device.activeMode === 'PAUSED' || status?.machineState === 'PAUSED') {
    return { label: 'Automation paused', tone: 'badge-warning' };
  }
  if (device.activeMode === 'MANUAL_ON' || device.activeMode === 'MANUAL_OFF') {
    return { label: 'Manually controlled', tone: 'badge-neutral' };
  }
  if (status?.telemetry.freshness === 'UNAVAILABLE' || status?.telemetry.freshness === 'STALE') {
    return { label: 'Telemetry unavailable', tone: 'badge-warning' };
  }
  if (device.relayState === 'ON' || lifecycle === 'CHARGING') {
    return { label: 'Charging', tone: 'badge-success' };
  }
  if (lifecycle === 'COMPLETED') {
    return { label: 'Completed', tone: 'badge-neutral' };
  }
  if (device.activeMode === 'SCHEDULE') {
    return { label: 'Scheduled', tone: 'badge-neutral' };
  }
  if (device.activeMode === 'AUTO_SOC') {
    return { label: 'Waiting for threshold', tone: 'badge-neutral' };
  }
  return { label: 'Ready / Idle', tone: 'badge-neutral' };
}

function formatDurationSeconds(sec: number | null | undefined): string {
  if (sec === null || sec === undefined) return '—';
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${mins}m ${rem}s`;
}

export const ChargingControlPage: React.FC = () => {
  const { devices, selectedDevice, selectDevice, refreshOverview } = useDashboard();
  const [commandStatus, setCommandStatus] = useState<CommandLifecycleStatus>('IDLE');
  const [commandMessage, setCommandMessage] = useState<string | null>(null);
  const [statusSummary, setStatusSummary] = useState<AutomationStatusSummary | null>(null);
  const [ruleConfig, setRuleConfig] = useState<ChargingRuleConfig | null>(null);
  const [durationMin, setDurationMin] = useState(60);
  const [loadingStatus, setLoadingStatus] = useState(false);

  const loadDeviceChargingState = async (deviceId: string) => {
    setLoadingStatus(true);
    const [ruleRes, statusRes] = await Promise.all([
      webServices.automation.getRule(deviceId),
      webServices.automation.getAutomationStatus(deviceId),
    ]);
    if (ruleRes.ok) {
      setRuleConfig(ruleRes.data);
      setDurationMin(ruleRes.data.durationMinutes || 60);
    }
    if (statusRes.ok) {
      setStatusSummary(statusRes.data);
    }
    setLoadingStatus(false);
  };

  useEffect(() => {
    if (!selectedDevice) return;
    void loadDeviceChargingState(selectedDevice.id);
  }, [selectedDevice?.id]);

  const sendCommand = async (commandType: 'POWER_ON' | 'POWER_OFF' | 'SET_MODE') => {
    if (!selectedDevice) return;
    setCommandStatus('SENDING');
    setCommandMessage('Dispatching command to backend gateway — awaiting device confirmation...');

    const res = await webServices.charging.issueCommand({
      deviceId: selectedDevice.id,
      commandType,
      mode: commandType === 'SET_MODE' ? 'AUTO_SOC' : undefined,
    });

    if (res.ok) {
      setCommandStatus(res.data.status);
      setCommandMessage(res.data.message);
      await refreshOverview();
      await loadDeviceChargingState(selectedDevice.id);
    } else {
      setCommandStatus('FAILED');
      setCommandMessage(res.error.message);
    }
  };

  const handleTogglePause = async () => {
    if (!selectedDevice || !ruleConfig) return;
    const nextMode = ruleConfig.mode === 'PAUSED' ? 'AUTO_SOC' : 'PAUSED';
    setCommandMessage(
      nextMode === 'PAUSED' ? 'Pausing automatic charging...' : 'Resuming automatic charging...'
    );
    const res = await webServices.automation.updateRule(selectedDevice.id, {
      mode: nextMode,
      startPercent: ruleConfig.startPercent,
      stopPercent: ruleConfig.stopPercent,
      durationMinutes: ruleConfig.durationMinutes,
      autoRevertToAuto: ruleConfig.autoRevertToAuto,
      staleTelemetryPolicy: ruleConfig.staleTelemetryPolicy,
    });
    if (res.ok) {
      setRuleConfig(res.data);
      setCommandMessage(`Automation mode set to ${res.data.mode}.`);
      await refreshOverview();
      await loadDeviceChargingState(selectedDevice.id);
    } else {
      setCommandMessage(res.error.message);
    }
  };

  const handleStartDuration = async () => {
    if (!selectedDevice) return;
    setCommandStatus('SENDING');
    const res = await webServices.automation.startDuration(selectedDevice.id, durationMin);
    if (res.ok) {
      setCommandStatus('AWAITING_ACK');
      setCommandMessage(`Started ${durationMin}-minute timed session; awaiting hardware ACK.`);
      await refreshOverview();
      await loadDeviceChargingState(selectedDevice.id);
    } else {
      setCommandStatus('FAILED');
      setCommandMessage(res.error.message);
    }
  };

  const resolvedSource =
    statusSummary?.telemetry?.sourceCategory ??
    selectedDevice?.latestBatterySource ??
    'UNAVAILABLE';

  const telemetrySnapshot: BatteryTelemetrySnapshot | null = statusSummary
    ? {
        percentage: statusSummary.telemetry.percentage,
        source:
          statusSummary.telemetry.percentage !== null
            ? resolvedSource
            : 'UNAVAILABLE',
        sourceCategory:
          statusSummary.telemetry.percentage !== null
            ? resolvedSource
            : 'UNAVAILABLE',
        sourceLabel: formatBatterySourceLabel(
          statusSummary.telemetry.percentage !== null ? resolvedSource : 'UNAVAILABLE'
        ),
        platform: 'UNKNOWN',
        deviceId: selectedDevice?.id ?? null,
        recordedAt: statusSummary.telemetry.reportedAt,
        isValid: statusSummary.telemetry.freshness === 'FRESH',
        isStale: statusSummary.telemetry.freshness === 'STALE',
      }
    : null;

  return (
    <div>
      <AppHeader
        title="Smart Charging Dashboard"
        subtitle="Monitor real hardware relay states, thresholds, schedules, and issue verified power commands."
      />

      {devices.length === 0 ? (
        <EmptyState
          title="No device selected"
          description="Register a SMART SWITCH controller before issuing charging commands."
          action={
            <Link to="/app/devices/add" className="btn btn-primary btn-sm">
              Add Device
            </Link>
          }
        />
      ) : (
        <div style={{ display: 'grid', gap: 20 }}>
          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Connected Smart Switches</h2>
                <p className="card-subtitle">
                  Select a controller to inspect thresholds, live battery telemetry, and automation controls.
                </p>
              </div>
              <AppButton
                size="sm"
                variant="outline"
                icon={<RefreshCw size={14} />}
                loading={loadingStatus}
                onClick={() => selectedDevice && void loadDeviceChargingState(selectedDevice.id)}
              >
                Refresh Status
              </AppButton>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))',
                gap: 12,
              }}
            >
              {devices.map((d) => {
                const isSelected = d.id === selectedDevice?.id;
                const badge = deriveSmartChargingBadge(d, isSelected ? statusSummary : null);
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => selectDevice(d.id)}
                    style={{
                      textAlign: 'left',
                      padding: 14,
                      borderRadius: 12,
                      border: `1.5px solid ${isSelected ? 'var(--accent)' : 'var(--border)'}`,
                      background: isSelected ? 'var(--accent-soft)' : 'var(--surface)',
                      cursor: 'pointer',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
                      <strong style={{ fontSize: 14 }}>{d.name}</strong>
                      <span className={`badge ${badge.tone}`}>{badge.label}</span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      Relay: <strong>{d.relayState}</strong> • Mode: <strong>{d.activeMode}</strong>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                      {d.latestBatteryPercent !== null && d.latestBatteryPercent !== undefined
                        ? `Device battery: ${d.latestBatteryPercent}% (${formatBatterySourceLabel(
                            d.latestBatterySource
                          )})`
                        : 'Device battery unavailable'}
                      {d.remainingDurationSec ? ` • Remaining: ${formatDurationSeconds(d.remainingDurationSec)}` : ''}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid-2">
            <ChargingStatusCard
              device={selectedDevice}
              commandStatus={commandStatus}
              commandMessage={commandMessage}
              onPowerOn={() => void sendCommand('POWER_ON')}
              onPowerOff={() => void sendCommand('POWER_OFF')}
              onSetAuto={() => void sendCommand('SET_MODE')}
            />
            <BatteryPercentageCard
              telemetry={telemetrySnapshot}
              hardwareRelayState={selectedDevice?.relayState ?? 'UNKNOWN'}
              freshness={statusSummary?.telemetry.freshness}
              stalePolicy={ruleConfig?.staleTelemetryPolicy}
            />
          </div>

          {selectedDevice && (
            <div className="grid-2">
              <div className="card">
                <h2 className="card-title" style={{ marginBottom: 8 }}>
                  Active Rule &amp; Timed Session
                </h2>
                {ruleConfig ? (
                  <div style={{ display: 'grid', gap: 8, fontSize: 13 }}>
                    <div>
                      Configured Thresholds: Start at <strong>{ruleConfig.startPercent}%</strong> • Stop at{' '}
                      <strong>{ruleConfig.stopPercent}%</strong>
                    </div>
                    <div>
                      Remaining Timed Duration:{' '}
                      <strong>{formatDurationSeconds(statusSummary?.duration?.remainingSeconds)}</strong>
                    </div>
                    <div>
                      Last Evaluation: <strong>{statusSummary?.winningRule ?? '—'}</strong> —{' '}
                      {statusSummary?.reason ?? 'Pending evaluation'}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                      <AppButton
                        size="sm"
                        variant={ruleConfig.mode === 'PAUSED' ? 'primary' : 'outline'}
                        icon={ruleConfig.mode === 'PAUSED' ? <PlayCircle size={15} /> : <PauseCircle size={15} />}
                        onClick={() => void handleTogglePause()}
                      >
                        {ruleConfig.mode === 'PAUSED' ? 'Resume Automation' : 'Pause Automation'}
                      </AppButton>
                      <AppButton
                        size="sm"
                        variant="secondary"
                        disabled={!selectedDevice.isOnline || Boolean(statusSummary?.safetyLocked)}
                        icon={<Timer size={15} />}
                        onClick={() => void handleStartDuration()}
                      >
                        Charge for {durationMin}m
                      </AppButton>
                      <Link to="/app/automation" className="btn btn-outline btn-sm">
                        Configure Thresholds &amp; History
                      </Link>
                    </div>
                  </div>
                ) : (
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
                    Loading automation configuration...
                  </p>
                )}
              </div>

              <div className="card">
                <h2 className="card-title" style={{ marginBottom: 8 }}>
                  Safety Protections &amp; Sync Verification
                </h2>
                {statusSummary?.safetyLocked ? (
                  <div
                    style={{
                      display: 'flex',
                      gap: 8,
                      padding: 12,
                      borderRadius: 10,
                      background: 'var(--danger-soft)',
                      color: 'var(--danger)',
                      fontSize: 13,
                      marginBottom: 10,
                    }}
                  >
                    <ShieldAlert size={16} />
                    <span>
                      Hardware Safety Lock Active: {statusSummary.safetyLockReason ?? 'Charging blocked until fault clears.'}
                    </span>
                  </div>
                ) : (
                  <p style={{ margin: '0 0 8px', fontSize: 13, color: 'var(--text-secondary)' }}>
                    Hardware watchdog, overcurrent, and over-temperature cutoffs remain active in all modes.
                  </p>
                )}
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                  Controller Sync:{' '}
                  <strong>
                    {statusSummary?.sync.syncStatus ?? 'PENDING_SYNC'} (v{statusSummary?.sync.appliedVersion ?? 0}/v
                    {statusSummary?.sync.configurationVersion ?? 0})
                  </strong>
                </div>
              </div>
            </div>
          )}

          {selectedDevice && (
            <div className="card">
              <h2 className="card-title" style={{ marginBottom: 8 }}>
                Charging Lifecycle, Target Device &amp; USB Power Profile
              </h2>
              <div style={{ display: 'grid', gap: 8, fontSize: 13 }}>
                <div>
                  Authoritative Lifecycle:{' '}
                  <strong>
                    {formatChargingLifecycleLabel(
                      statusSummary?.chargingLifecycleState ?? selectedDevice.chargingLifecycleState
                    )}
                  </strong>{' '}
                  • Hardware Relay: <strong>{selectedDevice.relayState}</strong>
                </div>
                <div>
                  Connected Target Device:{' '}
                  <strong>
                    {selectedDevice.activeTargetProfile
                      ? `${selectedDevice.activeTargetProfile.displayName} (${selectedDevice.activeTargetProfile.category})`
                      : 'No active target device selected'}
                  </strong>
                  {selectedDevice.activeTargetProfile && !selectedDevice.activeTargetProfile.batteryTelemetryAvailable && (
                    <span style={{ color: 'var(--text-muted)' }}>
                      {' '}— Threshold auto-stop unavailable without target battery telemetry; use Timed or Manual control.
                    </span>
                  )}
                </div>
                <div>
                  USB Protocol:{' '}
                  <strong>
                    {formatChargingProtocolLabel(selectedDevice.chargingCapability?.detectedProtocol)}
                  </strong>{' '}
                  • Negotiated:{' '}
                  <strong>
                    {selectedDevice.chargingCapability?.negotiatedVoltageV !== null &&
                    selectedDevice.chargingCapability?.negotiatedVoltageV !== undefined
                      ? `${selectedDevice.chargingCapability.negotiatedVoltageV}V / ${
                          selectedDevice.chargingCapability.negotiatedCurrentA ?? '—'
                        }A (${selectedDevice.chargingCapability.negotiatedPowerW ?? '—'}W)`
                      : 'Not negotiated'}
                  </strong>{' '}
                  • Verified Max Limit:{' '}
                  <strong>
                    {selectedDevice.chargingCapability?.maxVerifiedPowerW !== null &&
                    selectedDevice.chargingCapability?.maxVerifiedPowerW !== undefined
                      ? `${selectedDevice.chargingCapability.maxVerifiedPowerW}W`
                      : 'Unverified (conservative USB limit)'}
                  </strong>
                </div>
                {selectedDevice.pendingCommand && (
                  <div style={{ color: 'var(--warning)' }}>
                    Pending Hardware ACK: {selectedDevice.pendingCommand.commandType} (
                    {selectedDevice.pendingCommand.status}) — Waiting for controller confirmation before reporting final state.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
