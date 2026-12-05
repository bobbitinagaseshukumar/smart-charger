import React, { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CameraView, useCameraPermissions } from 'expo-camera';
import {
  parsePairingQrPayload,
  spacing,
  validateScheduleInput,
  type AutomationStatusSummary,
  type ChargingSchedule,
  type CommandLifecycleStatus,
  type DeviceDetailBundle,
} from '@smart-switch/shared-types';
import { useMobileApp } from '../context/MobileAppContext';
import { mobileServices } from '../services/mobileServices';
import { wifiProvisioningService } from '../services/wifiProvisioningService';
import { useBleScanner } from '../modules/ble/hooks/useBleScanner';
import { useBleConnection } from '../modules/ble/hooks/useBleConnection';
import { useBleDeviceStatus } from '../modules/ble/hooks/useBleDeviceStatus';
import { bleCommandService } from '../modules/ble/services/ble-command.service';
import { bleConnectionService } from '../modules/ble/services/ble-connection.service';
import { deviceProvisioning } from '../features/devices/services/deviceProvisioning';
import {
  AppButton,
  AppCard,
  AppInput,
  AppLoader,
  ConfirmationDialog,
  EmptyState,
  ErrorState,
} from '../components/MobileUI';
import { DeviceStatusBadge, ScheduleCard } from '../components/MobileDomain';
import type { AppStackParamList } from '../navigation/types';

export const AddDeviceScreen: React.FC<NativeStackScreenProps<AppStackParamList, 'AddDevice'>> = ({
  navigation,
}) => {
  const { palette, refreshDashboard } = useMobileApp();
  const [pid, setPid] = useState('');
  const [claimCode, setClaimCode] = useState('');
  const [status, setStatus] = useState<string | null>(null);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      <Text style={{ fontSize: 22, fontWeight: '800', color: palette.textPrimary, marginBottom: 12 }}>
        Add SMART SWITCH Device
      </Text>

      <AppCard>
        <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
          Guided Hardware Onboarding
        </Text>
        <View style={{ gap: 10 }}>
          <AppButton title="Scan QR Code" onPress={() => navigation.navigate('QRScanner')} />
          <AppButton
            title="Search via Bluetooth"
            variant="outline"
            onPress={() => navigation.navigate('BluetoothPairing')}
          />
        </View>
      </AppCard>

      <AppCard>
        <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
          Manual Device Claim
        </Text>
        <AppInput label="Public Device ID" placeholder="sw_..." value={pid} onChangeText={setPid} />
        <AppInput label="Claim Code" value={claimCode} onChangeText={setClaimCode} />
        {status && <Text style={{ color: palette.info, marginBottom: 10 }}>{status}</Text>}
        <AppButton
          title="Start Pairing Intent"
          variant="secondary"
          onPress={async () => {
            const res = await mobileServices.device.claimPairingIntent({
              publicDeviceId: pid.trim(),
              claimCode: claimCode.trim(),
            });
            if (res.ok) {
              await refreshDashboard();
              navigation.navigate('BluetoothPairing', {
                publicDeviceId: res.data.publicDeviceId,
                bleChallengeToken: res.data.bleChallengeToken,
              });
            } else {
              setStatus(res.error.message);
            }
          }}
        />
      </AppCard>
    </ScrollView>
  );
};

