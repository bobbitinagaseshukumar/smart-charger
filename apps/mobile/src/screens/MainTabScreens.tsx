import React, { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { MainTabParamList, AppStackParamList } from '../navigation/types';
import Svg, { Rect, Text as SvgText } from 'react-native-svg';
import {
  describeTimerExecutionState,
  formatBatterySourceLabel,
  formatChargingProtocolLabel,
  formatSwitchControlLabel,
  resolveAnalyticsDateRange,
  resolveSwitchControlState,
  spacing,
  validateDurationMinutes,
  validateLiveElectricalMetrics,
  validateTargetBatteryTelemetry,
  validateThresholdRule,
  type AnalyticsDateRangePreset,
  type AutomationStatusSummary,
  type ChargingMode,
  type ChargingRuleConfig,
  type ChargingSessionRecord,
  type CommandLifecycleStatus,
  type ManualOverridePolicy,
  type StaleTelemetryPolicy,
  type TimerUiStatus,
} from '@smart-switch/shared-types';
import { useMobileApp } from '../context/MobileAppContext';
import { mobileServices } from '../services/mobileServices';
import { AppButton, AppCard, AppInput, AppLoader, EmptyState, ErrorState } from '../components/MobileUI';
import { MobileBatteryCapsule, MobilePowerOrbButton, MobileSmartSwitch3DIllustration } from '../components/MobileSmartHome';
import {
  BatteryPercentageCard,
  ChargingModeSelector,
  ConnectionIndicator,
  DeviceCard,
  HistoryItem,
  PercentageSlider,
} from '../components/MobileDomain';

export const HomeScreen: React.FC = () => {
  const nav = useNavigation<NativeStackNavigationProp<AppStackParamList>>();
  const {
    palette,
    user,
    selectedDevice,
    battery,
    mobileClientId,
    isSelectedDeviceBoundToPhone,
    bindPhoneToDevice,
    unbindPhoneFromDevice,
    unreadCount,
    activeCriticalAlertsCount,
    wsState,
    lastCommandEvent,
    dashboardLoading,
    dashboardError,
    refreshDashboard,
    refreshBattery,
  } = useMobileApp();
  const [quickCmdStatus, setQuickCmdStatus] = useState<CommandLifecycleStatus>('IDLE');
  const [quickMsg, setQuickMsg] = useState<string | null>(null);
  const [lastCmdReq, setLastCmdReq] = useState<'POWER_ON' | 'POWER_OFF' | null>(null);
  const [pendingExpiresAtMs, setPendingExpiresAtMs] = useState<number | null>(null);
  const [activeRule, setActiveRule] = useState<ChargingRuleConfig | null>(null);
  const [activeAutoStatus, setActiveAutoStatus] = useState<AutomationStatusSummary | null>(null);
  const [targetStopPct, setTargetStopPct] = useState(80);
  const [targetStartPct, setTargetStartPct] = useState(20);
  const [targetSaving, setTargetSaving] = useState(false);
  const [targetMsg, setTargetMsg] = useState<string | null>(null);
  const [timerMinutes, setTimerMinutes] = useState(60);
  const [customMinutesText, setCustomMinutesText] = useState('60');
  const [timerRemainingSec, setTimerRemainingSec] = useState(0);
  const [timerOutcome, setTimerOutcome] = useState<TimerUiStatus>('IDLE');
  const [timerBusy, setTimerBusy] = useState(false);
  const [timerMsg, setTimerMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedDevice?.id) {
      setActiveRule(null);
      setActiveAutoStatus(null);
      setQuickCmdStatus('IDLE');
      setPendingExpiresAtMs(null);
      return;
    }
    let cancelled = false;
    void Promise.all([
      mobileServices.automation.getRule(selectedDevice.id),
      mobileServices.automation.getAutomationStatus(selectedDevice.id),
    ]).then(([ruleRes, statusRes]) => {
      if (cancelled) return;
      if (ruleRes.ok && ruleRes.data && typeof ruleRes.data.stopPercent === 'number') {
        setActiveRule(ruleRes.data);
        setTargetStopPct(ruleRes.data.stopPercent);
        if (typeof ruleRes.data.startPercent === 'number') setTargetStartPct(ruleRes.data.startPercent);
      }
      if (statusRes.ok) {
        setActiveAutoStatus(statusRes.data);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selectedDevice?.id]);

  // If device goes offline during pending command, abort immediately to DEVICE_OFFLINE/FAILED
  useEffect(() => {
    if (!selectedDevice?.isOnline && (quickCmdStatus === 'SENDING' || quickCmdStatus === 'AWAITING_ACK')) {
      setQuickCmdStatus('FAILED');
      setPendingExpiresAtMs(null);
      setQuickMsg('Device went offline before confirming the command.');
    }
  }, [selectedDevice?.isOnline, quickCmdStatus]);

  // Resolve pending command via real-time WebSocket command events
  useEffect(() => {
    if (!lastCommandEvent || !selectedDevice?.id) return;
    if (lastCommandEvent.deviceId && lastCommandEvent.deviceId !== selectedDevice.id) return;
    if (lastCommandEvent.type === 'command.ack' || lastCommandEvent.type === 'command.acknowledged') {
      setQuickCmdStatus('AWAITING_ACK');
      setQuickMsg('Waiting for device confirmation...');
    } else if (lastCommandEvent.type === 'command.executed') {
      setQuickCmdStatus('CONFIRMED');
      setPendingExpiresAtMs(null);
      setQuickMsg(
        `Confirmed: controller reported ${String(lastCommandEvent.payload?.relayState ?? selectedDevice.relayState)}.`
      );
    } else if (lastCommandEvent.type === 'command.failed') {
      setQuickCmdStatus('FAILED');
      setPendingExpiresAtMs(null);
      setQuickMsg(String(lastCommandEvent.payload?.errorMessage ?? 'Command rejected or failed on device.'));
    }
  }, [lastCommandEvent, selectedDevice?.id, selectedDevice?.relayState]);

  // Command timeout watchdog
  useEffect(() => {
    if (quickCmdStatus !== 'AWAITING_ACK' || !selectedDevice?.id) return;
    const deadlineMs = pendingExpiresAtMs ?? Date.now() + 30_000;
    const poll = setInterval(() => {
      if (Date.now() >= deadlineMs) {
        setQuickCmdStatus('EXPIRED');
        setPendingExpiresAtMs(null);
        setQuickMsg('Timed out waiting for device confirmation. Check hardware connection and retry.');
        return;
      }
      void refreshDashboard();
    }, 4000);
    const timeout = setTimeout(() => {
      setQuickCmdStatus((prev) => (prev === 'AWAITING_ACK' ? 'EXPIRED' : prev));
      setPendingExpiresAtMs(null);
      setQuickMsg('Timed out waiting for device confirmation.');
    }, Math.max(500, deadlineMs - Date.now()));
    return () => {
      clearInterval(poll);
      clearTimeout(timeout);
    };
  }, [quickCmdStatus, selectedDevice?.id, pendingExpiresAtMs, refreshDashboard]);

  useEffect(() => {
    const rem = activeAutoStatus?.duration?.remainingSeconds ?? selectedDevice?.remainingDurationSec ?? 0;
    const durStatus = activeAutoStatus?.duration?.status ?? 'NONE';
    if (rem > 0) {
      setTimerRemainingSec(rem);
      setTimerOutcome('ACTIVE');
    } else {
      setTimerRemainingSec(0);
      if (durStatus === 'COMPLETED') setTimerOutcome('COMPLETED');
      else if (durStatus === 'CANCELLED') setTimerOutcome('CANCELLED');
      else if (durStatus === 'FAILED') setTimerOutcome('FAILED');
      else setTimerOutcome((prev) => (prev === 'CANCELLED' || prev === 'FAILED' ? prev : 'IDLE'));
    }
  }, [
    selectedDevice?.id,
    selectedDevice?.remainingDurationSec,
    activeAutoStatus?.duration?.remainingSeconds,
    activeAutoStatus?.duration?.status,
  ]);

  useEffect(() => {
    if (timerRemainingSec <= 0) return;
    const t = setInterval(() => {
      setTimerRemainingSec((prev) => {
        if (prev <= 1) {
          void refreshDashboard();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [timerRemainingSec > 0, refreshDashboard]);

  const isFaulted = Boolean(activeAutoStatus?.safetyLocked || selectedDevice?.relayState === 'FAULT');
  const switchUiState = resolveSwitchControlState({
    device: selectedDevice,
    safetyLocked: isFaulted,
    cmdStatus: quickCmdStatus,
  });

  const sendQuickPower = async (cmd: 'POWER_ON' | 'POWER_OFF') => {
    if (
      !selectedDevice ||
      !selectedDevice.isOnline ||
      switchUiState === 'HARDWARE_FAULT' ||
      switchUiState === 'SENDING_COMMAND' ||
      switchUiState === 'WAITING_CONFIRMATION'
    ) {
      return;
    }
    setLastCmdReq(cmd);
    setQuickCmdStatus('SENDING');
    setPendingExpiresAtMs(null);
    setQuickMsg('Sending authenticated command — awaiting hardware confirmation...');
    const res = await mobileServices.charging.issueCommand({
      deviceId: selectedDevice.id,
      commandType: cmd,
    });
    if (res.ok) {
      setQuickCmdStatus(res.data.status);
      setQuickMsg(res.data.message);
      if (res.data.status === 'AWAITING_ACK') {
        const rawExp = (res.data as { expiresAt?: string }).expiresAt ?? selectedDevice.pendingCommand?.expiresAt;
        const expMs = rawExp ? new Date(rawExp).getTime() : Date.now() + 30_000;
        setPendingExpiresAtMs(Number.isFinite(expMs) ? expMs : Date.now() + 30_000);
      } else {
        setPendingExpiresAtMs(null);
      }
      await refreshDashboard();
    } else {
      setQuickCmdStatus('FAILED');
      setPendingExpiresAtMs(null);
      setQuickMsg(res.error.message);
    }
  };

  const handleSaveTarget = async (stopPct: number) => {
    if (!selectedDevice) return;
    const targetValidation = validateTargetBatteryTelemetry({
      device: selectedDevice,
      status: activeAutoStatus,
      staleTimeoutSec: activeRule?.staleTelemetryTimeoutSec,
      currentMobileClientId: mobileClientId,
    });
    if (!targetValidation.eligible) {
      setTargetMsg(targetValidation.reason);
      return;
    }
    const startPct = Math.min(targetStartPct, Math.max(0, stopPct - 5));
    const check = validateThresholdRule(startPct, stopPct);
    if (!check.valid) {
      setTargetMsg(Object.values(check.errors)[0] || 'Check target range.');
      return;
    }
    setTargetSaving(true);
    setTargetMsg(null);
    const res = await mobileServices.automation.updateRule(selectedDevice.id, {
      mode: 'AUTO_SOC',
      startPercent: startPct,
      stopPercent: stopPct,
      durationMinutes: timerMinutes,
      autoRevertToAuto: activeRule?.autoRevertToAuto ?? true,
    });
    setTargetSaving(false);
    if (res.ok) {
      setActiveRule(res.data);
      setTargetStopPct(res.data.stopPercent);
      setTargetStartPct(res.data.startPercent);
      setTargetMsg(`Target saved: stop at ${res.data.stopPercent}% (restart at ${res.data.startPercent}%).`);
      await refreshDashboard();
    } else {
      setTargetMsg(res.error.message || 'Backend rejected target rule.');
    }
  };

  const parsedCustomMinutes =
    customMinutesText.trim() === '' ? NaN : Number(customMinutesText.trim());
  const customDurationValidation = validateDurationMinutes(parsedCustomMinutes);

  const handleStartTimer = async () => {
    if (!selectedDevice || !selectedDevice.isOnline || isFaulted || timerBusy) return;
    if (!customDurationValidation.valid) {
      setTimerMsg(Object.values(customDurationValidation.errors)[0] || 'Enter 1 to 720 minutes.');
      return;
    }
    setTimerBusy(true);
    const res = await mobileServices.automation.startDuration(selectedDevice.id, parsedCustomMinutes);
    setTimerBusy(false);
    if (res.ok) {
      setTimerMinutes(parsedCustomMinutes);
      setTimerRemainingSec(parsedCustomMinutes * 60);
      setTimerOutcome('ACTIVE');
      setTimerMsg(`${parsedCustomMinutes}-minute timer started — awaiting controller confirmation.`);
      await refreshDashboard();
    } else {
      setTimerOutcome('FAILED');
      setTimerMsg(res.error.message || 'Failed to start timer.');
    }
  };

  const handleCancelTimer = async () => {
    if (!selectedDevice || timerBusy) return;
    setTimerBusy(true);
    const res = await mobileServices.automation.cancelDuration(selectedDevice.id);
    setTimerBusy(false);
    if (res.ok) {
      setTimerRemainingSec(0);
      setTimerOutcome('CANCELLED');
      setTimerMsg('Timer cancellation sent — verifying hardware output OFF.');
      await refreshDashboard();
    } else {
      setTimerOutcome('FAILED');
      setTimerMsg(res.error.message || 'Failed to cancel timer.');
    }
  };

  const isConnected = Boolean(selectedDevice?.isOnline);
  const confirmedOn = switchUiState === 'ON';
  const targetValidation = validateTargetBatteryTelemetry({
    device: selectedDevice,
    status: activeAutoStatus,
    staleTimeoutSec: activeRule?.staleTelemetryTimeoutSec,
    currentMobileClientId: mobileClientId,
  });
  const liveTelemetry = validateLiveElectricalMetrics({
    device: selectedDevice,
    wsConnected: wsState !== 'FAILED',
  });
  const timerExecutionText = describeTimerExecutionState({
    status: timerOutcome,
    remainingSec: timerRemainingSec,
    relayState: selectedDevice?.relayState ?? 'OFF',
    syncHealthy: !dashboardError && wsState !== 'FAILED' && wsState !== 'DISCONNECTED',
  });

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
      refreshControl={
        <RefreshControl
          refreshing={dashboardLoading}
          onRefresh={() => {
            void refreshDashboard();
            void refreshBattery();
          }}
        />
      }
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <View style={{ flex: 1, paddingRight: 8 }}>
          <Text style={{ fontSize: 22, fontWeight: '800', color: palette.textPrimary }}>
            Hello, {user?.fullName || 'SMART SWITCH User'}
          </Text>
          <Text style={{ fontSize: 13, color: palette.textMuted }}>{user?.email}</Text>
        </View>
        <AppButton
          title={
            activeCriticalAlertsCount > 0
              ? `Alerts (${unreadCount}) • ${activeCriticalAlertsCount} Critical`
              : `Alerts (${unreadCount})`
          }
          variant={activeCriticalAlertsCount > 0 ? 'danger' : 'outline'}
          size="sm"
          onPress={() => nav.navigate('Notifications')}
        />
      </View>

      <View style={{ marginBottom: spacing.md }}>
        <ConnectionIndicator wsState={wsState} />
      </View>

      {dashboardError && (
        <ErrorState
          title="Backend sync unavailable"
          message={dashboardError.message}
          code={dashboardError.code}
          onRetry={() => void refreshDashboard()}
        />
      )}

      {!isConnected ? (
        <AppCard highlighted>
          <MobileSmartSwitch3DIllustration
            state="disconnected"
            label={selectedDevice ? `${selectedDevice.name} — Disconnected` : 'No Smart Switch Connected'}
            sublabel="Authenticated Wi-Fi or Bluetooth pairing required"
          />
          <Text style={{ fontSize: 22, fontWeight: '800', color: palette.textPrimary, textAlign: 'center', marginTop: 6 }}>
            Connect Your Smart Switch
          </Text>
          <Text style={{ fontSize: 13.5, color: palette.textSecondary, textAlign: 'center', marginTop: 6, lineHeight: 20 }}>
            Connect your physical Smart Charging Switch hardware via Wi-Fi or Bluetooth before controlling charging or inspecting real electrical telemetry.
          </Text>
          <View style={{ gap: 10, marginTop: 16 }}>
            <AppButton title="Connect Device" size="lg" onPress={() => nav.navigate('AddDevice')} />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <AppButton
                  title="Wi-Fi Option"
                  variant="outline"
                  size="sm"
                  onPress={() =>
                    selectedDevice
                      ? nav.navigate('WifiProvisioning', { deviceName: selectedDevice.name })
                      : nav.navigate('AddDevice')
                  }
                />
              </View>
              <View style={{ flex: 1 }}>
                <AppButton
                  title="Bluetooth Option"
                  variant="outline"
                  size="sm"
                  onPress={() => nav.navigate('BluetoothPairing')}
                />
              </View>
            </View>
            <AppButton
              title={selectedDevice ? 'Retry Connection' : 'Scan QR Code'}
              variant="secondary"
              size="sm"
              onPress={() => (selectedDevice ? void refreshDashboard() : nav.navigate('QRScanner'))}
            />
          </View>
        </AppCard>
      ) : (
        <>
          <AppCard highlighted>
            <MobileSmartSwitch3DIllustration
              state={
                switchUiState === 'HARDWARE_FAULT'
                  ? 'fault'
                  : switchUiState === 'SENDING_COMMAND' || switchUiState === 'WAITING_CONFIRMATION'
                  ? 'switching'
                  : confirmedOn
                  ? 'on'
                  : 'off'
              }
              label={selectedDevice?.name ?? 'SMART SWITCH'}
              sublabel={`State: ${formatSwitchControlLabel(switchUiState)} • Confirmed Relay: ${selectedDevice?.relayState ?? 'OFF'}`}
            />

            <MobilePowerOrbButton
              switchState={switchUiState}
              confirmedRelayState={selectedDevice?.relayState ?? 'OFF'}
              onPress={() => void sendQuickPower(confirmedOn ? 'POWER_OFF' : 'POWER_ON')}
            />

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
              <View style={{ flex: 1 }}>
                <AppButton
                  title="Turn ON"
                  variant="success"
                  size="sm"
                  disabled={
                    switchUiState === 'SENDING_COMMAND' ||
                    switchUiState === 'WAITING_CONFIRMATION' ||
                    switchUiState === 'HARDWARE_FAULT'
                  }
                  onPress={() => void sendQuickPower('POWER_ON')}
                />
              </View>
              <View style={{ flex: 1 }}>
                <AppButton
                  title="Turn OFF"
                  variant="danger"
                  size="sm"
                  disabled={
                    switchUiState === 'SENDING_COMMAND' ||
                    switchUiState === 'WAITING_CONFIRMATION'
                  }
                  onPress={() => void sendQuickPower('POWER_OFF')}
                />
              </View>
            </View>

            {switchUiState === 'COMMAND_FAILED' && lastCmdReq && (
              <View style={{ marginTop: 8 }}>
                <AppButton
                  title="Retry Command"
                  variant="outline"
                  size="sm"
                  onPress={() => void sendQuickPower(lastCmdReq)}
                />
              </View>
            )}

            {quickMsg && (
              <Text
                accessibilityLiveRegion="polite"
                style={{ fontSize: 12, color: palette.textSecondary, marginTop: 8, textAlign: 'center' }}
              >
                {formatSwitchControlLabel(switchUiState)}: {quickMsg}
              </Text>
            )}
          </AppCard>

          <AppCard>
            <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
              Charging Status &amp; Telemetry
            </Text>
            <View style={{ gap: 6 }}>
              <MobileBatteryCapsule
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
              <Text style={{ fontSize: 13, color: palette.textSecondary }}>
                Status: {confirmedOn ? 'Charging' : 'Not Charging'} • Confirmed Relay: {selectedDevice?.relayState ?? 'OFF'}
              </Text>
              <Text style={{ fontSize: 13, color: palette.textSecondary }}>
                Voltage: {liveTelemetry.voltage.display} • Current: {liveTelemetry.current.display} • Power: {liveTelemetry.power.display}
              </Text>
              <Text style={{ fontSize: 13, color: palette.textSecondary }}>
                Temp: {liveTelemetry.chargerTemp.display} • Energy: {liveTelemetry.energy.display}
              </Text>
              <Text style={{ fontSize: 12, color: palette.textMuted }}>
                Protocol: {formatChargingProtocolLabel(selectedDevice?.chargingCapability?.detectedProtocol)} • Updated:{' '}
                {liveTelemetry.lastUpdatedAt ? new Date(liveTelemetry.lastUpdatedAt).toLocaleTimeString() : 'Unavailable'}
              </Text>
            </View>
          </AppCard>

          <AppCard>
            <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 6 }}>
              Target Charging Stop % ({activeRule?.mode === 'AUTO_SOC' && targetValidation.eligible ? `Active: ${targetStopPct}%` : 'Unavailable'})
            </Text>
            {!targetValidation.eligible && (
              <Text style={{ fontSize: 12, color: palette.warning, marginBottom: 8 }}>
                {targetValidation.reason}
              </Text>
            )}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {[80, 85, 90, 95, 100].map((pct) => (
                <View key={pct} style={{ minWidth: 58, flexGrow: 1 }}>
                  <AppButton
                    title={`${pct}%`}
                    accessibilityLabel={`Set target charging stop to ${pct} percent`}
                    size="sm"
                    variant={targetStopPct === pct ? 'primary' : 'outline'}
                    disabled={!targetValidation.eligible || targetSaving || isFaulted}
                    onPress={() => void handleSaveTarget(pct)}
                  />
                </View>
              ))}
            </View>
            <Text style={{ fontSize: 12, color: palette.textMuted, marginTop: 8 }}>
              Restart: {activeRule?.startPercent ?? targetStartPct}% • Hysteresis: {Math.max(0, targetStopPct - (activeRule?.startPercent ?? targetStartPct))}%
            </Text>
            {targetMsg && (
              <Text accessibilityLiveRegion="polite" style={{ fontSize: 12, color: palette.info, marginTop: 6 }}>
                {targetMsg}
              </Text>
            )}
          </AppCard>

          <AppCard>
            <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 6 }}>
              Charging Timer ({timerOutcome})
            </Text>
            <Text style={{ fontSize: 18, fontWeight: '800', color: palette.textPrimary, marginBottom: 4 }}>
              Remaining: {timerRemainingSec > 0 ? `${Math.floor(timerRemainingSec / 60)}m ${timerRemainingSec % 60}s` : 'No active timer'}
            </Text>
            <Text style={{ fontSize: 12, color: palette.textSecondary, marginBottom: 8 }}>
              {timerExecutionText}
            </Text>
            <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10 }}>
              {[15, 30, 60, 90].map((m) => (
                <View key={m} style={{ flex: 1 }}>
                  <AppButton
                    title={`${m}m`}
                    accessibilityLabel={`Select ${m} minutes`}
                    size="sm"
                    variant={timerMinutes === m ? 'primary' : 'outline'}
                    disabled={timerBusy}
                    onPress={() => {
                      setTimerMinutes(m);
                      setCustomMinutesText(String(m));
                      setTimerMsg(null);
                    }}
                  />
                </View>
              ))}
            </View>
            <AppInput
              label="Custom Duration (1–720 min)"
              keyboardType="numeric"
              value={customMinutesText}
              onChangeText={setCustomMinutesText}
              error={customDurationValidation.valid ? undefined : 'Enter 1 to 720 minutes.'}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <AppButton
                  title={customDurationValidation.valid ? `Start ${parsedCustomMinutes}m` : 'Start Timer'}
                  size="sm"
                  loading={timerBusy}
                  disabled={isFaulted || timerBusy || !customDurationValidation.valid}
                  onPress={() => void handleStartTimer()}
                />
              </View>
              {timerRemainingSec > 0 && (
                <View style={{ flex: 1 }}>
                  <AppButton
                    title="Cancel Timer"
                    variant="danger"
                    size="sm"
                    loading={timerBusy}
                    disabled={timerBusy}
                    onPress={() => void handleCancelTimer()}
                  />
                </View>
              )}
            </View>
            {timerMsg && (
              <Text accessibilityLiveRegion="polite" style={{ fontSize: 12, color: palette.info, marginTop: 8 }}>
                {timerMsg}
              </Text>
            )}
          </AppCard>
        </>
      )}

      {!isConnected && selectedDevice && (
        <View style={{ marginBottom: 8 }}>
          <BatteryPercentageCard
            battery={battery}
            hardwareRelayState={selectedDevice.relayState}
            selectedDeviceName={selectedDevice.name}
            isBoundToPhone={isSelectedDeviceBoundToPhone}
          />
          <View style={{ gap: 8, marginTop: 6 }}>
            <AppButton
              title={
                isSelectedDeviceBoundToPhone
                  ? 'Unbind This Phone from Charger'
                  : 'Use This Phone as Charging Target'
              }
              variant="outline"
              size="sm"
              onPress={async () => {
                const res = isSelectedDeviceBoundToPhone
                  ? await unbindPhoneFromDevice(selectedDevice.id)
                  : await bindPhoneToDevice(selectedDevice.id);
                setQuickMsg(
                  res.ok
                    ? isSelectedDeviceBoundToPhone
                      ? 'Phone unbound. Local phone battery will not sync to this charger.'
                      : 'Phone bound cleanly as charging target.'
                    : res.error.message
                );
              }}
            />
            <AppButton
              title="Open Full Charging Control"
              variant="outline"
              size="sm"
              onPress={() => nav.navigate('ChargingControl', { deviceId: selectedDevice.id })}
            />
          </View>
        </View>
      )}

    </ScrollView>
  );
};

export const MobileDashboardScreen: React.FC = () => {
  const nav = useNavigation<NativeStackNavigationProp<AppStackParamList>>();
  const tabNav = useNavigation<{ navigate: (name: keyof MainTabParamList) => void }>();
  const {
    palette,
    overview,
    devices,
    selectedDevice,
    selectDevice,
    unreadCount,
    activeCriticalAlertsCount,
    wsState,
    dashboardLoading,
    dashboardError,
    refreshDashboard,
  } = useMobileApp();

  const totalDevices = overview?.totalDevices ?? devices.length;
  const onlineDevices = overview?.connectedDevices ?? devices.filter((d) => d.isOnline).length;
  const offlineDevices = Math.max(0, totalDevices - onlineDevices);
  const activeCharging = overview?.activeChargingDevices ?? devices.filter((d) => d.isOnline && d.relayState === 'ON').length;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
      refreshControl={<RefreshControl refreshing={dashboardLoading} onRefresh={() => void refreshDashboard()} />}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="SMART SWITCH Home"
          onPress={() => tabNav.navigate('Home')}
        >
          <Text style={{ fontSize: 16, fontWeight: '800', color: palette.accent }}>⚡ SMART SWITCH</Text>
        </TouchableOpacity>
        <AppButton
          title={activeCriticalAlertsCount > 0 ? `Alerts (${unreadCount})` : `Notifications (${unreadCount})`}
          variant={activeCriticalAlertsCount > 0 ? 'danger' : 'outline'}
          size="sm"
          onPress={() => nav.navigate('Notifications')}
        />
      </View>

      <Text style={{ fontSize: 22, fontWeight: '800', color: palette.textPrimary, marginBottom: 4 }}>
        Dashboard Overview
      </Text>
      <Text style={{ fontSize: 13, color: palette.textMuted, marginBottom: 12 }}>
        Device fleet counts, charging sessions, and notifications.
      </Text>

      <View style={{ marginBottom: spacing.md }}>
        <ConnectionIndicator wsState={wsState} />
      </View>

      {dashboardError && (
        <ErrorState
          title="Backend sync unavailable"
          message={dashboardError.message}
          code={dashboardError.code}
          onRetry={() => void refreshDashboard()}
        />
      )}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: spacing.md }}>
        <View style={{ flex: 1, minWidth: 140 }}>
          <AppCard>
            <Text style={{ fontSize: 12, color: palette.textMuted }}>Registered Devices</Text>
            <Text style={{ fontSize: 22, fontWeight: '800', color: palette.textPrimary }}>{totalDevices}</Text>
          </AppCard>
        </View>
        <View style={{ flex: 1, minWidth: 140 }}>
          <AppCard>
            <Text style={{ fontSize: 12, color: palette.textMuted }}>Online / Offline</Text>
            <Text style={{ fontSize: 22, fontWeight: '800', color: palette.success }}>
              {onlineDevices} / {offlineDevices}
            </Text>
          </AppCard>
        </View>
        <View style={{ flex: 1, minWidth: 140 }}>
          <AppCard>
            <Text style={{ fontSize: 12, color: palette.textMuted }}>Active Charging</Text>
            <Text style={{ fontSize: 22, fontWeight: '800', color: palette.accent }}>{activeCharging}</Text>
          </AppCard>
        </View>
      </View>

      {devices.length === 0 ? (
        <EmptyState
          title="No devices registered yet."
          description="Open Smart Charging Home to pair and connect a Smart Switch device."
          actionTitle="Connect Device"
          onAction={() => tabNav.navigate('Home')}
        />
      ) : (
        <View style={{ marginBottom: spacing.md }}>
          <Text style={{ fontSize: 16, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
            Saved Devices
          </Text>
          {devices.map((d) => (
            <DeviceCard
              key={d.id}
              device={d}
              selected={selectedDevice?.id === d.id}
              onPress={() => {
                selectDevice(d.id);
                nav.navigate('DeviceDetails', { deviceId: d.id });
              }}
            />
          ))}
        </View>
      )}

      <Text style={{ fontSize: 16, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
        Recent Charging Activity
      </Text>
      {overview?.recentActivity && overview.recentActivity.length > 0 ? (
        overview.recentActivity.slice(0, 5).map((item) => <HistoryItem key={item.id} entry={item} />)
      ) : (
        <AppCard>
          <Text style={{ fontSize: 13, color: palette.textMuted }}>
            No recent charging activity recorded yet.
          </Text>
        </AppCard>
      )}
    </ScrollView>
  );
};

export const DevicesScreen: React.FC = () => {
  const nav = useNavigation<NativeStackNavigationProp<AppStackParamList>>();
  const { palette, devices, selectedDevice, selectDevice, dashboardLoading, dashboardError, refreshDashboard } =
    useMobileApp();

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
      refreshControl={<RefreshControl refreshing={dashboardLoading} onRefresh={() => void refreshDashboard()} />}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <Text style={{ fontSize: 22, fontWeight: '800', color: palette.textPrimary }}>My Devices</Text>
        <AppButton title="+ Add Device" size="sm" onPress={() => nav.navigate('AddDevice')} />
      </View>

      {dashboardError && (
        <ErrorState
          message={dashboardError.message}
          code={dashboardError.code}
          onRetry={() => void refreshDashboard()}
        />
      )}

      {devices.length === 0 ? (
        <EmptyState
          title="No devices registered"
          description="Use QR scan, Bluetooth discovery, or manual registration to add a SMART SWITCH."
          actionTitle="Add SMART SWITCH"
          onAction={() => nav.navigate('AddDevice')}
        />
      ) : (
        devices.map((dev) => (
          <DeviceCard
            key={dev.id}
            device={dev}
            selected={selectedDevice?.id === dev.id}
            onPress={() => {
              selectDevice(dev.id);
              nav.navigate('DeviceDetails', { deviceId: dev.id });
            }}
          />
        ))
      )}
    </ScrollView>
  );
};

export const AutomationScreen: React.FC = () => {
  const nav = useNavigation<NativeStackNavigationProp<AppStackParamList>>();
  const { palette, selectedDevice } = useMobileApp();
  const [mode, setMode] = useState<ChargingMode>('AUTO_SOC');
  const [startPercent, setStartPercent] = useState(20);
  const [stopPercent, setStopPercent] = useState(85);
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [stalePolicy, setStalePolicy] = useState<StaleTelemetryPolicy>('PAUSE_AUTOMATION');
  const [ruleVersion, setRuleVersion] = useState<number | undefined>(undefined);
  const [overridePolicy, setOverridePolicy] = useState<ManualOverridePolicy>('UNTIL_CANCELLED');
  const [statusSummary, setStatusSummary] = useState<AutomationStatusSummary | null>(null);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadAutomation = async (deviceId: string) => {
    const [ruleRes, statusRes] = await Promise.all([
      mobileServices.automation.getRule(deviceId),
      mobileServices.automation.getAutomationStatus(deviceId),
    ]);
    if (ruleRes.ok) {
      setMode(ruleRes.data.mode);
      setStartPercent(ruleRes.data.startPercent);
      setStopPercent(ruleRes.data.stopPercent);
      setDurationMinutes(ruleRes.data.durationMinutes);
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

  const handleSave = async () => {
    setFeedback(null);
    const nextErrors: Record<string, string> = {};
    if (mode === 'AUTO_SOC') {
      Object.assign(nextErrors, validateThresholdRule(startPercent, stopPercent).errors);
    }
    if (mode === 'DURATION') {
      Object.assign(nextErrors, validateDurationMinutes(durationMinutes).errors);
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0 || !selectedDevice) return;

    setSaving(true);
    const res = await mobileServices.automation.updateRule(selectedDevice.id, {
      mode,
      startPercent,
      stopPercent,
      durationMinutes,
      autoRevertToAuto: true,
      staleTelemetryPolicy: stalePolicy,
      expectedVersion: ruleVersion,
    });
    setSaving(false);
    if (res.ok) {
      setRuleVersion(res.data.ruleVersion);
      setFeedback(`Configuration v${res.data.ruleVersion} saved.`);
      await loadAutomation(selectedDevice.id);
    } else {
      setFeedback(res.error.message);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      <Text style={{ fontSize: 22, fontWeight: '800', color: palette.textPrimary, marginBottom: 12 }}>
        Charging Automation
      </Text>

      {!selectedDevice ? (
        <EmptyState
          title="No Device Selected"
          description="Add or select a SMART SWITCH device first to configure charging rules."
          actionTitle="Add Device"
          onAction={() => nav.navigate('AddDevice')}
        />
      ) : (
        <>
          <AppCard>
            <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary, marginBottom: 10 }}>
              Mode for {selectedDevice.name}
            </Text>
            <ChargingModeSelector value={mode} onChange={setMode} />

            <PercentageSlider
              label="Start Charging At"
              value={startPercent}
              error={errors.startPercent}
              onChange={setStartPercent}
            />
            <PercentageSlider
              label="Stop Charging At"
              value={stopPercent}
              error={errors.stopPercent}
              onChange={setStopPercent}
            />

            <AppInput
              label="Duration Timer (Minutes)"
              keyboardType="number-pad"
              value={String(durationMinutes)}
              error={errors.durationMinutes}
              onChangeText={(txt) => setDurationMinutes(parseInt(txt, 10) || 1)}
              hint={
                selectedDevice.remainingDurationSec !== null
                  ? `Remaining timer: ${Math.ceil(selectedDevice.remainingDurationSec / 60)} min`
                  : 'Hardware automatically stops power when duration expires.'
              }
            />

            <Text style={{ fontSize: 13, fontWeight: '600', color: palette.textPrimary, marginBottom: 6 }}>
              Stale / Unavailable Battery Telemetry Fallback
            </Text>
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
              {(
                [
                  ['PAUSE_AUTOMATION', 'Pause Safe'],
                  ['HOLD_OFF', 'Hold OFF'],
                  ['KEEP_LAST_SAFE_STATE', 'Keep Last Safe'],
                ] as const
              ).map(([val, label]) => (
                <AppButton
                  key={val}
                  title={label}
                  size="sm"
                  variant={stalePolicy === val ? 'primary' : 'outline'}
                  onPress={() => setStalePolicy(val)}
                />
              ))}
            </View>

            {feedback && (
              <Text style={{ color: palette.info, fontSize: 13, marginBottom: 10 }}>{feedback}</Text>
            )}
            <View style={{ gap: 8 }}>
              <AppButton title="Save Configuration" loading={saving} onPress={handleSave} />
              <AppButton
                title="Evaluate Rules Now"
                variant="outline"
                onPress={async () => {
                  const res = await mobileServices.automation.evaluateAutomation(selectedDevice.id);
                  setFeedback(
                    res.ok ? 'Automation rules evaluated.' : res.error.message
                  );
                  await loadAutomation(selectedDevice.id);
                }}
              />
            </View>
          </AppCard>

          {statusSummary && (
            <AppCard>
              <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary }}>
                Engine &amp; Sync Status
              </Text>
              <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 4 }}>
                Desired: {statusSummary.desiredState} • Confirmed: {statusSummary.actualRelayState} •
                State: {statusSummary.machineState}
              </Text>
              <Text style={{ fontSize: 12, color: palette.textMuted, marginTop: 2 }}>
                Sync: {statusSummary.sync.syncStatus} (v{statusSummary.sync.appliedVersion}/v
                {statusSummary.sync.configurationVersion}) • Telemetry:{' '}
                {statusSummary.telemetry.freshness}{' '}
                {statusSummary.telemetry.percentage !== null
                  ? `(${statusSummary.telemetry.percentage}% • Source: ${formatBatterySourceLabel(
                      statusSummary.telemetry.sourceCategory ?? selectedDevice.latestBatterySource
                    )})`
                  : '(Unavailable)'}
              </Text>
              {mode === 'AUTO_SOC' && statusSummary.telemetry.freshness !== 'FRESH' && (
                <Text style={{ fontSize: 12, color: palette.warning, marginTop: 4 }}>
                  Threshold automation requires fresh verified battery telemetry ({statusSummary.telemetry.reason}). Timer (DURATION) and Manual controls still operate independently.
                </Text>
              )}
              {statusSummary.safetyLocked && (
                <Text style={{ fontSize: 12, color: palette.danger, marginTop: 4, fontWeight: '700' }}>
                  Safety Lock Active: {statusSummary.safetyLockReason ?? 'Protected shutdown enforced'}
                </Text>
              )}
              <Text style={{ fontSize: 12, color: palette.accent, marginTop: 4 }}>
                Rule: {statusSummary.winningRule} — {statusSummary.reason}
              </Text>
            </AppCard>
          )}

          <AppCard>
            <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
              Manual Override &amp; Duration Controls
            </Text>
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
              {(['UNTIL_CANCELLED', 'DURATION', 'NEXT_SCHEDULE_TRANSITION'] as const).map((p) => (
                <AppButton
                  key={p}
                  title={p === 'UNTIL_CANCELLED' ? 'Until Cancelled' : p === 'DURATION' ? 'Timed (30m)' : 'Next Schedule'}
                  size="sm"
                  variant={overridePolicy === p ? 'primary' : 'outline'}
                  onPress={() => setOverridePolicy(p)}
                />
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <AppButton
                title="Override OFF"
                variant="danger"
                size="sm"
                onPress={async () => {
                  const res = await mobileServices.automation.setManualOverride(selectedDevice.id, {
                    state: 'OFF',
                    policy: overridePolicy,
                    duration_minutes: overridePolicy === 'DURATION' ? 30 : undefined,
                  });
                  setFeedback(res.ok ? 'Manual OFF override sent.' : res.error.message);
                }}
              />
              <AppButton
                title="Cancel Override"
                variant="outline"
                size="sm"
                onPress={async () => {
                  const res = await mobileServices.automation.clearManualOverride(selectedDevice.id);
                  setFeedback(res.ok ? 'Override cleared.' : res.error.message);
                }}
              />
              <AppButton
                title={`Start ${durationMinutes}m`}
                variant="secondary"
                size="sm"
                onPress={async () => {
                  const res = await mobileServices.automation.startDuration(
                    selectedDevice.id,
                    durationMinutes
                  );
                  setFeedback(res.ok ? `Started ${durationMinutes}m timer.` : res.error.message);
                }}
              />
            </View>
          </AppCard>

          <View style={{ gap: 10 }}>
            <AppButton
              title="Manage Weekly & One-Time Schedules"
              variant="outline"
              onPress={() => nav.navigate('Schedules', { deviceId: selectedDevice.id })}
            />
            <AppButton
              title="Custom Automation Rules"
              variant="outline"
              onPress={() => nav.navigate('AutomationRules', { deviceId: selectedDevice.id })}
            />
            <AppButton
              title="Automation Execution History"
              variant="outline"
              onPress={() => nav.navigate('AutomationHistory', { deviceId: selectedDevice.id })}
            />
          </View>
        </>
      )}
    </ScrollView>
  );
};

export const HistoryScreen: React.FC = () => {
  const nav = useNavigation<NativeStackNavigationProp<AppStackParamList>>();
  const { palette, devices } = useMobileApp();
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const [preset, setPreset] = useState<AnalyticsDateRangePreset>('30D');
  const [selectedFilterDeviceId, setSelectedFilterDeviceId] = useState<string | undefined>(undefined);
  const [categoryFilter, setCategoryFilter] = useState<string | undefined>(undefined);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [showingCachedOffline, setShowingCachedOffline] = useState(false);
  const [sessions, setSessions] = useState<ChargingSessionRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resolvedRange = resolveAnalyticsDateRange(preset, timezone);

  const fetchHistory = async (targetPage = 1, append = false) => {
    setLoading(true);
    setError(null);
    const res = await mobileServices.analytics.listSessions({
      deviceId: selectedFilterDeviceId,
      category: categoryFilter,
      search: searchQuery.trim() || undefined,
      status: statusFilter,
      from: resolvedRange.fromIso,
      to: resolvedRange.toIso,
      page: targetPage,
      limit: 20,
    });
    setLoading(false);
    if (res.ok) {
      setShowingCachedOffline(false);
      setPage(targetPage);
      setHasMore(res.data.items.length >= 20);
      setSessions((prev) => (append ? [...prev, ...res.data.items] : res.data.items));
    } else if (sessions.length > 0 && res.error.code === 'NETWORK_UNAVAILABLE') {
      setShowingCachedOffline(true);
    } else {
      setError(res.error.message);
    }
  };

  useEffect(() => {
    void fetchHistory(1, false);
  }, [preset, selectedFilterDeviceId, categoryFilter, searchQuery, statusFilter]);

  const durations = sessions.filter((e) => e.durationSeconds !== null).slice(0, 7);
  const maxDur = Math.max(1, ...durations.map((d) => d.durationSeconds ?? 0));

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <Text style={{ fontSize: 22, fontWeight: '800', color: palette.textPrimary }}>
          Charging History
        </Text>
        <AppButton
          title="Analytics"
          size="sm"
          variant="outline"
          onPress={() => nav.navigate('Analytics')}
        />
      </View>

      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
        {(['TODAY', '7D', '30D', 'THIS_MONTH'] as const).map((r) => (
          <AppButton
            key={r}
            title={r === 'TODAY' ? 'Today' : r === '7D' ? '7 Days' : r === '30D' ? '30 Days' : 'This Month'}
            size="sm"
            variant={preset === r ? 'primary' : 'outline'}
            onPress={() => setPreset(r)}
          />
        ))}
      </View>

      <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
        {[undefined, 'completed', 'active', 'interrupted', 'failed'].map((st) => (
          <AppButton
            key={st ?? 'all-status'}
            title={st ? st.charAt(0).toUpperCase() + st.slice(1) : 'All Status'}
            size="sm"
            variant={statusFilter === st ? 'primary' : 'outline'}
            onPress={() => setStatusFilter(st)}
          />
        ))}
      </View>

      <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
        {[undefined, 'smartphone', 'laptop', 'tablet', 'earbuds', 'smartwatch'].map((cat) => (
          <AppButton
            key={cat ?? 'all-cat'}
            title={cat ? cat.charAt(0).toUpperCase() + cat.slice(1) : 'All Categories'}
            size="sm"
            variant={categoryFilter === cat ? 'primary' : 'outline'}
            onPress={() => setCategoryFilter(cat)}
          />
        ))}
      </View>

      <AppInput
        label="Search Target or Stop Reason"
        placeholder="Laptop, User Stopped, etc."
        value={searchQuery}
        onChangeText={setSearchQuery}
      />

      {showingCachedOffline && (
        <Text style={{ fontSize: 12, color: palette.warning, marginBottom: 8 }}>
          Offline: displaying previously fetched charging history.
        </Text>
      )}

      {devices.length > 0 && (
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
          <AppButton
            title="All Devices"
            size="sm"
            variant={!selectedFilterDeviceId ? 'primary' : 'outline'}
            onPress={() => setSelectedFilterDeviceId(undefined)}
          />
          {devices.map((d) => (
            <AppButton
              key={d.id}
              title={d.name}
              size="sm"
              variant={selectedFilterDeviceId === d.id ? 'primary' : 'outline'}
              onPress={() => setSelectedFilterDeviceId(d.id)}
            />
          ))}
        </View>
      )}

      {loading ? (
        <AppLoader label="Loading sessions..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void fetchHistory()} />
      ) : sessions.length === 0 ? (
        <EmptyState
          title="No history available"
          description="Recorded charging sessions will appear here once recorded by your SMART SWITCH."
        />
      ) : (
        <>
          {durations.length > 0 && (
            <AppCard>
              <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
                Session Durations
              </Text>
              <Svg height={110} width="100%" viewBox="0 0 320 110">
                {durations.map((d, i) => {
                  const h = Math.round(((d.durationSeconds ?? 0) / maxDur) * 75);
                  const x = i * 42 + 12;
                  return (
                    <React.Fragment key={d.id}>
                      <Rect x={x} y={85 - h} width={26} height={h} rx={4} fill={palette.accent} />
                      <SvgText x={x + 13} y={102} fontSize="10" fill={palette.textMuted} textAnchor="middle">
                        {Math.round((d.durationSeconds ?? 0) / 60)}m
                      </SvgText>
                    </React.Fragment>
                  );
                })}
              </Svg>
            </AppCard>
          )}
          {sessions.map((s) => (
            <TouchableOpacity
              key={s.id}
              activeOpacity={0.8}
              style={{ marginBottom: 10 }}
              onPress={() => nav.navigate('SessionDetail', { deviceId: s.deviceId, sessionId: s.id })}
            >
              <AppCard>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary }}>
                    {s.deviceName}
                  </Text>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: palette.accent, textTransform: 'uppercase' }}>
                    {s.sessionStatus}
                  </Text>
                </View>
                {s.targetDisplayName && (
                  <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>
                    Target: {s.targetDisplayName}{s.targetCategory ? ` (${s.targetCategory})` : ''}
                  </Text>
                )}
                <Text style={{ fontSize: 12, color: palette.textMuted, marginTop: 2 }}>
                  {new Date(s.startedAt).toLocaleString()} •{' '}
                  {s.durationSeconds !== null ? `${Math.round(s.durationSeconds / 60)} min` : 'In progress'}
                </Text>
                <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 4 }}>
                  Mode: {(s.automationMode ?? s.triggerMode).replace(/_/g, ' ')} • Stop: {s.stopReason ?? '—'}
                </Text>
                <Text style={{ fontSize: 12, color: palette.textMuted, marginTop: 2 }}>
                  Energy: {s.measuredEnergyWh !== null ? `${s.measuredEnergyWh.toFixed(1)} Wh` : 'Not measured'}
                  {s.peakPowerW !== null && s.peakPowerW !== undefined ? ` • Peak ${s.peakPowerW}W` : ''}
                  {s.averagePowerW !== null && s.averagePowerW !== undefined ? ` • Avg ${s.averagePowerW}W` : ''}
                </Text>
                {(s.faultCount ?? 0) > 0 && (
                  <Text style={{ fontSize: 11, color: palette.danger, marginTop: 2 }}>
                    Faults recorded during session: {s.faultCount}
                  </Text>
                )}
                <Text style={{ fontSize: 11, color: palette.accent, marginTop: 2 }}>
                  Tap for electrical timeline &amp; diagnostics →
                </Text>
              </AppCard>
            </TouchableOpacity>
          ))}
          {hasMore && (
            <View style={{ marginTop: 6, marginBottom: 16 }}>
              <AppButton
                title={loading ? 'Loading...' : 'Load More Sessions'}
                variant="outline"
                disabled={loading}
                onPress={() => void fetchHistory(page + 1, true)}
              />
            </View>
          )}
        </>
      )}
    </ScrollView>
  );
};

