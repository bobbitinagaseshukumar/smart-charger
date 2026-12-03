import type { Device, Subscription } from 'react-native-ble-plx';
import { BLE_PROTOCOL_CONSTANTS } from '../constants/ble-protocol';
import { BLE_SERVICE_UUID } from '../constants/ble-uuids';
import { bleStore } from '../state/ble.store';
import { BleModuleError } from '../types/ble.types';
import { bleManagerService } from './ble-manager.service';
import { bleScannerService } from './ble-scanner.service';

class BleConnectionService {
  private activeDevice: Device | null = null;
  private disconnectSub: Subscription | null = null;
  private connectingPeripheralId: string | null = null;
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

  public async connect(peripheralId: string): Promise<Device> {
    if (this.connectingPeripheralId === peripheralId) {
      throw new BleModuleError('CONNECTION_TIMEOUT', 'Connection attempt already in progress for this device.');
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
      const withMtu = await device.requestMTU(247).catch(() => device);
      this.negotiatedMtu = Math.min(
        BLE_PROTOCOL_CONSTANTS.DEFAULT_MAX_PAYLOAD_BYTES,
        Math.max(64, (withMtu.mtu ?? 185) - 20)
      );

      this.activeDevice = withMtu;
      this.disconnectSub?.remove();
      this.disconnectSub = mgr.onDeviceDisconnected(peripheralId, () => {
        this.activeDevice = null;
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
      bleStore.update({
        lifecycleState: 'CONNECTION_FAILED',
        connectedPeripheralId: null,
        lastError: err instanceof Error ? err.message : 'Bluetooth connection failed.',
      });
      throw new BleModuleError(
        'CONNECTION_TIMEOUT',
        err instanceof Error ? err.message : 'Unable to connect to SMART SWITCH over Bluetooth.'
      );
    } finally {
      this.connectingPeripheralId = null;
    }
  }

  public async writeCharacteristicBase64(
    characteristicUuid: string,
    base64Payload: string
  ): Promise<void> {
    if (!this.activeDevice) {
      throw new BleModuleError('DISCONNECTED', 'No active Bluetooth connection.');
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
    bleStore.update({ lifecycleState: 'DISCONNECTING' });
    this.disconnectSub?.remove();
    this.disconnectSub = null;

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
