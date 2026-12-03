import { bluetoothService, SMART_SWITCH_WIFI_CHAR_UUID } from './bluetoothService';

export type WifiProvisioningStep =
  | 'IDLE'
  | 'SENDING_CREDENTIALS'
  | 'AWAITING_DEVICE_WIFI_CHECK'
  | 'WIFI_CONNECTED_CONNECTING_CLOUD'
  | 'CONNECTED'
  | 'CANCELLED'
  | 'TIMEOUT'
  | 'FAILED';

export type WifiProvisioningErrorCode =
  | 'EMPTY_SSID'
  | 'BLE_DISCONNECTED'
  | 'INVALID_CREDENTIALS'
  | 'NETWORK_UNAVAILABLE'
  | 'UNSUPPORTED_SECURITY'
  | 'TIMEOUT'
  | 'CANCELLED'
  | 'WRITE_ERROR';

export interface WifiNetworkOption {
  ssid: string;
  signalStrengthDbm?: number;
  secured: boolean;
}

export interface WifiProvisioningResult {
  ok: boolean;
  step: WifiProvisioningStep;
  wifiConnected: boolean;
  cloudConnected: boolean;
  errorCode?: WifiProvisioningErrorCode;
  message: string;
}

export const DEFAULT_WIFI_PROVISION_TIMEOUT_MS = 15_000;

function encodeUtf8ToBase64(text: string): string {
  const bytes = encodeURIComponent(text).replace(/%([0-9A-F]{2})/g, (_, p1) =>
    String.fromCharCode(parseInt(p1, 16))
  );
  if (typeof btoa === 'function') {
    return btoa(bytes);
  }
  return Buffer.from(text, 'utf8').toString('base64');
}

export function classifyWifiFailureMessage(errorText?: string | null): {
  errorCode: WifiProvisioningErrorCode;
  message: string;
} {
  const normalized = (errorText ?? '').toLowerCase();
  if (normalized.includes('auth') || normalized.includes('password') || normalized.includes('psk')) {
    return {
      errorCode: 'INVALID_CREDENTIALS',
      message: 'Incorrect Wi-Fi password. Re-enter credentials and retry over Bluetooth.',
    };
  }
  if (normalized.includes('not_found') || normalized.includes('unavailable') || normalized.includes('ssid')) {
    return {
      errorCode: 'NETWORK_UNAVAILABLE',
      message: 'Wi-Fi network unavailable. Ensure a 2.4 GHz network is within range.',
    };
  }
  if (normalized.includes('enterprise') || normalized.includes('wpa3') || normalized.includes('security')) {
    return {
      errorCode: 'UNSUPPORTED_SECURITY',
      message: 'Unsupported Wi-Fi security type. SMART SWITCH requires 2.4 GHz WPA/WPA2-PSK.',
    };
  }
  return {
    errorCode: 'WRITE_ERROR',
    message: errorText ?? 'Failed to transmit Wi-Fi configuration over Bluetooth.',
  };
}

