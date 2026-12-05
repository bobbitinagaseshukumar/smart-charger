import React, { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  formatBatterySourceLabel,
  formatChargingProtocolLabel,
  formatTargetDeviceCategoryLabel,
  spacing,
  TARGET_DEVICE_CATEGORY_OPTIONS,
  type ChargingMode,
  type DeviceDetailBundle,
  type DeviceRoom,
  type TargetDeviceCategory,
} from '@smart-switch/shared-types';
import { useMobileApp } from '../../../context/MobileAppContext';
import { mobileServices } from '../../../services/mobileServices';
import {
  AppButton,
  AppCard,
  AppInput,
  AppLoader,
  ConfirmationDialog,
  EmptyState,
  ErrorState,
} from '../../../components/MobileUI';
import type { AppStackParamList } from '../../../navigation/types';
import { useDeviceList } from '../hooks/useDeviceList';
import { deviceApi } from '../services/deviceApi';
import { pairingApi } from '../services/pairingApi';
import { deviceProvisioning } from '../services/deviceProvisioning';
import {
  DeviceCard,
  DeviceConnectionBadge,
  DeviceInformation,
  PairingStatus,
} from '../components/OnboardingComponents';
import type { DeviceOwnershipHistoryItem, PairingProgressState } from '../types/deviceOnboarding';

