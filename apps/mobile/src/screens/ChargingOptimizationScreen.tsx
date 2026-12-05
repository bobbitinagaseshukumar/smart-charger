import React, { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Switch, Text, View } from 'react-native';
import { type RouteProp, useRoute } from '@react-navigation/native';
import {
  spacing,
  type AdaptiveChargingDecisionDto,
  type ChargingOptimizationMode,
  type ChargingOptimizationOverviewDto,
} from '@smart-switch/shared-types';
import { useMobileApp } from '../context/MobileAppContext';
import { mobileServices } from '../services/mobileServices';
import {
  AppButton,
  AppCard,
  AppInput,
  AppLoader,
  EmptyState,
  ErrorState,
} from '../components/MobileUI';
import type { AppStackParamList } from '../navigation/types';

const MODE_OPTIONS: Array<{ value: ChargingOptimizationMode; label: string }> = [
  { value: 'STANDARD', label: 'Standard' },
  { value: 'BATTERY_LONGEVITY', label: 'Longevity' },
  { value: 'FULL_CHARGE', label: 'Full Charge' },
  { value: 'OVERNIGHT_OPTIMIZATION', label: 'Overnight' },
  { value: 'SCHEDULE', label: 'Schedule' },
  { value: 'MANUAL', label: 'Manual' },
];

