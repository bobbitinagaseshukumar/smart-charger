import React, { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import {
  spacing,
  type EnergyDashboardOverviewDto,
  type EnergyTariffProfileDto,
  type SupportedTariffCurrency,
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

const CURRENCIES: SupportedTariffCurrency[] = ['USD', 'EUR', 'GBP', 'INR', 'CAD', 'AUD', 'JPY'];
const GRANULARITIES: Array<'daily' | 'weekly' | 'monthly' | 'yearly'> = [
  'daily',
  'weekly',
  'monthly',
  'yearly',
];

export const EnergyManagementScreen: React.FC = () => {
  const { palette, devices } = useMobileApp();
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | undefined>(undefined);
  const [granularity, setGranularity] = useState<'daily' | 'weekly' | 'monthly' | 'yearly'>('daily');
  const [dashboard, setDashboard] = useState<EnergyDashboardOverviewDto | null>(null);
  const [tariffs, setTariffs] = useState<EnergyTariffProfileDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [tariffName, setTariffName] = useState('Home Tariff');
  const [currency, setCurrency] = useState<SupportedTariffCurrency>('USD');
  const [pricePerKwh, setPricePerKwh] = useState('0.15');
  const [effectiveStartDate, setEffectiveStartDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [touMode, setTouMode] = useState(false);
  const [peakRate, setPeakRate] = useState('0.28');
  const [offPeakRate, setOffPeakRate] = useState('0.09');

  const load = async () => {
    setLoading(true);
    setError(null);
    const [ovRes, tarRes] = await Promise.all([
      mobileServices.analytics.getEnergyDashboard({
        deviceId: selectedDeviceId,
        timezone,
      }),
      mobileServices.analytics.listTariffs(),
    ]);
    setLoading(false);
    if (!ovRes.ok) {
      setError(ovRes.error.message);
      return;
    }
    setDashboard(ovRes.data);
    if (tarRes.ok) setTariffs(tarRes.data);
  };

  useEffect(() => {
    void load();
  }, [selectedDeviceId]);

  const handleSaveTariff = async () => {
    const baseRate = Number(pricePerKwh);
    if (!tariffName.trim() || !Number.isFinite(baseRate) || baseRate < 0) {
      setFeedback('Enter a valid tariff name and non-negative price per kWh.');
      return;
    }
    setSaving(true);
    setFeedback(null);
    const res = await mobileServices.analytics.createTariff({
      tariffName: tariffName.trim(),
      currency,
      pricingType: touMode ? 'TIME_OF_USE' : 'FLAT',
      pricePerKwh: baseRate,
      peakPricePerKwh: touMode ? Number(peakRate) || baseRate : null,
      offPeakPricePerKwh: touMode ? Number(offPeakRate) || baseRate : null,
      fixedDailyCharge: 0,
      effectiveStartDate,
      timezone,
      isActive: true,
      periods: touMode
        ? [
            {
              periodLabel: 'Peak',
              periodType: 'PEAK',
              startTimeLocal: '17:00',
              endTimeLocal: '21:00',
              daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
              pricePerKwh: Number(peakRate) || baseRate,
            },
            {
              periodLabel: 'Off-Peak',
              periodType: 'OFF_PEAK',
              startTimeLocal: '23:00',
              endTimeLocal: '06:00',
              daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
              pricePerKwh: Number(offPeakRate) || baseRate,
            },
          ]
        : [],
    });
    setSaving(false);
    if (!res.ok) {
      setFeedback(res.error.message);
      return;
    }
    setFeedback(`Tariff "${res.data.tariffName}" (${res.data.currency}) saved cleanly.`);
    await load();
  };

  if (loading && !dashboard) return <AppLoader label="Loading energy & cost analytics..." />;
  if (error || !dashboard) {
    return (
      <ErrorState
        message={error ?? 'Unable to load energy consumption analytics.'}
        onRetry={() => void load()}
      />
    );
  }

  const activeBuckets =
    granularity === 'weekly'
      ? dashboard.weeklyBuckets
      : granularity === 'monthly'
      ? dashboard.monthlyBuckets
      : granularity === 'yearly'
      ? dashboard.yearlyBuckets
      : dashboard.dailyBuckets;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
    >
      <Text style={{ fontSize: 20, fontWeight: '800', color: palette.textPrimary, marginBottom: 4 }}>
        Energy &amp; Cost Analytics
      </Text>
      <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 12 }}>
        Source: {dashboard.primaryMeasurementSource} • Coverage:{' '}
        {dashboard.energyMeasurementCoveragePercent !== null
          ? `${dashboard.energyMeasurementCoveragePercent}%`
          : 'Unavailable'}
      </Text>

      {feedback && (
        <View style={{ marginBottom: 10 }}>
          <AppCard>
            <Text style={{ fontSize: 12, color: palette.textSecondary }}>{feedback}</Text>
          </AppCard>
        </View>
      )}

      {devices.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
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

      <View style={{ marginBottom: 12 }}>
        <AppCard>
          <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary, marginBottom: 6 }}>
            Energy Consumption &amp; Est. Expense
          </Text>
          <Text style={{ fontSize: 12, color: palette.textSecondary }}>
            Today: {dashboard.todayEnergyWh !== null ? `${dashboard.todayEnergyWh} Wh` : 'Unavailable'} (M:{' '}
            {dashboard.todayMeasuredWh} / E: {dashboard.todayEstimatedWh})
          </Text>
          <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>
            This Week: {dashboard.weekEnergyWh !== null ? `${dashboard.weekEnergyWh} Wh` : 'Unavailable'}
          </Text>
          <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>
            This Month: {dashboard.monthEnergyWh !== null ? `${dashboard.monthEnergyWh} Wh` : 'Unavailable'}
          </Text>
          <Text style={{ fontSize: 12.5, fontWeight: '700', color: palette.textPrimary, marginTop: 4 }}>
            Est. Monthly Expense:{' '}
            {dashboard.estimatedMonthCostAmount !== null
              ? `${dashboard.estimatedMonthCostAmount} ${dashboard.currency ?? ''}`
              : 'Configure tariff or await readings'}
          </Text>
          <Text style={{ fontSize: 11, color: palette.textMuted, marginTop: 6 }}>
            {dashboard.costDisclaimer}
          </Text>
        </AppCard>
      </View>

      <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10 }}>
        {GRANULARITIES.map((g) => (
          <AppButton
            key={g}
            title={g.toUpperCase()}
            size="sm"
            variant={granularity === g ? 'primary' : 'outline'}
            onPress={() => setGranularity(g)}
          />
        ))}
      </View>

      {activeBuckets.length === 0 ? (
        <View style={{ marginBottom: 12 }}>
          <EmptyState
            title="No energy buckets in range"
            description="Complete charging sessions with telemetry appear here."
          />
        </View>
      ) : (
        activeBuckets.slice(-8).map((b) => (
          <View key={b.bucketKey} style={{ marginBottom: 6 }}>
            <AppCard>
              <Text style={{ fontSize: 13, fontWeight: '700', color: palette.textPrimary }}>
                {b.bucketKey} — {b.totalEnergyWh !== null ? `${b.totalEnergyWh} Wh` : 'Unavailable'}
              </Text>
              <Text style={{ fontSize: 12, color: palette.textSecondary }}>
                Measured: {b.measuredEnergyWh} Wh • Estimated: {b.estimatedEnergyWh} Wh • Est. Cost:{' '}
                {b.estimatedCostAmount !== null ? `${b.estimatedCostAmount} ${b.currency ?? ''}` : 'N/A'}
              </Text>
            </AppCard>
          </View>
        ))
      )}

      <View style={{ marginTop: 8, marginBottom: 12 }}>
        <AppCard>
          <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
            Configure Electricity Tariff ({tariffs.length} saved)
          </Text>
          <AppInput label="Tariff Name" value={tariffName} onChangeText={setTariffName} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: 6 }}>
            {CURRENCIES.map((c) => (
              <AppButton
                key={c}
                title={c}
                size="sm"
                variant={currency === c ? 'primary' : 'outline'}
                onPress={() => setCurrency(c)}
              />
            ))}
          </View>
          <AppInput
            label={`Rate (${currency}/kWh)`}
            keyboardType="numeric"
            value={pricePerKwh}
            onChangeText={setPricePerKwh}
          />
          <AppInput
            label="Effective Start Date (YYYY-MM-DD)"
            value={effectiveStartDate}
            onChangeText={setEffectiveStartDate}
          />
          <AppButton
            title={touMode ? 'Pricing: Time-of-Use (Peak/Off-Peak)' : 'Pricing: Flat Rate'}
            variant="outline"
            size="sm"
            onPress={() => setTouMode(!touMode)}
          />
          {touMode && (
            <View style={{ marginTop: 6 }}>
              <AppInput label="Peak Rate (17:00-21:00)" keyboardType="numeric" value={peakRate} onChangeText={setPeakRate} />
              <AppInput label="Off-Peak Rate (23:00-06:00)" keyboardType="numeric" value={offPeakRate} onChangeText={setOffPeakRate} />
            </View>
          )}
          <View style={{ marginTop: 8 }}>
            <AppButton title="Save Tariff Profile" loading={saving} onPress={() => void handleSaveTariff()} />
          </View>
        </AppCard>
      </View>

      <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
        Energy Saving Insights ({dashboard.insights.length})
      </Text>
      {dashboard.insights.map((ins) => (
        <View key={ins.id} style={{ marginBottom: 8 }}>
          <AppCard>
            <Text style={{ fontSize: 13, fontWeight: '700', color: palette.textPrimary }}>{ins.title}</Text>
            <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>{ins.observation}</Text>
            <Text style={{ fontSize: 11.5, color: palette.textMuted, marginTop: 3 }}>
              Recommendation: {ins.recommendation}
            </Text>
          </AppCard>
        </View>
      ))}
    </ScrollView>
  );
};
