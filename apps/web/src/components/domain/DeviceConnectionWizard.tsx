import React, { useEffect, useRef, useState } from 'react';
import {
  Bluetooth,
  CheckCircle2,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  Wifi,
  XCircle,
} from 'lucide-react';
import {
  BLE_CHARACTERISTICS,
  BLE_PROVISIONING_REQUIRED_CHARACTERISTICS,
  BLE_SERVICE_UUID,
  parsePairingQrPayload,
} from '@smart-switch/shared-types';
import { AppButton } from '../ui/AppButton';
import { AppInput } from '../ui/AppInput';
import { webServices } from '../../services/webServices';

type PairingMode = 'wifi' | 'bluetooth';
type WebProvisioningState = 'IDLE' | 'PROVISIONING' | 'CONNECTING' | 'ONLINE' | 'OFFLINE' | 'FAILED';

interface WebBluetoothCharacteristicLike {
  readValue?: () => Promise<DataView>;
  writeValueWithResponse?: (data: BufferSource) => Promise<void>;
  writeValue?: (data: BufferSource) => Promise<void>;
}

interface WebBluetoothServiceLike {
  getCharacteristic: (uuid: string) => Promise<WebBluetoothCharacteristicLike>;
}

interface WebBluetoothGattServerLike {
  connected?: boolean;
  connect: () => Promise<WebBluetoothGattServerLike>;
  disconnect: () => void;
  getPrimaryService: (uuid: string) => Promise<WebBluetoothServiceLike>;
}

interface WebBluetoothDeviceLike {
  id?: string;
  name?: string;
  gatt?: WebBluetoothGattServerLike;
}

interface DiscoveredBleDevice {
  id: string;
  name: string;
  verifiedIdentity: string | null;
  connected: boolean;
}

interface NavigatorWithBluetooth extends Navigator {
  bluetooth?: {
    requestDevice: (options: {
      filters?: Array<{ namePrefix?: string; services?: string[] }>;
      acceptAllDevices?: boolean;
      optionalServices?: string[];
    }) => Promise<WebBluetoothDeviceLike>;
  };
}

