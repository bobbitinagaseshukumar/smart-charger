import { bleConnectionService } from '../../../modules/ble/services/ble-connection.service';
import { bluetoothService } from '../../../services/bluetoothService';
import { wifiProvisioningService } from '../../../services/wifiProvisioningService';
import { pairingApi } from './pairingApi';

export const deviceProvisioning = {
  async provisionWifiWithSession(input: {
    sessionId?: string | null;
    expectedDeviceIdentifier?: string | null;
    ssid: string;
    getPassword: () => string;
    clearPasswordMemory: () => void;
  }) {
    if (!bleConnectionService.acquireProvisioningLock()) {
      return {
        ok: false,
        step: 'FAILED' as const,
        wifiConnected: false,
        cloudConnected: false,
        message: 'A Wi-Fi provisioning transfer is already in progress.',
      };
    }

    const pwd = input.getPassword();
    try {
      if (input.expectedDeviceIdentifier) {
        await bleConnectionService.verifyConnectedDeviceIdentity(input.expectedDeviceIdentifier);
      }

      const bleRes = await wifiProvisioningService.provisionWifi({
        ssid: input.ssid,
        password: pwd,
      });

      if (input.sessionId) {
        await pairingApi.reportWifiStatus(input.sessionId, {
          status: bleRes.ok ? 'wifi_provisioning' : 'failed',
          error_reason: bleRes.ok ? undefined : bleRes.message,
        });
      }

      return bleRes;
    } finally {
      bleConnectionService.releaseProvisioningLock();
      // Clear Wi-Fi password from transient UI state immediately after transmission
      input.clearPasswordMemory();
    }
  },

  async abortAndCleanup(sessionId?: string | null) {
    if (sessionId) {
      await pairingApi.cancelSession(sessionId).catch(() => null);
    }
    await bluetoothService.disconnect().catch(() => null);
  },
};
