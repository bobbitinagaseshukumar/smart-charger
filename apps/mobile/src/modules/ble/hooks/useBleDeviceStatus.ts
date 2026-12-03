import { useEffect, useState } from 'react';
import { bleStore, type BleStoreSnapshot } from '../state/ble.store';

export function useBleDeviceStatus() {
  const [snap, setSnap] = useState<BleStoreSnapshot>(bleStore.getSnapshot());

  useEffect(() => {
    return bleStore.subscribe(setSnap);
  }, []);

  return {
    lifecycleState: snap.lifecycleState,
    telemetry: snap.telemetry,
    lastAppliedConfigVersion: snap.lastAppliedConfigVersion,
    pendingConfigVersion: snap.pendingConfigVersion,
    syncStatus: snap.syncStatus,
    error: snap.lastError,
  };
}
