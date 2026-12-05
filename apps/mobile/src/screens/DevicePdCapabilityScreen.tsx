import React, { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { type RouteProp, useRoute } from '@react-navigation/native';
import {
  spacing,
  type DeviceUsbPdCapabilityOverviewDto,
  type UsbPdNegotiationEventDto,
} from '@smart-switch/shared-types';
import { useMobileApp } from '../context/MobileAppContext';
import { mobileServices } from '../services/mobileServices';
import { AppButton, AppCard, AppInput, AppLoader, EmptyState, ErrorState } from '../components/MobileUI';
import type { AppStackParamList } from '../navigation/types';

export const DevicePdCapabilityScreen: React.FC = () => {
  const route = useRoute<RouteProp<AppStackParamList, 'DevicePdCapability'>>();
  const { deviceId } = route.params;
  const { palette } = useMobileApp();
  const [overview, setOverview] = useState<DeviceUsbPdCapabilityOverviewDto | null>(null);
  const [events, setEvents] = useState<UsbPdNegotiationEventDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reqWatts, setReqWatts] = useState('65');
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const [ovRes, histRes] = await Promise.all([
      mobileServices.charging.getDeviceCapabilities(deviceId),
      mobileServices.charging.listNegotiationHistory(deviceId, { limit: 15 }),
    ]);
    setLoading(false);
    if (!ovRes.ok) {
      setError(ovRes.error.message);
      return;
    }
    setOverview(ovRes.data);
    if (histRes.ok) setEvents(histRes.data.items);
  };

  useEffect(() => {
    void load();
  }, [deviceId]);

  if (loading && !overview) return <AppLoader label="Loading USB-C PD capabilities..." />;
  if (error || !overview) return <ErrorState message={error ?? 'Unable to load USB-PD capabilities.'} onRetry={() => void load()} />;

  const { powers, cable, pps, epr, limitExplanation } = overview;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
    >
      <Text style={{ fontSize: 20, fontWeight: '800', color: palette.textPrimary, marginBottom: 4 }}>
        {overview.deviceName} USB-PD
      </Text>
      <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 12 }}>
        {overview.usbPdGeneration} • {overview.negotiationState} • {overview.verificationStatus}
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
            Verified vs Negotiated vs Measured Power
          </Text>
          <Text style={{ fontSize: 12, color: palette.textSecondary }}>
            Verified Ceiling:{' '}
            {powers.maxVerifiedW !== null ? `${powers.maxVerifiedW}W` : `${powers.conservativeAllowedW}W Baseline`} ({limitExplanation.limitingComponent})
          </Text>
          <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>
            Negotiated Contract:{' '}
            {powers.negotiatedContractW !== null
              ? `${powers.negotiatedContractW}W (${overview.activeContract?.voltageV ?? '—'}V × ${overview.activeContract?.currentA ?? '—'}A)`
              : 'No Active Contract'}
          </Text>
          <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>
            Hardware Measured: {powers.hardwareMeasuredW !== null ? `${powers.hardwareMeasuredW}W` : 'Unavailable'}
          </Text>
          <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>
            Cable E-Marker: {cable.emarkerVerified ? `Verified (${cable.maxCurrentA ?? '—'}A)` : 'Unverified (3A / 60W cap)'}
          </Text>
          <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>
            PPS: {pps.statusLabel} • EPR (240W): {epr.statusLabel}
          </Text>
        </AppCard>
      </View>

      <View style={{ marginBottom: 12 }}>
        <AppCard>
          <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary, marginBottom: 6 }}>
            Request Power Ceiling
          </Text>
          <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 8 }}>
            {limitExplanation.explanation}
          </Text>
          <AppInput
            label="Requested Watts"
            keyboardType="numeric"
            value={reqWatts}
            onChangeText={setReqWatts}
          />
          <AppButton
            title="Apply Allowed Power Target"
            onPress={async () => {
              const res = await mobileServices.charging.requestPowerTarget(deviceId, {
                requestedPowerW: Number(reqWatts) || 15,
              });
              setFeedback(res.ok ? res.data.explanation.explanation : res.error.message);
              await load();
            }}
          />
        </AppCard>
      </View>

      <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
        Negotiation Events ({events.length})
      </Text>
      {events.length === 0 ? (
        <EmptyState title="No USB-PD events recorded" description="Negotiation transitions appear here." />
      ) : (
        events.map((ev) => (
          <View key={ev.id} style={{ marginBottom: 8 }}>
            <AppCard>
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: palette.textPrimary }}>
                {ev.fromState} → {ev.toState} ({ev.eventType})
              </Text>
              <Text style={{ fontSize: 11.5, color: palette.textSecondary, marginTop: 2 }}>
                Approved: {ev.approvedPowerW !== null ? `${ev.approvedPowerW}W` : '—'} • {new Date(ev.createdAt).toLocaleString()}
              </Text>
            </AppCard>
          </View>
        ))
      )}
    </ScrollView>
  );
};