export const QRScannerScreen: React.FC<NativeStackScreenProps<AppStackParamList, 'QRScanner'>> = ({
  navigation,
}) => {
  const { palette } = useMobileApp();
  const [permission, requestPermission] = useCameraPermissions();
  const [scanned, setScanned] = useState(false);
  const [pairingState, setPairingState] = useState<'IDLE' | 'CLAIMING' | 'FAILED'>('IDLE');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleQrData = async (rawData: string) => {
    if (scanned) return;
    setScanned(true);
    setErrorMsg(null);

    const parsed = parsePairingQrPayload(rawData);
    if (!parsed.ok) {
      setPairingState('FAILED');
      setErrorMsg(parsed.error);
      return;
    }

    setPairingState('CLAIMING');
    const intent = await mobileServices.device.claimPairingIntent({
      publicDeviceId: parsed.payload.publicDeviceId,
      claimCode: parsed.payload.claimCode,
    });

    if (!intent.ok) {
      setPairingState('FAILED');
      setErrorMsg(
        intent.error.code === 'ALREADY_REGISTERED'
          ? 'This SMART SWITCH is already registered to an account. Factory reset the hardware before re-pairing.'
          : intent.error.message
      );
      return;
    }

    navigation.replace('BluetoothPairing', {
      publicDeviceId: intent.data.publicDeviceId,
      bleChallengeToken: intent.data.bleChallengeToken,
    });
  };

  if (!permission) {
    return <AppLoader label="Checking camera permissions..." />;
  }

  if (!permission.granted) {
    return (
      <View style={{ flex: 1, backgroundColor: palette.background, padding: spacing.xl, justifyContent: 'center' }}>
        <EmptyState
          title="Camera Permission Needed"
          description="Grant camera access to scan the onboarding QR label on your SMART SWITCH."
          actionTitle="Grant Camera Access"
          onAction={() => void requestPermission()}
        />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: palette.background }}>
      <CameraView
        style={{ flex: 1 }}
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={scanned ? undefined : (e) => void handleQrData(e.data)}
      />
      <View style={{ padding: spacing.lg, backgroundColor: palette.surface }}>
        {pairingState === 'CLAIMING' && <AppLoader label="Verifying device claim with backend..." />}
        {errorMsg && <ErrorState title="QR Pairing Error" message={errorMsg} />}
        {scanned && (
          <AppButton
            title="Retry Scan"
            onPress={() => {
              setScanned(false);
              setErrorMsg(null);
              setPairingState('IDLE');
            }}
          />
        )}
      </View>
    </View>
  );
};

export const BluetoothPairingScreen: React.FC<
  NativeStackScreenProps<AppStackParamList, 'BluetoothPairing'>
> = ({ route, navigation }) => {
  const { palette } = useMobileApp();
  const scanner = useBleScanner();
  const conn = useBleConnection();
  const bleStatus = useBleDeviceStatus();
  const [localError, setLocalError] = useState<string | null>(null);

  const startBleScan = async () => {
    setLocalError(null);
    try {
      await scanner.startScan();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to start BLE scan.');
    }
  };

  const activeError = localError || conn.error || scanner.error;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      <Text style={{ fontSize: 22, fontWeight: '800', color: palette.textPrimary, marginBottom: 8 }}>
        Bluetooth Pairing &amp; Local Control
      </Text>
      {route.params?.publicDeviceId && (
        <Text style={{ fontSize: 13, color: palette.accent, marginBottom: 6 }}>
          Target Device: {route.params.publicDeviceId}
        </Text>
      )}
      <Text style={{ fontSize: 13, fontWeight: '600', color: palette.textSecondary, marginBottom: 12 }}>
        BLE State: {bleStatus.lifecycleState} • Sync: {bleStatus.syncStatus}
      </Text>

      {activeError && <ErrorState title="Bluetooth Status" message={activeError} />}

      <View style={{ gap: 10, marginBottom: 16 }}>
        <AppButton
          title={scanner.isScanning ? 'Scanning...' : 'Scan for SMART SWITCH (BLE)'}
          loading={scanner.isScanning}
          onPress={() => void startBleScan()}
        />
        {scanner.isScanning && (
          <AppButton title="Stop Scan" variant="outline" onPress={() => scanner.stopScan()} />
        )}
        {conn.connectedPeripheralId && (
          <>
            <AppButton
              title="Proceed to Wi-Fi Setup"
              variant="success"
              onPress={() =>
                navigation.navigate('WifiProvisioning', {
                  deviceName: conn.connectedDeviceIdentifier ?? conn.connectedPeripheralId ?? undefined,
                  sessionId: route.params?.sessionId,
                })
              }
            />
            <AppButton
              title="Disconnect Bluetooth"
              variant="outline"
              onPress={() => void conn.disconnect()}
            />
          </>
        )}
      </View>

      {scanner.discoveredDevices.length === 0 ? (
        <EmptyState
          title={
            bleStatus.lifecycleState === 'NO_DEVICES_FOUND'
              ? 'No compatible SMART SWITCH found'
              : 'No BLE devices discovered yet'
          }
          description="Ensure Bluetooth is ON and your SMART SWITCH hardware is powered and within range."
        />
      ) : (
        scanner.discoveredDevices.map((d) => (
          <AppCard key={d.id}>
            <Text style={{ fontWeight: '700', color: palette.textPrimary }}>{d.name}</Text>
            <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 10 }}>
              ID: {d.id} • RSSI: {d.rssi ?? '—'} dBm • Services: {d.serviceUuids.length}
            </Text>
            <AppButton
              title={conn.connectedPeripheralId === d.id ? 'Connected' : 'Connect & Validate GATT'}
              size="sm"
              onPress={async () => {
                setLocalError(null);
                try {
                  await conn.connect(d.id);
                  if (route.params?.publicDeviceId) {
                    await bleConnectionService.verifyConnectedDeviceIdentity(
                      route.params.publicDeviceId
                    );
                  }
                } catch (err) {
                  setLocalError(err instanceof Error ? err.message : 'Failed to connect.');
                }
              }}
            />
          </AppCard>
        ))
      )}
    </ScrollView>
  );
};