export const DeviceConnectionWizard: React.FC<{
  compact?: boolean;
  embedded?: boolean;
  mode?: PairingMode;
  onModeChange?: (mode: PairingMode) => void;
  onPairedRefresh?: () => Promise<void>;
}> = ({ compact = false, embedded = false, mode: controlledMode, onModeChange, onPairedRefresh }) => {
  const [uncontrolledMode, setUncontrolledMode] = useState<PairingMode>('wifi');
  const mode = controlledMode ?? uncontrolledMode;
  const setMode = (next: PairingMode) => {
    setUncontrolledMode(next);
    onModeChange?.(next);
  };

  // Cloud pairing / registration state
  const [rawCode, setRawCode] = useState('');
  const [publicId, setPublicId] = useState('');
  const [claimCode, setClaimCode] = useState('');
  const [friendlyName, setFriendlyName] = useState('');
  const [wifiSsid, setWifiSsid] = useState('');
  const [wifiPassword, setWifiPassword] = useState('');
  const [provState, setProvState] = useState<WebProvisioningState>('IDLE');
  const [wifiLoading, setWifiLoading] = useState(false);
  const [pairingSessionId, setPairingSessionId] = useState<string | null>(null);
  const [pairedDeviceId, setPairedDeviceId] = useState<string | null>(null);
  const [wifiStatus, setWifiStatus] = useState<string | null>(null);
  const [wifiError, setWifiError] = useState<string | null>(null);

  // Web Bluetooth state
  const webBluetoothSupported =
    typeof navigator !== 'undefined' &&
    Boolean((navigator as NavigatorWithBluetooth).bluetooth?.requestDevice);
  const [bleSearching, setBleSearching] = useState(false);
  const [bleProvisioning, setBleProvisioning] = useState(false);
  const [bleDevice, setBleDevice] = useState<DiscoveredBleDevice | null>(null);
  const [bleStatus, setBleStatus] = useState<string | null>(null);
  const [bleError, setBleError] = useState<string | null>(null);

  const activeGattRef = useRef<WebBluetoothGattServerLike | null>(null);
  const wifiCharRef = useRef<WebBluetoothCharacteristicLike | null>(null);

  useEffect(() => {
    return () => {
      try {
        activeGattRef.current?.disconnect();
      } catch {
        // Cleanup on unmount
      }
    };
  }, []);

  const handleParseQr = () => {
    setWifiError(null);
    const parsed = parsePairingQrPayload(rawCode);
    if (!parsed.ok) {
      setWifiError(parsed.error);
      return;
    }
    setPublicId(parsed.payload.publicDeviceId);
    setClaimCode(parsed.payload.claimCode);
    setWifiStatus(`Validated QR payload (v${parsed.payload.version}) for ${parsed.payload.publicDeviceId}.`);
  };

  const handleVerifyCloudHeartbeat = async (deviceId: string) => {
    setProvState('CONNECTING');
    const detail = await webServices.device.getDeviceDetail(deviceId);
    if (detail.ok && detail.data.device.isOnline) {
      setProvState('ONLINE');
      setWifiStatus('Charger authenticated with the cloud and is ONLINE.');
    } else {
      setProvState('OFFLINE');
      setWifiStatus('Waiting for charger controller heartbeat before enabling remote power controls.');
    }
    await onPairedRefresh?.();
  };

  const handleStartWifiPairing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (wifiLoading || bleProvisioning) return;
    setWifiError(null);
    setWifiStatus(null);

    if (!publicId.trim() || !claimCode.trim()) {
      setWifiError('Enter your device identifier (sw_...) and claim code, or validate a QR payload.');
      return;
    }

    setWifiLoading(true);
    setProvState('PROVISIONING');
    const res = await webServices.device.claimPairingIntent({
      publicDeviceId: publicId.trim(),
      claimCode: claimCode.trim(),
      qrRawPayload: rawCode.trim() || undefined,
    });
    setWifiLoading(false);

    if (!res.ok) {
      setProvState('FAILED');
      setWifiError(res.error.message);
      return;
    }

    setPairingSessionId(res.data.pairingSessionId);
    setPairedDeviceId(res.data.deviceId ?? null);
    setProvState('CONNECTING');
    setWifiStatus(
      `Pairing session ${res.data.pairingSessionId} initiated${
        wifiSsid.trim() ? ` for network "${wifiSsid.trim()}"` : ''
      }. Hardware stays OFFLINE/CONNECTING until controller Wi-Fi + cloud handshake succeeds.`
    );
    await onPairedRefresh?.();
  };

  const handleResetWifi = () => {
    setRawCode('');
    setPublicId('');
    setClaimCode('');
    setFriendlyName('');
    setWifiSsid('');
    setWifiPassword('');
    setPairingSessionId(null);
    setPairedDeviceId(null);
    setProvState('IDLE');
    setWifiStatus(null);
    setWifiError(null);
  };

  const handleDisconnectBle = () => {
    try {
      activeGattRef.current?.disconnect();
    } catch {
      // Ignore disconnect failures
    }
    activeGattRef.current = null;
    wifiCharRef.current = null;
    setBleDevice(null);
    setBleStatus(null);
    setBleError(null);
  };

  const handleSearchBluetooth = async () => {
    if (bleSearching || bleProvisioning) return;
    setBleError(null);
    setBleStatus(null);
    const bt = typeof navigator !== 'undefined' ? (navigator as NavigatorWithBluetooth).bluetooth : undefined;
    if (!bt?.requestDevice) {
      setBleError(
        'Bluetooth scanning is unavailable in this browser or WebView runtime. Connect through the Wi-Fi / QR tab or open SMART SWITCH in Chrome on Android/Desktop.'
      );
      return;
    }

    setBleSearching(true);
    try {
      const device = await bt.requestDevice({
        filters: [{ services: [BLE_SERVICE_UUID] }, { namePrefix: 'SMART' }, { namePrefix: 'sw_' }],
        optionalServices: [BLE_SERVICE_UUID],
      });

      if (!device.gatt) {
        setBleError('Selected Bluetooth device does not expose GATT provisioning services.');
        return;
      }

      const gatt = await device.gatt.connect();
      const service = await gatt.getPrimaryService(BLE_SERVICE_UUID);
      for (const reqUuid of BLE_PROVISIONING_REQUIRED_CHARACTERISTICS) {
        await service.getCharacteristic(reqUuid);
      }

      const identityChar = await service.getCharacteristic(BLE_CHARACTERISTICS.DEVICE_IDENTITY);
      let verifiedIdentity: string | null = null;
      if (identityChar.readValue) {
        const dv = await identityChar.readValue();
        verifiedIdentity = new TextDecoder().decode(dv.buffer).trim() || null;
      }

      if (publicId.trim() && verifiedIdentity && verifiedIdentity !== publicId.trim()) {
        gatt.disconnect();
        setBleError(
          `Connected BLE device identity (${verifiedIdentity}) does not match expected charger (${publicId.trim()}). Disconnected for safety.`
        );
        return;
      }

      activeGattRef.current = gatt;
      wifiCharRef.current = await service.getCharacteristic(BLE_CHARACTERISTICS.WIFI_PROVISIONING);

      setBleDevice({
        id: device.id || 'ble-device',
        name: device.name || 'SMART SWITCH (BLE)',
        verifiedIdentity,
        connected: true,
      });
      if (verifiedIdentity && !publicId.trim()) {
        setPublicId(verifiedIdentity);
      }
      setBleStatus(
        `GATT validated & connected to "${device.name || 'SMART SWITCH'}"${
          verifiedIdentity ? ` (${verifiedIdentity})` : ''
        }.`
      );
    } catch (err) {
      handleDisconnectBle();
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('cancel')) {
        setBleError('Bluetooth device selection was cancelled.');
      } else {
        setBleError(
          `Bluetooth GATT validation or connection failed (${msg}). Ensure this is a genuine SMART SWITCH controller in pairing mode.`
        );
      }
    } finally {
      setBleSearching(false);
    }
  };

  const handleSendBleWifiCredentials = async () => {
    if (bleProvisioning || !wifiCharRef.current || !bleDevice?.connected) return;
    setBleError(null);
    if (!wifiSsid.trim()) {
      setBleError('Enter target Wi-Fi network SSID before transferring credentials.');
      return;
    }

    setBleProvisioning(true);
    setProvState('PROVISIONING');
    try {
      const payload = JSON.stringify({
        type: 'WIFI_PROVISION',
        ssid: wifiSsid.trim(),
        psk: wifiPassword,
        security: wifiPassword ? 'WPA2_PSK' : 'OPEN',
      });
      const encoded = new TextEncoder().encode(payload);
      if (wifiCharRef.current.writeValueWithResponse) {
        await wifiCharRef.current.writeValueWithResponse(encoded);
      } else if (wifiCharRef.current.writeValue) {
        await wifiCharRef.current.writeValue(encoded);
      } else {
        throw new Error('GATT WIFI_PROVISIONING characteristic is not writable.');
      }
      setProvState('CONNECTING');
      setBleStatus(
        `Wi-Fi configuration transmitted to "${wifiSsid.trim()}". Waiting for hardware cloud heartbeat confirmation.`
      );
    } catch (err) {
      setProvState('FAILED');
      setBleError(
        err instanceof Error ? err.message : 'Failed transmitting Wi-Fi credentials over Bluetooth.'
      );
    } finally {
      setWifiPassword('');
      setBleProvisioning(false);
    }
  };

  return (
    <div
      className={embedded ? 'ss-embedded-wizard' : 'card'}
      style={
        embedded
          ? { marginTop: 22, paddingTop: 20, borderTop: '1px solid var(--border)' }
          : { marginBottom: compact ? 20 : 24 }
      }
    >
      <div className="card-header" style={embedded ? { marginBottom: 14 } : undefined}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
            <span className="badge badge-warning">
              {provState === 'ONLINE' ? 'Device: Connected' : 'Device: Not connected'}
            </span>
            <span className={`badge ${provState === 'ONLINE' ? 'badge-success' : provState === 'FAILED' ? 'badge-danger' : 'badge-neutral'}`}>
              Provisioning State: {provState}
            </span>
            {!embedded && <span className="badge badge-neutral">Switch: Not controlling a device</span>}
          </div>
          {!embedded && (
            <h2 className="card-title" style={{ fontSize: 20 }}>
              Connect Your SMART SWITCH Device
            </h2>
          )}
          <p className="card-subtitle">
            Pair physical hardware via Wi-Fi cloud onboarding or Bluetooth Low Energy (GATT {BLE_SERVICE_UUID.slice(0, 8)}...).
            Devices stay Offline/Connecting until verified hardware heartbeat succeeds.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <AppButton
            type="button"
            size="sm"
            variant={mode === 'wifi' ? 'primary' : 'outline'}
            icon={<Wifi size={15} />}
            onClick={() => setMode('wifi')}
          >
            Connect using Wi-Fi
          </AppButton>
          <AppButton
            type="button"
            size="sm"
            variant={mode === 'bluetooth' ? 'primary' : 'outline'}
            icon={<Bluetooth size={15} />}
            onClick={() => setMode('bluetooth')}
          >
            Connect using Bluetooth
          </AppButton>
        </div>
      </div>

      {wifiLoading || bleSearching || bleProvisioning || provState === 'PROVISIONING' || provState === 'CONNECTING' ? (
        <div
          role="progressbar"
          aria-label="Connection progress"
          aria-valuetext={provState}
          className="ss-connect-progress-wrap"
        >
          <div className="ss-connect-progress-bar" />
        </div>
      ) : null}

      {mode === 'wifi' ? (
        <div className="grid-2" style={{ gap: 20 }}>
          <form onSubmit={handleStartWifiPairing} noValidate>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <QrCode size={18} color="var(--accent)" />
              <strong style={{ fontSize: 15 }}>Wi-Fi &amp; Device Claim Setup</strong>
            </div>

            <AppInput
              label="Scan / Paste QR Payload (Optional)"
              placeholder="smartswitch://pair?v=1&pid=sw_...&claim=..."
              value={rawCode}
              onChange={(e) => setRawCode(e.target.value)}
            />
            <div style={{ marginBottom: 14 }}>
              <AppButton type="button" variant="outline" size="sm" onClick={handleParseQr}>
                Validate QR Payload
              </AppButton>
            </div>

            <AppInput
              label="Device Identification (Public ID)"
              placeholder="sw_01ABC..."
              value={publicId}
              onChange={(e) => setPublicId(e.target.value)}
              required
            />
            <AppInput
              label="Pairing Claim Code"
              placeholder="Printed claim code on hardware"
              value={claimCode}
              onChange={(e) => setClaimCode(e.target.value)}
              required
            />
            <AppInput
              label="Device Name (Optional)"
              placeholder="e.g., Bedroom Smart Switch"
              value={friendlyName}
              onChange={(e) => setFriendlyName(e.target.value)}
            />
            <AppInput
              label="Target Wi-Fi Network SSID (Optional Reference)"
              placeholder="e.g., Home_WiFi_2.4G"
              value={wifiSsid}
              onChange={(e) => setWifiSsid(e.target.value)}
            />

            {wifiError && (
              <div role="alert" className="field-error" style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
                <XCircle size={15} /> {wifiError}
              </div>
            )}
            {wifiStatus && (
              <div role="status" style={{ fontSize: 13, color: 'var(--success)', marginBottom: 12, display: 'flex', alignItems: 'flex-start', gap: 6 }}>
                <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{wifiStatus}</span>
              </div>
            )}

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <AppButton type="submit" loading={wifiLoading} icon={<Wifi size={15} />}>
                {pairingSessionId ? 'Retry Wi-Fi Pairing' : 'Pair via Wi-Fi'}
              </AppButton>
              {pairedDeviceId && (
                <AppButton
                  type="button"
                  variant="outline"
                  onClick={() => void handleVerifyCloudHeartbeat(pairedDeviceId)}
                >
                  Check Cloud Heartbeat
                </AppButton>
              )}
              {(pairingSessionId || publicId || claimCode || rawCode) && (
                <AppButton type="button" variant="outline" onClick={handleResetWifi}>
                  Reset
                </AppButton>
              )}
            </div>
          </form>

          <div style={{ padding: 16, borderRadius: 12, background: 'var(--surface-muted)', border: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <ShieldCheck size={18} color="var(--accent)" />
              <strong style={{ fontSize: 15 }}>Wi-Fi Provisioning &amp; Identity Rules</strong>
            </div>
            <ol style={{ margin: '0 0 14px', paddingLeft: 18, fontSize: 13, lineHeight: 1.7, color: 'var(--text-secondary)' }}>
              <li>QR labels carry only public ID, protocol version, and short-lived claim reference — never Wi-Fi passwords or device HMAC secrets.</li>
              <li>Verify the device Public ID &amp; Claim Code above to open a short-lived cryptographic pairing session.</li>
              <li>Transfer Wi-Fi credentials directly to the local controller over validated BLE GATT (`WIFI_PROVISIONING`).</li>
              <li>Remote relay controls remain disabled until the controller completes its authenticated cloud heartbeat.</li>
            </ol>
          </div>
        </div>
      ) : (
        <div className="grid-2" style={{ gap: 20 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <Bluetooth size={18} color="var(--accent)" />
              <strong style={{ fontSize: 15 }}>Bluetooth Low Energy (BLE) Provisioning</strong>
            </div>
            <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 0 }}>
              Scan for SMART SWITCH units exposing GATT service <code>{BLE_SERVICE_UUID}</code> and verify hardware identity before sending Wi-Fi credentials.
            </p>

            <div style={{ padding: 12, borderRadius: 10, background: 'var(--surface-muted)', marginBottom: 14, fontSize: 13 }}>
              <strong>Browser Support:</strong>{' '}
              {webBluetoothSupported
                ? 'Web Bluetooth API detected.'
                : 'Web Bluetooth scanning is not supported in this browser; use Chrome/Edge desktop, Android Chrome, or the SMART SWITCH Mobile App.'}
            </div>

            {bleDevice && (
              <div style={{ padding: 12, borderRadius: 10, border: '1px solid var(--border)', marginBottom: 14 }}>
                <div style={{ fontWeight: 700, fontSize: 14 }}>{bleDevice.name}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10 }}>
                  BLE ID: {bleDevice.id} • Identity: {bleDevice.verifiedIdentity ?? 'Pending check'} • GATT Validated
                </div>

                <AppInput
                  label="Wi-Fi SSID (2.4 GHz)"
                  value={wifiSsid}
                  onChange={(e) => setWifiSsid(e.target.value)}
                  placeholder="Home_WiFi_2.4G"
                />
                <AppInput
                  label="Wi-Fi Password"
                  type="password"
                  value={wifiPassword}
                  onChange={(e) => setWifiPassword(e.target.value)}
                  placeholder="Cleared from memory immediately after send"
                />

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <AppButton
                    type="button"
                    size="sm"
                    variant="primary"
                    loading={bleProvisioning}
                    onClick={() => void handleSendBleWifiCredentials()}
                  >
                    Send Wi-Fi over BLE
                  </AppButton>
                  <AppButton type="button" size="sm" variant="outline" onClick={handleDisconnectBle}>
                    Disconnect BLE
                  </AppButton>
                </div>
              </div>
            )}

            {bleError && (
              <div role="alert" className="field-error" style={{ marginBottom: 12 }}>
                {bleError}
              </div>
            )}
            {bleStatus && (
              <div role="status" style={{ fontSize: 13, color: 'var(--success)', marginBottom: 12 }}>
                {bleStatus}
              </div>
            )}

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <AppButton
                type="button"
                loading={bleSearching}
                icon={<Search size={15} />}
                onClick={() => void handleSearchBluetooth()}
              >
                {bleDevice ? 'Switch BLE Device' : 'Search Bluetooth Devices'}
              </AppButton>
              {bleError && (
                <AppButton
                  type="button"
                  variant="outline"
                  icon={<RefreshCw size={14} />}
                  onClick={() => void handleSearchBluetooth()}
                >
                  Retry Scan
                </AppButton>
              )}
            </div>
          </div>

          <div style={{ padding: 16, borderRadius: 12, background: 'var(--surface-muted)', border: '1px solid var(--border)' }}>
            <strong style={{ display: 'block', fontSize: 15, marginBottom: 8 }}>Shared Web &amp; Mobile GATT Contract</strong>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.7, color: 'var(--text-secondary)' }}>
              <li>Primary Service: <code>{BLE_SERVICE_UUID}</code></li>
              <li>Identity Check (`DEVICE_IDENTITY`): <code>{BLE_CHARACTERISTICS.DEVICE_IDENTITY}</code></li>
              <li>Wi-Fi Write (`WIFI_PROVISIONING`): <code>{BLE_CHARACTERISTICS.WIFI_PROVISIONING}</code></li>
              <li>Unverified Bluetooth devices lacking these characteristics are disconnected automatically before any credentials are transferred.</li>
            </ul>
          </div>
        </div>
      )}
    </div>
  );
};