export const DeviceListScreen: React.FC = () => {
  const nav = useNavigation<NativeStackNavigationProp<AppStackParamList>>();
  const { palette } = useMobileApp();
  const {
    devices,
    totalCount,
    selectedDevice,
    selectDevice,
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    roomFilter,
    setRoomFilter,
    sortBy,
    setSortBy,
    loading,
    error,
    refresh,
  } = useDeviceList();

  const [rooms, setRooms] = useState<DeviceRoom[]>([]);

  useEffect(() => {
    void mobileServices.device.listRooms().then((res) => {
      if (res.ok) setRooms(res.data);
    });
  }, [totalCount]);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
      refreshControl={
        <RefreshControl
          refreshing={loading}
          onRefresh={() => {
            void refresh();
            void mobileServices.device.listRooms().then((r) => {
              if (r.ok) setRooms(r.data);
            });
          }}
        />
      }
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 8 }}>
        <Text style={{ fontSize: 22, fontWeight: '800', color: palette.textPrimary }}>
          My Devices ({totalCount})
        </Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <AppButton title="Rooms" variant="outline" size="sm" onPress={() => nav.navigate('DeviceRooms')} />
          <AppButton title="+ Add" size="sm" onPress={() => nav.navigate('AddDevice')} />
        </View>
      </View>

      <AppInput
        label="Search Devices"
        placeholder="Name, sw_ ID, model, room..."
        value={searchQuery}
        onChangeText={setSearchQuery}
      />

      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
        {(['ALL', 'ONLINE', 'OFFLINE'] as const).map((f) => (
          <AppButton
            key={f}
            title={f}
            size="sm"
            variant={statusFilter === f ? 'primary' : 'outline'}
            onPress={() => setStatusFilter(f)}
          />
        ))}
        <AppButton
          title={sortBy === 'name_asc' ? 'Sort: A-Z' : sortBy === 'last_seen' ? 'Sort: Seen' : 'Sort: Newest'}
          size="sm"
          variant="secondary"
          onPress={() =>
            setSortBy((s) => (s === 'newest' ? 'name_asc' : s === 'name_asc' ? 'last_seen' : 'newest'))
          }
        />
      </View>

      {rooms.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <AppButton
              title="All Rooms"
              size="sm"
              variant={roomFilter === 'ALL' ? 'primary' : 'outline'}
              onPress={() => setRoomFilter('ALL')}
            />
            {rooms.map((r) => (
              <AppButton
                key={r.id}
                title={r.name}
                size="sm"
                variant={roomFilter === r.id ? 'primary' : 'outline'}
                onPress={() => setRoomFilter(r.id)}
              />
            ))}
          </View>
        </ScrollView>
      )}

      {error && <ErrorState message={error.message} code={error.code} onRetry={() => void refresh()} />}

      {devices.length === 0 ? (
        <EmptyState
          title={totalCount === 0 ? 'No registered devices' : 'No matching devices'}
          description={
            totalCount === 0
              ? 'Scan a SMART SWITCH QR code or discover via Bluetooth to add your first controller.'
              : 'Adjust your search query, room, or connectivity filter.'
          }
          actionTitle={totalCount === 0 ? 'Add SMART SWITCH' : undefined}
          onAction={totalCount === 0 ? () => nav.navigate('AddDevice') : undefined}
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

export const DevicePairingScreen: React.FC<
  NativeStackScreenProps<AppStackParamList, 'DevicePairing'>
> = ({ route, navigation }) => {
  const { palette, refreshDashboard } = useMobileApp();
  const [deviceProof, setDeviceProof] = useState('');
  const [friendlyName, setFriendlyName] = useState('');
  const [progress, setProgress] = useState<PairingProgressState>({
    sessionId: route.params.sessionId,
    publicDeviceId: route.params.publicDeviceId,
    bleChallengeToken: route.params.bleChallengeToken,
    step: 'SESSION_CREATED',
    message: 'Enter or receive the hardware BLE challenge response to confirm physical control.',
    error: null,
    expiresAt: null,
  });
  const [busy, setBusy] = useState(false);

  const handleComplete = async () => {
    setBusy(true);
    const verifyRes = await pairingApi.verifyBle(route.params.sessionId, deviceProof.trim());
    if (!verifyRes.ok) {
      setBusy(false);
      setProgress((p) => ({ ...p, step: 'FAILED', error: verifyRes.error.message }));
      return;
    }

    const completeRes = await pairingApi.completeSession(route.params.sessionId, {
      device_proof: deviceProof.trim(),
      device_name: friendlyName.trim() || undefined,
    });
    setBusy(false);

    if (!completeRes.ok) {
      setProgress((p) => ({ ...p, step: 'FAILED', error: completeRes.error.message }));
      return;
    }

    setProgress((p) => ({
      ...p,
      step: 'COMPLETED',
      error: null,
      message: `Paired ${completeRes.data.device.name}. Proceed to Wi-Fi setup if needed.`,
    }));
    await refreshDashboard();
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      <Text style={{ fontSize: 22, fontWeight: '800', color: palette.textPrimary, marginBottom: 12 }}>
        Device Identity Verification
      </Text>

      <PairingStatus state={progress} />

      <AppCard>
        <AppInput
          label="Friendly Device Name"
          placeholder="e.g., Study Room Charger"
          value={friendlyName}
          onChangeText={setFriendlyName}
        />
        <AppInput
          label="Hardware Challenge Proof (HMAC)"
          placeholder="Supplied by authenticated BLE hardware response"
          value={deviceProof}
          onChangeText={setDeviceProof}
        />
        <View style={{ gap: 10 }}>
          <AppButton title="Verify & Complete Pairing" loading={busy} onPress={() => void handleComplete()} />
          <AppButton
            title="Proceed to Wi-Fi Setup"
            variant="outline"
            onPress={() =>
              navigation.navigate('WifiProvisioning', {
                deviceName: friendlyName || route.params.publicDeviceId,
                sessionId: route.params.sessionId,
              })
            }
          />
          <AppButton
            title="Cancel Pairing"
            variant="danger"
            onPress={async () => {
              await deviceProvisioning.abortAndCleanup(route.params.sessionId);
              navigation.goBack();
            }}
          />
        </View>
      </AppCard>
    </ScrollView>
  );
};

export const OwnershipDeviceDetailsScreen: React.FC<
  NativeStackScreenProps<AppStackParamList, 'DeviceDetails'>
> = ({ route, navigation }) => {
  const { palette, user, refreshDashboard } = useMobileApp();
  const [detail, setDetail] = useState<DeviceDetailBundle | null>(null);
  const [rooms, setRooms] = useState<DeviceRoom[]>([]);
  const [rename, setRename] = useState('');
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [transferEmail, setTransferEmail] = useState('');
  const [transferProof, setTransferProof] = useState('');
  const [history, setHistory] = useState<DeviceOwnershipHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  const [newCategory, setNewCategory] = useState<TargetDeviceCategory>('smartphone');
  const [newTargetName, setNewTargetName] = useState('');
  const [newManufacturer, setNewManufacturer] = useState('');
  const [newModel, setNewModel] = useState('');
  const [newPreferredMode, setNewPreferredMode] = useState<ChargingMode>('DURATION');
  const [savingProfile, setSavingProfile] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    const [res, histRes, roomsRes] = await Promise.all([
      mobileServices.device.getDeviceDetail(route.params.deviceId),
      deviceApi.getPairingHistory(route.params.deviceId),
      mobileServices.device.listRooms(),
    ]);
    setLoading(false);

    if (res.ok) {
      setDetail(res.data);
      setRename(res.data.device.name);
      setSelectedRoomId(res.data.device.roomId ?? null);
    } else {
      setError(res.error.message);
    }
    if (histRes.ok) {
      setHistory(histRes.data.ownershipEvents);
    }
    if (roomsRes.ok) {
      setRooms(roomsRes.data);
    }
  };

  useEffect(() => {
    void load();
  }, [route.params.deviceId]);

  if (loading) return <AppLoader label="Loading device, telemetry & history..." />;
  if (error || !detail) return <ErrorState message={error ?? 'Not found'} onRetry={() => void load()} />;

  const { device, rule, health, latestTelemetry, commands = [], activity = [] } = detail;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      <AppCard>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 20, fontWeight: '800', color: palette.textPrimary }}>
              {device.name}
            </Text>
            <Text style={{ fontSize: 12, color: palette.textMuted }}>
              Owner: {user?.email ?? 'Authenticated Owner'}
            </Text>
          </View>
          <DeviceConnectionBadge relayState={device.relayState} isOnline={device.isOnline} />
        </View>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
          <AppButton
            title="Refresh Status"
            size="sm"
            variant="outline"
            onPress={async () => {
              const res = await mobileServices.device.refreshDeviceStatus(device.id);
              setFeedback(res.ok ? res.data.message : res.error.message);
              void load();
            }}
          />
          <AppButton
            title="Retry Cloud Sync"
            size="sm"
            variant="outline"
            onPress={async () => {
              const res = await mobileServices.device.reconcileDeviceCloud(device.id);
              setFeedback(res.ok ? 'Cloud reconciliation triggered.' : res.error.message);
              void load();
            }}
          />
          <AppButton
            title="Firmware & OTA"
            size="sm"
            variant="outline"
            onPress={() => navigation.navigate('DeviceFirmware', { deviceId: device.id })}
          />
          <AppButton
            title="Diagnostics"
            size="sm"
            variant="outline"
            onPress={() => navigation.navigate('DeviceDiagnostics', { deviceId: device.id })}
          />
        </View>
      </AppCard>

      <DeviceInformation device={device} />

      {/* Target Device Battery vs Hardware Electrical Telemetry */}
      <AppCard>
        <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
          Charging &amp; Sensor Telemetry
        </Text>
        <Text style={{ fontSize: 12, color: palette.textSecondary, marginBottom: 4 }}>
          {latestTelemetry?.batteryPercentage !== null && latestTelemetry?.batteryPercentage !== undefined
            ? `Device battery: ${latestTelemetry.batteryPercentage}%${latestTelemetry.isStale ? ' (Stale)' : ''}`
            : 'Device battery unavailable'}
          {' '}• Source:{' '}
          {formatBatterySourceLabel(
            latestTelemetry?.source ?? device.latestBatterySource ?? 'UNAVAILABLE'
          )}
        </Text>
        {latestTelemetry?.reportedAt && (
          <Text style={{ fontSize: 11.5, color: palette.textMuted, marginBottom: 4 }}>
            Last updated: {new Date(latestTelemetry.reportedAt).toLocaleString()}
          </Text>
        )}
        {rule && (
          <Text style={{ fontSize: 12, color: palette.textSecondary, marginBottom: 4 }}>
            Automation Mode: {rule.mode} ({rule.startPercent}% – {rule.stopPercent}%)
          </Text>
        )}
        <Text style={{ fontSize: 12, color: palette.textSecondary }}>
          Electrical Measurements — Voltage:{' '}
          {health?.metrics.outputVoltage.available
            ? `${health.metrics.outputVoltage.value} ${health.metrics.outputVoltage.unit}`
            : 'Unavailable'}{' '}
          • Current:{' '}
          {health?.metrics.outputCurrent.available
            ? `${health.metrics.outputCurrent.value} ${health.metrics.outputCurrent.unit}`
            : 'Unavailable'}
        </Text>
      </AppCard>

      {/* Connected Target Devices & USB Capabilities (1 Active) */}
      <AppCard>
        <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 4 }}>
          USB Capabilities &amp; Target Devices (1 Active)
        </Text>
        <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 8 }}>
          Protocol: {device.chargingCapability?.connectorType ?? 'UNKNOWN'} •{' '}
          {formatChargingProtocolLabel(device.chargingCapability?.detectedProtocol)}
        </Text>
        <Text style={{ fontSize: 12, color: palette.textSecondary, marginBottom: 8 }}>
          Negotiated:{' '}
          {device.chargingCapability?.negotiatedPowerW !== null &&
          device.chargingCapability?.negotiatedPowerW !== undefined
            ? `${device.chargingCapability.negotiatedPowerW}W`
            : 'Unknown'}{' '}
          • Max Verified Capability:{' '}
          {device.chargingCapability?.maxVerifiedPowerW !== null &&
          device.chargingCapability?.maxVerifiedPowerW !== undefined
            ? `${device.chargingCapability.maxVerifiedPowerW}W`
            : 'Unknown'}
        </Text>

        {(detail.targetProfiles ?? []).length === 0 ? (
          <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 10 }}>
            No target device profiles saved yet. Add a smartphone, laptop, tablet, earbuds, smartwatch, or generic USB device below.
          </Text>
        ) : (
          (detail.targetProfiles ?? []).map((tp) => (
            <View
              key={tp.id}
              style={{
                padding: 10,
                borderRadius: 8,
                marginBottom: 8,
                borderWidth: 1,
                borderColor: tp.isActive ? palette.accent : palette.border,
              }}
            >
              <Text style={{ fontSize: 13.5, fontWeight: '700', color: palette.textPrimary }}>
                {tp.displayName} ({formatTargetDeviceCategoryLabel(tp.category)})
                {tp.isActive ? ' • ACTIVE' : ''}
              </Text>
              <Text style={{ fontSize: 11.5, color: palette.textMuted, marginTop: 2 }}>
                {tp.manufacturer || tp.model
                  ? `${tp.manufacturer ?? ''} ${tp.model ?? ''}`.trim()
                  : 'Unidentified / Unknown Model'}{' '}
                • Mode: {tp.preferredMode} ({tp.durationMinutes}m)
              </Text>
              <Text style={{ fontSize: 11.5, color: palette.textSecondary, marginTop: 2 }}>
                Battery Telemetry:{' '}
                {tp.batteryTelemetryAvailable
                  ? `Available (${formatBatterySourceLabel(tp.batteryTelemetrySource)})`
                  : 'Unavailable (thresholds disabled)'}
              </Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                {!tp.isActive && (
                  <AppButton
                    title={device.relayState === 'ON' ? 'Stop & Switch Target' : 'Set Active Target'}
                    size="sm"
                    variant="outline"
                    onPress={async () => {
                      const res = await mobileServices.device.activateTargetProfile(device.id, tp.id, {
                        stopActiveCharging: device.relayState === 'ON',
                      });
                      setFeedback(res.ok ? res.data.message : res.error.message);
                      if (res.ok) await Promise.all([load(), refreshDashboard()]);
                    }}
                  />
                )}
                <AppButton
                  title="Archive"
                  size="sm"
                  variant="outline"
                  disabled={tp.isActive && device.relayState === 'ON'}
                  onPress={async () => {
                    const res = await mobileServices.device.archiveTargetProfile(device.id, tp.id);
                    setFeedback(
                      res.ok
                        ? `Archived ${tp.displayName}; history preserved.`
                        : res.error.message
                    );
                    if (res.ok) await load();
                  }}
                />
              </View>
            </View>
          ))
        )}

        <Text style={{ fontSize: 13, fontWeight: '700', color: palette.textPrimary, marginTop: 8, marginBottom: 6 }}>
          Add Target Device Profile
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
          {TARGET_DEVICE_CATEGORY_OPTIONS.map((opt) => (
            <AppButton
              key={opt.value}
              title={opt.label}
              size="sm"
              variant={newCategory === opt.value ? 'primary' : 'outline'}
              onPress={() => setNewCategory(opt.value)}
            />
          ))}
        </View>
        <AppInput
          label="Display Name (Optional)"
          placeholder="e.g., Laptop or Unknown USB Device"
          value={newTargetName}
          onChangeText={setNewTargetName}
        />
        <AppInput
          label="Manufacturer (Optional)"
          placeholder="Leave blank if unknown"
          value={newManufacturer}
          onChangeText={setNewManufacturer}
        />
        <AppInput
          label="Model (Optional)"
          placeholder="Leave blank if unknown"
          value={newModel}
          onChangeText={setNewModel}
        />
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
          {(['DURATION', 'MANUAL_OFF', 'SCHEDULE'] as const).map((m) => (
            <AppButton
              key={m}
              title={m === 'DURATION' ? 'Timed Duration' : m === 'MANUAL_OFF' ? 'Manual OFF' : 'Schedule'}
              size="sm"
              variant={newPreferredMode === m ? 'primary' : 'outline'}
              onPress={() => setNewPreferredMode(m)}
            />
          ))}
        </View>
        <AppButton
          title={savingProfile ? 'Saving...' : 'Save Target Profile'}
          disabled={savingProfile}
          onPress={async () => {
            setSavingProfile(true);
            const res = await mobileServices.device.createTargetProfile(device.id, {
              category: newCategory,
              displayName: newTargetName.trim() || undefined,
              manufacturer: newManufacturer.trim() || null,
              model: newModel.trim() || null,
              preferredMode: newPreferredMode,
              durationMinutes: 60,
              activateNow: false,
            });
            setSavingProfile(false);
            if (res.ok) {
              setNewTargetName('');
              setNewManufacturer('');
              setNewModel('');
              setFeedback(`Saved profile ${res.data.displayName}. No power command was issued.`);
              await load();
            } else {
              setFeedback(res.error.message);
            }
          }}
        />
      </AppCard>

      {/* Rename & Room Move */}
      <AppCard>
        <AppInput label="Rename Device" value={rename} onChangeText={setRename} />
        <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 6 }}>Room Assignment</Text>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          <AppButton
            title="Unassigned"
            size="sm"
            variant={selectedRoomId === null ? 'primary' : 'outline'}
            onPress={() => setSelectedRoomId(null)}
          />
          {rooms.map((r) => (
            <AppButton
              key={r.id}
              title={r.name}
              size="sm"
              variant={selectedRoomId === r.id ? 'primary' : 'outline'}
              onPress={() => setSelectedRoomId(r.id)}
            />
          ))}
        </View>
        <AppButton
          title="Save Name & Room"
          onPress={async () => {
            const res = await mobileServices.device.updateDevice(device.id, {
              name: rename.trim(),
              roomId: selectedRoomId,
            });
            if (res.ok) {
              setFeedback('Device settings saved.');
              await Promise.all([load(), refreshDashboard()]);
            } else {
              setFeedback(res.error.message);
            }
          }}
        />
      </AppCard>

      {/* Network & Bluetooth Reconnection */}
      <AppCard>
        <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 6 }}>
          Network &amp; Bluetooth Setup
        </Text>
        <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 10 }}>
          Current Wi-Fi Network: {device.wifiSsid ?? 'Not reported'} (passwords are never stored or displayed)
        </Text>
        <View style={{ gap: 8 }}>
          <AppButton
            title="Reconnect / Scan Bluetooth (BLE)"
            variant="outline"
            onPress={() =>
              navigation.navigate('BluetoothPairing', {
                publicDeviceId: device.publicDeviceId,
              })
            }
          />
          <AppButton
            title="Reconfigure Wi-Fi via BLE"
            variant="outline"
            onPress={() =>
              navigation.navigate('WifiProvisioning', {
                deviceName: device.name,
              })
            }
          />
        </View>
      </AppCard>

      {/* Command History */}
      {commands.length > 0 && (
        <AppCard>
          <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
            Recent Commands
          </Text>
          {commands.slice(0, 8).map((cmd) => (
            <View
              key={cmd.id}
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                paddingVertical: 6,
                borderBottomWidth: 1,
                borderBottomColor: palette.border,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: palette.textPrimary }}>
                  {cmd.commandType} • {cmd.commandStatus}
                </Text>
                <Text style={{ fontSize: 11, color: palette.textMuted }}>
                  {new Date(cmd.createdAt).toLocaleString()}
                </Text>
              </View>
              {(cmd.commandStatus === 'PENDING' || cmd.commandStatus === 'SENT') && (
                <AppButton
                  title="Cancel"
                  size="sm"
                  variant="outline"
                  onPress={async () => {
                    await mobileServices.device.cancelDeviceCommand(device.id, cmd.id);
                    void load();
                  }}
                />
              )}
            </View>
          ))}
        </AppCard>
      )}

      {/* Activity Timeline */}
      {activity.length > 0 && (
        <AppCard>
          <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
            Activity Timeline
          </Text>
          {activity.slice(0, 8).map((ev) => (
            <View key={ev.id} style={{ paddingVertical: 5 }}>
              <Text style={{ fontSize: 13, color: palette.textPrimary }}>{ev.summary}</Text>
              <Text style={{ fontSize: 11, color: palette.textMuted }}>
                {ev.eventSource} • {new Date(ev.occurredAt).toLocaleString()}
              </Text>
            </View>
          ))}
        </AppCard>
      )}

      <AppCard>
        <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
          Transfer Ownership
        </Text>
        <AppInput
          label="Recipient Email"
          keyboardType="email-address"
          autoCapitalize="none"
          value={transferEmail}
          onChangeText={setTransferEmail}
        />
        <AppInput
          label="Hardware Control Proof (HMAC)"
          value={transferProof}
          onChangeText={setTransferProof}
        />
        <AppButton
          title="Transfer Ownership"
          variant="outline"
          onPress={async () => {
            const res = await deviceApi.transferOwnership(device.id, {
              target_owner_email: transferEmail.trim(),
              device_proof: transferProof.trim(),
            });
            if (res.ok) {
              setFeedback('Ownership transferred and device credentials rotated.');
              await refreshDashboard();
              navigation.goBack();
            } else {
              setFeedback(res.error.message);
            }
          }}
        />
      </AppCard>

      {history.length > 0 && (
        <AppCard>
          <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
            Ownership History
          </Text>
          {history.map((h) => (
            <Text key={h.id} style={{ fontSize: 12, color: palette.textSecondary, marginBottom: 4 }}>
              {h.event_type} • {new Date(h.created_at).toLocaleString()}
            </Text>
          ))}
        </AppCard>
      )}

      {feedback && (
        <Text style={{ fontSize: 13, color: palette.info, marginBottom: 12 }}>{feedback}</Text>
      )}

      <View style={{ gap: 10 }}>
        <AppButton
          title="Open Charging Control"
          onPress={() => navigation.navigate('ChargingControl', { deviceId: device.id })}
        />
        <AppButton
          title="Revoke Access & Unbind Device"
          variant="danger"
          onPress={() => setConfirmRevoke(true)}
        />
      </View>

      <ConfirmationDialog
        visible={confirmRevoke}
        title="Revoke Device Access?"
        message="This unbinds the SMART SWITCH, disables automation, and rotates cloud credentials without deleting physical hardware."
        confirmLabel="Revoke Access"
        onConfirm={async () => {
          setConfirmRevoke(false);
          const res = await deviceApi.revokeAccess(device.id);
          if (res.ok) {
            await refreshDashboard();
            navigation.goBack();
          } else {
            setFeedback(res.error.message);
          }
        }}
        onCancel={() => setConfirmRevoke(false)}
      />
    </ScrollView>
  );
};