export const WifiProvisioningScreen: React.FC<
  NativeStackScreenProps<AppStackParamList, 'WifiProvisioning'>
> = ({ route }) => {
  const { palette } = useMobileApp();
  const [ssid, setSsid] = useState('');
  const [password, setPassword] = useState('');
  const [step, setStep] = useState('IDLE');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [abortController, setAbortController] = useState<AbortController | null>(null);

  const handleProvision = async () => {
    if (busy) return;
    const controller = new AbortController();
    setAbortController(controller);
    setBusy(true);
    setStep('PROVISIONING');
    const res = await deviceProvisioning.provisionWifiWithSession({
      sessionId: route.params?.sessionId ?? null,
      expectedDeviceIdentifier: route.params?.deviceName?.startsWith('sw_')
        ? route.params.deviceName
        : null,
      ssid,
      getPassword: () => password,
      clearPasswordMemory: () => setPassword(''),
    });
    setBusy(false);
    setAbortController(null);
    setStep(res.step);
    setMessage(res.message);
  };

  const handleCancel = () => {
    abortController?.abort();
  };

  const handleResetWifi = async () => {
    setBusy(true);
    const res = await wifiProvisioningService.resetWifiCredentials();
    setBusy(false);
    setStep(res.step);
    setMessage(res.message);
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      <Text style={{ fontSize: 22, fontWeight: '800', color: palette.textPrimary, marginBottom: 8 }}>
        Wi-Fi Provisioning
      </Text>
      <Text style={{ fontSize: 13, color: palette.textMuted, marginBottom: 14 }}>
        Credentials are sent directly to your SMART SWITCH over Bluetooth and are never logged or stored in the cloud.
      </Text>

      <AppCard>
        <AppInput label="Wi-Fi Network Name (SSID — 2.4 GHz)" value={ssid} onChangeText={setSsid} />
        <AppInput
          label="Wi-Fi Password"
          secureTextEntry
          value={password}
          onChangeText={setPassword}
        />
        <Text style={{ fontSize: 12, color: palette.textSecondary, marginBottom: 10 }}>
          Provisioning Status: {step}
        </Text>
        {message && (
          <Text
            style={{
              fontSize: 13,
              color:
                step === 'FAILED' || step === 'TIMEOUT'
                  ? palette.danger
                  : palette.info,
              marginBottom: 12,
            }}
          >
            {message}
          </Text>
        )}
        <AppButton
          title={step === 'FAILED' || step === 'TIMEOUT' ? 'Retry Wi-Fi Setup' : 'Send Wi-Fi Configuration'}
          loading={busy}
          onPress={() => void handleProvision()}
        />
        {busy ? (
          <View style={{ marginTop: 10 }}>
            <AppButton title="Cancel Provisioning" variant="outline" onPress={handleCancel} />
          </View>
        ) : (
          <View style={{ marginTop: 10 }}>
            <AppButton
              title="Reset Device Wi-Fi Credentials"
              variant="outline"
              onPress={() => void handleResetWifi()}
            />
          </View>
        )}
      </AppCard>
    </ScrollView>
  );
};

export const DeviceDetailsScreen: React.FC<
  NativeStackScreenProps<AppStackParamList, 'DeviceDetails'>
