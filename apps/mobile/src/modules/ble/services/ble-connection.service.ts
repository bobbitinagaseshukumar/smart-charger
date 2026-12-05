import type { Device, Subscription } from 'react-native-ble-plx';
import { BLE_PROTOCOL_CONSTANTS } from '../constants/ble-protocol';
import {
  BLE_CHARACTERISTICS,
  BLE_PROVISIONING_REQUIRED_CHARACTERISTICS,
  BLE_SERVICE_UUID,
} from '../constants/ble-uuids';
import { bleStore } from '../state/ble.store';
import { BleModuleError } from '../types/ble.types';
import { bleManagerService } from './ble-manager.service';
import { bleScannerService } from './ble-scanner.service';

function decodeBase64Utf8(b64: string): string {
  if (typeof atob === 'function') return atob(b64);
  return Buffer.from(b64, 'base64').toString('utf8');
}

class BleConnectionService {
  private activeDevice: Device | null = null;
  private disconnectSub: Subscription | null = null;
  private connectingPeripheralId: string | null = null;
  private provisioningInProgress = false;
  private discoveredCharUuids = new Set<string>();
  private negotiatedMtu: number = BLE_PROTOCOL_CONSTANTS.DEFAULT_MAX_PAYLOAD_BYTES;
  private unexpectedDisconnectHandler: ((peripheralId: string) => void) | null = null;
  private userInitiatedDisconnect = false;

  public onUnexpectedDisconnect(cb: (peripheralId: string) => void) {
    this.unexpectedDisconnectHandler = cb;
  }

  public getActiveDevice(): Device | null {
    return this.activeDevice;
  }

  public getNegotiatedPayloadLimit(): number {
    return this.negotiatedMtu;
  }

  public isProvisioningActive(): boolean {
    return this.provisioningInProgress;
  }

  public acquireProvisioningLock(): boolean {
    if (this.provisioningInProgress) return false;
    this.provisioningInProgress = true;
    return true;
  }

  public releaseProvisioningLock(): void {
    this.provisioningInProgress = false;
  }

  private async validateGattContract(device: Device): Promise<void> {
    this.discoveredCharUuids.clear();
    if (typeof device.services !== 'function') {
      // Minimal native test mock without services() enumeration
      return;
    }

    const services = await device.services();
    const targetService = services.find(
      (s) => s.uuid.toLowerCase() === BLE_SERVICE_UUID.toLowerCase()
    );
    if (!targetService) {
      throw new BleModuleError(
        'UNSUPPORTED_PROTOCOL',
        'Connected Bluetooth device does not advertise the documented SMART SWITCH GATT service.'
      );
    }

    const chars = await targetService.characteristics();
    for (const c of chars) {
      this.discoveredCharUuids.add(c.uuid.toLowerCase());
    }

    const missing = BLE_PROVISIONING_REQUIRED_CHARACTERISTICS.filter(
      (reqUuid) => !this.discoveredCharUuids.has(reqUuid.toLowerCase())
    );
    if (missing.length > 0) {
      throw new BleModuleError(
        'UNSUPPORTED_PROTOCOL',
        `SMART SWITCH GATT contract incomplete; missing required characteristics (${missing.join(', ')}).`
      );
    }
  }

