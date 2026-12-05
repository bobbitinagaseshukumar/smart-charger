import React, { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { type RouteProp, useRoute } from '@react-navigation/native';
import {
  spacing,
  type DeviceFaultDto,
  type DeviceSafetyOverviewDto,
} from '@smart-switch/shared-types';
import { useMobileApp } from '../context/MobileAppContext';
import { mobileServices } from '../services/mobileServices';
import { AppButton, AppCard, AppInput, AppLoader, EmptyState, ErrorState } from '../components/MobileUI';
import type { AppStackParamList } from '../navigation/types';

export const DeviceSafetyScreen: React.FC = () => {
  const route = useRoute<RouteProp<AppStackParamList, 'DeviceSafety'>>();
  const { deviceId } = route.params;
  const { palette } = useMobileApp();
  const [overview, setOverview] = useState<DeviceSafetyOverviewDto | null>(null);
  const [faults, setFaults] = useState<DeviceFaultDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [physicalConfirmed, setPhysicalConfirmed] = useState(false);
  const [notes, setNotes] = useState('');

  const load = async () => {
    setLoading(true);
    setError(null);
    const [ovRes, fRes] = await Promise.all([
      mobileServices.monitoring.getDeviceSafetyOverview(deviceId),
      mobileServices.monitoring.listDeviceFaults(deviceId, { limit: 20 }),
    ]);
    setLoading(false);
    if (!ovRes.ok) {
      setError(ovRes.error.message);
      return;
    }
    setOverview(ovRes.data);
    if (fRes.ok) setFaults(fRes.data.items);
  };

  useEffect(() => {
    void load();
  }, [deviceId]);

  if (loading && !overview) return <AppLoader label="Evaluating safety state & sensors..." />;
  if (error || !overview) return <ErrorState message={error ?? 'Unable to load safety overview.'} onRetry={() => void load()} />;

  const stateColor =
    overview.overallState === 'SAFE'
      ? palette.success
      : overview.overallState === 'WARNING' || overview.overallState === 'UNAVAILABLE'
      ? palette.warning
      : palette.danger;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
    >
      <Text style={{ fontSize: 20, fontWeight: '800', color: palette.textPrimary, marginBottom: 4 }}>
        {overview.deviceName} Safety &amp; Protection
      </Text>
      <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 12 }}>
        Policy {overview.policyVersion} • Evaluated {new Date(overview.lastSafetyEvaluationAt).toLocaleString()}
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
          <Text style={{ fontSize: 16, fontWeight: '800', color: stateColor }}>
            Safety State: {overview.overallState}
          </Text>
          <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 4 }}>
            POWER_ON Allowed: {overview.chargingAllowed ? 'Yes' : 'Blocked'} • Lock:{' '}
            {overview.hardwareSafetyLocked ? 'ENGAGED' : 'Unlocked'} • Sensors:{' '}
            {!overview.sensorsAvailable ? 'Unavailable' : overview.sensorsFresh ? 'Valid & Fresh' : 'Stale'}
          </Text>
          <Text style={{ fontSize: 11, color: palette.textMuted, marginTop: 4 }}>
            {overview.safetyDisclaimer}
          </Text>
          {overview.blockReasons.map((r, i) => (
            <Text key={i} style={{ fontSize: 12, color: palette.danger, marginTop: 4 }}>
              • {r}
            </Text>
          ))}
        </AppCard>
      </View>

      <View style={{ marginBottom: 12 }}>
        <AppCard>
          <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary, marginBottom: 4 }}>
            Verified Limits &amp; Recovery Checklist
          </Text>
          <Text style={{ fontSize: 12, color: palette.textSecondary }}>
            Verified Limit:{' '}
            {overview.verifiedLimits.maxVerifiedPowerW !== null
              ? `${overview.verifiedLimits.maxVerifiedPowerW}W (${overview.verifiedLimits.limitingComponent ?? 'component'})`
              : 'Unverified (15W conservative USB baseline)'}
          </Text>
          <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>
            Thermal: Warn {overview.verifiedLimits.thermalWarningC}°C / Critical {overview.verifiedLimits.thermalCriticalC}°C
          </Text>
          {overview.recoveryEligibility.requiresPhysicalInspection && (
            <View style={{ marginTop: 8 }}>
              <AppButton
                size="sm"
                variant={physicalConfirmed ? 'primary' : 'outline'}
                title={
                  physicalConfirmed
                    ? '✓ Physical Inspection Confirmed'
                    : 'Confirm Physical Hardware Inspection'
                }
                onPress={() => setPhysicalConfirmed((v) => !v)}
              />
            </View>
          )}
          <AppInput
            label="Recovery Notes (Optional)"
            value={notes}
            onChangeText={setNotes}
            placeholder="Describe inspection findings..."
          />
          <AppButton
            title="Release Safety Lock"
            disabled={
              !overview.recoveryEligibility.eligible ||
              (overview.recoveryEligibility.requiresPhysicalInspection && !physicalConfirmed)
            }
            onPress={async () => {
              const res = await mobileServices.monitoring.requestSafetyRecovery(deviceId, {
                physicalInspectionConfirmed: physicalConfirmed,
                notes: notes.trim() || undefined,
              });
              setFeedback(
                res.ok
                  ? 'Safety lock released cleanly; charging remains OFF until a new validated request.'
                  : res.error.message
              );
              await load();
            }}
          />
        </AppCard>
      </View>

      <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
        Fault History ({faults.length})
      </Text>
      {faults.length === 0 ? (
        <EmptyState title="No fault records" description="Active and recovered faults appear here." />
      ) : (
        faults.map((f) => (
          <View key={f.id} style={{ marginBottom: 10 }}>
            <AppCard>
              <Text style={{ fontSize: 13, fontWeight: '700', color: f.status === 'ACTIVE' ? palette.danger : palette.textPrimary }}>
                {f.fault_code} • {f.severity.toUpperCase()} ({f.status})
              </Text>
              <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>
                {f.description}
              </Text>
              <Text style={{ fontSize: 11, color: palette.textMuted, marginTop: 4 }}>
                Shutdown ACK: {f.shutdown_ack_status ?? 'NOT_REQUIRED'} • Investigation: {f.investigation_status ?? 'OPEN'}
              </Text>
              {f.status === 'ACTIVE' && (
                <View style={{ marginTop: 8 }}>
                  <AppButton
                    size="sm"
                    variant="outline"
                    title="Acknowledge Fault"
                    onPress={async () => {
                      const res = await mobileServices.monitoring.acknowledgeFault(deviceId, f.id, {
                        investigationStatus: 'ACKNOWLEDGED',
                      });
                      setFeedback(
                        res.ok
                          ? `Acknowledged ${f.fault_code}; critical safety lock remains enforced.`
                          : res.error.message
                      );
                      await load();
                    }}
                  />
                </View>
              )}
            </AppCard>
          </View>
        ))
      )}
    </ScrollView>
  );
};
