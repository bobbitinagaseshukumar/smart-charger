import { bluetoothService } from '../../../services/bluetoothService';
import { wifiProvisioningService } from '../../../services/wifiProvisioningService';
import { pairingApi } from './pairingApi';

export const deviceProvisioning = {
  async provisionWifiWithSession(input: {
    sessionId?: string | null;
    ssid: string;
    getPassword: () => string;
    clearPasswordMemory: () => void;
  }) {
    const pwd = input.getPassword();
    try {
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
