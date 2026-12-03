import type { BleSessionLifecycleState } from '../types/ble.types';
import type { BleDiscoveredPeripheral } from '../types/ble-device.types';
import type { BleControllerTelemetry } from '../types/ble-telemetry.types';

export interface BleStoreSnapshot {
  lifecycleState: BleSessionLifecycleState;
  discoveredDevices: BleDiscoveredPeripheral[];
  connectedPeripheralId: string | null;
  connectedDeviceIdentifier: string | null;
  telemetry: BleControllerTelemetry | null;
  lastAppliedConfigVersion: number | null;
  pendingConfigVersion: number | null;
  syncStatus: 'IDLE' | 'SYNCHRONIZING' | 'SYNCHRONIZED' | 'FAILED';
  lastError: string | null;
}

type Listener = (snapshot: BleStoreSnapshot) => void;

class BleStore {
  private snapshot: BleStoreSnapshot = {
    lifecycleState: 'IDLE',
    discoveredDevices: [],
    connectedPeripheralId: null,
    connectedDeviceIdentifier: null,
    telemetry: null,
    lastAppliedConfigVersion: null,
    pendingConfigVersion: null,
    syncStatus: 'IDLE',
    lastError: null,
  };

  private listeners = new Set<Listener>();

  public getSnapshot(): BleStoreSnapshot {
    return this.snapshot;
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => this.listeners.delete(listener);
  }

  public update(patch: Partial<BleStoreSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((fn) => fn(this.snapshot));
  }

  public resetConnectionState(nextState: BleSessionLifecycleState = 'DISCONNECTED'): void {
    this.update({
      lifecycleState: nextState,
      connectedPeripheralId: null,
      connectedDeviceIdentifier: null,
      syncStatus: 'IDLE',
    });
  }
}

export const bleStore = new BleStore();
