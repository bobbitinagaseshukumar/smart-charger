import { PermissionsAndroid, Platform } from 'react-native';
import { BleManager, State, type Device, type Subscription } from 'react-native-ble-plx';
import { BleModuleError } from '../types/ble.types';

export type BleNativeManager = BleManager;
export type BleNativeDevice = Device;
export type BleNativeSubscription = Subscription;

class BleManagerService {
  private manager: BleManager | null = null;
  private stateSub: Subscription | null = null;

  public getNativeManager(): BleManager {
    if (this.manager) return this.manager;
    try {
      this.manager = new BleManager();
      return this.manager;
    } catch {
      throw new BleModuleError(
        'BLUETOOTH_UNAVAILABLE',
        'Native Bluetooth module is unavailable in this runtime. Use an Expo Development Build on a physical Android or iOS device.',
        false
      );
    }
  }

  public async requestPlatformPermissions(): Promise<void> {
    if (Platform.OS === 'android') {
      if (Platform.Version >= 31) {
        const res = await PermissionsAndroid.requestMultiple([
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
        ]);
        const ok =
          res[PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN] ===
            PermissionsAndroid.RESULTS.GRANTED &&
          res[PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT] ===
            PermissionsAndroid.RESULTS.GRANTED;
        if (!ok) {
          throw new BleModuleError(
            'PERMISSION_DENIED',
            'Bluetooth scan and connect permissions are required on Android 12+.'
          );
        }
        return;
      }

      const loc = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION
      );
      if (loc !== PermissionsAndroid.RESULTS.GRANTED) {
        throw new BleModuleError(
          'PERMISSION_DENIED',
          'Location permission is required by Android 10–11 for BLE peripheral scanning.'
        );
      }
    }
  }

  public async ensureAdapterPoweredOn(): Promise<State> {
    const mgr = this.getNativeManager();
    const state = await mgr.state();
    if (state !== State.PoweredOn) {
      throw new BleModuleError(
        'BLUETOOTH_UNAVAILABLE',
        `Bluetooth adapter is ${state}. Enable Bluetooth in device settings.`
      );
    }
    return state;
  }

  public observeAdapterState(onState: (state: State) => void): () => void {
    try {
      const mgr = this.getNativeManager();
      this.stateSub?.remove();
      this.stateSub = mgr.onStateChange((state) => onState(state), true);
      return () => {
        this.stateSub?.remove();
        this.stateSub = null;
      };
    } catch {
      return () => {};
    }
  }
}

export const bleManagerService = new BleManagerService();
