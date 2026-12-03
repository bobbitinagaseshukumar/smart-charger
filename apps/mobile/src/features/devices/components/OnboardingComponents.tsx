export { DeviceCard, DeviceStatusBadge as DeviceConnectionBadge } from '../../../components/MobileDomain';
import React from 'react';
import { Text, View } from 'react-native';
import type { SmartSwitchDevice } from '@smart-switch/shared-types';
import { useMobileApp } from '../../../context/MobileAppContext';
import { AppCard } from '../../../components/MobileUI';
import type { PairingProgressState } from '../types/deviceOnboarding';

export const PairingStatus: React.FC<{ state: PairingProgressState }> = ({ state }) => {
  const { palette } = useMobileApp();
  return (
    <AppCard>
      <Text style={{ fontSize: 13, fontWeight: '700', color: palette.accent }}>
        Pairing State: {state.step}
      </Text>
      {state.message && (
        <Text style={{ fontSize: 13, color: palette.textSecondary, marginTop: 4 }}>
          {state.message}
        </Text>
      )}
      {state.error && (
        <Text style={{ fontSize: 13, color: palette.danger, marginTop: 6 }}>{state.error}</Text>
      )}
      {state.expiresAt && (
        <Text style={{ fontSize: 11, color: palette.textMuted, marginTop: 6 }}>
          Session expires: {new Date(state.expiresAt).toLocaleTimeString()}
        </Text>
      )}
    </AppCard>
  );
};

export const DeviceInformation: React.FC<{ device: SmartSwitchDevice }> = ({ device }) => {
  const { palette } = useMobileApp();
  const rows = [
    ['Device ID', device.publicDeviceId],
    ['Model', device.model],
    ['Room', device.roomName ?? 'Unassigned'],
    ['Firmware', device.firmwareVersion ?? 'Not reported by hardware'],
    ['Transport', device.transport],
    ['Bluetooth', device.bluetoothState ?? 'disconnected'],
    ['Wi-Fi', device.wifiState ?? (device.isOnline ? 'connected' : 'disconnected')],
    ['Cloud', device.cloudState ?? (device.isOnline ? 'connected' : 'disconnected')],
    ...(device.wifiSsid ? [['Wi-Fi Network', device.wifiSsid]] : []),
    ['Health', device.healthStatus ?? 'UNKNOWN'],
    ['Registered', new Date(device.pairedAt).toLocaleString()],
    ['Last Seen', device.lastSeenAt ? new Date(device.lastSeenAt).toLocaleString() : 'Never'],
  ];

  return (
    <AppCard>
      <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 10 }}>
        Hardware &amp; Registration Info
      </Text>
      <View style={{ gap: 6 }}>
        {rows.map(([k, v]) => (
          <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
            <Text style={{ fontSize: 13, color: palette.textMuted }}>{k}</Text>
            <Text style={{ fontSize: 13, fontWeight: '600', color: palette.textPrimary }}>{v}</Text>
          </View>
        ))}
      </View>
    </AppCard>
  );
};
