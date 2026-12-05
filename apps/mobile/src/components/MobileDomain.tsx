import React from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import Slider from '@react-native-community/slider';
import type {
  AppNotification,
  BatteryTelemetrySnapshot,
  ChargingHistoryEntry,
  ChargingMode,
  ChargingSchedule,
  DeviceConnectionState,
  RelayState,
  SmartSwitchDevice,
  WebSocketConnectionState,
} from '@smart-switch/shared-types';
import {
  formatBatterySourceLabel,
  formatTargetDeviceCategoryLabel,
  radius,
  spacing,
} from '@smart-switch/shared-types';
import { useMobileApp } from '../context/MobileAppContext';
import { AppCard } from './MobileUI';

export const DeviceStatusBadge: React.FC<{
  relayState: RelayState;
  isOnline: boolean;
  connectionState?: DeviceConnectionState;
}> = ({
  relayState,
  isOnline,
  connectionState,
}) => {
  const { palette } = useMobileApp();
  let label = 'Offline';
  let bg = palette.surfaceMuted;
  let fg = palette.textSecondary;

  if (connectionState === 'CONNECTING') {
    label = 'Connecting';
    bg = palette.infoSoft;
    fg = palette.info;
  } else if (connectionState === 'UNKNOWN' && !isOnline && relayState === 'UNKNOWN') {
    label = 'Unknown';
    bg = palette.surfaceMuted;
    fg = palette.textMuted;
  } else if (connectionState === 'DEGRADED' && isOnline) {
    label = 'Degraded';
    bg = palette.warningSoft;
    fg = palette.warning;
  } else if (isOnline) {
    if (relayState === 'ON') {
      label = 'Power ON';
      bg = palette.successSoft;
      fg = palette.success;
    } else if (relayState === 'OFF') {
      label = 'Power OFF';
      bg = palette.infoSoft;
      fg = palette.info;
    } else if (relayState === 'FAULT') {
      label = 'Fault';
      bg = palette.dangerSoft;
      fg = palette.danger;
    } else {
      label = 'Unknown';
      bg = palette.warningSoft;
      fg = palette.warning;
    }
  }

  return (
    <View style={{ backgroundColor: bg, paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.full }}>
      <Text style={{ color: fg, fontSize: 12, fontWeight: '700' }}>{label}</Text>
    </View>
  );
};

export const ConnectionIndicator: React.FC<{ wsState: WebSocketConnectionState }> = ({
  wsState,
}) => {
  const { palette } = useMobileApp();
  const labelMap: Record<WebSocketConnectionState, string> = {
    CONNECTED: 'Cloud Realtime Connected',
    CONNECTING: 'Connecting to Cloud...',
    RECONNECTING: 'Reconnecting...',
    FAILED: 'Cloud Connection Failed',
    DISCONNECTED: 'Cloud Offline (BLE Available Locally)',
    UNCONFIGURED: 'Backend URL Not Configured',
  };
  return (
    <View
      style={{
        alignSelf: 'flex-start',
        backgroundColor: wsState === 'CONNECTED' ? palette.successSoft : palette.surfaceMuted,
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: radius.full,
      }}
    >
      <Text
        style={{
          fontSize: 12,
          fontWeight: '600',
          color: wsState === 'CONNECTED' ? palette.success : palette.textSecondary,
        }}
      >
        {labelMap[wsState]}
      </Text>
    </View>
  );
};

export const BatteryPercentageCard: React.FC<{
  battery: BatteryTelemetrySnapshot | null;
  hardwareRelayState: RelayState;
  selectedDeviceName?: string | null;
  isBoundToPhone?: boolean;
}> = ({ battery, hardwareRelayState, selectedDeviceName, isBoundToPhone = false }) => {
  const { palette } = useMobileApp();
  const sourceLabel =
    battery?.sourceLabel ??
    (battery?.source === 'LAST_REPORTED'
      ? 'Mobile Phone (Local • Stale)'
      : battery?.source === 'UNAVAILABLE' || !battery
        ? 'Unavailable'
        : formatBatterySourceLabel(battery.sourceCategory ?? battery.source));
  const hasReading =
    battery?.percentage !== null &&
    battery?.percentage !== undefined &&
    battery.source !== 'UNAVAILABLE';
  return (
    <AppCard>
      <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary }}>
        Phone Battery (This Phone)
      </Text>
      <Text style={{ fontSize: 12, color: palette.textMuted, marginTop: 2 }}>
        Source: {sourceLabel}
        {battery?.isStale ? ' (Stale)' : ''}
      </Text>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 12, marginTop: 10 }}>
        <Text style={{ fontSize: 28, fontWeight: '800', color: palette.accent }}>
          {hasReading ? `Phone battery: ${battery.percentage}%` : 'Phone battery unavailable'}
        </Text>
      </View>
      <Text style={{ fontSize: 13, color: palette.textSecondary, marginTop: 4 }}>
        Charging State: {battery?.chargingState ?? 'unknown'} • Hardware Switch: {hardwareRelayState}
      </Text>
      <Text style={{ fontSize: 12, color: palette.textMuted, marginTop: 4 }}>
        {battery?.recordedAt
          ? `Last updated: ${new Date(battery.recordedAt).toLocaleTimeString()} (${battery.platform})`
          : 'Waiting for OS battery telemetry.'}
      </Text>
      <Text style={{ fontSize: 11.5, color: isBoundToPhone ? palette.success : palette.textMuted, marginTop: 4 }}>
        {isBoundToPhone && selectedDeviceName
          ? `Synced target for "${selectedDeviceName}" (this phone).`
          : 'Controller phone local status only — never used as another device’s battery reading.'}
      </Text>
    </AppCard>
  );
};

