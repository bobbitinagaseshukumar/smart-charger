import type { Device } from 'react-native-ble-plx';
import { BLE_PROTOCOL_CONSTANTS } from '../constants/ble-protocol';
import { BLE_SERVICE_UUID } from '../constants/ble-uuids';
import { bleStore } from '../state/ble.store';
import { BleModuleError } from '../types/ble.types';
import type { BleDiscoveredPeripheral } from '../types/ble-device.types';
import { bleManagerService } from './ble-manager.service';

export function isCompatibleSmartSwitchAdvertisement(device: {
  name?: string | null;
  localName?: string | null;
  serviceUUIDs?: string[] | null;
}): boolean {
  const uuids = (device.serviceUUIDs ?? []).map((u) => u.toLowerCase());
  if (uuids.includes(BLE_SERVICE_UUID.toLowerCase())) {
    return true;
  }
  const label = (device.localName || device.name || '').toLowerCase();
  return label.startsWith('smart-switch') || label.startsWith('sw_');
}

export function normalizeDiscoveredPeripheral(device: Device): BleDiscoveredPeripheral {
  const rawName = (device.localName || device.name || '').trim();
  const displayName = rawName.length > 0 ? rawName : `SMART SWITCH (${device.id.slice(-4)})`;
  return {
    id: device.id,
    name: displayName,
    localName: device.localName ?? null,
    rssi: device.rssi ?? null,
    serviceUuids: device.serviceUUIDs ?? [],
    manufacturerDataHex: device.manufacturerData ?? null,
    publicDeviceIdHint: rawName.startsWith('sw_') ? rawName : null,
    discoveredAtMs: Date.now(),
  };
}

class BleScannerService {
  private stopTimer: ReturnType<typeof setTimeout> | null = null;
  private isScanning = false;

  public async startScan(options?: { timeoutMs?: number }): Promise<void> {
    if (this.isScanning) {
      this.stopScan();
    }

    try {
      await bleManagerService.requestPlatformPermissions();
      await bleManagerService.ensureAdapterPoweredOn();
    } catch (err) {
      const bleErr =
        err instanceof BleModuleError
          ? err
          : new BleModuleError('SCAN_FAILED', 'Unable to start Bluetooth scan.');
      bleStore.update({
        lifecycleState:
          bleErr.code === 'PERMISSION_DENIED' ? 'PERMISSION_DENIED' : 'BLUETOOTH_DISABLED',
        lastError: bleErr.message,
      });
      throw bleErr;
    }

    const mgr = bleManagerService.getNativeManager();
    const seenIds = new Set<string>();

    this.isScanning = true;
    bleStore.update({
      lifecycleState: 'SCANNING',
      discoveredDevices: [],
      lastError: null,
    });

    mgr.startDeviceScan([BLE_SERVICE_UUID], null, (error, device) => {
      if (error) {
        this.isScanning = false;
        this.clearTimer();
        bleStore.update({
          lifecycleState: 'DISCONNECTED',
          lastError: error.message || 'Bluetooth scan error.',
        });
        return;
      }

      if (!device || seenIds.has(device.id)) return;
      if (!isCompatibleSmartSwitchAdvertisement(device)) return;

      seenIds.add(device.id);
      const normalized = normalizeDiscoveredPeripheral(device);
      const current = bleStore.getSnapshot().discoveredDevices;
      bleStore.update({
        lifecycleState: 'DEVICE_DISCOVERED',
        discoveredDevices: [...current, normalized],
      });
    });

    const timeoutMs = options?.timeoutMs ?? BLE_PROTOCOL_CONSTANTS.SCAN_TIMEOUT_MS;
    this.stopTimer = setTimeout(() => {
      this.stopScan();
    }, timeoutMs);
  }

  public stopScan(): void {
    this.clearTimer();
    try {
      const mgr = bleManagerService.getNativeManager();
      mgr.stopDeviceScan();
    } catch {
      // Ignore if native manager unavailable
    }

    if (this.isScanning) {
      this.isScanning = false;
      const snap = bleStore.getSnapshot();
      if (snap.lifecycleState === 'SCANNING') {
        bleStore.update({
          lifecycleState: snap.discoveredDevices.length === 0 ? 'NO_DEVICES_FOUND' : 'IDLE',
        });
      }
    }
  }

  private clearTimer() {
    if (this.stopTimer) {
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
  }
}

export const bleScannerService = new BleScannerService();
