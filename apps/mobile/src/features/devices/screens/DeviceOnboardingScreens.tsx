import React, { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import { spacing, type DeviceDetailBundle } from '@smart-switch/shared-types';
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
    loading,
    error,
    refresh,
  } = useDeviceList();

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void refresh()} />}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <Text style={{ fontSize: 22, fontWeight: '800', color: palette.textPrimary }}>
          My Devices ({totalCount})
        </Text>
        <AppButton title="+ Add Device" size="sm" onPress={() => nav.navigate('AddDevice')} />
      </View>

      <AppInput
        label="Search Devices"
        placeholder="Filter by name or sw_ identifier..."
        value={searchQuery}
        onChangeText={setSearchQuery}
      />

      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
        {(['ALL', 'ONLINE', 'OFFLINE'] as const).map((f) => (
          <AppButton
            key={f}
            title={f}
            size="sm"
            variant={statusFilter === f ? 'primary' : 'outline'}
            onPress={() => setStatusFilter(f)}
          />
        ))}
      </View>

      {error && <ErrorState message={error.message} code={error.code} onRetry={() => void refresh()} />}

      {devices.length === 0 ? (
        <EmptyState
          title={totalCount === 0 ? 'No registered devices' : 'No matching devices'}
          description={
            totalCount === 0
              ? 'Scan a SMART SWITCH QR code or discover via Bluetooth to add your first controller.'
              : 'Adjust your search query or connectivity filter.'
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
  const [rename, setRename] = useState('');
  const [transferEmail, setTransferEmail] = useState('');
  const [transferProof, setTransferProof] = useState('');
  const [history, setHistory] = useState<DeviceOwnershipHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    const [res, histRes] = await Promise.all([
      mobileServices.device.getDeviceDetail(route.params.deviceId),
      deviceApi.getPairingHistory(route.params.deviceId),
    ]);
    setLoading(false);

    if (res.ok) {
      setDetail(res.data);
      setRename(res.data.device.name);
    } else {
      setError(res.error.message);
    }
    if (histRes.ok) {
      setHistory(histRes.data.ownershipEvents);
    }
  };

  useEffect(() => {
    void load();
  }, [route.params.deviceId]);

  if (loading) return <AppLoader label="Loading device & ownership history..." />;
  if (error || !detail) return <ErrorState message={error ?? 'Not found'} onRetry={() => void load()} />;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      <AppCard>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 20, fontWeight: '800', color: palette.textPrimary }}>
              {detail.device.name}
            </Text>
            <Text style={{ fontSize: 12, color: palette.textMuted }}>
              Owner: {user?.email ?? 'Authenticated Owner'}
            </Text>
          </View>
          <DeviceConnectionBadge
            relayState={detail.device.relayState}
            isOnline={detail.device.isOnline}
          />
        </View>
      </AppCard>

      <DeviceInformation device={detail.device} />

      <AppCard>
        <AppInput label="Rename Device" value={rename} onChangeText={setRename} />
        <AppButton
          title="Save Name"
          onPress={async () => {
            const res = await mobileServices.device.renameDevice(detail.device.id, rename.trim());
            if (res.ok) {
              setDetail({ ...detail, device: res.data });
              setFeedback('Device renamed.');
              await refreshDashboard();
            } else {
              setFeedback(res.error.message);
            }
          }}
        />
      </AppCard>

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
            const res = await deviceApi.transferOwnership(detail.device.id, {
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
          onPress={() => navigation.navigate('ChargingControl', { deviceId: detail.device.id })}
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
        message="This unbinds the SMART SWITCH, disables automation, and rotates cloud credentials."
        confirmLabel="Revoke Access"
        onConfirm={async () => {
          setConfirmRevoke(false);
          const res = await deviceApi.revokeAccess(detail.device.id);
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
