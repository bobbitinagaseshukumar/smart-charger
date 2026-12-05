import React, { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  spacing,
  type CriticalAlertItem,
  type NotificationDetailBundle,
  type NotificationHistoryItem,
} from '@smart-switch/shared-types';
import { AppButton, AppCard, AppLoader, EmptyState, ErrorState } from '../components/MobileUI';
import { useMobileApp } from '../context/MobileAppContext';
import type { AppStackParamList } from '../navigation/types';
import { mobileServices } from '../services/mobileServices';

export const NotificationDetailScreen: React.FC<
  NativeStackScreenProps<AppStackParamList, 'NotificationDetail'>
> = ({ route, navigation }) => {
  const { palette, refreshNotifications } = useMobileApp();
  const [detail, setDetail] = useState<NotificationDetailBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const res = await mobileServices.notification.getNotificationDetail(route.params.notificationId);
    setLoading(false);
    if (res.ok) setDetail(res.data);
    else setError(res.error.message);
  };

  useEffect(() => {
    void load();
  }, [route.params.notificationId]);

  if (loading) return <AppLoader label="Loading notification..." />;
  if (error || !detail) return <ErrorState message={error ?? 'Not found'} onRetry={() => void load()} />;

  const { notification, device, latestTelemetry, recommendedAction, deliveryAttempts, relatedActivity } =
    detail;

  const navigateAction = () => {
    if (recommendedAction.route.includes('/alerts')) navigation.navigate('CriticalAlerts');
    else if (recommendedAction.route.includes('/security')) navigation.navigate('AccountSecurity');
    else if (recommendedAction.route.includes('/control')) {
      navigation.navigate('ChargingControl', device ? { deviceId: device.id } : undefined);
    } else if (device) {
      navigation.navigate('DeviceDetails', { deviceId: device.id });
    } else {
      navigation.navigate('Notifications');
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      <AppCard>
        <Text style={{ fontSize: 18, fontWeight: '800', color: palette.textPrimary }}>
          {notification.title}
        </Text>
        <Text style={{ fontSize: 13, color: palette.textSecondary, marginTop: 6 }}>
          {notification.body}
        </Text>
        <Text style={{ fontSize: 12, color: palette.textMuted, marginTop: 8 }}>
          Category: {notification.category} • Priority: {notification.priority ?? 'INFO'} •{' '}
          {new Date(notification.createdAt).toLocaleString()}
        </Text>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
          <AppButton
            title={notification.isRead ? 'Mark Unread' : 'Mark Read'}
            size="sm"
            variant="outline"
            onPress={async () => {
              const res = notification.isRead
                ? await mobileServices.notification.markUnread(notification.id)
                : await mobileServices.notification.markRead(notification.id);
              if (res.ok) {
                await load();
                await refreshNotifications();
              }
            }}
          />
          <AppButton
            title="Delete"
            size="sm"
            variant="danger"
            onPress={async () => {
              const res = await mobileServices.notification.deleteNotification(notification.id);
              if (res.ok) {
                await refreshNotifications();
                navigation.goBack();
              }
            }}
          />
        </View>
      </AppCard>

      {device ? (
        <AppCard>
          <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary }}>
            Device Context: {device.name}
          </Text>
          <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 4 }}>
            ID: {device.publicDeviceId} • Relay: {device.relayState} •{' '}
            {device.isOnline ? 'Online' : 'Offline'}
          </Text>
          <Text style={{ fontSize: 12, color: palette.textMuted, marginTop: 4 }}>
            {latestTelemetry?.batteryPercentage !== null &&
            latestTelemetry?.batteryPercentage !== undefined
              ? `Device battery: ${latestTelemetry.batteryPercentage}% (${latestTelemetry.isStale ? 'Stale' : 'Fresh'})`
              : 'Device battery unavailable'}
          </Text>
        </AppCard>
      ) : notification.deviceId ? (
        <AppCard>
          <Text style={{ fontSize: 13, color: palette.textMuted }}>
            Associated charger device is no longer paired or was removed from this account.
          </Text>
        </AppCard>
      ) : null}

      <AppCard>
        <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary }}>
          Recommended Action
        </Text>
        <Text style={{ fontSize: 12, color: palette.textSecondary, marginVertical: 6 }}>
          {recommendedAction.description}
        </Text>
        <AppButton title={recommendedAction.label} size="sm" onPress={navigateAction} />
      </AppCard>

      {deliveryAttempts.length > 0 && (
        <AppCard>
          <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary, marginBottom: 6 }}>
            Delivery Attempts
          </Text>
          {deliveryAttempts.map((a) => (
            <Text key={a.id} style={{ fontSize: 12, color: palette.textSecondary, marginTop: 3 }}>
              {a.channel.toUpperCase()} — {a.status}
              {a.errorMessage ? ` (${a.errorMessage})` : ''}
            </Text>
          ))}
        </AppCard>
      )}

      {relatedActivity.length > 0 && (
        <AppCard>
          <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary, marginBottom: 6 }}>
            Related Activity
          </Text>
          {relatedActivity.map((act) => (
            <Text key={act.id} style={{ fontSize: 12, color: palette.textSecondary, marginTop: 4 }}>
              {act.eventType}: {act.summary}
            </Text>
          ))}
        </AppCard>
      )}
    </ScrollView>
  );
};

