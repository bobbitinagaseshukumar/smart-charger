import React, { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { type RouteProp, useRoute } from '@react-navigation/native';
import Svg, { Rect, Text as SvgText } from 'react-native-svg';
import {
  resolveAnalyticsDateRange,
  spacing,
  type AnalyticsDateRangePreset,
  type AnalyticsOverviewSummary,
  type AutomationAnalyticsResponse,
  type ChargingSessionDetailBundle,
  type ChargingTrendsResponse,
  type DeviceAnalyticsResponse,
  type ElectricalTelemetryAnalyticsResponse,
} from '@smart-switch/shared-types';
import { useMobileApp } from '../context/MobileAppContext';
import { mobileServices } from '../services/mobileServices';
import { AppButton, AppCard, AppLoader, EmptyState, ErrorState } from '../components/MobileUI';
import type { AppStackParamList } from '../navigation/types';

const PRESETS: { id: AnalyticsDateRangePreset; label: string }[] = [
  { id: 'TODAY', label: 'Today' },
  { id: 'YESTERDAY', label: 'Yesterday' },
  { id: '7D', label: '7D' },
  { id: '30D', label: '30D' },
  { id: 'THIS_MONTH', label: 'Month' },
  { id: 'PREV_MONTH', label: 'Prev Mo' },
  { id: '3M', label: '3M' },
];

function formatDuration(sec: number | null | undefined): string {
  if (sec === null || sec === undefined) return 'In progress';
  const mins = Math.round(sec / 60);
  if (mins >= 60) {
    return `${Math.floor(mins / 60)}h ${mins % 60}m`;
  }
  return `${mins} min`;
}

export const AnalyticsScreen: React.FC = () => {
  const { palette, devices } = useMobileApp();
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const [preset, setPreset] = useState<AnalyticsDateRangePreset>('30D');
  const [granularity, setGranularity] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | undefined>(undefined);
  const [overview, setOverview] = useState<AnalyticsOverviewSummary | null>(null);
  const [trends, setTrends] = useState<ChargingTrendsResponse | null>(null);
  const [deviceStats, setDeviceStats] = useState<DeviceAnalyticsResponse | null>(null);
  const [electricalStats, setElectricalStats] = useState<ElectricalTelemetryAnalyticsResponse | null>(null);
  const [automation, setAutomation] = useState<AutomationAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reportNotice, setReportNotice] = useState<string | null>(null);
  const [sendingReport, setSendingReport] = useState(false);

  const range = resolveAnalyticsDateRange(preset, timezone);

  const loadAnalytics = async () => {
    setLoading(true);
    setError(null);
    const [ovRes, trRes, devRes, autoRes, elecRes] = await Promise.all([
      mobileServices.analytics.getOverview({
        deviceId: selectedDeviceId,
        timezone,
        from: range.fromIso,
        to: range.toIso,
      }),
      mobileServices.analytics.getChargingTrends({
        granularity,
        deviceId: selectedDeviceId,
        timezone,
        from: range.fromIso,
        to: range.toIso,
      }),
      mobileServices.analytics.getDevices({
        deviceId: selectedDeviceId,
        timezone,
        from: range.fromIso,
        to: range.toIso,
      }),
      mobileServices.analytics.getAutomation({
        deviceId: selectedDeviceId,
        from: range.fromIso,
        to: range.toIso,
      }),
      mobileServices.analytics.getElectricalAnalytics
        ? mobileServices.analytics.getElectricalAnalytics({
            deviceId: selectedDeviceId,
            timezone,
            from: range.fromIso,
            to: range.toIso,
          })
        : Promise.resolve(null),
    ]);
    setLoading(false);

    if (!ovRes.ok) {
      setError(ovRes.error.message);
      return;
    }
    setOverview(ovRes.data);
    if (trRes.ok) setTrends(trRes.data);
    if (devRes.ok) setDeviceStats(devRes.data);
    if (autoRes.ok) setAutomation(autoRes.data);
    if (elecRes && elecRes.ok) setElectricalStats(elecRes.data);
  };

  useEffect(() => {
    void loadAnalytics();
  }, [preset, granularity, selectedDeviceId]);

  const sendSummaryEmail = async () => {
    setSendingReport(true);
    setReportNotice(null);
    const res = await mobileServices.analytics.triggerScheduledReport({
      period: 'weekly',
      deviceId: selectedDeviceId,
    });
    setSendingReport(false);
    if (res.ok) {
      const payload = res.data as {
        deduplicated?: boolean;
        dispatch?: { deliveries?: Array<{ providerMessageId?: string | null }> };
      } | null;
      const msgId = payload?.dispatch?.deliveries?.[0]?.providerMessageId;
      setReportNotice(
        payload?.deduplicated
          ? 'Weekly summary was already dispatched for this ISO week.'
          : `Summary report dispatched${msgId ? ` (Ref: ${msgId})` : '.'}`
      );
    } else {
      setReportNotice(res.error.message);
    }
  };

  const ov = overview?.overview;
  const series = trends?.series.slice(-7) ?? [];
  const maxDur = Math.max(1, ...series.map((s) => Math.round(s.totalDurationSeconds / 60)));
  const energySeries = series.filter((s) => s.estimatedEnergyWh !== null);
  const maxWh = Math.max(1, ...energySeries.map((s) => s.estimatedEnergyWh ?? 0));

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void loadAnalytics()} />}
    >
      <Text style={{ fontSize: 22, fontWeight: '800', color: palette.textPrimary, marginBottom: 4 }}>
        Charging Analytics
      </Text>
      <Text style={{ fontSize: 13, color: palette.textMuted, marginBottom: 14 }}>
        Timezone: {timezone}
      </Text>

      <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
        {PRESETS.map((p) => (
          <AppButton
            key={p.id}
            title={p.label}
            size="sm"
            variant={preset === p.id ? 'primary' : 'outline'}
            onPress={() => setPreset(p.id)}
          />
        ))}
      </View>

      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        {(['daily', 'weekly', 'monthly'] as const).map((g) => (
          <AppButton
            key={g}
            title={g.charAt(0).toUpperCase() + g.slice(1)}
            size="sm"
            variant={granularity === g ? 'primary' : 'outline'}
            onPress={() => setGranularity(g)}
          />
        ))}
      </View>

      {devices.length > 0 && (
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
          <AppButton
            title="All Devices"
            size="sm"
            variant={!selectedDeviceId ? 'primary' : 'outline'}
            onPress={() => setSelectedDeviceId(undefined)}
          />
          {devices.map((d) => (
            <AppButton
              key={d.id}
              title={d.name}
              size="sm"
              variant={selectedDeviceId === d.id ? 'primary' : 'outline'}
              onPress={() => setSelectedDeviceId(d.id)}
            />
          ))}
        </View>
      )}

      {loading && !ov ? (
        <AppLoader label="Calculating analytics..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadAnalytics()} />
      ) : !ov || ov.totalChargingSessions === 0 ? (
        <EmptyState
          title="Not enough data yet."
          description="Record at least one charging session on your SMART SWITCH in this range to inspect usage and energy metrics."
        />
      ) : (
        <>
          <View style={{ flexDirection: 'row', gap: 10, marginBottom: 10 }}>
            <View style={{ flex: 1 }}>
              <AppCard>
                <Text style={{ fontSize: 12, color: palette.textMuted }}>Total Sessions</Text>
                <Text style={{ fontSize: 22, fontWeight: '800', color: palette.textPrimary }}>
                  {ov.totalChargingSessions}
                </Text>
                <Text style={{ fontSize: 11, color: palette.textMuted }}>
                  {ov.successfulSessions ?? 0} completed • {ov.failedSessions ?? 0} failed
                </Text>
              </AppCard>
            </View>
            <View style={{ flex: 1 }}>
              <AppCard>
                <Text style={{ fontSize: 12, color: palette.textMuted }}>Total Duration</Text>
                <Text style={{ fontSize: 22, fontWeight: '800', color: palette.textPrimary }}>
                  {formatDuration(ov.totalDurationSeconds)}
                </Text>
                <Text style={{ fontSize: 11, color: palette.textMuted }}>
                  Avg {formatDuration(ov.averageDurationSeconds)} / session
                </Text>
              </AppCard>
            </View>
          </View>

          <View style={{ flexDirection: 'row', gap: 10, marginBottom: 14 }}>
            <View style={{ flex: 1 }}>
              <AppCard>
                <Text style={{ fontSize: 12, color: palette.textMuted }}>Measured Energy</Text>
                <Text style={{ fontSize: 20, fontWeight: '800', color: palette.textPrimary }}>
                  {ov.hasMeasuredEnergyData && ov.totalMeasuredEnergyWh !== null && ov.totalMeasuredEnergyWh !== undefined
                    ? `${ov.totalMeasuredEnergyWh.toFixed(1)} Wh`
                    : 'Not enough data yet.'}
                </Text>
                <Text style={{ fontSize: 11, color: palette.textMuted }}>
                  Calculated from V×I telemetry
                </Text>
              </AppCard>
            </View>
            <View style={{ flex: 1 }}>
              <AppCard>
                <Text style={{ fontSize: 12, color: palette.textMuted }}>Estimated Cost</Text>
                <Text style={{ fontSize: 20, fontWeight: '800', color: palette.textPrimary }}>
                  {ov.estimatedCost?.available && ov.estimatedCost.amount !== null
                    ? `${ov.estimatedCost.currency} ${ov.estimatedCost.amount.toFixed(2)}`
                    : 'Not enough data yet.'}
                </Text>
                <Text style={{ fontSize: 11, color: palette.textMuted }}>
                  {ov.estimatedCost?.ratePerKwh !== null && ov.estimatedCost?.ratePerKwh !== undefined
                    ? `Est. @ ${ov.estimatedCost.currency} ${ov.estimatedCost.ratePerKwh}/kWh`
                    : 'Set electricity rate on Web Reports'}
                </Text>
              </AppCard>
            </View>
          </View>

          {series.length > 0 && (
            <View style={{ marginBottom: 12 }}>
              <AppCard>
                <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
                  Charging Duration ({granularity})
                </Text>
                <Svg height={120} width="100%" viewBox="0 0 320 120">
                  {series.map((s, idx) => {
                    const mins = Math.round(s.totalDurationSeconds / 60);
                    const h = Math.max(4, Math.round((mins / maxDur) * 78));
                    const x = idx * 44 + 10;
                    return (
                      <React.Fragment key={s.bucket}>
                        <Rect x={x} y={92 - h} width={28} height={h} rx={4} fill={palette.accent} />
                        <SvgText x={x + 14} y={109} fontSize="9" fill={palette.textMuted} textAnchor="middle">
                          {s.bucket.slice(-5)}
                        </SvgText>
                      </React.Fragment>
                    );
                  })}
                </Svg>
              </AppCard>
            </View>
          )}

          <View style={{ marginBottom: 12 }}>
            <AppCard>
              <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 6 }}>
                Measured Energy Trend (Wh)
              </Text>
              {energySeries.length > 0 ? (
                <Svg height={120} width="100%" viewBox="0 0 320 120">
                  {energySeries.map((s, idx) => {
                    const wh = s.estimatedEnergyWh ?? 0;
                    const h = Math.max(4, Math.round((wh / maxWh) * 78));
                    const x = idx * 44 + 10;
                    return (
                      <React.Fragment key={s.bucket}>
                        <Rect x={x} y={92 - h} width={28} height={h} rx={4} fill={palette.success} />
                        <SvgText x={x + 14} y={109} fontSize="9" fill={palette.textMuted} textAnchor="middle">
                          {Math.round(wh)}
                        </SvgText>
                      </React.Fragment>
                    );
                  })}
                </Svg>
              ) : (
                <Text style={{ fontSize: 13, color: palette.textMuted }}>
                  Energy consumption cannot yet be calculated reliably for this period.
                </Text>
              )}
            </AppCard>
          </View>

          {electricalStats && (
            <View style={{ marginBottom: 12 }}>
              <AppCard>
                <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 6 }}>
                  Electrical Power &amp; Thermal Summary
                </Text>
                <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 6 }}>
                  {electricalStats.summary.methodologyNote}
                </Text>
                <Text style={{ fontSize: 13, color: palette.textSecondary }}>
                  Max Power:{' '}
                  {electricalStats.summary.maxObservedPowerW !== null
                    ? `${electricalStats.summary.maxObservedPowerW}W`
                    : 'Unavailable'}{' '}
                  • Avg Power:{' '}
                  {electricalStats.summary.averageObservedPowerW !== null
                    ? `${electricalStats.summary.averageObservedPowerW}W`
                    : 'Unavailable'}
                </Text>
                <Text style={{ fontSize: 13, color: palette.textSecondary, marginTop: 2 }}>
                  Energy:{' '}
                  {electricalStats.summary.totalEnergyWh !== null
                    ? `${electricalStats.summary.totalEnergyWh.toFixed(2)} Wh (${electricalStats.summary.totalEnergyKwh?.toFixed(3)} kWh)`
                    : 'Unavailable'}{' '}
                  • Peak Charger Temp:{' '}
                  {electricalStats.summary.maxChargerTempC !== null
                    ? `${electricalStats.summary.maxChargerTempC}°C`
                    : 'Unavailable'}
                </Text>
                <Text style={{ fontSize: 12, color: palette.textMuted, marginTop: 2 }}>
                  Samples: {electricalStats.summary.validSampleCount}/{electricalStats.summary.sampleCount} • Gaps:{' '}
                  {electricalStats.summary.gapCount} • Sensor Faults: {electricalStats.summary.sensorFaultCount}
                </Text>
              </AppCard>
            </View>
          )}

          {automation && (
            <View style={{ marginBottom: 12 }}>
              <AppCard>
                <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 6 }}>
                  Automation Insights
                </Text>
                <Text style={{ fontSize: 13, color: palette.textSecondary }}>
                  Active Overrides: {automation.activeOverridesCount} • Pauses: {automation.automationPausesCount ?? 0}
                </Text>
                <Text style={{ fontSize: 13, color: palette.textSecondary, marginTop: 2 }}>
                  Missed Schedules: {automation.missedSchedulesCount ?? 0} • Safety Overrides: {automation.safetyOverridesCount ?? 0}
                </Text>
              </AppCard>
            </View>
          )}

          {(deviceStats?.deviceComparisonRows?.length ?? 0) > 0 && (
            <View style={{ marginBottom: 12 }}>
              <AppCard>
                <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
                  Device Comparison
                </Text>
                {deviceStats?.deviceComparisonRows?.map((row) => (
                  <View
                    key={row.deviceId}
                    style={{
                      paddingVertical: 8,
                      borderBottomWidth: 1,
                      borderBottomColor: palette.border,
                    }}
                  >
                    <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary }}>
                      {row.deviceName}{row.roomName ? ` (${row.roomName})` : ''}
                    </Text>
                    <Text style={{ fontSize: 12, color: palette.textMuted }}>
                      {row.sessionsCount} sessions • {formatDuration(row.totalDurationSeconds)} •{' '}
                      {row.measuredEnergyWh !== null ? `${row.measuredEnergyWh.toFixed(1)} Wh` : 'Energy N/A'}
                      {row.estimatedCostAmount !== null
                        ? ` • Est. ${row.estimatedCostCurrency} ${row.estimatedCostAmount.toFixed(2)}`
                        : ''}
                    </Text>
                  </View>
                ))}
              </AppCard>
            </View>
          )}

          <View style={{ marginBottom: 20 }}>
            <AppCard>
              <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 6 }}>
                Summary Email Report (Brevo)
              </Text>
              <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 10 }}>
                Dispatch an instant weekly charging summary email using your configured report preferences.
              </Text>
              <AppButton
                title={sendingReport ? 'Sending Report...' : 'Send Summary Email Now'}
                variant="outline"
                disabled={sendingReport}
                onPress={() => void sendSummaryEmail()}
              />
              {reportNotice && (
                <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 8 }}>
                  {reportNotice}
                </Text>
              )}
            </AppCard>
          </View>
        </>
      )}
    </ScrollView>
  );
};