export const ProfileScreen: React.FC = () => {
  const nav = useNavigation<NativeStackNavigationProp<AppStackParamList>>();
  const { palette, user } = useMobileApp();

  const items: { label: string; route: keyof AppStackParamList }[] = [
    { label: 'Edit Profile & Photo', route: 'EditProfile' },
    { label: 'Change Email Address', route: 'ChangeEmail' },
    { label: 'Change Password', route: 'ChangePassword' },
    { label: 'Security & Active Sessions', route: 'AccountSecurity' },
    { label: 'Account Preferences', route: 'AccountPreferences' },
    { label: 'Notifications & Alerts', route: 'Notifications' },
    { label: 'Notification Preferences', route: 'NotificationSettings' },
    { label: 'Theme Settings', route: 'ThemeSettings' },
    { label: 'Language Preferences', route: 'LanguageSettings' },
    { label: 'Help Centre', route: 'HelpCentre' },
    { label: 'About SMART SWITCH', route: 'About' },
    { label: 'Delete Account', route: 'DeleteAccount' },
    { label: 'Log Out', route: 'LogoutConfirm' },
  ];

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      <AppCard>
        <Text style={{ fontSize: 18, fontWeight: '800', color: palette.textPrimary }}>
          {user?.fullName || 'Account'}
        </Text>
        <Text style={{ fontSize: 13, color: palette.textMuted, marginTop: 2 }}>{user?.email}</Text>
        {user?.pendingEmail && (
          <Text style={{ fontSize: 12, color: palette.warning, marginTop: 4 }}>
            Pending email verification: {user.pendingEmail}
          </Text>
        )}
        <Text style={{ fontSize: 11, color: palette.textMuted, marginTop: 6 }}>
          Status: {user?.accountStatus ?? 'active'} • ID: {user?.id ?? '—'}
        </Text>
      </AppCard>

      <View style={{ gap: 8 }}>
        {items.map((item) => (
          <AppButton
            key={item.route}
            title={item.label}
            variant={
              item.route === 'LogoutConfirm' || item.route === 'DeleteAccount'
                ? 'danger'
                : 'secondary'
            }
            onPress={() => nav.navigate(item.route as never)}
          />
        ))}
      </View>
    </ScrollView>
  );
};
