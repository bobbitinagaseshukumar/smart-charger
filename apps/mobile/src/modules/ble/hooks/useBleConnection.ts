import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { State } from 'react-native-ble-plx';
import { bleStore, type BleStoreSnapshot } from '../state/ble.store';
import { bleManagerService } from '../services/ble-manager.service';
import { bleConnectionService } from '../services/ble-connection.service';
import { bleNotificationService } from '../services/ble-notification.service';
import { bleReconnectionService } from '../services/ble-reconnection.service';
import { bleDiscoveryService } from '../services/ble-discovery.service';
import { bleCommandService } from '../services/ble-command.service';

export function useBleConnection() {
  const [snap, setSnap] = useState<BleStoreSnapshot>(bleStore.getSnapshot());

  useEffect(() => {
    const unsubStore = bleStore.subscribe(setSnap);
    const unsubAdapter = bleManagerService.observeAdapterState((adapterState) => {
      if (adapterState !== State.PoweredOn) {
        bleReconnectionService.reset();
        bleNotificationService.stopListening();
        bleStore.resetConnectionState('BLUETOOTH_DISABLED');
      }
    });

    const appSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        const current = bleStore.getSnapshot();
        if (current.connectedDeviceIdentifier && current.lifecycleState === 'READY') {
          void bleCommandService.requestDeviceStatus(current.connectedDeviceIdentifier).catch(() => null);
        }
      }
    });

    bleConnectionService.onUnexpectedDisconnect((peripheralId) => {
      bleNotificationService.stopListening();
      bleReconnectionService.scheduleReconnect(peripheralId, async () => {
        const info = await bleDiscoveryService.readDeviceInfo();
        bleStore.update({
          connectedDeviceIdentifier: info.deviceIdentifier,
          lifecycleState: 'AUTHENTICATION_REQUIRED',
        });
      });
    });

    return () => {
      unsubStore();
      unsubAdapter();
      appSub.remove();
    };
  }, []);

  return {
    lifecycleState: snap.lifecycleState,
    connectedPeripheralId: snap.connectedPeripheralId,
    connectedDeviceIdentifier: snap.connectedDeviceIdentifier,
    syncStatus: snap.syncStatus,
    error: snap.lastError,
    connect: async (peripheralId: string) => {
      bleReconnectionService.reset();
      await bleConnectionService.connect(peripheralId);
      bleNotificationService.startListening();
      try {
        const info = await bleDiscoveryService.readDeviceInfo();
        bleStore.update({
          connectedDeviceIdentifier: info.deviceIdentifier,
          lifecycleState: 'AUTHENTICATION_REQUIRED',
        });
        return info;
      } catch {
        bleStore.update({ lifecycleState: 'AUTHENTICATION_REQUIRED' });
        return null;
      }
    },
    disconnect: async () => {
      bleReconnectionService.reset();
      bleNotificationService.stopListening();
      await bleConnectionService.disconnect();
    },
  };
}