export const SessionDetailScreen: React.FC = () => {
  const route = useRoute<RouteProp<AppStackParamList, 'SessionDetail'>>();
  const { deviceId, sessionId } = route.params;
  const { palette } = useMobileApp();
  const [bundle, setBundle] = useState<ChargingSessionDetailBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDetail = async () => {
    setLoading(true);
    setError(null);
    const res = await mobileServices.analytics.getSessionDetail(deviceId, sessionId);
    setLoading(false);
    if (res.ok) setBundle(res.data);
    else setError(res.error.message);
  };

  useEffect(() => {
    void loadDetail();
  }, [deviceId, sessionId]);

  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: palette.background, justifyContent: 'center' }}>
        <AppLoader label="Loading session diagnostics..." />
      </View>
    );
  }

  if (error || !bundle) {
    return (
      <View style={{ flex: 1, backgroundColor: palette.background, padding: spacing.lg }}>
        <ErrorState message={error ?? 'Session not found.'} onRetry={() => void loadDetail()} />
      </View>
    );
  }

  const { session, electrical, battery, automation, faults } = bundle;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      <Text style={{ fontSize: 20, fontWeight: '800', color: palette.textPrimary, marginBottom: 4 }}>
        {session.deviceName}
      </Text>
      <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 14 }}>
        Session {session.id} • Status: {session.sessionStatus.toUpperCase()}
        {session.targetDisplayName ? ` • Target: ${session.targetDisplayName} (${session.targetCategory ?? 'other'})` : ''}
      </Text>

      <View style={{ marginBottom: 12 }}>
        <AppCard>
          <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 6 }}>
            Session Lifecycle
          </Text>
          <Text style={{ fontSize: 13, color: palette.textSecondary }}>
            Started: {new Date(session.startedAt).toLocaleString()}
          </Text>
          <Text style={{ fontSize: 13, color: palette.textSecondary }}>
            Stopped: {session.stoppedAt ? new Date(session.stoppedAt).toLocaleString() : 'Still active'}
          </Text>
          <Text style={{ fontSize: 13, color: palette.textSecondary }}>
            Duration: {formatDuration(session.durationSeconds)}
          </Text>
          <Text style={{ fontSize: 13, color: palette.textSecondary }}>
            Mode / Trigger: {(session.automationMode ?? session.triggerMode).replace(/_/g, ' ')}
          </Text>
          <Text style={{ fontSize: 13, color: palette.textSecondary }}>
            Stop Reason: {session.stopReason ?? '—'}
          </Text>
          <Text style={{ fontSize: 13, color: palette.textSecondary }}>
            Controller State: {session.actualControllerState ?? 'Unavailable'}
          </Text>
        </AppCard>
      </View>

      <View style={{ marginBottom: 12 }}>
        <AppCard>
          <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 6 }}>
            Phone Battery SoC
          </Text>
          <Text style={{ fontSize: 14, color: palette.textPrimary }}>
            {battery.startPercent !== null || battery.endPercent !== null
              ? `${battery.startPercent ?? '—'}% → ${battery.endPercent ?? '—'}%`
              : 'Battery percentage telemetry unavailable for this session.'}
          </Text>
          {battery.source && (
            <Text style={{ fontSize: 12, color: palette.textMuted, marginTop: 2 }}>
              Source: {battery.source}
            </Text>
          )}
        </AppCard>
      </View>

      <View style={{ marginBottom: 12 }}>
        <AppCard>
          <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 6 }}>
            Electrical Energy &amp; Power Telemetry
          </Text>
          {electrical.sampleCount > 0 ? (
            <>
              <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary }}>
                Measured Energy: {electrical.measuredEnergyWh !== null ? `${electrical.measuredEnergyWh.toFixed(2)} Wh` : 'Unavailable'}
              </Text>
              <Text style={{ fontSize: 13, color: palette.textSecondary, marginTop: 4 }}>
                Avg Voltage: {electrical.avgVoltageV !== null ? `${electrical.avgVoltageV.toFixed(1)} V` : '—'} • Avg Current: {electrical.avgCurrentA !== null ? `${electrical.avgCurrentA.toFixed(2)} A` : '—'}
              </Text>
              <Text style={{ fontSize: 13, color: palette.textSecondary }}>
                Avg Power: {electrical.avgPowerW !== null ? `${electrical.avgPowerW.toFixed(1)} W` : '—'} • Peak Power: {electrical.peakPowerW !== null ? `${electrical.peakPowerW.toFixed(1)} W` : '—'}
              </Text>
              <Text style={{ fontSize: 13, color: palette.textSecondary }}>
                Avg Temp: {electrical.avgTemperatureC !== null ? `${electrical.avgTemperatureC.toFixed(1)} °C` : '—'}
                {electrical.avgConnectorTempC !== null && electrical.avgConnectorTempC !== undefined
                  ? ` • Connector: ${electrical.avgConnectorTempC.toFixed(1)} °C`
                  : ''}
              </Text>
              {electrical.samples.length > 0 && (
                <Text style={{ fontSize: 12, color: palette.textMuted, marginTop: 4 }}>
                  Timeline Points: {electrical.samples.length} (Latest:{' '}
                  {electrical.samples[electrical.samples.length - 1]?.voltageV ?? '—'}V /{' '}
                  {electrical.samples[electrical.samples.length - 1]?.currentA ?? '—'}A /{' '}
                  {electrical.samples[electrical.samples.length - 1]?.powerW ?? '—'}W)
                </Text>
              )}
            </>
          ) : (
            <Text style={{ fontSize: 13, color: palette.textMuted }}>
              Hardware electrical telemetry samples were not reported during this session. Energy cannot be measured without hardware V/I telemetry.
            </Text>
          )}
          <Text style={{ fontSize: 11, color: palette.textMuted, marginTop: 6 }}>
            {electrical.methodologyNote}
          </Text>
        </AppCard>
      </View>

      <View style={{ marginBottom: 12 }}>
        <AppCard>
          <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 6 }}>
            Automation &amp; Command Audit
          </Text>
          <Text style={{ fontSize: 13, color: palette.textSecondary }}>
            Triggering Rule: {automation.triggeringRule ?? 'Manual / unspecified'}
          </Text>
          <Text style={{ fontSize: 13, color: palette.textSecondary }}>
            Start Command: {automation.startCommand ? `${automation.startCommand.status} (${automation.startCommand.id.slice(0, 8)})` : 'None linked'}
          </Text>
          <Text style={{ fontSize: 13, color: palette.textSecondary }}>
            Stop Command: {automation.stopCommand ? `${automation.stopCommand.status} (${automation.stopCommand.id.slice(0, 8)})` : 'None linked'}
          </Text>
        </AppCard>
      </View>

      {faults.length > 0 && (
        <View style={{ marginBottom: 16 }}>
          <AppCard>
            <Text style={{ fontSize: 15, fontWeight: '700', color: palette.danger, marginBottom: 6 }}>
              Faults During Session ({faults.length})
            </Text>
            {faults.map((f) => (
              <Text key={f.id} style={{ fontSize: 12, color: palette.textSecondary, marginBottom: 4 }}>
                [{f.fault_code}] {f.description}
              </Text>
            ))}
          </AppCard>
        </View>
      )}
    </ScrollView>
  );
};
