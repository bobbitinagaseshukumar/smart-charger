import React, { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { type RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  spacing,
  type FirmwareUpdateCheckDto,
  type FirmwareUpdateJobDto,
} from '@smart-switch/shared-types';
import { useMobileApp } from '../context/MobileAppContext';
import { mobileServices } from '../services/mobileServices';
import { AppButton, AppCard, AppLoader, ConfirmationDialog, EmptyState, ErrorState } from '../components/MobileUI';
import type { AppStackParamList } from '../navigation/types';

export const DeviceFirmwareScreen: React.FC = () => {
  const route = useRoute<RouteProp<AppStackParamList, 'DeviceFirmware'>>();
  const nav = useNavigation<NativeStackNavigationProp<AppStackParamList>>();
  const { palette } = useMobileApp();
  const { deviceId } = route.params;
  const [check, setCheck] = useState<FirmwareUpdateCheckDto | null>(null);
  const [history, setHistory] = useState<FirmwareUpdateJobDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmMethod, setConfirmMethod] = useState<'wifi' | 'ble' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const [cRes, hRes] = await Promise.all([
      mobileServices.firmware.checkDeviceUpdate(deviceId),
      mobileServices.firmware.getDeviceFirmwareHistory(deviceId),
    ]);
    setLoading(false);
    if (!cRes.ok) {
      setError(cRes.error.message);
      return;
    }
    setCheck(cRes.data);
    if (hRes.ok) setHistory(hRes.data);
  };

  useEffect(() => {
    void load();
  }, [deviceId]);

  const startUpdate = async (method: 'wifi' | 'ble') => {
    setConfirmMethod(null);
    if (!check?.compatibleRelease) return;
    const res = await mobileServices.firmware.startDeviceUpdate(deviceId, {
      releaseId: check.compatibleRelease.id,
      method,
      idempotencyKey: `mob-${deviceId.slice(0, 8)}-${check.compatibleRelease.id.slice(0, 8)}-${Date.now()}`,
    });
    setNotice(res.ok ? res.data.note : res.error.message);
    await load();
  };

  if (loading && !check) return <AppLoader label="Checking firmware & bootloader..." />;
  if (error || !check) return <ErrorState message={error ?? 'Unable to load firmware status.'} onRetry={() => void load()} />;

  const activeJob = history.find((j) =>
    ['pending', 'downloading', 'verifying', 'transferring', 'installing', 'rebooting', 'verifying_installation'].includes(j.status)
  );
  const latestRecoveryJob = history.find(
    (j) => j.status === 'failed' || j.status === 'recovery_required'
  );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
    >
      <Text style={{ fontSize: 20, fontWeight: '800', color: palette.textPrimary, marginBottom: 4 }}>
        {check.deviceName} Firmware
      </Text>
      <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 12 }}>
        Model: {check.hardwareModel} • Current: {check.currentFirmwareVersion ?? 'Unknown'} • Bootloader: {check.bootloaderVersion ?? 'Unreported'}
      </Text>

      {notice && (
        <View style={{ marginBottom: 10 }}>
          <AppCard>
            <Text style={{ fontSize: 12, color: palette.textSecondary }}>{notice}</Text>
          </AppCard>
        </View>
      )}

      <View style={{ marginBottom: 12 }}>
        <AppCard>
          <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary, marginBottom: 6 }}>
            Hardware OTA Capabilities
          </Text>
          <Text style={{ fontSize: 12, color: palette.textSecondary }}>
            OTA Supported: {check.otaSupported ? 'Yes' : 'No'} • Transport: {check.otaTransport.toUpperCase()} • Rollback: {check.rollbackSupported ? 'A/B Partition' : 'None'}
          </Text>
          <Text style={{ fontSize: 11, color: palette.textMuted, marginTop: 4 }}>
            Flash: {check.flashSizeKb ? `${check.flashSizeKb} KB` : 'Unreported'}
            {check.lastFirmwareCheckAt ? ` • Checked: ${new Date(check.lastFirmwareCheckAt).toLocaleString()}` : ''}
          </Text>
          <Text style={{ fontSize: 11, color: palette.textMuted, marginTop: 4 }}>{check.architectureNote}</Text>

          {check.compatibilityReasons && check.compatibilityReasons.length > 0 && !check.updateAvailable && (
            <View style={{ marginTop: 8 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: palette.textPrimary }}>
                Compatibility Notes:
              </Text>
              {check.compatibilityReasons.map((r, i) => (
                <Text key={i} style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>
                  • {r}
                </Text>
              ))}
            </View>
          )}

          {latestRecoveryJob && !activeJob && !check.rollbackSupported && (
            <Text style={{ fontSize: 12, color: palette.warning, marginTop: 8 }}>
              Last update ({latestRecoveryJob.status.toUpperCase()}) requires manual recovery inspection because hardware rollback is unavailable.
            </Text>
          )}

          {check.safetyBlockReasons.length > 0 && (
            <View style={{ marginTop: 8 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: palette.danger }}>
                Update Requirements / Blocks:
              </Text>
              {check.safetyBlockReasons.map((r, i) => (
                <Text key={i} style={{ fontSize: 12, color: palette.danger, marginTop: 2 }}>
                  • {r}
                </Text>
              ))}
            </View>
          )}
        </AppCard>
      </View>

      {check.updateAvailable && check.compatibleRelease ? (
        <View style={{ marginBottom: 12 }}>
          <AppCard>
            <Text style={{ fontSize: 16, fontWeight: '800', color: palette.accent }}>
              Compatible Update: v{check.compatibleRelease.version} ({check.compatibleRelease.releaseChannel.toUpperCase()})
              {check.compatibleRelease.isMandatory ? ' • MANDATORY' : ''}
            </Text>
            <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 4 }}>
              {check.compatibleRelease.releaseNotes}
            </Text>
            <Text style={{ fontSize: 11, color: palette.textMuted, marginTop: 4, marginBottom: 10 }}>
              SHA-256: {check.compatibleRelease.checksumSha256.slice(0, 16)}... • Size: {check.compatibleRelease.fileSizeBytes} bytes
            </Text>
            <View style={{ gap: 8 }}>
              <AppButton
                title="Start Wi-Fi Cloud OTA"
                disabled={!check.safetyReady || Boolean(activeJob) || !check.compatibleRelease.supportsWifiOta}
                onPress={() => setConfirmMethod('wifi')}
              />
              <AppButton
                title="Prepare Signed BLE Transfer"
                variant="outline"
                disabled={!check.safetyReady || Boolean(activeJob) || !check.compatibleRelease.supportsBleOta}
                onPress={() => setConfirmMethod('ble')}
              />
            </View>
          </AppCard>
        </View>
      ) : (
        <View style={{ marginBottom: 12 }}>
          <EmptyState title="No Update Eligible" description={check.eligibilityReason} />
        </View>
      )}

      {activeJob && (
        <View style={{ marginBottom: 12 }}>
          <AppCard>
            <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary }}>
              {activeJob.currentPhaseLabel ?? `Active Job: ${activeJob.status.toUpperCase()}`}
              {activeJob.progressPercent > 0 ? ` (${activeJob.progressPercent}%)` : ''}
            </Text>
            <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 8 }}>
              Maintain stable mains power and keep BLE proximity if transferring locally.
            </Text>
            <AppButton
              title="Cancel Update"
              size="sm"
              variant="danger"
              onPress={async () => {
                await mobileServices.firmware.cancelUpdateJob(deviceId, activeJob.id, 'Cancelled from mobile app');
                await load();
              }}
            />
          </AppCard>
        </View>
      )}

      <AppButton
        title={`View Update History (${history.length})`}
        variant="outline"
        onPress={() => nav.navigate('FirmwareHistory', { deviceId })}
      />

      <ConfirmationDialog
        visible={Boolean(confirmMethod)}
        title="Start Authenticated Firmware Update?"
        message={
          confirmMethod === 'ble'
            ? 'Keep your phone within 2 meters of the SMART SWITCH and maintain steady wall power during chunked BLE transfer.'
            : 'Keep wall outlet power connected until controller verification and reboot finish.'
        }
        confirmLabel="Confirm & Start"
        onCancel={() => setConfirmMethod(null)}
        onConfirm={() => {
          if (confirmMethod) void startUpdate(confirmMethod);
        }}
      />
    </ScrollView>
  );
};