export const DeviceCard: React.FC<{
  device: SmartSwitchDevice;
  selected?: boolean;
  onPress: () => void;
}> = ({ device, selected = false, onPress }) => {
  const { palette } = useMobileApp();
  const hasDeviceBattery =
    device.latestBatteryPercent !== null && device.latestBatteryPercent !== undefined;
  const batterySourceText = formatBatterySourceLabel(device.latestBatterySource);
  return (
    <Pressable onPress={onPress}>
      <AppCard highlighted={selected}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16, fontWeight: '700', color: palette.textPrimary }}>
              {device.name}
            </Text>
            <Text style={{ fontSize: 12, color: palette.textMuted, marginTop: 2 }}>
              {device.publicDeviceId} • {device.transport}
            </Text>
          </View>
          <DeviceStatusBadge relayState={device.relayState} isOnline={device.isOnline} />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 }}>
          <Text style={{ fontSize: 12, color: palette.textSecondary }}>
            {hasDeviceBattery
              ? `Device battery: ${device.latestBatteryPercent}%${device.batteryTelemetryIsStale ? ' (Stale)' : ''}`
              : 'Device battery unavailable'}
          </Text>
          <Text style={{ fontSize: 12, color: palette.textMuted }}>
            Source: {batterySourceText}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
          <Text style={{ fontSize: 12, color: palette.textSecondary }}>
            Mode: {device.activeMode}
          </Text>
          <Text style={{ fontSize: 12, color: palette.textMuted }}>
            FW: {device.firmwareVersion ?? 'Not reported'}
          </Text>
        </View>
        {device.activeTargetProfile && (
          <Text style={{ fontSize: 11.5, color: palette.accent, marginTop: 4 }}>
            Active Target: {device.activeTargetProfile.displayName} (
            {formatTargetDeviceCategoryLabel(device.activeTargetProfile.category)})
          </Text>
        )}
      </AppCard>
    </Pressable>
  );
};

export const PercentageSlider: React.FC<{
  label: string;
  value: number;
  error?: string;
  onChange: (next: number) => void;
}> = ({ label, value, error, onChange }) => {
  const { palette } = useMobileApp();
  return (
    <View style={{ marginBottom: spacing.md }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ fontSize: 14, fontWeight: '600', color: palette.textPrimary }}>{label}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <TextInput
            keyboardType="number-pad"
            value={String(value)}
            onChangeText={(txt) => {
              const num = parseInt(txt, 10);
              onChange(Number.isNaN(num) ? 0 : num);
            }}
            style={{
              width: 56,
              height: 36,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: palette.borderStrong,
              color: palette.textPrimary,
              textAlign: 'center',
              fontWeight: '700',
            }}
          />
          <Text style={{ color: palette.textMuted }}>%</Text>
        </View>
      </View>
      <Slider
        minimumValue={0}
        maximumValue={100}
        step={1}
        value={Math.min(100, Math.max(0, value))}
        onValueChange={onChange}
        minimumTrackTintColor={palette.accent}
        maximumTrackTintColor={palette.borderStrong}
      />
      {error && <Text style={{ color: palette.danger, fontSize: 12 }}>{error}</Text>}
    </View>
  );
};

export const ChargingModeSelector: React.FC<{
  value: ChargingMode;
  onChange: (mode: ChargingMode) => void;
}> = ({ value, onChange }) => {
  const { palette } = useMobileApp();
  const options: { id: ChargingMode; label: string }[] = [
    { id: 'AUTO_SOC', label: 'Automatic (%)' },
    { id: 'MANUAL_ON', label: 'Manual ON' },
    { id: 'MANUAL_OFF', label: 'Manual OFF' },
    { id: 'SCHEDULE', label: 'Scheduled' },
    { id: 'DURATION', label: 'Duration' },
    { id: 'PAUSED', label: 'Paused' },
  ];

  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: spacing.md }}>
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <Pressable
            key={opt.id}
            onPress={() => onChange(opt.id)}
            style={{
              paddingHorizontal: 12,
              paddingVertical: 10,
              borderRadius: radius.md,
              borderWidth: 1.5,
              borderColor: active ? palette.accent : palette.border,
              backgroundColor: active ? palette.accentSoft : palette.surface,
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: '600', color: palette.textPrimary }}>
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
};

