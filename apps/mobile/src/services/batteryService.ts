import * as Battery from 'expo-battery';
import { Platform } from 'react-native';
import type { BatteryTelemetrySnapshot } from '@smart-switch/shared-types';

export const batteryService = {
  async readCurrentBattery(): Promise<BatteryTelemetrySnapshot> {
    const platform: BatteryTelemetrySnapshot['platform'] =
      Platform.OS === 'android' ? 'ANDROID' : Platform.OS === 'ios' ? 'IOS' : 'UNKNOWN';

    try {
      const level = await Battery.getBatteryLevelAsync();
      if (typeof level !== 'number' || level < 0 || level > 1) {
        return {
          percentage: null,
          source: 'UNAVAILABLE',
          platform,
          recordedAt: null,
          isStale: true,
        };
      }
      return {
        percentage: Math.round(level * 100),
        source: 'LIVE_OS',
        platform,
        recordedAt: new Date().toISOString(),
        isStale: false,
      };
    } catch {
      return {
        percentage: null,
        source: 'UNAVAILABLE',
        platform,
        recordedAt: null,
        isStale: true,
      };
    }
  },

  subscribeBatteryUpdates(
    onUpdate: (snapshot: BatteryTelemetrySnapshot) => void
  ): () => void {
    const platform: BatteryTelemetrySnapshot['platform'] =
      Platform.OS === 'android' ? 'ANDROID' : Platform.OS === 'ios' ? 'IOS' : 'UNKNOWN';

    try {
      const subscription = Battery.addBatteryLevelListener(({ batteryLevel }) => {
        if (typeof batteryLevel === 'number' && batteryLevel >= 0 && batteryLevel <= 1) {
          onUpdate({
            percentage: Math.round(batteryLevel * 100),
            source: 'LIVE_OS',
            platform,
            recordedAt: new Date().toISOString(),
            isStale: false,
          });
        }
      });
      return () => subscription.remove();
    } catch {
      return () => {};
    }
  },
};
