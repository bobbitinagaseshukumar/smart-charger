import React, { useState } from 'react';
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
import { parsePairingQrPayload } from '@smart-switch/shared-types';
import { AppButton } from '../ui/AppButton';
import { AppInput } from '../ui/AppInput';
import { webServices } from '../../services/webServices';

type PairingMode = 'wifi' | 'bluetooth';

interface DiscoveredBleDevice {
  id: string;
  name: string;
  connected: boolean;
}

interface NavigatorWithBluetooth extends Navigator {
  bluetooth?: {
    requestDevice: (options: {
      filters?: Array<{ namePrefix?: string }>;
      acceptAllDevices?: boolean;
      optionalServices?: string[];
    }) => Promise<{
      id?: string;
      name?: string;
      gatt?: { connect?: () => Promise<unknown>; disconnect?: () => void };
    }>;
  };
}

export const DeviceConnectionWizard: React.FC<{
  compact?: boolean;
  onPairedRefresh?: () => Promise<void>;
}> = ({ compact = false, onPairedRefresh }) => {
  const [mode, setMode] = useState<PairingMode>('wifi');

  // Wi-Fi / Cloud claim state
  const [rawCode, setRawCode] = useState('');
  const [publicId, setPublicId] = useState('');
  const [claimCode, setClaimCode] = useState('');
  const [friendlyName, setFriendlyName] = useState('');
  const [wifiSsid, setWifiSsid] = useState('');
  const [wifiLoading, setWifiLoading] = useState(false);
  const [pairingSessionId, setPairingSessionId] = useState<string | null>(null);
  const [wifiStatus, setWifiStatus] = useState<string | null>(null);
  const [wifiError, setWifiError] = useState<string | null>(null);

  // Bluetooth discovery state
  const webBluetoothSupported =
    typeof navigator !== 'undefined' &&
    Boolean((navigator as NavigatorWithBluetooth).bluetooth?.requestDevice);
  const [bleSearching, setBleSearching] = useState(false);
  const [bleDevice, setBleDevice] = useState<DiscoveredBleDevice | null>(null);
  const [bleStatus, setBleStatus] = useState<string | null>(null);
  const [bleError, setBleError] = useState<string | null>(null);

  const handleParseQr = () => {
    setWifiError(null);
    const parsed = parsePairingQrPayload(rawCode);
    if (!parsed.ok) {
      setWifiError(parsed.error);
      return;
    }
    setPublicId(parsed.payload.publicDeviceId);
    setClaimCode(parsed.payload.claimCode);
    setWifiStatus(`Validated QR payload for ${parsed.payload.publicDeviceId}.`);
  };

  const handleStartWifiPairing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (wifiLoading) return;
    setWifiError(null);
    setWifiStatus(null);

    if (!publicId.trim() || !claimCode.trim()) {
      setWifiError('Enter your device identifier (sw_...) and claim code, or validate a QR payload.');
      return;
    }

    setWifiLoading(true);
    const res = await webServices.device.claimPairingIntent({
      publicDeviceId: publicId.trim(),
      claimCode: claimCode.trim(),
    });
    setWifiLoading(false);

    if (!res.ok) {
      setWifiError(res.error.message);
      return;
    }

    setPairingSessionId(res.data.pairingSessionId);
    setWifiStatus(
      `Pairing session ${res.data.pairingSessionId} initiated${
        wifiSsid.trim() ? ` for network "${wifiSsid.trim()}"` : ''
      }. Complete physical hardware confirmation on your ESP32 SMART SWITCH unit.`
    );
    await onPairedRefresh?.();
  };

  const handleResetWifi = () => {
    setRawCode('');
    setPublicId('');
    setClaimCode('');
    setFriendlyName('');
    setWifiSsid('');
    setPairingSessionId(null);
    setWifiStatus(null);
    setWifiError(null);
  };

  const handleSearchBluetooth = async () => {
    setBleError(null);
    setBleStatus(null);
    const bt = (typeof navigator !== 'undefined' ? (navigator as NavigatorWithBluetooth).bluetooth : undefined);
    if (!bt?.requestDevice) {
      setBleError(
        'Bluetooth scanning is unavailable in this browser or WebView runtime. Connect through the Wi-Fi / QR tab or open SMART SWITCH in Chrome on Android.'
      );
      return;
    }

    setBleSearching(true);
    try {
      const device = await bt.requestDevice({
        filters: [{ namePrefix: 'SMART' }, { namePrefix: 'SW_' }],
        optionalServices: ['0000ffe0-0000-1000-8000-00805f9b34fb'],
      });
      setBleDevice({
        id: device.id || 'ble-device',
        name: device.name || 'SMART SWITCH (BLE)',
        connected: false,
      });
      setBleStatus(`Discovered Bluetooth device "${device.name || 'SMART SWITCH'}". Ready for hardware handshake once ESP32 firmware responds.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('cancel')) {
        setBleError('Bluetooth device selection was cancelled.');
      } else {
        setBleError(
          `Bluetooth scan did not find a powered-on SMART SWITCH device nearby (${msg}). Ensure hardware Bluetooth pairing LED is blinking and retry.`
        );
      }
    } finally {
      setBleSearching(false);
    }
  };

  const handleDisconnectBle = () => {
    setBleDevice(null);
    setBleStatus(null);
    setBleError(null);
  };

  return (
    <div className="card" style={{ marginBottom: compact ? 20 : 24 }}>
      <div className="card-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
            <span className="badge badge-warning">Device: Not connected</span>
            <span className="badge badge-neutral">Switch: Not controlling a device</span>
          </div>
          <h2 className="card-title" style={{ fontSize: 20 }}>
            Connect Your SMART SWITCH Device
          </h2>
          <p className="card-subtitle">
            Pair physical hardware via Wi-Fi cloud onboarding or Bluetooth Low Energy. Live battery readings and relay switching stay off until hardware reports real status.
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
              <strong style={{ fontSize: 15 }}>Wi-Fi Provisioning &amp; ESP32 Readiness</strong>
            </div>
            <ol style={{ margin: '0 0 14px', paddingLeft: 18, fontSize: 13, lineHeight: 1.7, color: 'var(--text-secondary)' }}>
              <li>Power on your SMART SWITCH ESP32 module until the status LED blinks in pairing mode.</li>
              <li>Verify the device Public ID &amp; Claim Code above to open a short-lived cryptographic pairing session.</li>
              <li>Transfer Wi-Fi credentials directly to the local controller over BLE (passphrases are never logged or stored plaintext in cloud DB).</li>
              <li>Once hardware confirms online heartbeat, live switch control and battery telemetry activate automatically.</li>
            </ol>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)', paddingTop: 10, borderTop: '1px solid var(--border)' }}>
              <strong>Security policy:</strong> Only ownership-verified hardware can acknowledge commands. No fake online state or battery values are simulated.
            </div>
          </div>
        </div>
      ) : (
        <div className="grid-2" style={{ gap: 20 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <Bluetooth size={18} color="var(--accent)" />
              <strong style={{ fontSize: 15 }}>Bluetooth Low Energy (BLE) Discovery</strong>
            </div>
            <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 0 }}>
              Scan for nearby SMART SWITCH controllers advertising over Bluetooth Low Energy to begin local pairing and Wi-Fi credential provisioning.
            </p>

            <div style={{ padding: 12, borderRadius: 10, background: 'var(--surface-muted)', marginBottom: 14, fontSize: 13 }}>
              <strong>Browser / Device Support:</strong>{' '}
              {webBluetoothSupported
                ? 'Web Bluetooth API detected on this browser.'
                : 'Web Bluetooth scanning is not exposed by this browser or Android WebView environment.'}
            </div>

            {bleDevice && (
              <div style={{ padding: 12, borderRadius: 10, border: '1px solid var(--border)', marginBottom: 14 }}>
                <div style={{ fontWeight: 700, fontSize: 14 }}>{bleDevice.name}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10 }}>
                  BLE ID: {bleDevice.id} • Status: Discovered (awaiting physical handshake)
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <AppButton type="button" size="sm" variant="primary" onClick={() => setMode('wifi')}>
                    Enter Claim Code to Bind
                  </AppButton>
                  <AppButton type="button" size="sm" variant="outline" onClick={handleDisconnectBle}>
                    Disconnect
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
                {bleDevice ? 'Search Again' : 'Search Bluetooth Devices'}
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
            <strong style={{ display: 'block', fontSize: 15, marginBottom: 8 }}>Bluetooth Pairing Notes</strong>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.7, color: 'var(--text-secondary)' }}>
              <li>Requires Bluetooth enabled on your phone or laptop and nearby ESP32 hardware in pairing mode.</li>
              <li>Web Bluetooth works in supported desktop/Android Chrome browsers; Android WebView relies on cloud Wi-Fi/QR claim until native BLE GATT transport is connected.</li>
              <li>Only verified devices belonging to your account can be paired or controlled.</li>
            </ul>
          </div>
        </div>
      )}
    </div>
  );
};