export const ScheduleCard: React.FC<{
  schedule: ChargingSchedule;
  onToggle: () => void;
  onDelete: () => void;
}> = ({ schedule, onToggle, onDelete }) => {
  const { palette } = useMobileApp();
  const hasConflict = Boolean(schedule.conflictsWithIds && schedule.conflictsWithIds.length > 0);
  return (
    <AppCard>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary }}>
          {schedule.label}
        </Text>
        <Text style={{ fontSize: 11, fontWeight: '700', color: schedule.enabled ? palette.success : palette.textMuted }}>
          {schedule.enabled ? 'ENABLED' : 'PAUSED'}
        </Text>
      </View>
      <Text style={{ fontSize: 13, color: palette.textSecondary, marginTop: 4 }}>
        {schedule.startTimeLocal} — {schedule.endTimeLocal} ({schedule.timezone})
        {schedule.startTimeLocal > schedule.endTimeLocal ? ' • Overnight' : ''}
      </Text>
      <Text style={{ fontSize: 12, color: palette.textMuted, marginTop: 2 }}>
        Action: {schedule.scheduleAction ?? 'CHARGE_WINDOW'} • Priority: {schedule.priority ?? 10}
        {schedule.isOneTime && schedule.scheduledDate ? ` • One-time ${schedule.scheduledDate}` : ''}
      </Text>
      {schedule.nextRunAt && (
        <Text style={{ fontSize: 11, color: palette.accent, marginTop: 2 }}>
          Next run: {new Date(schedule.nextRunAt).toLocaleString()}
        </Text>
      )}
      {schedule.lastMissedAt && (
        <Text style={{ fontSize: 11, color: palette.warning, marginTop: 2 }}>
          Last missed window: {new Date(schedule.lastMissedAt).toLocaleString()}
        </Text>
      )}
      {hasConflict && (
        <Text style={{ fontSize: 12, color: palette.warning, marginTop: 4, fontWeight: '600' }}>
          Warning: Overlaps with another enabled schedule (higher priority wins).
        </Text>
      )}
      <View style={{ flexDirection: 'row', gap: 12, marginTop: 10 }}>
        <Pressable onPress={onToggle}>
          <Text style={{ color: palette.accent, fontWeight: '600' }}>
            {schedule.enabled ? 'Disable' : 'Enable'}
          </Text>
        </Pressable>
        <Pressable onPress={onDelete}>
          <Text style={{ color: palette.danger, fontWeight: '600' }}>Delete</Text>
        </Pressable>
      </View>
    </AppCard>
  );
};

export const HistoryItem: React.FC<{ entry: ChargingHistoryEntry }> = ({ entry }) => {
  const { palette } = useMobileApp();
  return (
    <AppCard>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={{ fontWeight: '700', color: palette.textPrimary }}>{entry.deviceName}</Text>
        <Text style={{ fontSize: 12, color: palette.accent }}>{entry.eventType}</Text>
      </View>
      <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 4 }}>
        Trigger: {entry.triggerSource} • {new Date(entry.startedAt).toLocaleString()}
      </Text>
    </AppCard>
  );
};

export const NotificationItem: React.FC<{
  item: AppNotification;
  onMarkRead: () => void;
  onMarkUnread?: () => void;
  onDelete?: () => void;
  onOpen?: () => void;
}> = ({ item, onMarkRead, onMarkUnread, onDelete, onOpen }) => {
  const { palette } = useMobileApp();
  const severityColor =
    item.severity === 'critical' || item.category === 'SAFETY_FAULT'
      ? palette.danger
      : item.severity === 'warning'
        ? palette.warning
        : palette.accent;

  return (
    <Pressable onPress={onOpen}>
      <AppCard highlighted={!item.isRead}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontWeight: '700', color: palette.textPrimary, flex: 1 }}>
            {item.title}
          </Text>
          <Text style={{ fontSize: 11, fontWeight: '700', color: severityColor }}>
            {item.priority ?? (item.severity === 'critical' ? 'CRITICAL' : 'INFO')}
          </Text>
        </View>
        <Text style={{ fontSize: 13, color: palette.textSecondary, marginTop: 4 }}>{item.body}</Text>
        <Text style={{ fontSize: 11, color: palette.textMuted, marginTop: 6 }}>
          {item.category}
          {item.deviceName ? ` • ${item.deviceName}` : ''} • {new Date(item.createdAt).toLocaleString()}
        </Text>
        <View style={{ flexDirection: 'row', gap: 14, marginTop: 8 }}>
          {!item.isRead ? (
            <Pressable onPress={onMarkRead}>
              <Text style={{ fontSize: 12, color: palette.accent, fontWeight: '600' }}>Mark Read</Text>
            </Pressable>
          ) : (
            onMarkUnread && (
              <Pressable onPress={onMarkUnread}>
                <Text style={{ fontSize: 12, color: palette.accent, fontWeight: '600' }}>Mark Unread</Text>
              </Pressable>
            )
          )}
          {onOpen && (
            <Pressable onPress={onOpen}>
              <Text style={{ fontSize: 12, color: palette.textSecondary, fontWeight: '600' }}>Details</Text>
            </Pressable>
          )}
          {onDelete && (
            <Pressable onPress={onDelete}>
              <Text style={{ fontSize: 12, color: palette.danger, fontWeight: '600' }}>Delete</Text>
            </Pressable>
          )}
        </View>
      </AppCard>
    </Pressable>
  );
};
