import * as SecureStore from 'expo-secure-store';
import { BLE_PROTOCOL_CONSTANTS } from '../constants/ble-protocol';

export interface StoredBleSession {
  deviceIdentifier: string;
  sessionKeyHex: string;
  authenticatedAtMs: number;
  expiresAtMs: number;
}

const KEY_PREFIX = 'smart_switch_ble_session_';
const memoryCache = new Map<string, StoredBleSession>();

export const sessionKeyService = {
  async saveSession(session: StoredBleSession): Promise<void> {
    memoryCache.set(session.deviceIdentifier, session);
    try {
      await SecureStore.setItemAsync(
        `${KEY_PREFIX}${session.deviceIdentifier}`,
        JSON.stringify(session)
      );
    } catch {
      // Fall back to memory cache when SecureStore native module is unavailable in test runtime
    }
  },

  async getValidSession(deviceIdentifier: string, nowMs: number = Date.now()): Promise<StoredBleSession | null> {
    let session = memoryCache.get(deviceIdentifier) ?? null;
    if (!session) {
      try {
        const raw = await SecureStore.getItemAsync(`${KEY_PREFIX}${deviceIdentifier}`);
        if (raw) {
          session = JSON.parse(raw) as StoredBleSession;
          memoryCache.set(deviceIdentifier, session);
        }
      } catch {
        session = null;
      }
    }

    if (!session) return null;
    if (nowMs >= session.expiresAtMs) {
      await this.clearSession(deviceIdentifier);
      return null;
    }
    return session;
  },

  createSessionRecord(deviceIdentifier: string, sessionKeyHex: string, nowMs: number = Date.now()): StoredBleSession {
    return {
      deviceIdentifier,
      sessionKeyHex,
      authenticatedAtMs: nowMs,
      expiresAtMs: nowMs + BLE_PROTOCOL_CONSTANTS.SESSION_TTL_MS,
    };
  },

  async clearSession(deviceIdentifier: string): Promise<void> {
    memoryCache.delete(deviceIdentifier);
    await SecureStore.deleteItemAsync(`${KEY_PREFIX}${deviceIdentifier}`).catch(() => null);
  },
};
