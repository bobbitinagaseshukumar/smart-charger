import React, { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { type RouteProp, useRoute } from '@react-navigation/native';
import {
  spacing,
  type DeviceProtocolCompatibilityOverviewDto,
  type ProtocolFallbackEventDto,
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

export const DeviceProtocolCompatibilityScreen: React.FC = () => {
  const route = useRoute<RouteProp<AppStackParamList, 'DeviceProtocolCompatibility'>>();
  const { deviceId } = route.params;
  const { palette } = useMobileApp();
  const [overview, setOverview] = useState<DeviceProtocolCompatibilityOverviewDto | null>(null);
  const [fallbackEvents, setFallbackEvents] = useState<ProtocolFallbackEventDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reqWatts, setReqWatts] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    const [ovRes, histRes] = await Promise.all([
      mobileServices.charging.getDeviceProtocolCompatibility(deviceId),
      mobileServices.charging.listProtocolFallbackHistory(deviceId, { limit: 15 }),
    ]);
    setLoading(false);
    if (!ovRes.ok) {
      setError(ovRes.error.message);
      return;
    }
    setOverview(ovRes.data);
    if (histRes.ok) setFallbackEvents(histRes.data.items);
  };

  useEffect(() => {
    void load();
  }, [deviceId]);

  const handleSelectProtocol = async (protocolId: string) => {
    setSubmitting(true);
    setFeedback(null);
    const parsedWatts = reqWatts.trim() ? Number(reqWatts) : undefined;
    const res = await mobileServices.charging.selectSupportedProtocol(deviceId, {
      protocolId,
      requestedPowerW: parsedWatts && Number.isFinite(parsedWatts) ? parsedWatts : undefined,
    });
    setSubmitting(false);
    if (!res.ok) {
      setFeedback(res.error.message);
      return;
    }
    setOverview(res.data.overview);
    setFeedback(
      res.data.fallbackActivated
        ? `Fallback active (${res.data.selectedProtocolId} @ ${res.data.approvedPowerW}W): ${res.data.fallbackReason ?? ''}`
        : `Selected ${res.data.selectedProtocolId} (${res.data.approvedPowerW}W limit)`
    );
    await load();
  };

  if (loading && !overview) return <AppLoader label="Loading protocol compatibility..." />;
  if (error || !overview) {
    return (
      <ErrorState
        message={error ?? 'Unable to load protocol compatibility overview.'}
        onRetry={() => void load()}
      />
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
    >
      <Text style={{ fontSize: 20, fontWeight: '800', color: palette.textPrimary, marginBottom: 4 }}>
        {overview.deviceName} Protocols
      </Text>
      <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 12 }}>
        Target: {overview.connectedTargetIdentity} • Mode: {overview.chargingMode} • State:{' '}
        {overview.negotiationState}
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
            Active Charging &amp; Power Limits
          </Text>
          <Text style={{ fontSize: 12, color: palette.textSecondary }}>
            Selected Protocol: {overview.selectedProtocolLabel}
          </Text>
          <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>
            Active Protocol: {overview.activeProtocolId ?? 'Awaiting confirmation'}
          </Text>
          <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>
            Verified Ceiling:{' '}
            {overview.maxVerifiedPowerW !== null
              ? `${overview.maxVerifiedPowerW}W`
              : `${overview.conservativeAllowedPowerW}W Conservative`}
          </Text>
          <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>
            Hardware Measured:{' '}
            {overview.hardwareMeasuredPowerW !== null ? `${overview.hardwareMeasuredPowerW}W` : 'Unavailable'}
          </Text>
          <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>
            Cable: {overview.cableSummary}
          </Text>
          {overview.fallbackActive && overview.fallbackReason && (
            <Text style={{ fontSize: 12, color: palette.warning, marginTop: 6 }}>
              Fallback: {overview.fallbackReason}
            </Text>
          )}
          {overview.safetyRestrictions.map((r, i) => (
            <Text key={i} style={{ fontSize: 12, color: palette.danger, marginTop: 4 }}>
              • {r}
            </Text>
          ))}
        </AppCard>
      </View>

      <View style={{ marginBottom: 12 }}>
        <AppCard>
          <AppInput
            label="Optional Power Cap Request (W)"
            keyboardType="numeric"
            value={reqWatts}
            onChangeText={setReqWatts}
            placeholder="Auto verified ceiling"
          />
          <Text style={{ fontSize: 11.5, color: palette.textMuted, marginTop: 6 }}>
            {overview.disclaimer}
          </Text>
        </AppCard>
      </View>

      <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
        Supported Protocols &amp; Compatibility
      </Text>
      {overview.compatibilityMatrix.map((row) => (
        <View key={row.protocolId} style={{ marginBottom: 8 }}>
          <AppCard>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 13.5, fontWeight: '700', color: palette.textPrimary }}>
                {row.displayName}
              </Text>
              <Text style={{ fontSize: 11.5, fontWeight: '700', color: row.verified ? palette.success : palette.warning }}>
                {row.verificationLabel}
              </Text>
            </View>
            <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 3 }}>
              {row.protocolFamily} • Status: {row.status} • Max:{' '}
              {row.maxVerifiedPowerW !== null ? `${row.maxVerifiedPowerW}W` : 'Unverified'}
            </Text>
            {row.incompatibilityReason && (
              <Text style={{ fontSize: 11.5, color: palette.textMuted, marginTop: 3 }}>
                {row.incompatibilityReason}
              </Text>
            )}
            <View style={{ marginTop: 8 }}>
              <AppButton
                title={`Select ${row.displayName}`}
                variant="outline"
                size="sm"
                loading={submitting}
                onPress={() => void handleSelectProtocol(row.protocolId)}
              />
            </View>
          </AppCard>
        </View>
      ))}

      <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginTop: 8, marginBottom: 8 }}>
        Safe Fallback History ({fallbackEvents.length})
      </Text>
      {fallbackEvents.length === 0 ? (
        <EmptyState
          title="No fallback events"
          description="Protocol downgrades and safe fallback transitions appear here."
        />
      ) : (
        fallbackEvents.map((ev) => (
          <View key={ev.id} style={{ marginBottom: 8 }}>
            <AppCard>
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: palette.textPrimary }}>
                {ev.previousProtocolId} → {ev.fallbackProtocolId} ({ev.approvedPowerW}W)
              </Text>
              <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>
                {ev.triggerReason}
              </Text>
            </AppCard>
          </View>
        ))
      )}
    </ScrollView>
  );
};