> = ({ route, navigation }) => {
  const { palette, refreshDashboard } = useMobileApp();
  const [detail, setDetail] = useState<DeviceDetailBundle | null>(null);
  const [rename, setRename] = useState('');
  const [transferEmail, setTransferEmail] = useState('');
  const [transferProof, setTransferProof] = useState('');
  const [mgmtMsg, setMgmtMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    const res = await mobileServices.device.getDeviceDetail(route.params.deviceId);
    setLoading(false);
    if (res.ok) {
      setDetail(res.data);
      setRename(res.data.device.name);
    } else {
      setError(res.error.message);
    }
  };

  useEffect(() => {
    void load();
  }, [route.params.deviceId]);

  if (loading) return <AppLoader label="Loading device..." />;
  if (error || !detail) return <ErrorState message={error ?? 'Not found'} onRetry={() => void load()} />;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      <AppCard>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: 20, fontWeight: '800', color: palette.textPrimary }}>
            {detail.device.name}
          </Text>
          <DeviceStatusBadge
            relayState={detail.device.relayState}
            isOnline={detail.device.isOnline}
            connectionState={detail.device.connectionState}
          />
        </View>
        <Text style={{ fontSize: 13, color: palette.textMuted, marginTop: 6 }}>
          ID: {detail.device.publicDeviceId} • State: {detail.device.connectionState ?? (detail.device.isOnline ? 'ONLINE' : 'OFFLINE')} • Transport: {detail.device.transport}
        </Text>
        <Text style={{ fontSize: 13, color: palette.textSecondary, marginTop: 4 }}>
          Firmware: {detail.device.firmwareVersion ?? 'Not reported by hardware'} ({detail.device.firmwareHealthState ?? 'UNKNOWN'})
        </Text>
        <Text style={{ fontSize: 12, color: palette.textMuted, marginTop: 4 }}>
          Last Seen: {detail.device.lastSeenAt ? new Date(detail.device.lastSeenAt).toLocaleString() : 'Unavailable'}
          {'\n'}Last Telemetry: {detail.device.lastTelemetryAt ? new Date(detail.device.lastTelemetryAt).toLocaleString() : 'Unavailable'}
          {'\n'}Last ACK: {detail.device.lastCommandAckAt ? new Date(detail.device.lastCommandAckAt).toLocaleString() : 'Unavailable'}
        </Text>
        {detail.device.lastDisconnectReason && (
          <Text style={{ fontSize: 12, color: palette.danger, marginTop: 4 }}>
            Last Disconnect: {detail.device.lastDisconnectReason}
          </Text>
        )}
        {!detail.device.isOnline && (
          <Text style={{ fontSize: 12, color: palette.warning, marginTop: 4 }}>
            Offline: Remote power ON is unavailable until cloud heartbeat or local BLE connects.
          </Text>
        )}
      </AppCard>

      <AppCard>
        <AppInput label="Rename Device" value={rename} onChangeText={setRename} />
        <AppButton
          title="Save Name"
          onPress={async () => {
            const res = await mobileServices.device.renameDevice(detail.device.id, rename.trim());
            if (res.ok) {
              setDetail({ ...detail, device: res.data });
              await refreshDashboard();
            }
          }}
        />
      </AppCard>

      <AppCard>
        <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
          Security &amp; Ownership Transfer
        </Text>
        <AppInput label="Recipient Email" value={transferEmail} onChangeText={setTransferEmail} />
        <AppInput label="Hardware Transfer Proof (HMAC)" value={transferProof} onChangeText={setTransferProof} />
        {mgmtMsg && <Text style={{ fontSize: 12, color: palette.info, marginBottom: 8 }}>{mgmtMsg}</Text>}
        <View style={{ gap: 8 }}>
          <AppButton
            title="Transfer Ownership"
            variant="outline"
            onPress={async () => {
              if (!transferEmail.trim() || !transferProof.trim()) return;
              const res = await mobileServices.device.transferOwnership(detail.device.id, {
                target_owner_email: transferEmail.trim(),
                device_proof: transferProof.trim(),
              });
              if (res.ok) {
                await refreshDashboard();
                navigation.goBack();
              } else {
                setMgmtMsg(res.error.message);
              }
            }}
          />
          <AppButton
            title="Rotate Device Credentials"
            variant="outline"
            onPress={async () => {
              const res = await mobileServices.device.rotateCredentials(detail.device.id);
              if (res.ok) {
                setMgmtMsg(`Credentials rotated (v${res.data.credentialVersion ?? ''}). Device must re-authenticate.`);
                await load();
              } else {
                setMgmtMsg(res.error.message);
              }
            }}
          />
          <AppButton
            title="Revoke Device Access"
            variant="danger"
            onPress={async () => {
              const res = await mobileServices.device.revokeDeviceAccess(detail.device.id);
              if (res.ok) {
                await refreshDashboard();
                navigation.goBack();
              } else {
                setMgmtMsg(res.error.message);
              }
            }}
          />
        </View>
      </AppCard>

      <View style={{ gap: 10 }}>
        <AppButton
          title="Open Charging Control"
          onPress={() => navigation.navigate('ChargingControl', { deviceId: detail.device.id })}
        />
        <AppButton
          title="Charging Protocol Compatibility"
          variant="outline"
          onPress={() => navigation.navigate('DeviceProtocolCompatibility', { deviceId: detail.device.id })}
        />
        <AppButton
          title="Adaptive Charging Optimization"
          variant="outline"
          onPress={() => navigation.navigate('ChargingOptimization', { deviceId: detail.device.id })}
        />
        <AppButton
          title="Remove Device from Account"
          variant="danger"
          onPress={() => setConfirmRemove(true)}
        />
      </View>

      <ConfirmationDialog
        visible={confirmRemove}
        title="Remove Device?"
        message="This unbinds the SMART SWITCH from your account and deletes saved rules."
        confirmLabel="Remove"
        onConfirm={async () => {
          setConfirmRemove(false);
          const res = await mobileServices.device.removeDevice(detail.device.id);
          if (res.ok) {
            await refreshDashboard();
            navigation.goBack();
          }
        }}
        onCancel={() => setConfirmRemove(false)}
      />
    </ScrollView>
  );
};