export const FirmwareHistoryScreen: React.FC = () => {
  const route = useRoute<RouteProp<AppStackParamList, 'FirmwareHistory'>>();
  const { palette } = useMobileApp();
  const [items, setItems] = useState<FirmwareUpdateJobDto[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const res = route.params?.deviceId
      ? await mobileServices.firmware.getDeviceFirmwareHistory(route.params.deviceId)
      : await mobileServices.firmware.listAllFirmwareHistory();
    setLoading(false);
    if (res.ok) setItems(res.data);
  };

  useEffect(() => {
    void load();
  }, [route.params?.deviceId]);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
    >
      <Text style={{ fontSize: 20, fontWeight: '800', color: palette.textPrimary, marginBottom: 12 }}>
        Firmware Update History
      </Text>
      {loading && items.length === 0 ? (
        <AppLoader label="Loading update history..." />
      ) : items.length === 0 ? (
        <EmptyState title="No firmware history" description="Recorded firmware update attempts will appear here." />
      ) : (
        items.map((j) => (
          <View key={j.id} style={{ marginBottom: 10 }}>
            <AppCard>
              <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary }}>
                {j.previousVersion ?? '—'} → v{j.targetVersion} ({j.updateMethod.toUpperCase()})
              </Text>
              <Text style={{ fontSize: 12, color: palette.accent, marginTop: 2 }}>
                Status: {j.status.toUpperCase()} • {j.controllerAcknowledged ? 'Controller Verified' : 'Unconfirmed'}
              </Text>
              {j.failureReason && (
                <Text style={{ fontSize: 12, color: palette.danger, marginTop: 4 }}>{j.failureReason}</Text>
              )}
              <Text style={{ fontSize: 11, color: palette.textMuted, marginTop: 4 }}>
                {new Date(j.startedAt).toLocaleString()}
              </Text>
            </AppCard>
          </View>
        ))
      )}
    </ScrollView>
  );
};
