import { useEffect, useState } from 'react';
import { bleStore, type BleStoreSnapshot } from '../state/ble.store';
import { bleScannerService } from '../services/ble-scanner.service';

export function useBleScanner() {
  const [snap, setSnap] = useState<BleStoreSnapshot>(bleStore.getSnapshot());

  useEffect(() => {
    const unsub = bleStore.subscribe(setSnap);
    return () => {
      unsub();
      bleScannerService.stopScan();
    };
  }, []);

  return {
    lifecycleState: snap.lifecycleState,
    discoveredDevices: snap.discoveredDevices,
    isScanning: snap.lifecycleState === 'SCANNING',
    error: snap.lastError,
    startScan: (timeoutMs?: number) => bleScannerService.startScan({ timeoutMs }),
    stopScan: () => bleScannerService.stopScan(),
  };
}
