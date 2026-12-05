import React, { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { type RouteProp, useRoute } from '@react-navigation/native';
import {
  spacing,
  type TariffAwareChargingPlanDto,
  type TariffPlanObjective,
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

const OBJECTIVES: Array<{ value: TariffPlanObjective; label: string }> = [
  { value: 'LOWEST_COST', label: 'Lowest Cost' },
  { value: 'BALANCED_COST_AND_DEPARTURE', label: 'Balanced' },
  { value: 'DEPARTURE_READY', label: 'Earliest Ready' },
  { value: 'BATTERY_LONGEVITY', label: 'Longevity' },
];

export const TariffChargingPlannerScreen: React.FC = () => {
  const route = useRoute<RouteProp<AppStackParamList, 'TariffChargingPlanner'>>();
  const { palette, selectedDevice } = useMobileApp();
  const deviceId = route.params?.deviceId ?? selectedDevice?.id;
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

  const [plans, setPlans] = useState<TariffAwareChargingPlanDto[]>([]);
  const [activePlan, setActivePlan] = useState<TariffAwareChargingPlanDto | null>(null);
  const [objective, setObjective] = useState<TariffPlanObjective>('LOWEST_COST');
  const [hoursAhead, setHoursAhead] = useState('8');
  const [durationMinutes, setDurationMinutes] = useState('120');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = async () => {
    if (!deviceId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const res = await mobileServices.analytics.listTariffChargingPlans(deviceId, { limit: 10 });
    setLoading(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setPlans(res.data.items);
    if (!activePlan && res.data.items[0]) {
      setActivePlan(res.data.items[0]);
    }
  };

  useEffect(() => {
    void load();
  }, [deviceId]);

  const handleGenerate = async () => {
    if (!deviceId) return;
    const hrs = Math.max(1, Number(hoursAhead) || 8);
    const depIso = new Date(Date.now() + hrs * 3_600_000).toISOString();
    setSubmitting(true);
    setFeedback(null);
    const res = await mobileServices.analytics.generateTariffChargingPlan(deviceId, {
      optimizationObjective: objective,
      departureAt: depIso,
      desiredDurationMinutes: Number(durationMinutes) || undefined,
      timezone,
    });
    setSubmitting(false);
    if (!res.ok) {
      setFeedback(res.error.message);
      return;
    }
    setActivePlan(res.data);
    setFeedback(`Plan ${res.data.planStatus} created; tap Accept to schedule.`);
    await load();
  };

  const handleAccept = async (replaceExisting = false) => {
    if (!deviceId || !activePlan) return;
    setSubmitting(true);
    setFeedback(null);
    const res = await mobileServices.analytics.acceptTariffChargingPlan(deviceId, activePlan.id, {
      replaceExisting,
    });
    setSubmitting(false);
    if (!res.ok) {
      setFeedback(res.error.message);
      return;
    }
    setActivePlan(res.data);
    setFeedback(`Confirmed: ${res.data.planStatus}`);
    await load();
  };

  const handleCancel = async (planId: string) => {
    if (!deviceId) return;
    setSubmitting(true);
    setFeedback(null);
    const res = await mobileServices.analytics.cancelTariffChargingPlan(deviceId, planId, {
      reason: 'Cancelled from Mobile app.',
    });
    setSubmitting(false);
    if (!res.ok) {
      setFeedback(res.error.message);
      return;
    }
    setActivePlan(res.data);
    setFeedback(`Plan cancelled.`);
    await load();
  };

  if (!deviceId) {
    return (
      <View style={{ flex: 1, backgroundColor: palette.background, padding: spacing.lg }}>
        <EmptyState title="No Smart Charger selected" description="Select a Smart Charger first." />
      </View>
    );
  }
  if (loading && plans.length === 0 && !activePlan) {
    return <AppLoader label="Loading tariff charging planner..." />;
  }
  if (error) return <ErrorState message={error} onRetry={() => void load()} />;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
    >
      <Text style={{ fontSize: 20, fontWeight: '800', color: palette.textPrimary, marginBottom: 4 }}>
        Tariff Charging Planner
      </Text>
      <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 12 }}>
        Explicit owner approval is required before activating a charging schedule.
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
          <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
            New Charging Plan
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
            {OBJECTIVES.map((o) => (
              <AppButton
                key={o.value}
                title={o.label}
                size="sm"
                variant={objective === o.value ? 'primary' : 'outline'}
                onPress={() => setObjective(o.value)}
              />
            ))}
          </View>
          <AppInput label="Departure In (Hours)" keyboardType="numeric" value={hoursAhead} onChangeText={setHoursAhead} />
          <AppInput label="Duration (Minutes)" keyboardType="numeric" value={durationMinutes} onChangeText={setDurationMinutes} />
          <View style={{ marginTop: 8 }}>
            <AppButton title="Generate Recommendation" loading={submitting} onPress={() => void handleGenerate()} />
          </View>
        </AppCard>
      </View>

      {activePlan && (
        <View style={{ marginBottom: 12 }}>
          <AppCard>
            <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary, marginBottom: 4 }}>
              Active Plan ({activePlan.planStatus})
            </Text>
            <Text style={{ fontSize: 12, color: palette.textSecondary }}>
              Est. Duration: {activePlan.estimatedDurationMinutes ?? '—'} min • Est. Cost:{' '}
              {activePlan.estimatedElectricityCost !== null
                ? `${activePlan.estimatedElectricityCost} ${activePlan.currency ?? ''}`
                : 'Unknown'}
            </Text>
            <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>
              Source: {activePlan.measurementProvenance} • Coverage: {activePlan.costCoverageStatus}
            </Text>
            {activePlan.requiresReview && (
              <Text style={{ fontSize: 12, color: palette.warning, marginTop: 4 }}>
                Review Required: {activePlan.reviewReason}
              </Text>
            )}
            {activePlan.failureOrBlockReason && (
              <Text style={{ fontSize: 12, color: palette.danger, marginTop: 4 }}>
                Blocked: {activePlan.failureOrBlockReason}
              </Text>
            )}
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
              {(activePlan.planStatus === 'PLAN_RECOMMENDED' ||
                activePlan.planStatus === 'PLAN_GENERATED') && (
                <AppButton title="Accept & Schedule" size="sm" loading={submitting} onPress={() => void handleAccept(false)} />
              )}
              {activePlan.planStatus !== 'PLAN_CANCELLED' &&
                activePlan.planStatus !== 'PLAN_COMPLETED' && (
                  <AppButton
                    title="Cancel Plan"
                    size="sm"
                    variant="danger"
                    loading={submitting}
                    onPress={() => void handleCancel(activePlan.id)}
                  />
                )}
            </View>
          </AppCard>
        </View>
      )}

      <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
        Plan History ({plans.length})
      </Text>
      {plans.length === 0 ? (
        <EmptyState title="No charging plans" description="Generated tariff plans appear here." />
      ) : (
        plans.map((p) => (
          <View key={p.id} style={{ marginBottom: 8 }}>
            <AppCard>
              <Text style={{ fontSize: 13, fontWeight: '700', color: palette.textPrimary }}>
                {p.optimizationObjective} — {p.planStatus}
              </Text>
              <Text style={{ fontSize: 12, color: palette.textSecondary }}>
                {p.plannedStartAt ? new Date(p.plannedStartAt).toLocaleString() : 'No window'} •{' '}
                {p.estimatedElectricityCost !== null
                  ? `${p.estimatedElectricityCost} ${p.currency ?? ''}`
                  : 'Cost N/A'}
              </Text>
            </AppCard>
          </View>
        ))
      )}
    </ScrollView>
  );
};
