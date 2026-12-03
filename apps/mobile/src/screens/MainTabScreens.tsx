import React, { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Svg, { Rect, Text as SvgText } from 'react-native-svg';
import {
  resolveAnalyticsDateRange,
  spacing,
  validateDurationMinutes,
  validateThresholdRule,
  type AnalyticsDateRangePreset,
  type AutomationStatusSummary,
  type ChargingMode,
  type ChargingSessionRecord,
  type CommandLifecycleStatus,
  type ManualOverridePolicy,
  type StaleTelemetryPolicy,
} from '@smart-switch/shared-types';
import { useMobileApp } from '../context/MobileAppContext';
import { mobileServices } from '../services/mobileServices';
import { AppButton, AppCard, AppInput, AppLoader, EmptyState, ErrorState } from '../components/MobileUI';
import {
  BatteryPercentageCard,
  ChargingModeSelector,
  ConnectionIndicator,
  DeviceCard,
  HistoryItem,
  PercentageSlider,
} from '../components/MobileDomain';
import type { AppStackParamList } from '../navigation/types';

export const HomeScreen: React.FC = () => {
  const nav = useNavigation<NativeStackNavigationProp<AppStackParamList>>();
  const {
    palette,
    user,
    overview,
    devices,
    selectedDevice,
    battery,
    unreadCount,
    activeCriticalAlertsCount,
    wsState,
    dashboardLoading,
    dashboardError,
    refreshDashboard,
    refreshBattery,
  } = useMobileApp();
  const [quickCmdStatus, setQuickCmdStatus] = useState<CommandLifecycleStatus>('IDLE');
  const [quickMsg, setQuickMsg] = useState<string | null>(null);

  const sendQuickPower = async (cmd: 'POWER_ON' | 'POWER_OFF') => {
    if (!selectedDevice) return;
    setQuickCmdStatus('SENDING');
    setQuickMsg('Sending command — awaiting hardware confirmation...');
    const res = await mobileServices.charging.issueCommand({
      deviceId: selectedDevice.id,
      commandType: cmd,
    });
    if (res.ok) {
      setQuickCmdStatus(res.data.status);
      setQuickMsg(res.data.message);
      await refreshDashboard();
    } else {
      setQuickCmdStatus('FAILED');
      setQuickMsg(res.error.message);
    }
  };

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
        <View>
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

      <AppCard>
        <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 10 }}>
          Connection Overview
        </Text>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <View>
            <Text style={{ fontSize: 12, color: palette.textMuted }}>Registered</Text>
            <Text style={{ fontSize: 20, fontWeight: '800', color: palette.textPrimary }}>
              {overview?.totalDevices ?? 0}
            </Text>
          </View>
          <View>
            <Text style={{ fontSize: 12, color: palette.textMuted }}>Connected</Text>
            <Text style={{ fontSize: 20, fontWeight: '800', color: palette.success }}>
              {overview?.connectedDevices ?? 0}
            </Text>
          </View>
          <View>
            <Text style={{ fontSize: 12, color: palette.textMuted }}>Active ON</Text>
            <Text style={{ fontSize: 20, fontWeight: '800', color: palette.accent }}>
              {overview?.activeChargingDevices ?? 0}
            </Text>
          </View>
        </View>
      </AppCard>

      <BatteryPercentageCard
        battery={battery}
        hardwareRelayState={selectedDevice?.relayState ?? 'UNKNOWN'}
      />

      {selectedDevice ? (
        <AppCard highlighted>
          <Text style={{ fontSize: 16, fontWeight: '700', color: palette.textPrimary }}>
            {selectedDevice.name}
          </Text>
          <Text style={{ fontSize: 13, color: palette.textSecondary, marginTop: 4 }}>
            Relay: {selectedDevice.relayState} • Mode: {selectedDevice.activeMode} • Command:{' '}
            {quickCmdStatus}
          </Text>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
            <View style={{ flex: 1 }}>
              <AppButton
                title="Power ON"
                variant="success"
                size="sm"
                disabled={!selectedDevice.isOnline || quickCmdStatus === 'SENDING'}
                onPress={() => void sendQuickPower('POWER_ON')}
              />
            </View>
            <View style={{ flex: 1 }}>
              <AppButton
                title="Power OFF"
                variant="danger"
                size="sm"
                disabled={!selectedDevice.isOnline || quickCmdStatus === 'SENDING'}
                onPress={() => void sendQuickPower('POWER_OFF')}
              />
            </View>
          </View>
          {quickMsg && (
            <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 8 }}>{quickMsg}</Text>
          )}
          <View style={{ marginTop: 10 }}>
            <AppButton
              title="Open Full Charging Control"
              variant="outline"
              size="sm"
              onPress={() => nav.navigate('ChargingControl', { deviceId: selectedDevice.id })}
            />
          </View>
        </AppCard>
      ) : (
        <EmptyState
          title="No SMART SWITCH Selected"
          description="Pair a SMART SWITCH device via QR code or Bluetooth to monitor and control charging."
          actionTitle="Add Device"
          onAction={() => nav.navigate('AddDevice')}
        />
      )}

      {devices.length > 0 && overview?.recentActivity && overview.recentActivity.length > 0 && (
        <View style={{ marginTop: 8 }}>
          <Text style={{ fontSize: 16, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
            Recent Activity
          </Text>
          {overview.recentActivity.slice(0, 3).map((item) => (
            <HistoryItem key={item.id} entry={item} />
          ))}
        </View>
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
                  ? `(${statusSummary.telemetry.percentage}%)`
                  : '(Unavailable)'}
              </Text>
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
  const [statusFilter, setStatusFilter] = useState<string | undefined>(undefined);
  const [sessions, setSessions] = useState<ChargingSessionRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resolvedRange = resolveAnalyticsDateRange(preset, timezone);

  const fetchHistory = async () => {
    setLoading(true);
    setError(null);
    const res = await mobileServices.analytics.listSessions({
      deviceId: selectedFilterDeviceId,
      status: statusFilter,
      from: resolvedRange.fromIso,
      to: resolvedRange.toIso,
      limit: 30,
    });
    setLoading(false);
    if (res.ok) setSessions(res.data.items);
    else setError(res.error.message);
  };

  useEffect(() => {
    void fetchHistory();
  }, [preset, selectedFilterDeviceId, statusFilter]);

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
                <Text style={{ fontSize: 12, color: palette.textMuted, marginTop: 2 }}>
                  {new Date(s.startedAt).toLocaleString()} •{' '}
                  {s.durationSeconds !== null ? `${Math.round(s.durationSeconds / 60)} min` : 'In progress'}
                </Text>
                <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 4 }}>
                  Mode: {(s.automationMode ?? s.triggerMode).replace(/_/g, ' ')} •{' '}
                  {s.startPercent !== null || s.endPercent !== null
                    ? `${s.startPercent ?? '—'}% → ${s.endPercent ?? '—'}%`
                    : 'Battery % unavailable'}
                </Text>
                <Text style={{ fontSize: 12, color: palette.textMuted, marginTop: 2 }}>
                  Energy: {s.measuredEnergyWh !== null ? `${s.measuredEnergyWh.toFixed(1)} Wh` : 'Not measured'} •{' '}
                  Tap for diagnostics →
                </Text>
              </AppCard>
            </TouchableOpacity>
          ))}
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