export const ChargingControlScreen: React.FC<
  NativeStackScreenProps<AppStackParamList, 'ChargingControl'>
> = ({ navigation }) => {
  const { palette, selectedDevice, refreshDashboard } = useMobileApp();
  const bleStatus = useBleDeviceStatus();
  const [cmdStatus, setCmdStatus] = useState<CommandLifecycleStatus>('IDLE');
  const [cmdMsg, setCmdMsg] = useState<string | null>(null);
  const [autoStatus, setAutoStatus] = useState<AutomationStatusSummary | null>(null);

  useEffect(() => {
    if (!selectedDevice) return;
    void mobileServices.automation.getAutomationStatus(selectedDevice.id).then((res) => {
      if (res.ok) setAutoStatus(res.data);
    });
  }, [selectedDevice?.id]);

  if (!selectedDevice) {
    return (
      <View style={{ flex: 1, backgroundColor: palette.background, padding: spacing.lg }}>
        <EmptyState title="No device selected" description="Select a device to control power." />
      </View>
    );
  }

  const bleLocalReady =
    bleStatus.lifecycleState === 'READY' || bleStatus.lifecycleState === 'AUTHENTICATED';
  const canControl = selectedDevice.isOnline || bleLocalReady;
  const lastSeenMs = selectedDevice.lastSeenAt ? new Date(selectedDevice.lastSeenAt).getTime() : 0;
  const isCloudTelemetryStale =
    !bleLocalReady &&
    Boolean(selectedDevice.lastSeenAt) &&
    Number.isFinite(lastSeenMs) &&
    Date.now() - lastSeenMs > 90_000;

  const issue = async (cmd: 'POWER_ON' | 'POWER_OFF' | 'SET_MODE') => {
    setCmdStatus('SENDING');
    setCmdMsg('Awaiting physical device acknowledgement...');

    // Prefer direct local BLE control when offline and authenticated over BLE
    if (!selectedDevice.isOnline && bleLocalReady && cmd !== 'SET_MODE') {
      try {
        const bleRes = await bleCommandService.sendChargingSwitchCommand({
          deviceIdentifier: selectedDevice.publicDeviceId,
          action: cmd === 'POWER_ON' ? 'ON' : 'OFF',
        });
        setCmdStatus(bleRes.ok ? 'CONFIRMED' : 'FAILED');
        setCmdMsg(bleRes.message);
      } catch (err) {
        setCmdStatus('FAILED');
        setCmdMsg(err instanceof Error ? err.message : 'Local BLE command failed.');
      }
      return;
    }

    const res = await mobileServices.charging.issueCommand({
      deviceId: selectedDevice.id,
      commandType: cmd,
      mode: cmd === 'SET_MODE' ? 'AUTO_SOC' : undefined,
    });
    if (res.ok) {
      setCmdStatus(res.data.status);
      setCmdMsg(res.data.message);
      await refreshDashboard();
    } else {
      setCmdStatus('FAILED');
      setCmdMsg(res.error.message);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      <AppCard>
        <Text style={{ fontSize: 20, fontWeight: '800', color: palette.textPrimary }}>
          {selectedDevice.name}
        </Text>
        <Text style={{ fontSize: 13, color: palette.textSecondary, marginTop: 4 }}>
          Confirmed Hardware State: {bleStatus.telemetry?.relayState ?? selectedDevice.relayState} •
          Lifecycle: {selectedDevice.chargingLifecycleState ?? (selectedDevice.relayState === 'ON' ? 'CHARGING' : 'IDLE')}
        </Text>
        <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 3 }}>
          Mode: {selectedDevice.activeMode} • Target:{' '}
          {selectedDevice.activeTargetProfile?.displayName ?? 'None selected'}
          {selectedDevice.remainingDurationSec !== null && selectedDevice.remainingDurationSec !== undefined
            ? ` • Timer: ${Math.floor(selectedDevice.remainingDurationSec / 60)}m ${selectedDevice.remainingDurationSec % 60}s`
            : ''}
        </Text>
        <Text style={{ fontSize: 12, color: palette.textMuted, marginTop: 2 }}>
          Negotiated:{' '}
          {selectedDevice.chargingCapability?.negotiatedPowerW !== null &&
          selectedDevice.chargingCapability?.negotiatedPowerW !== undefined
            ? `${selectedDevice.chargingCapability.negotiatedVoltageV ?? '—'}V / ${
                selectedDevice.chargingCapability.negotiatedCurrentA ?? '—'
              }A (${selectedDevice.chargingCapability.negotiatedPowerW}W)`
            : 'Unavailable'}{' '}
          • Verified Cap:{' '}
          {selectedDevice.chargingCapability?.maxVerifiedPowerW !== null &&
          selectedDevice.chargingCapability?.maxVerifiedPowerW !== undefined
            ? `${selectedDevice.chargingCapability.maxVerifiedPowerW}W`
            : 'Unverified (conservative baseline)'}
        </Text>
        <Text style={{ fontSize: 12, color: palette.textMuted, marginTop: 2 }}>
          BLE State: {bleStatus.lifecycleState} • Sync: {bleStatus.syncStatus}
          {bleStatus.lastAppliedConfigVersion !== null
            ? ` (Applied v${bleStatus.lastAppliedConfigVersion})`
            : ''}
        </Text>
        <Text style={{ fontSize: 12, color: palette.textMuted, marginTop: 2 }}>
          Transport: {bleLocalReady && !selectedDevice.isOnline ? 'BLE (Offline Local)' : selectedDevice.transport} •
          Command Status: {cmdStatus}
        </Text>
        {selectedDevice.pendingCommand && (
          <Text style={{ fontSize: 12, color: palette.warning, marginTop: 4 }}>
            Pending ACK ({selectedDevice.pendingCommand.commandType}: {selectedDevice.pendingCommand.status}) — state is not final until controller confirms.
          </Text>
        )}
        {selectedDevice.activeTargetProfile && !selectedDevice.activeTargetProfile.batteryTelemetryAvailable && (
          <Text style={{ fontSize: 12, color: palette.textMuted, marginTop: 4 }}>
            Battery threshold mode unavailable without verified target battery telemetry; use Timed or Manual charging.
          </Text>
        )}
        {isCloudTelemetryStale && (
          <Text style={{ fontSize: 12, color: palette.warning, marginTop: 4 }}>
            Stale Cloud Data (&gt;90s since last heartbeat) — switch to BLE or verify device Wi-Fi.
          </Text>
        )}
        {(bleStatus.telemetry || selectedDevice.liveElectrical) && (
          <Text style={{ fontSize: 12, color: palette.accent, marginTop: 4 }}>
            Electrical:{' '}
            {(bleStatus.telemetry?.outputVoltageV ?? selectedDevice.liveElectrical?.voltageV) ?? '—'}V •{' '}
            {(bleStatus.telemetry?.outputCurrentA ?? selectedDevice.liveElectrical?.currentA) ?? '—'}A •{' '}
            {selectedDevice.liveElectrical?.calculatedPowerW ?? '—'}W •{' '}
            Charger {(bleStatus.telemetry?.temperatureC ?? selectedDevice.liveElectrical?.chargerTempC) ?? '—'}°C
            {selectedDevice.liveElectrical?.connectorTempC !== null &&
            selectedDevice.liveElectrical?.connectorTempC !== undefined
              ? ` • Connector ${selectedDevice.liveElectrical.connectorTempC}°C`
              : ''}{' '}
            ({selectedDevice.liveElectrical?.thermalState ?? 'UNAVAILABLE'})
          </Text>
        )}
        {selectedDevice.liveElectrical?.energyWh !== null &&
          selectedDevice.liveElectrical?.energyWh !== undefined && (
            <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>
              Session Energy: {selectedDevice.liveElectrical.energyWh.toFixed(2)} Wh (
              {selectedDevice.liveElectrical.energyMethod === 'hardware_counter'
                ? 'Measured counter'
                : 'Calculated from V×I'}
              )
            </Text>
          )}
        {autoStatus && (
          <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 6 }}>
            Phone Battery:{' '}
            {autoStatus.telemetry.percentage !== null
              ? `${autoStatus.telemetry.percentage}% (${autoStatus.telemetry.freshness})`
              : `Unavailable (${autoStatus.telemetry.freshness})`}{' '}
            • State: {autoStatus.machineState}
          </Text>
        )}
      </AppCard>

      {(bleStatus.lifecycleState === 'HARDWARE_FAULT' || autoStatus?.safetyLocked) && (
        <ErrorState
          title="Hardware Safety Lock / Fault"
          message={
            autoStatus?.safetyLockReason ??
            bleStatus.error ??
            'Hardware safety protection triggered; charging blocked.'
          }
        />
      )}

      {!canControl && (
        <ErrorState
          title="Safety Notice: Device Offline"
          message="Connect via Wi-Fi cloud or authenticate over local Bluetooth to control this device."
        />
      )}

      <View style={{ gap: 12 }}>
        <AppButton
          title="Turn Power ON"
          variant="success"
          size="lg"
          disabled={
            !canControl ||
            cmdStatus === 'SENDING' ||
            bleStatus.lifecycleState === 'HARDWARE_FAULT' ||
            Boolean(autoStatus?.safetyLocked) ||
            selectedDevice.relayState === 'FAULT'
          }
          onPress={() => void issue('POWER_ON')}
        />
        <AppButton
          title="Turn Power OFF"
          variant="danger"
          size="lg"
          disabled={!canControl || cmdStatus === 'SENDING'}
          onPress={() => void issue('POWER_OFF')}
        />
        <AppButton
          title="Enable AUTO Mode"
          variant="outline"
          size="lg"
          disabled={!selectedDevice.isOnline || cmdStatus === 'SENDING'}
          onPress={() => void issue('SET_MODE')}
        />
        <AppButton
          title="Safety & Protection Recovery"
          variant="outline"
          size="lg"
          onPress={() => navigation.navigate('DeviceSafety', { deviceId: selectedDevice.id })}
        />
        <AppButton
          title="USB-C PD Capabilities & Limits"
          variant="outline"
          size="lg"
          onPress={() => navigation.navigate('DevicePdCapability', { deviceId: selectedDevice.id })}
        />
        <AppButton
          title="Charging Protocol Compatibility"
          variant="outline"
          size="lg"
          onPress={() => navigation.navigate('DeviceProtocolCompatibility', { deviceId: selectedDevice.id })}
        />
        <AppButton
          title="Adaptive Charging Optimization"
          variant="outline"
          size="lg"
          onPress={() => navigation.navigate('ChargingOptimization', { deviceId: selectedDevice.id })}
        />
        <AppButton
          title="Energy & Electricity Cost"
          variant="outline"
          size="lg"
          onPress={() => navigation.navigate('EnergyManagement')}
        />
        <AppButton
          title="Tariff-Aware Charging Planner"
          variant="outline"
          size="lg"
          onPress={() => navigation.navigate('TariffChargingPlanner', { deviceId: selectedDevice.id })}
        />
        <AppButton
          title="Device Diagnostics & Troubleshooting"
          variant="outline"
          size="lg"
          onPress={() => navigation.navigate('DeviceDiagnostics', { deviceId: selectedDevice.id })}
        />
      </View>

      {cmdMsg && (
        <Text style={{ fontSize: 13, color: palette.textSecondary, marginTop: 14 }}>{cmdMsg}</Text>
      )}
    </ScrollView>
  );
};

