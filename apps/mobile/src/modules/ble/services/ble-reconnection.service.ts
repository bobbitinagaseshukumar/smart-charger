import { BLE_PROTOCOL_CONSTANTS } from '../constants/ble-protocol';
import { bleStore } from '../state/ble.store';
import { bleConnectionService } from './ble-connection.service';
import { bleNotificationService } from './ble-notification.service';

class BleReconnectionService {
  private attempts = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private cancelled = false;

  public reset(): void {
    this.cancelled = true;
    this.attempts = 0;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  public scheduleReconnect(
    peripheralId: string,
    onReconnected?: () => Promise<void>
  ): void {
    this.cancelled = false;
    if (this.attempts >= BLE_PROTOCOL_CONSTANTS.MAX_RECONNECT_ATTEMPTS) {
      bleStore.update({
        lifecycleState: 'DISCONNECTED',
        lastError: 'Device out of range. Maximum bounded Bluetooth reconnection attempts reached.',
      });
      return;
    }

    this.attempts += 1;
    const delayMs =
      BLE_PROTOCOL_CONSTANTS.RECONNECT_BASE_DELAY_MS * Math.pow(2, this.attempts - 1);
    bleStore.update({ lifecycleState: 'CONNECTING' });

    this.timer = setTimeout(async () => {
      if (this.cancelled) return;
      try {
        await bleConnectionService.connect(peripheralId);
        bleNotificationService.startListening();
        this.attempts = 0;
        if (onReconnected) await onReconnected();
      } catch {
        if (!this.cancelled) {
          this.scheduleReconnect(peripheralId, onReconnected);
        }
      }
    }, delayMs);
  }
}

export const bleReconnectionService = new BleReconnectionService();