export const CriticalAlertsScreen: React.FC = () => {
  const { palette, refreshCriticalAlerts } = useMobileApp();
  const [statusFilter, setStatusFilter] = useState<'ACTIVE' | 'RECOVERED'>('ACTIVE');
  const [alerts, setAlerts] = useState<CriticalAlertItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadAlerts = async () => {
    setLoading(true);
    const res = await mobileServices.notification.listCriticalAlerts({ status: statusFilter });
    setLoading(false);
    if (res.ok) setAlerts(res.data);
  };

  useEffect(() => {
    void loadAlerts();
  }, [statusFilter]);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      <AppCard>
        <Text style={{ fontSize: 12, color: palette.warning, fontWeight: '700' }}>
          Safety Lock Rule: Acknowledging a critical alert does NOT clear the hardware fault or
          re-enable charging. Only controller recovery verification clears active faults.
        </Text>
      </AppCard>

      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
        <AppButton
          title="Active Alerts"
          size="sm"
          variant={statusFilter === 'ACTIVE' ? 'primary' : 'outline'}
          onPress={() => setStatusFilter('ACTIVE')}
        />
        <AppButton
          title="Resolved"
          size="sm"
          variant={statusFilter === 'RECOVERED' ? 'primary' : 'outline'}
          onPress={() => setStatusFilter('RECOVERED')}
        />
      </View>

      {feedback && <Text style={{ color: palette.info, marginBottom: 10 }}>{feedback}</Text>}

      {loading ? (
        <AppLoader label="Loading critical alerts..." />
      ) : alerts.length === 0 ? (
        <EmptyState
          title="No Critical Alerts"
          description="No hardware safety faults match the selected filter."
        />
      ) : (
        alerts.map((a) => (
          <AppCard key={a.id} highlighted={a.status === 'ACTIVE'}>
            <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary }}>
              {a.deviceName} • {a.faultCode} ({a.status})
            </Text>
            <Text style={{ fontSize: 13, color: palette.textSecondary, marginTop: 4 }}>
              {a.description}
            </Text>
            <Text style={{ fontSize: 12, color: palette.danger, marginTop: 4 }}>
              Safety State: {a.controllerSafetyState}
            </Text>
            <Text style={{ fontSize: 11, color: palette.textMuted, marginTop: 4 }}>
              First: {new Date(a.detectedAt).toLocaleString()} • Latest:{' '}
              {new Date(a.latestOccurrenceAt).toLocaleString()} ({a.occurrenceCount}x)
            </Text>
            {a.recoveredAt && (
              <Text style={{ fontSize: 11, color: palette.success, marginTop: 2 }}>
                Recovered: {new Date(a.recoveredAt).toLocaleString()}
              </Text>
            )}
            {a.status === 'ACTIVE' && !a.acknowledgedAt && (
              <View style={{ marginTop: 10 }}>
                <AppButton
                  title="Acknowledge Alert"
                  size="sm"
                  variant="outline"
                  onPress={async () => {
                    const res = await mobileServices.notification.acknowledgeCriticalAlert(a.id);
                    if (res.ok) {
                      setFeedback(`Acknowledged ${a.faultCode}; safety lock remains enforced.`);
                      await Promise.all([loadAlerts(), refreshCriticalAlerts()]);
                    } else {
                      setFeedback(res.error.message);
                    }
                  }}
                />
              </View>
            )}
          </AppCard>
        ))
      )}
    </ScrollView>
  );
};

export const NotificationHistoryScreen: React.FC = () => {
  const { palette } = useMobileApp();
  const [channel, setChannel] = useState('');
  const [items, setItems] = useState<NotificationHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    void mobileServices.notification
      .listNotificationHistory({ limit: 40, channel: channel || undefined })
      .then((res) => {
        setLoading(false);
        if (res.ok) setItems(res.data.items);
      });
  }, [channel]);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
        {(['', 'in_app', 'email', 'push'] as const).map((ch) => (
          <AppButton
            key={ch || 'ALL'}
            title={ch ? ch.toUpperCase() : 'All Channels'}
            size="sm"
            variant={channel === ch ? 'primary' : 'outline'}
            onPress={() => setChannel(ch)}
          />
        ))}
      </View>

      {loading ? (
        <AppLoader label="Loading delivery history..." />
      ) : items.length === 0 ? (
        <EmptyState
          title="No Delivery History"
          description="In-app, push, and Brevo email delivery records appear here."
        />
      ) : (
        items.map((h) => (
          <AppCard key={h.id}>
            <Text style={{ fontWeight: '700', color: palette.textPrimary }}>
              {h.notificationType} • {h.channel.toUpperCase()}
            </Text>
            <Text style={{ fontSize: 12, color: palette.accent, marginTop: 2 }}>
              Status: {h.deliveryStatus}
              {h.deviceName ? ` • ${h.deviceName}` : ''}
            </Text>
            {h.failureReason && (
              <Text style={{ fontSize: 12, color: palette.danger, marginTop: 2 }}>{h.failureReason}</Text>
            )}
            <Text style={{ fontSize: 11, color: palette.textMuted, marginTop: 4 }}>
              Event: {h.eventId} • {new Date(h.createdAt).toLocaleString()}
            </Text>
          </AppCard>
        ))
      )}
    </ScrollView>
  );
};
