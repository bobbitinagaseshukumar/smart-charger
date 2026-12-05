import React, { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Share, Text, View } from 'react-native';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  spacing,
  type DeviceFullDiagnosticsSnapshotDto,
  type DiagnosticRunSummaryDto,
  type DiagnosticStatus,
} from '@smart-switch/shared-types';
import {
  AppButton,
  AppCard,
  AppLoader,
  EmptyState,
  ErrorState,
} from '../components/MobileUI';
import { useMobileApp } from '../context/MobileAppContext';
import type { AppStackParamList } from '../navigation/types';
import { mobileServices } from '../services/mobileServices';

function statusColor(status: DiagnosticStatus): string {
  if (status === 'CRITICAL') return '#dc2626';
  if (status === 'DEGRADED' || status === 'WARNING') return '#d97706';
  if (status === 'HEALTHY') return '#059669';
  return '#64748b';
}

export const DeviceDiagnosticsScreen: React.FC<
  NativeStackScreenProps<AppStackParamList, 'DeviceDiagnostics'>
> = ({ route, navigation }) => {
  const { palette, selectedDevice } = useMobileApp();
  const deviceId = route.params?.deviceId ?? selectedDevice?.id;

  const [snapshot, setSnapshot] = useState<DeviceFullDiagnosticsSnapshotDto | null>(null);
  const [history, setHistory] = useState<DiagnosticRunSummaryDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = async () => {
    if (!deviceId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const [diagRes, histRes] = await Promise.all([
      mobileServices.monitoring.getDeviceDiagnosticsOverview(deviceId),
      mobileServices.monitoring.listDiagnosticHistory(deviceId, { page: 1, limit: 8 }),
    ]);
    setLoading(false);
    if (!diagRes.ok) {
      setError(diagRes.error.message);
      return;
    }
    setSnapshot(diagRes.data);
    if (histRes.ok) setHistory(histRes.data.items);
  };

  useEffect(() => {
    void load();
  }, [deviceId]);

  const handleRunDiagnostics = async () => {
    if (!deviceId || running) return;
    setRunning(true);
    setFeedback(null);
    const res = await mobileServices.monitoring.runDeviceDiagnostics(deviceId, {
      runType: 'MANUAL',
      idempotencyKey: `mob-run-${deviceId}-${Math.floor(Date.now() / 5000)}`,
    });
    setRunning(false);
    if (!res.ok) {
      setFeedback(res.error.message);
      return;
    }
    setSnapshot(res.data);
    setFeedback(`Diagnostic check complete (${res.data.overallStatus}).`);
    const histRes = await mobileServices.monitoring.listDiagnosticHistory(deviceId, {
      page: 1,
      limit: 8,
    });
    if (histRes.ok) setHistory(histRes.data.items);
  };

  const handleShareReport = async () => {
    if (!deviceId) return;
    const res = await mobileServices.monitoring.exportDiagnosticReportJson(deviceId);
    if (!res.ok) {
      setFeedback(res.error.message);
      return;
    }
    await Share.share({
      title: 'SMART SWITCH Diagnostic Report (Redacted)',
      message: JSON.stringify(res.data, null, 2),
    });
    setFeedback('Redacted diagnostic report prepared for sharing.');
  };

  if (!deviceId) {
    return (
      <EmptyState
        title="No Controller Selected"
        description="Select a registered Smart Charger controller to run diagnostics."
      />
    );
  }

  if (loading && !snapshot) {
    return <AppLoader label="Loading device diagnostics..." />;
  }

  if (error && !snapshot) {
    return <ErrorState message={error} onRetry={() => void load()} />;
  }

  if (!snapshot) return null;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.md }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
    >
      <AppCard>
        <Text style={{ fontSize: 12, color: palette.textSecondary }}>
          {snapshot.deviceName} ({snapshot.publicDeviceId})
        </Text>
        <Text
          style={{
            fontSize: 20,
            fontWeight: '700',
            color: statusColor(snapshot.overallStatus),
            marginTop: 4,
          }}
        >
          Status: {snapshot.overallStatus}
        </Text>
        <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 4 }}>
          Last Checked: {new Date(snapshot.lastCheckedAt).toLocaleString()}
        </Text>
        <Text style={{ fontSize: 11, color: '#b45309', marginTop: 8 }}>
          {snapshot.physicalSafetyDisclaimer}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
          <AppButton
            title={running ? 'Running...' : 'Run Full Diagnostic'}
            size="sm"
            loading={running}
            disabled={running}
            onPress={() => void handleRunDiagnostics()}
          />
          <AppButton
            title="Share Redacted Report"
            size="sm"
            variant="outline"
            onPress={() => void handleShareReport()}
          />
        </View>
        {feedback && (
          <Text style={{ fontSize: 12, color: palette.textPrimary, marginTop: 8 }}>{feedback}</Text>
        )}
      </AppCard>

      <AppCard>
        <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 6 }}>
          Connectivity &amp; Telemetry
        </Text>
        <Text style={{ fontSize: 13, color: palette.textSecondary }}>
          Connection: {snapshot.connectivity.connectionState} ({snapshot.connectivity.connectionStatus})
        </Text>
        <Text style={{ fontSize: 13, color: palette.textSecondary }}>
          Credentials: {snapshot.connectivity.credentialStatus} • Last Heartbeat:{' '}
          {snapshot.connectivity.lastHeartbeatAt ?? 'Unavailable'}
        </Text>
        <Text style={{ fontSize: 13, color: palette.textSecondary }}>
          Telemetry Freshness: {snapshot.telemetry.freshness} • Source:{' '}
          {snapshot.telemetry.measurementProvenance}
        </Text>
        <Text style={{ fontSize: 13, color: palette.textSecondary }}>
          V={snapshot.telemetry.voltageAvailable ? `${snapshot.telemetry.voltageV}V` : 'Unavailable'} |
          I={snapshot.telemetry.currentAvailable ? `${snapshot.telemetry.currentA}A` : 'Unavailable'} |
          T={snapshot.telemetry.chargerTempAvailable ? `${snapshot.telemetry.chargerTempC}°C` : 'Unavailable'}
        </Text>
      </AppCard>

      <AppCard>
        <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 6 }}>
          Charging, Safety &amp; USB-C Compatibility
        </Text>
        <Text style={{ fontSize: 13, color: palette.textSecondary }}>
          Relay State: {snapshot.chargingOperation.relayState} • Last Command:{' '}
          {snapshot.chargingOperation.lastCommandStatus ?? 'None'}
        </Text>
        <Text style={{ fontSize: 13, color: palette.textSecondary }}>
          Safety Lock: {snapshot.safetyAndFaults.safetyLocked ? 'ACTIVE' : 'None'} • Critical Faults:{' '}
          {snapshot.safetyAndFaults.activeCriticalFaultCount}
        </Text>
        <Text style={{ fontSize: 13, color: palette.textSecondary }}>
          USB-C Protocol: {snapshot.usbPdCompatibility.verifiedProtocol ?? 'Unverified'} (Reported:{' '}
          {snapshot.usbPdCompatibility.reportedProtocol ?? 'N/A'}) • Max:{' '}
          {snapshot.usbPdCompatibility.verifiedMaxPowerW ?? 'N/A'}W
        </Text>
      </AppCard>

      <AppCard>
        <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 6 }}>
          Troubleshooting Recommendations ({snapshot.recommendations.length})
        </Text>
        {snapshot.recommendations.length === 0 ? (
          <Text style={{ fontSize: 13, color: palette.textSecondary }}>
            No abnormal issues detected by software checks.
          </Text>
        ) : (
          snapshot.recommendations.map((rec) => (
            <View
              key={rec.findingCode}
              style={{
                borderTopWidth: 1,
                borderTopColor: '#e2e8f0',
                paddingTop: 8,
                marginTop: 8,
              }}
            >
              <Text style={{ fontWeight: '700', fontSize: 13, color: statusColor(rec.severity) }}>
                {rec.title} ({rec.severity})
              </Text>
              <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>
                {rec.explanation}
              </Text>
              {rec.professionalInspectionRequired && (
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#dc2626', marginTop: 2 }}>
                  Physical hardware inspection required.
                </Text>
              )}
              {rec.steps.map((step) => (
                <Text key={step} style={{ fontSize: 12, color: palette.textPrimary, marginTop: 2 }}>
                  • {step}
                </Text>
              ))}
            </View>
          ))
        )}
        <View style={{ marginTop: 12 }}>
          <AppButton
            title="Contact Support with Diagnostics"
            size="sm"
            variant="outline"
            onPress={() => navigation.navigate('CreateSupportTicket')}
          />
        </View>
      </AppCard>

      <AppCard>
        <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 6 }}>
          Diagnostic Run History
        </Text>
        {history.length === 0 ? (
          <Text style={{ fontSize: 12, color: palette.textSecondary }}>
            No persisted diagnostic runs yet.
          </Text>
        ) : (
          history.map((run) => (
            <Text key={run.id} style={{ fontSize: 12, color: palette.textSecondary, marginTop: 4 }}>
              {new Date(run.completedAt).toLocaleString()} — {run.overallStatus} ({run.findingsCount}{' '}
              findings)
            </Text>
          ))
        )}
      </AppCard>
    </ScrollView>
  );
};