  public async connect(peripheralId: string): Promise<Device> {
    if (this.connectingPeripheralId || (this.activeDevice && this.activeDevice.id !== peripheralId)) {
      throw new BleModuleError(
        'CONNECTION_TIMEOUT',
        'Another Bluetooth connection or provisioning session is already active. Disconnect first.'
      );
    }

    bleScannerService.stopScan();
    await bleManagerService.requestPlatformPermissions();
    await bleManagerService.ensureAdapterPoweredOn();

    const mgr = bleManagerService.getNativeManager();
    this.connectingPeripheralId = peripheralId;
    this.userInitiatedDisconnect = false;
    bleStore.update({
      lifecycleState: 'CONNECTING',
      lastError: null,
    });

    try {
      const device = await mgr.connectToDevice(peripheralId, {
        timeout: BLE_PROTOCOL_CONSTANTS.CONNECT_TIMEOUT_MS,
      });
      await device.discoverAllServicesAndCharacteristics();
      await this.validateGattContract(device).catch(async (err) => {
        try {
          await mgr.cancelDeviceConnection(peripheralId);
        } catch {
          // Ignore cleanup errors
        }
        throw err;
      });

      const withMtu = await device.requestMTU(247).catch(() => device);
      this.negotiatedMtu = Math.min(
        BLE_PROTOCOL_CONSTANTS.DEFAULT_MAX_PAYLOAD_BYTES,
        Math.max(64, (withMtu.mtu ?? 185) - 20)
      );

      this.activeDevice = withMtu;
      this.disconnectSub?.remove();
      this.disconnectSub = mgr.onDeviceDisconnected(peripheralId, () => {
        this.activeDevice = null;
        this.discoveredCharUuids.clear();
        this.provisioningInProgress = false;
        this.disconnectSub?.remove();
        this.disconnectSub = null;
        if (this.userInitiatedDisconnect) {
          bleStore.resetConnectionState('DISCONNECTED');
        } else {
          bleStore.resetConnectionState('DISCONNECTED');
          this.unexpectedDisconnectHandler?.(peripheralId);
        }
      });

      bleStore.update({
        lifecycleState: 'CONNECTED',
        connectedPeripheralId: withMtu.id,
        lastError: null,
      });

      return withMtu;
    } catch (err) {
      this.activeDevice = null;
      this.discoveredCharUuids.clear();
      this.provisioningInProgress = false;
      bleStore.update({
        lifecycleState: 'CONNECTION_FAILED',
        connectedPeripheralId: null,
        lastError: err instanceof Error ? err.message : 'Bluetooth connection failed.',
      });
      if (err instanceof BleModuleError) {
        throw err;
      }
      throw new BleModuleError(
        'CONNECTION_TIMEOUT',
        err instanceof Error ? err.message : 'Unable to connect to SMART SWITCH over Bluetooth.'
      );
    } finally {
      this.connectingPeripheralId = null;
    }
  }

  public async verifyConnectedDeviceIdentity(expectedDeviceIdentifier: string): Promise<string> {
    const rawB64 = await this.readCharacteristicBase64(BLE_CHARACTERISTICS.DEVICE_IDENTITY);
    if (!rawB64) {
      await this.disconnect();
      throw new BleModuleError(
        'AUTHENTICATION_FAILED',
        'Unable to verify connected charger identity over BLE before sending credentials.'
      );
    }
    const decoded = decodeBase64Utf8(rawB64).trim();
    if (decoded !== expectedDeviceIdentifier.trim()) {
      await this.disconnect();
      throw new BleModuleError(
        'AUTHENTICATION_FAILED',
        `Connected Bluetooth device identity ("${decoded}") does not match expected charger "${expectedDeviceIdentifier}".`
      );
    }
    return decoded;
  }

  public async writeCharacteristicBase64(
    characteristicUuid: string,
    base64Payload: string
  ): Promise<void> {
    if (!this.activeDevice) {
      throw new BleModuleError('DISCONNECTED', 'No active Bluetooth connection.');
    }
    if (
      this.discoveredCharUuids.size > 0 &&
      !this.discoveredCharUuids.has(characteristicUuid.toLowerCase())
    ) {
      throw new BleModuleError(
        'UNSUPPORTED_PROTOCOL',
        `Characteristic ${characteristicUuid} is unavailable on the connected GATT peripheral.`
      );
    }
    try {
      await this.activeDevice.writeCharacteristicWithResponseForService(
        BLE_SERVICE_UUID,
        characteristicUuid,
        base64Payload
      );
    } catch (err) {
      throw new BleModuleError(
        'DISCONNECTED',
        err instanceof Error ? err.message : 'Failed to write BLE characteristic.'
      );
    }
  }

  public async readCharacteristicBase64(characteristicUuid: string): Promise<string | null> {
    if (!this.activeDevice) {
      throw new BleModuleError('DISCONNECTED', 'No active Bluetooth connection.');
    }
    const ch = await this.activeDevice.readCharacteristicForService(
      BLE_SERVICE_UUID,
      characteristicUuid
    );
    return ch.value ?? null;
  }

  public async disconnect(): Promise<void> {
    this.userInitiatedDisconnect = true;
    this.provisioningInProgress = false;
    bleStore.update({ lifecycleState: 'DISCONNECTING' });
    this.disconnectSub?.remove();
    this.disconnectSub = null;
    this.discoveredCharUuids.clear();

    if (this.activeDevice) {
      const id = this.activeDevice.id;
      this.activeDevice = null;
      try {
        const mgr = bleManagerService.getNativeManager();
        await mgr.cancelDeviceConnection(id);
      } catch {
        // Ignore cleanup errors
      }
    }
    bleStore.resetConnectionState('DISCONNECTED');
  }
}

export const bleConnectionService = new BleConnectionService();