export const ChargingOptimizationScreen: React.FC = () => {
  const route = useRoute<RouteProp<AppStackParamList, 'ChargingOptimization'>>();
  const { palette, selectedDevice } = useMobileApp();
  const deviceId = route.params?.deviceId ?? selectedDevice?.id;

  const [overview, setOverview] = useState<ChargingOptimizationOverviewDto | null>(null);
  const [decisions, setDecisions] = useState<AdaptiveChargingDecisionDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [mode, setMode] = useState<ChargingOptimizationMode>('STANDARD');
  const [enabled, setEnabled] = useState(true);
  const [startBelow, setStartBelow] = useState('25');
  const [stopAt, setStopAt] = useState('85');
  const [maxTarget, setMaxTarget] = useState('95');
  const [departureTime, setDepartureTime] = useState('07:00');
  const [maxDuration, setMaxDuration] = useState('240');

  const hydrate = (ov: ChargingOptimizationOverviewDto) => {
    setMode(ov.preferences.optimizationMode);
    setEnabled(ov.preferences.enabled);
    setStartBelow(String(ov.preferences.startBelowPercent));
    setStopAt(String(ov.preferences.stopAtPercent));
    setMaxTarget(String(ov.preferences.maxTargetPercent));
    setDepartureTime(ov.preferences.overnightDepartureTime ?? '07:00');
    setMaxDuration(String(ov.preferences.maxChargingDurationMinutes));
  };

  const load = async () => {
    if (!deviceId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const [ovRes, decRes] = await Promise.all([
      mobileServices.charging.getOptimizationOverview(deviceId),
      mobileServices.charging.listOptimizationDecisions(deviceId, { limit: 10 }),
    ]);
    setLoading(false);
    if (!ovRes.ok) {
      setError(ovRes.error.message);
      return;
    }
    setOverview(ovRes.data);
    hydrate(ovRes.data);
    if (decRes.ok) setDecisions(decRes.data.items);
  };

  useEffect(() => {
    void load();
  }, [deviceId]);

  const handleSave = async () => {
    if (!deviceId) return;
    const s = Number(startBelow);
    const t = Number(stopAt);
    const mt = Number(maxTarget);
    if (!Number.isFinite(s) || !Number.isFinite(t) || s < 0 || s >= t || t > 100) {
      setFeedback('Start threshold must be strictly below Stop target (<= 100%).');
      return;
    }
    if (mode !== 'FULL_CHARGE' && t > mt) {
      setFeedback('Stop target cannot exceed Maximum longevity target.');
      return;
    }
    setSaving(true);
    setFeedback(null);
    const res = await mobileServices.charging.updateOptimizationPreferences(deviceId, {
      enabled,
      optimizationMode: mode,
      startBelowPercent: s,
      stopAtPercent: t,
      maxTargetPercent: mt,
      fullChargeRequested: mode === 'FULL_CHARGE',
      maxChargingDurationMinutes: Number(maxDuration) || 240,
      overnightDepartureTime: departureTime.trim() || null,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    });
    setSaving(false);
    if (!res.ok) {
      setFeedback(res.error.message);
      return;
    }
    setFeedback(`Saved (${res.data.decision.decisionStatus}): ${res.data.decision.explanation}`);
    await load();
  };

  if (!deviceId) {
    return (
      <View style={{ flex: 1, backgroundColor: palette.background, padding: spacing.lg }}>
        <EmptyState title="No charger selected" description="Select a Smart Charger first." />
      </View>
    );
  }
  if (loading && !overview) return <AppLoader label="Loading charging optimization..." />;
  if (error || !overview) {
    return (
      <ErrorState
        message={error ?? 'Unable to load charging optimization overview.'}
        onRetry={() => void load()}
      />
    );
  }

  const { decision, rateEstimate, temperature, insights } = overview;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
    >
      <Text style={{ fontSize: 20, fontWeight: '800', color: palette.textPrimary, marginBottom: 4 }}>
        {overview.deviceName} Optimization
      </Text>
      <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 12 }}>
        Target: {decision.targetDeviceName} • Mode: {decision.optimizationMode} • Status:{' '}
        {decision.decisionStatus}
      </Text>

      {feedback && (
        <View style={{ marginBottom: 10 }}>
          <AppCard>
            <Text style={{ fontSize: 12, color: palette.textSecondary }}>{feedback}</Text>
          </AppCard>
        </View>
      )}

      <View style={{ marginBottom: 12 }}>
        <AppCard>
          <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary, marginBottom: 6 }}>
            Adaptive Plan &amp; Telemetry Trust
          </Text>
          <Text style={{ fontSize: 12, color: palette.textSecondary }}>
            Battery Reading:{' '}
            {decision.currentBatteryPercent !== null ? `${decision.currentBatteryPercent}%` : 'Unavailable'} (
            {decision.telemetrySource} / {decision.telemetryFreshness})
          </Text>
          <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>
            Charging Rate:{' '}
            {rateEstimate.status === 'AVAILABLE' && rateEstimate.estimatedRatePctPerHour !== null
              ? `${rateEstimate.estimatedRatePctPerHour}%/hr (${rateEstimate.confidenceLevel})`
              : 'ESTIMATE_UNAVAILABLE'}
          </Text>
          <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>
            Thermal: {temperature.thermalStatus} (Charger{' '}
            {temperature.chargerTemperatureC !== null ? `${temperature.chargerTemperatureC}°C` : '—'} •
            Target Batt{' '}
            {temperature.targetBatteryTemperatureC !== null
              ? `${temperature.targetBatteryTemperatureC}°C`
              : 'Unknown'}
            )
          </Text>
          <Text style={{ fontSize: 12, color: palette.textPrimary, marginTop: 6 }}>
            {decision.explanation}
          </Text>
          {decision.blockingConditions.map((b, i) => (
            <Text key={i} style={{ fontSize: 11.5, color: palette.danger, marginTop: 4 }}>
              • Blocked: {b}
            </Text>
          ))}
        </AppCard>
      </View>

      <View style={{ marginBottom: 12 }}>
        <AppCard>
          <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
            Optimization Mode &amp; Targets
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
            {MODE_OPTIONS.map((m) => (
              <AppButton
                key={m.value}
                title={m.label}
                size="sm"
                variant={mode === m.value ? 'primary' : 'outline'}
                onPress={() => setMode(m.value)}
              />
            ))}
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <Text style={{ fontSize: 13, color: palette.textPrimary }}>Enable Adaptive Optimization</Text>
            <Switch value={enabled} onValueChange={setEnabled} />
          </View>
          <AppInput label="Start Below (%)" keyboardType="numeric" value={startBelow} onChangeText={setStartBelow} />
          <AppInput label="Stop Target (%)" keyboardType="numeric" value={stopAt} onChangeText={setStopAt} />
          <AppInput label="Max Longevity Target (%)" keyboardType="numeric" value={maxTarget} onChangeText={setMaxTarget} />
          <AppInput label="Overnight Departure (HH:MM)" value={departureTime} onChangeText={setDepartureTime} />
          <AppInput label="Max Duration (minutes)" keyboardType="numeric" value={maxDuration} onChangeText={setMaxDuration} />
          <View style={{ marginTop: 8 }}>
            <AppButton title="Save Preferences" loading={saving} onPress={() => void handleSave()} />
          </View>
        </AppCard>
      </View>

      <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
        Battery Longevity Insights ({insights.length})
      </Text>
      <Text style={{ fontSize: 11.5, color: palette.textMuted, marginBottom: 8 }}>
        {overview.healthAndCycleDisclaimer}
      </Text>
      {insights.length === 0 ? (
        <EmptyState title="No longevity patterns flagged" description="Insights appear as sessions accumulate." />
      ) : (
        insights.map((ins) => (
          <View key={ins.id} style={{ marginBottom: 8 }}>
            <AppCard>
              <Text style={{ fontSize: 13, fontWeight: '700', color: palette.textPrimary }}>{ins.title}</Text>
              <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>{ins.observation}</Text>
              <Text style={{ fontSize: 11.5, color: palette.textMuted, marginTop: 3 }}>
                Recommendation: {ins.recommendation}
              </Text>
            </AppCard>
          </View>
        ))
      )}

      <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginTop: 8, marginBottom: 8 }}>
        Recent Decisions ({decisions.length})
      </Text>
      {decisions.map((d, idx) => (
        <View key={d.id ?? idx} style={{ marginBottom: 8 }}>
          <AppCard>
            <Text style={{ fontSize: 12.5, fontWeight: '700', color: palette.textPrimary }}>
              {d.optimizationMode} — {d.decisionStatus}
            </Text>
            <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>{d.explanation}</Text>
          </AppCard>
        </View>
      ))}
    </ScrollView>
  );
};