export const wifiProvisioningService = {
  /**
   * Transmits Wi-Fi credentials solely over an active authenticated BLE connection.
   * Supports timeout/cancellation, distinguishes Wi-Fi join vs Cloud connection,
   * and never logs SSID/password values to console or persistent storage.
   */
  async provisionWifi(input: {
    ssid: string;
    password: string;
    securityType?: 'WPA2_PSK' | 'WPA_PSK' | 'OPEN' | 'ENTERPRISE';
    timeoutMs?: number;
    signal?: AbortSignal;
  }): Promise<WifiProvisioningResult> {
    const cleanSsid = input.ssid.trim();
    if (!cleanSsid) {
      return {
        ok: false,
        step: 'FAILED',
        wifiConnected: false,
        cloudConnected: false,
        errorCode: 'EMPTY_SSID',
        message: 'Wi-Fi network name (SSID) is required.',
      };
    }

    if (input.securityType === 'ENTERPRISE') {
      return {
        ok: false,
        step: 'FAILED',
        wifiConnected: false,
        cloudConnected: false,
        errorCode: 'UNSUPPORTED_SECURITY',
        message: 'Enterprise 802.1X Wi-Fi is not supported. Use a 2.4 GHz WPA/WPA2-PSK network.',
      };
    }

    if (input.signal?.aborted) {
      return {
        ok: false,
        step: 'CANCELLED',
        wifiConnected: false,
        cloudConnected: false,
        errorCode: 'CANCELLED',
        message: 'Wi-Fi provisioning cancelled before transmission.',
      };
    }

    if (!bluetoothService.getConnectedDeviceId()) {
      return {
        ok: false,
        step: 'FAILED',
        wifiConnected: false,
        cloudConnected: false,
        errorCode: 'BLE_DISCONNECTED',
        message:
          'Connect to your SMART SWITCH over Bluetooth first before provisioning Wi-Fi credentials.',
      };
    }

    const frame = JSON.stringify({
      type: 'WIFI_PROVISION',
      ssid: cleanSsid,
      psk: input.password,
      security: input.securityType ?? (input.password ? 'WPA2_PSK' : 'OPEN'),
    });

    const timeoutMs = input.timeoutMs ?? DEFAULT_WIFI_PROVISION_TIMEOUT_MS;

    const writePromise = bluetoothService.writeCharacteristicBase64(
      SMART_SWITCH_WIFI_CHAR_UUID,
      encodeUtf8ToBase64(frame)
    );

    const writeRes = await new Promise<
      { ok: true } | { ok: false; error?: string; aborted?: boolean; timedOut?: boolean }
    >((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve({ ok: false, timedOut: true, error: 'Wi-Fi provisioning BLE write timed out.' });
        }
      }, timeoutMs);

      const onAbort = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve({ ok: false, aborted: true, error: 'Wi-Fi provisioning cancelled by user.' });
        }
      };

      if (input.signal) {
        input.signal.addEventListener('abort', onAbort, { once: true });
      }

      void writePromise.then((res) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          if (input.signal) input.signal.removeEventListener('abort', onAbort);
          resolve(res);
        }
      });
    });

    if ('aborted' in writeRes && writeRes.aborted) {
      return {
        ok: false,
        step: 'CANCELLED',
        wifiConnected: false,
        cloudConnected: false,
        errorCode: 'CANCELLED',
        message: 'Wi-Fi provisioning cancelled.',
      };
    }

    if ('timedOut' in writeRes && writeRes.timedOut) {
      return {
        ok: false,
        step: 'TIMEOUT',
        wifiConnected: false,
        cloudConnected: false,
        errorCode: 'TIMEOUT',
        message: 'Timed out waiting for SMART SWITCH over Bluetooth. Keep phone close and retry.',
      };
    }

    if (!writeRes.ok) {
      const classified = classifyWifiFailureMessage(writeRes.error);
      return {
        ok: false,
        step: 'FAILED',
        wifiConnected: false,
        cloudConnected: false,
        errorCode: classified.errorCode,
        message: classified.message,
      };
    }

    return {
      ok: true,
      step: 'AWAITING_DEVICE_WIFI_CHECK',
      wifiConnected: false,
      cloudConnected: false,
      message:
        'Wi-Fi credentials sent over BLE. Device will join Wi-Fi first, then authenticate with the cloud.',
    };
  },

  /**
   * Requests the physical SMART SWITCH controller over BLE to wipe stored Wi-Fi credentials.
   */
  async resetWifiCredentials(): Promise<WifiProvisioningResult> {
    if (!bluetoothService.getConnectedDeviceId()) {
      return {
        ok: false,
        step: 'FAILED',
        wifiConnected: false,
        cloudConnected: false,
        errorCode: 'BLE_DISCONNECTED',
        message: 'Connect via Bluetooth before resetting device Wi-Fi credentials.',
      };
    }

    const frame = JSON.stringify({ type: 'WIFI_RESET' });
    const res = await bluetoothService.writeCharacteristicBase64(
      SMART_SWITCH_WIFI_CHAR_UUID,
      encodeUtf8ToBase64(frame)
    );

    if (!res.ok) {
      return {
        ok: false,
        step: 'FAILED',
        wifiConnected: false,
        cloudConnected: false,
        errorCode: 'WRITE_ERROR',
        message: res.error ?? 'Failed to send Wi-Fi reset command over Bluetooth.',
      };
    }

    return {
      ok: true,
      step: 'IDLE',
      wifiConnected: false,
      cloudConnected: false,
      message: 'Stored device Wi-Fi credentials cleared. Local BLE control remains available.',
    };
  },
};