export const SchedulesScreen: React.FC<NativeStackScreenProps<AppStackParamList, 'Schedules'>> = () => {
  const { palette, selectedDevice } = useMobileApp();
  const [schedules, setSchedules] = useState<ChargingSchedule[]>([]);
  const [label, setLabel] = useState('Night Charge');
  const [start, setStart] = useState('22:00');
  const [end, setEnd] = useState('06:00');
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [isOneTime, setIsOneTime] = useState(false);
  const [scheduledDate, setScheduledDate] = useState(new Date().toISOString().slice(0, 10));
  const [scheduleAction, setScheduleAction] = useState<'CHARGE_WINDOW' | 'START_ONLY' | 'STOP_ONLY'>(
    'CHARGE_WINDOW'
  );
  const [priority, setPriority] = useState('10');
  const [msg, setMsg] = useState<string | null>(null);

  const loadSchedules = async (deviceId: string) => {
    const res = await mobileServices.automation.listSchedules(deviceId);
    if (res.ok) setSchedules(res.data);
  };

  useEffect(() => {
    if (!selectedDevice) return;
    void loadSchedules(selectedDevice.id);
  }, [selectedDevice?.id]);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      <AppCard>
        <Text style={{ fontSize: 13, color: palette.textSecondary }}>
          Notice: Scheduled charging controls power timing only; hardware safety protections always
          remain enforced.
        </Text>
      </AppCard>

      <AppCard>
        <AppInput label="Schedule Label" value={label} onChangeText={setLabel} />
        <AppInput label="Start Time (HH:MM)" value={start} onChangeText={setStart} />
        <AppInput label="End Time (HH:MM)" value={end} onChangeText={setEnd} />
        {start > end && (
          <Text style={{ fontSize: 12, color: palette.info, marginBottom: 8 }}>
            Overnight schedule: continues past midnight into the next day.
          </Text>
        )}

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
          {(
            [
              ['CHARGE_WINDOW', 'Charge Window'],
              ['START_ONLY', 'Start Only'],
              ['STOP_ONLY', 'Hold OFF'],
            ] as const
          ).map(([val, title]) => (
            <AppButton
              key={val}
              title={title}
              size="sm"
              variant={scheduleAction === val ? 'primary' : 'outline'}
              onPress={() => setScheduleAction(val)}
            />
          ))}
        </View>

        <AppInput
          label="Priority (1-100)"
          keyboardType="number-pad"
          value={priority}
          onChangeText={setPriority}
        />

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
          <AppButton
            title={isOneTime ? 'Switch to Weekly' : 'One-Time Date'}
            size="sm"
            variant={isOneTime ? 'primary' : 'outline'}
            onPress={() => setIsOneTime((v) => !v)}
          />
          {!isOneTime && (
            <>
              <AppButton title="Daily" size="sm" variant="outline" onPress={() => setDays([0, 1, 2, 3, 4, 5, 6])} />
              <AppButton title="Weekdays" size="sm" variant="outline" onPress={() => setDays([1, 2, 3, 4, 5])} />
              <AppButton title="Weekends" size="sm" variant="outline" onPress={() => setDays([0, 6])} />
            </>
          )}
        </View>

        {isOneTime ? (
          <AppInput
            label="Scheduled Date (YYYY-MM-DD)"
            value={scheduledDate}
            onChangeText={setScheduledDate}
          />
        ) : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, idx) => (
              <AppButton
                key={d}
                title={d}
                size="sm"
                variant={days.includes(idx) ? 'primary' : 'outline'}
                onPress={() =>
                  setDays((prev) =>
                    prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx].sort()
                  )
                }
              />
            ))}
          </View>
        )}
        {msg && <Text style={{ color: palette.info, marginBottom: 10 }}>{msg}</Text>}
        <AppButton
          title="Save Schedule"
          onPress={async () => {
            if (!selectedDevice) return;
            const effectiveDays = isOneTime
              ? [new Date(`${scheduledDate}T12:00:00Z`).getUTCDay()]
              : days;
            const check = validateScheduleInput({
              startTimeLocal: start,
              endTimeLocal: end,
              daysOfWeek: effectiveDays,
            });
            if (!check.valid) {
              setMsg(Object.values(check.errors)[0]);
              return;
            }
            const res = await mobileServices.automation.createSchedule(selectedDevice.id, {
              label,
              startTimeLocal: start,
              endTimeLocal: end,
              daysOfWeek: effectiveDays,
              repeatWeekly: !isOneTime,
              isOneTime,
              scheduledDate: isOneTime ? scheduledDate : null,
              scheduleAction,
              priority: parseInt(priority, 10) || 10,
              enabled: true,
              timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            });
            if (res.ok) {
              await loadSchedules(selectedDevice.id);
              setMsg('Schedule saved.');
            } else {
              setMsg(res.error.message);
            }
          }}
        />
      </AppCard>

      {schedules.map((s) => (
        <ScheduleCard
          key={s.id}
          schedule={s}
          onToggle={async () => {
            if (!selectedDevice) return;
            const res = await mobileServices.automation.updateSchedule(selectedDevice.id, s.id, {
              enabled: !s.enabled,
            });
            if (res.ok) await loadSchedules(selectedDevice.id);
          }}
          onDelete={async () => {
            if (!selectedDevice) return;
            const res = await mobileServices.automation.deleteSchedule(selectedDevice.id, s.id);
            if (res.ok) await loadSchedules(selectedDevice.id);
          }}
        />
      ))}
    </ScrollView>
  );
};
