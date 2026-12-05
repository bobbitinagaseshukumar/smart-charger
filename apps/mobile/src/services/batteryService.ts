import * as Battery from 'expo-battery';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { BatteryTelemetrySnapshot } from '@smart-switch/shared-types';

const MOBILE_CLIENT_ID_KEY = 'smart_switch_mobile_client_id';
let cachedMobileClientId: string | null = null;

function mapExpoBatteryState(
  state: number | undefined
): BatteryTelemetrySnapshot['chargingState'] {
  if (state === Battery.BatteryState?.CHARGING) return 'charging';
  if (state === Battery.BatteryState?.FULL) return 'not_charging';
  if (state === Battery.BatteryState?.UNPLUGGED) return 'not_charging';
  return 'unknown';
}

function getCurrentPlatform(): BatteryTelemetrySnapshot['platform'] {
  return Platform.OS === 'android' ? 'ANDROID' : Platform.OS === 'ios' ? 'IOS' : 'UNKNOWN';
}

export async function getOrCreateMobileClientId(): Promise<string> {
  if (cachedMobileClientId) return cachedMobileClientId;
  try {
    const existing = await SecureStore.getItemAsync(MOBILE_CLIENT_ID_KEY);
    if (existing && existing.length >= 8) {
      cachedMobileClientId = existing;
      return existing;
    }
  } catch {
    // Fallback below if SecureStore unavailable
  }
  const generated = `mob_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  cachedMobileClientId = generated;
  await SecureStore.setItemAsync(MOBILE_CLIENT_ID_KEY, generated).catch(() => undefined);
  return generated;
}

function buildUnavailableSnapshot(
  platform: BatteryTelemetrySnapshot['platform']
): BatteryTelemetrySnapshot {
  return {
    percentage: null,
    source: 'UNAVAILABLE',
    sourceCategory: 'UNAVAILABLE',
    sourceLabel: 'Unavailable',
    platform,
    chargingState: 'unknown',
    recordedAt: null,
    isValid: false,
    isStale: true,
  };
}

export const batteryService = {
  async readCurrentBattery(): Promise<BatteryTelemetrySnapshot> {
    const platform = getCurrentPlatform();

    try {
      if (typeof Battery.isAvailableAsync === 'function') {
        const available = await Battery.isAvailableAsync();
        if (!available) {
          return buildUnavailableSnapshot(platform);
        }
      }

      const [level, state] = await Promise.all([
        Battery.getBatteryLevelAsync(),
        typeof Battery.getBatteryStateAsync === 'function'
          ? Battery.getBatteryStateAsync().catch(() => Battery.BatteryState?.UNKNOWN)
          : Promise.resolve(Battery.BatteryState?.UNKNOWN),
      ]);

      if (typeof level !== 'number' || !Number.isFinite(level) || level < 0 || level > 1) {
        return buildUnavailableSnapshot(platform);
      }

      return {
        percentage: Math.round(level * 100),
        source: 'MOBILE_LOCAL',
        sourceCategory: 'MOBILE_LOCAL',
        sourceLabel: 'Mobile Phone (Local)',
        platform,
        chargingState: mapExpoBatteryState(state),
        recordedAt: new Date().toISOString(),
        isValid: true,
        isStale: false,
      };
    } catch {
      return buildUnavailableSnapshot(platform);
    }
  },

  subscribeBatteryUpdates(
    onUpdate: (snapshot: BatteryTelemetrySnapshot) => void
  ): () => void {
    const platform = getCurrentPlatform();
    let latestState: BatteryTelemetrySnapshot['chargingState'] = 'unknown';
    let latestPct: number | null = null;
    const unsubs: Array<{ remove: () => void }> = [];

    try {
      const levelSub = Battery.addBatteryLevelListener(({ batteryLevel }) => {
        if (
          typeof batteryLevel === 'number' &&
          Number.isFinite(batteryLevel) &&
          batteryLevel >= 0 &&
          batteryLevel <= 1
        ) {
          const nextPct = Math.round(batteryLevel * 100);
          if (nextPct === latestPct) return;
          latestPct = nextPct;
          onUpdate({
            percentage: nextPct,
            source: 'MOBILE_LOCAL',
            sourceCategory: 'MOBILE_LOCAL',
            sourceLabel: 'Mobile Phone (Local)',
            platform,
            chargingState: latestState,
            recordedAt: new Date().toISOString(),
            isValid: true,
            isStale: false,
          });
        }
      });
      if (levelSub) unsubs.push(levelSub);

      if (typeof Battery.addBatteryStateListener === 'function') {
        const stateSub = Battery.addBatteryStateListener(({ batteryState }) => {
          const nextChargingState = mapExpoBatteryState(batteryState);
          if (nextChargingState === latestState || latestPct === null) {
            latestState = nextChargingState;
            return;
          }
          latestState = nextChargingState;
          onUpdate({
            percentage: latestPct,
            source: 'MOBILE_LOCAL',
            sourceCategory: 'MOBILE_LOCAL',
            sourceLabel: 'Mobile Phone (Local)',
            platform,
            chargingState: latestState,
            recordedAt: new Date().toISOString(),
            isValid: true,
            isStale: false,
          });
        });
        if (stateSub) unsubs.push(stateSub);
      }

      return () => {
        for (const sub of unsubs) {
          try {
            sub.remove();
          } catch {
            // Safe cleanup
          }
        }
      };
    } catch {
      return () => {};
    }
  },
};
