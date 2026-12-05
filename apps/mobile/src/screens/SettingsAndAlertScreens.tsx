import React, { useEffect, useState } from 'react';
import { Image, RefreshControl, ScrollView, Switch, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  evaluatePasswordPolicy,
  spacing,
  type AppNotification,
  type HelpArticleDto,
  type HelpCategorySummaryDto,
  type HelpFaqDto,
  type NotificationFilterTab,
  type NotificationPreferences,
  type SecurityOverviewResponse,
} from '@smart-switch/shared-types';
import { useMobileApp } from '../context/MobileAppContext';
import { mobileServices } from '../services/mobileServices';
import {
  AppButton,
  AppCard,
  AppInput,
  AppLoader,
  ConfirmationDialog,
  EmptyState,
  ErrorState,
} from '../components/MobileUI';
import { NotificationItem } from '../components/MobileDomain';
import type { AppStackParamList } from '../navigation/types';

export const NotificationsScreen: React.FC = () => {
  const nav = useNavigation<NativeStackNavigationProp<AppStackParamList>>();
  const { palette, notifications, unreadCount, activeCriticalAlertsCount, refreshNotifications } =
    useMobileApp();
  const [filter, setFilter] = useState<NotificationFilterTab>('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filteredItems, setFilteredItems] = useState<AppNotification[]>(notifications);
  const [confirmClear, setConfirmClear] = useState(false);

  const loadFiltered = async (targetPage = 1, append = false) => {
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError(null);
    const limit = 25;
    const res = await mobileServices.notification.listNotifications({
      filter,
      search: search.trim() || undefined,
      page: targetPage,
      limit,
    });
    if (append) setLoadingMore(false);
    else setLoading(false);

    if (res.ok) {
      setPage(targetPage);
      const nextItems = res.data.items;
      setFilteredItems((prev) => {
        if (!append) return nextItems;
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...nextItems.filter((n) => !seen.has(n.id))];
      });
      setHasMore(nextItems.length >= limit);
    } else {
      setError(res.error.message);
    }
  };

  useEffect(() => {
    void loadFiltered(1, false);
  }, [filter, notifications]);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
      refreshControl={
        <RefreshControl
          refreshing={loading && filteredItems.length > 0}
          onRefresh={() => {
            void refreshNotifications();
            void loadFiltered(1, false);
          }}
        />
      }
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
        <Text style={{ fontSize: 22, fontWeight: '800', color: palette.textPrimary }}>
          Notifications ({unreadCount} unread)
        </Text>
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
          <AppButton
            title={`Critical (${activeCriticalAlertsCount})`}
            variant={activeCriticalAlertsCount > 0 ? 'danger' : 'outline'}
            size="sm"
            onPress={() => nav.navigate('CriticalAlerts')}
          />
          <AppButton
            title="History"
            variant="outline"
            size="sm"
            onPress={() => nav.navigate('NotificationHistory')}
          />
          <AppButton
            title="Settings"
            variant="outline"
            size="sm"
            onPress={() => nav.navigate('NotificationSettings')}
          />
        </View>
      </View>

      <AppInput
        label="Search title or device"
        value={search}
        onChangeText={setSearch}
        onSubmitEditing={() => void loadFiltered(1, false)}
      />

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
        {(
          ['ALL', 'UNREAD', 'CHARGING', 'DEVICE', 'WARNING', 'CRITICAL', 'SECURITY', 'SUCCESS'] as const
        ).map((tab) => (
          <AppButton
            key={tab}
            title={tab}
            size="sm"
            variant={filter === tab ? 'primary' : 'outline'}
            onPress={() => setFilter(tab)}
          />
        ))}
      </View>

      {filteredItems.length > 0 && (
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
          <AppButton
            title="Read All"
            variant="outline"
            size="sm"
            onPress={async () => {
              const res = await mobileServices.notification.markAllRead();
              if (res.ok) {
                await refreshNotifications();
                await loadFiltered(1, false);
              }
            }}
          />
          <AppButton
            title="Clear All"
            variant="outline"
            size="sm"
            onPress={() => setConfirmClear(true)}
          />
        </View>
      )}

      {loading && filteredItems.length === 0 ? (
        <AppLoader label="Loading notifications..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadFiltered(1, false)} />
      ) : filteredItems.length === 0 ? (
        <EmptyState
          title="No Notifications"
          description="Alerts for charging events, connectivity changes, and security updates appear here."
        />
      ) : (
        <>
          {filteredItems.map((n) => (
            <NotificationItem
              key={n.id}
              item={n}
              onOpen={() => nav.navigate('NotificationDetail', { notificationId: n.id })}
              onMarkRead={async () => {
                const res = await mobileServices.notification.markRead(n.id);
                if (res.ok) await refreshNotifications();
              }}
              onMarkUnread={async () => {
                const res = await mobileServices.notification.markUnread(n.id);
                if (res.ok) await refreshNotifications();
              }}
              onDelete={async () => {
                const res = await mobileServices.notification.deleteNotification(n.id);
                if (res.ok) await refreshNotifications();
              }}
            />
          ))}
          {hasMore && (
            <View style={{ marginTop: 8, marginBottom: 16 }}>
              <AppButton
                title={loadingMore ? 'Loading more...' : 'Load Older Notifications'}
                variant="outline"
                disabled={loadingMore}
                onPress={() => void loadFiltered(page + 1, true)}
              />
            </View>
          )}
        </>
      )}

      <ConfirmationDialog
        visible={confirmClear}
        title="Clear All Inbox Notifications?"
        message="This clears your inbox. Security audit records and delivery logs stay preserved."
        confirmLabel="Clear Inbox"
        onConfirm={async () => {
          setConfirmClear(false);
          const res = await mobileServices.notification.clearAll();
          if (res.ok) await refreshNotifications();
        }}
        onCancel={() => setConfirmClear(false)}
      />
    </ScrollView>
  );
};

export const NotificationSettingsScreen: React.FC = () => {
  const { palette, devices, pushStatus, enablePushNotifications } = useMobileApp();
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [testEmailStatus, setTestEmailStatus] = useState<string | null>(null);
  const [sendingTest, setSendingTest] = useState(false);

  const loadPreferences = async () => {
    setLoading(true);
    setLoadError(null);
    const res = await mobileServices.notification.getPreferences();
    setLoading(false);
    if (res.ok) setPrefs(res.data);
    else setLoadError(res.error.message);
  };

  useEffect(() => {
    void loadPreferences();
  }, []);

  const updateDevicePref = (deviceId: string, enabled: boolean) => {
    if (!prefs) return;
    const current = prefs.devicePreferences ?? {};
    setPrefs({
      ...prefs,
      devicePreferences: {
        ...current,
        [deviceId]: {
          ...(current[deviceId] ?? {}),
          email_enabled: enabled,
        },
      },
    });
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      {loading ? (
        <AppLoader label="Loading notification preferences..." />
      ) : loadError || !prefs ? (
        <ErrorState
          message={loadError ?? 'Unable to load saved notification preferences.'}
          onRetry={() => void loadPreferences()}
        />
      ) : (
        <>
          <AppCard>
            <Text style={{ fontSize: 16, fontWeight: '800', color: palette.textPrimary, marginBottom: 6 }}>
              Device Push Registration
            </Text>
            <Text style={{ fontSize: 12.5, color: palette.textSecondary, marginBottom: 8 }}>
              Status:{' '}
              {pushStatus?.permissionStatus === 'granted'
                ? 'Authorized & Registered'
                : pushStatus?.permissionStatus === 'denied'
                  ? 'Permission Denied (enable in OS Settings)'
                  : pushStatus?.message ?? 'Native device build required for remote push'}
            </Text>
            <AppButton
              title="Refresh Push Registration"
              size="sm"
              variant="outline"
              onPress={async () => {
                const outcome = await enablePushNotifications();
                setMsg(outcome.message);
              }}
            />
          </AppCard>

          <AppCard>
            <Text style={{ fontSize: 16, fontWeight: '800', color: palette.textPrimary, marginBottom: 6 }}>
              Email &amp; Push Notification Settings
            </Text>
            <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 14 }}>
              Critical hardware safety faults and mandatory security alerts cannot be silenced.
            </Text>

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 }}>
              <Text style={{ color: palette.textPrimary }}>In-App Notifications</Text>
              <Switch
                value={prefs.inAppEnabled ?? true}
                onValueChange={(v) => setPrefs({ ...prefs, inAppEnabled: v })}
              />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 }}>
              <Text style={{ color: palette.textPrimary }}>Push Notifications (Android / iOS)</Text>
              <Switch
                value={prefs.pushEnabled}
                onValueChange={(v) => setPrefs({ ...prefs, pushEnabled: v })}
              />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 }}>
              <Text style={{ color: palette.textPrimary, fontWeight: '700' }}>Email Notifications (Brevo)</Text>
              <Switch
                value={prefs.emailAlertsEnabled}
                onValueChange={(v) => setPrefs({ ...prefs, emailAlertsEnabled: v })}
              />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 }}>
              <Text style={{ color: palette.textPrimary }}>Informational Emails</Text>
              <Switch
                value={prefs.informationalEmails ?? true}
                onValueChange={(v) => setPrefs({ ...prefs, informationalEmails: v })}
              />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 }}>
              <Text style={{ color: palette.textPrimary }}>Charging &amp; Threshold Alerts</Text>
              <Switch
                value={prefs.chargingUpdatesEnabled ?? prefs.categories?.CHARGING_STARTED ?? true}
                onValueChange={(v) =>
                  setPrefs({
                    ...prefs,
                    chargingUpdatesEnabled: v,
                    categories: {
                      ...prefs.categories,
                      CHARGING_STARTED: v,
                      CHARGING_STOPPED: v,
                      TARGET_REACHED: v,
                    },
                  })
                }
              />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 }}>
              <Text style={{ color: palette.textPrimary }}>Schedule &amp; Timer Alerts</Text>
              <Switch
                value={prefs.automationUpdatesEnabled ?? prefs.categories?.SCHEDULE_STARTED ?? true}
                onValueChange={(v) =>
                  setPrefs({
                    ...prefs,
                    automationUpdatesEnabled: v,
                    categories: {
                      ...prefs.categories,
                      SCHEDULE_STARTED: v,
                      SCHEDULE_COMPLETED: v,
                    },
                  })
                }
              />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 }}>
              <Text style={{ color: palette.textPrimary }}>Device Connection Alerts</Text>
              <Switch
                value={prefs.deviceConnectivityEnabled ?? prefs.categories?.DEVICE_DISCONNECTED ?? true}
                onValueChange={(v) =>
                  setPrefs({
                    ...prefs,
                    deviceConnectivityEnabled: v,
                    categories: {
                      ...prefs.categories,
                      DEVICE_DISCONNECTED: v,
                      DEVICE_RECONNECTED: v,
                      PAIRING_COMPLETED: v,
                    },
                  })
                }
              />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 }}>
              <Text style={{ color: palette.textPrimary }}>General Device Warnings</Text>
              <Switch
                value={prefs.warningEmails ?? true}
                onValueChange={(v) => setPrefs({ ...prefs, warningEmails: v })}
              />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 }}>
              <Text style={{ color: palette.textPrimary }}>Account &amp; Security Emails</Text>
              <Switch
                value={prefs.accountSecurityEmails ?? true}
                onValueChange={(v) => setPrefs({ ...prefs, accountSecurityEmails: v })}
              />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 }}>
              <Text style={{ color: palette.textPrimary }}>Daily Charging Summary</Text>
              <Switch
                value={prefs.dailySummaryEnabled ?? false}
                onValueChange={(v) => setPrefs({ ...prefs, dailySummaryEnabled: v })}
              />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 14 }}>
              <Text style={{ color: palette.textPrimary }}>Monthly Charging Report</Text>
              <Switch
                value={prefs.monthlySummaryEnabled ?? true}
                onValueChange={(v) => setPrefs({ ...prefs, monthlySummaryEnabled: v })}
              />
            </View>

            {devices.length > 0 && (
              <View style={{ marginBottom: 14 }}>
                <Text style={{ fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
                  Per-Device Email Alerts
                </Text>
                {devices.map((d) => (
                  <View key={d.id} style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 }}>
                    <Text style={{ color: palette.textSecondary }}>{d.name}</Text>
                    <Switch
                      value={prefs.devicePreferences?.[d.id]?.email_enabled ?? true}
                      onValueChange={(v) => updateDevicePref(d.id, v)}
                    />
                  </View>
                ))}
              </View>
            )}

            {msg && <Text style={{ color: palette.info, marginBottom: 10 }}>{msg}</Text>}
            <AppButton
              title={saving ? 'Saving Preferences...' : 'Save Notification Preferences'}
              disabled={saving}
              onPress={async () => {
                setSaving(true);
                const res = await mobileServices.notification.updatePreferences(prefs);
                setSaving(false);
                if (res.ok) {
                  setPrefs(res.data);
                  setMsg('Notification preferences saved on server.');
                } else {
                  setMsg(res.error.message);
                }
              }}
            />

            <View style={{ marginTop: 12 }}>
              <AppButton
                title={sendingTest ? 'Sending Test Email...' : 'Send Test Email'}
                variant="outline"
                onPress={async () => {
                  setSendingTest(true);
                  setTestEmailStatus(null);
                  const res = await mobileServices.notification.sendTestEmail();
                  setSendingTest(false);
                  if (res.ok) {
                    setTestEmailStatus(
                      `Accepted by Brevo (${res.data.status}) -> ${res.data.recipientEmail}` +
                        (res.data.providerMessageId ? ` [ID: ${res.data.providerMessageId}]` : '')
                    );
                  } else {
                    setTestEmailStatus(`Failed: ${res.error.message}`);
                  }
                }}
              />
              {testEmailStatus && (
                <Text style={{ color: palette.info, marginTop: 8, fontSize: 12 }}>{testEmailStatus}</Text>
              )}
            </View>
          </AppCard>
        </>
      )}
    </ScrollView>
  );
};

export const EditProfileScreen: React.FC = () => {
  const { palette, user, refreshProfile } = useMobileApp();
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [phoneNumber, setPhoneNumber] = useState(user?.phoneNumber ?? '');
  const [timezone, setTimezone] = useState(
    user?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  );
  const [avatarDataUrl, setAvatarDataUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ error?: boolean; text: string } | null>(null);

  useEffect(() => {
    void refreshProfile();
  }, [refreshProfile]);

  useEffect(() => {
    if (!user) return;
    setFullName(user.fullName ?? '');
    setPhoneNumber(user.phoneNumber ?? '');
    setTimezone(user.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC');
  }, [user?.id, user?.fullName, user?.phoneNumber, user?.timezone]);

  const initials = (user?.fullName || user?.email || 'SS').slice(0, 2).toUpperCase();

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
      keyboardShouldPersistTaps="handled"
    >
      <AppCard>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 14 }}>
          {user?.avatarUrl ? (
            <Image
              source={{ uri: user.avatarUrl }}
              style={{ width: 64, height: 64, borderRadius: 32 }}
            />
          ) : (
            <View
              style={{
                width: 64,
                height: 64,
                borderRadius: 32,
                backgroundColor: palette.accent,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ color: '#FFFFFF', fontSize: 20, fontWeight: '800' }}>{initials}</Text>
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: palette.textPrimary }}>
              {user?.fullName || 'Account'}
            </Text>
            <Text style={{ fontSize: 12, color: palette.textMuted }}>{user?.email}</Text>
            <Text style={{ fontSize: 11, color: palette.textMuted, marginTop: 2 }}>
              ID: {user?.id ?? '—'} • Status: {user?.accountStatus ?? 'active'}
            </Text>
          </View>
        </View>

        <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 10 }}>
          Last updated: {user?.updatedAt ? new Date(user.updatedAt).toLocaleString() : '—'}
        </Text>

        <AppInput
          label="Profile Photo Data URL (PNG/JPEG/WEBP)"
          value={avatarDataUrl}
          onChangeText={setAvatarDataUrl}
          placeholder="data:image/png;base64,..."
          autoCapitalize="none"
        />

        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
          <AppButton
            title="Upload Photo"
            size="sm"
            variant="outline"
            disabled={!avatarDataUrl.trim() || saving}
            onPress={async () => {
              setSaving(true);
              const res = await mobileServices.user.uploadAvatar({ dataUrl: avatarDataUrl.trim() });
              setSaving(false);
              if (res.ok) {
                setAvatarDataUrl('');
                await refreshProfile();
                setMsg({ text: 'Profile photo updated.' });
              } else {
                setMsg({ error: true, text: res.error.message });
              }
            }}
          />
          {user?.avatarUrl && (
            <AppButton
              title="Remove Photo"
              size="sm"
              variant="danger"
              disabled={saving}
              onPress={async () => {
                setSaving(true);
                const res = await mobileServices.user.removeAvatar();
                setSaving(false);
                if (res.ok) {
                  await refreshProfile();
                  setMsg({ text: 'Profile photo removed.' });
                } else {
                  setMsg({ error: true, text: res.error.message });
                }
              }}
            />
          )}
        </View>

        <AppInput label="Full Name" value={fullName} onChangeText={setFullName} />
        <AppInput
          label="Phone Number (Optional)"
          value={phoneNumber}
          onChangeText={setPhoneNumber}
          keyboardType="phone-pad"
          placeholder="+1 555 019 2834"
        />
        <AppInput label="Timezone" value={timezone} onChangeText={setTimezone} />

        {msg && (
          <Text style={{ color: msg.error ? palette.danger : palette.info, marginBottom: 10 }}>
            {msg.text}
          </Text>
        )}

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <AppButton
              title="Save Profile"
              loading={saving}
              disabled={saving}
              onPress={async () => {
                if (!fullName.trim()) {
                  return setMsg({ error: true, text: 'Full name is required.' });
                }
                setSaving(true);
                const res = await mobileServices.user.updateProfile({
                  fullName: fullName.trim(),
                  phoneNumber: phoneNumber.trim() ? phoneNumber.trim() : null,
                  timezone: timezone.trim() || 'UTC',
                });
                setSaving(false);
                if (res.ok) {
                  await refreshProfile();
                  setMsg({ text: 'Profile saved and synced.' });
                } else {
                  setMsg({ error: true, text: res.error.message });
                }
              }}
            />
          </View>
          <View style={{ flex: 1 }}>
            <AppButton
              title="Cancel"
              variant="outline"
              disabled={saving}
              onPress={() => {
                setFullName(user?.fullName ?? '');
                setPhoneNumber(user?.phoneNumber ?? '');
                setTimezone(user?.timezone ?? 'UTC');
                setMsg(null);
              }}
            />
          </View>
        </View>
      </AppCard>
    </ScrollView>
  );
};

export const ChangePasswordScreen: React.FC = () => {
  const { palette } = useMobileApp();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const policy = evaluatePasswordPolicy(newPassword);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
      keyboardShouldPersistTaps="handled"
    >
      <AppCard>
        <Text style={{ fontSize: 18, fontWeight: '800', color: palette.textPrimary, marginBottom: 12 }}>
          Change Password
        </Text>
        <AppInput
          label="Current Password"
          secureTextEntry
          value={currentPassword}
          onChangeText={setCurrentPassword}
        />
        <AppInput
          label="New Password"
          secureTextEntry
          value={newPassword}
          onChangeText={setNewPassword}
          hint={
            newPassword
              ? `Strength: ${policy.label} — minimum 6 characters (upper, lower, number, symbol boost strength)`
              : 'Minimum 6 characters required'
          }
        />
        <AppInput
          label="Confirm New Password"
          secureTextEntry
          value={confirmPassword}
          onChangeText={setConfirmPassword}
        />
        {msg && <Text style={{ color: palette.info, marginBottom: 10 }}>{msg}</Text>}
        <AppButton
          title="Save New Password"
          loading={saving}
          disabled={saving}
          onPress={async () => {
            if (saving) return;
            if (!currentPassword) return setMsg('Enter your current password.');
            if (!policy.valid) return setMsg(`Password requirements: ${policy.errors.join(', ')}.`);
            if (newPassword !== confirmPassword) return setMsg('Passwords do not match.');

            setSaving(true);
            const res = await mobileServices.auth.changePassword({
              currentPassword,
              newPassword,
              confirmPassword,
            });
            setSaving(false);
            if (res.ok) {
              setCurrentPassword('');
              setNewPassword('');
              setConfirmPassword('');
              setMsg(res.data.message);
            } else {
              setMsg(res.error.message);
            }
          }}
        />
      </AppCard>
    </ScrollView>
  );
};

export const AccountSecurityScreen: React.FC = () => {
  const { palette, user, logout } = useMobileApp();
  const [overview, setOverview] = useState<SecurityOverviewResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadOverview = async () => {
    const res = await mobileServices.user.getSecurityOverview();
    if (res.ok) {
      setOverview(res.data);
      return;
    }
    const sess = await mobileServices.user.getSessions();
    if (sess.ok) {
      setOverview({
        lastSuccessfulLoginAt: user?.lastLoginAt ?? null,
        authProviders: user?.authProviders ?? ['email'],
        emailVerified: user?.emailVerified ?? true,
        pendingEmail: user?.pendingEmail ?? null,
        passwordResetHistory: [],
        recentActivity: [],
        sessions: sess.data,
      });
    }
  };

  useEffect(() => {
    void loadOverview();
  }, []);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      <AppCard>
        <Text style={{ fontSize: 16, fontWeight: '800', color: palette.textPrimary, marginBottom: 6 }}>
          Login &amp; Security Overview
        </Text>
        <Text style={{ fontSize: 12, color: palette.textMuted }}>
          Last Successful Login:{' '}
          {overview?.lastSuccessfulLoginAt
            ? new Date(overview.lastSuccessfulLoginAt).toLocaleString()
            : 'Unavailable'}
        </Text>
        {overview && overview.passwordResetHistory.length > 0 && (
          <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 4 }}>
            Latest password event: {overview.passwordResetHistory[0].summary} (
            {new Date(overview.passwordResetHistory[0].createdAt).toLocaleString()})
          </Text>
        )}
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
          <AppButton
            title="Sign Out Other Devices"
            size="sm"
            variant="outline"
            disabled={busy}
            onPress={async () => {
              setBusy(true);
              const res = await mobileServices.user.revokeOtherSessions();
              setBusy(false);
              if (res.ok) {
                setStatusMsg('Other active devices signed out.');
                void loadOverview();
              } else {
                setStatusMsg(res.error.message);
              }
            }}
          />
          <AppButton
            title="Sign Out All"
            size="sm"
            variant="danger"
            disabled={busy}
            onPress={async () => {
              setBusy(true);
              await mobileServices.user.revokeAllSessions();
              setBusy(false);
              await logout();
            }}
          />
        </View>
        {statusMsg && (
          <Text style={{ color: palette.info, marginTop: 8, fontSize: 12 }}>{statusMsg}</Text>
        )}
      </AppCard>

      {!overview || overview.sessions.length === 0 ? (
        <EmptyState
          title="Active Sessions"
          description="Session management list will appear once connected to the authenticated backend."
        />
      ) : (
        overview.sessions.map((s) => (
          <AppCard key={s.id}>
            <Text style={{ fontWeight: '700', color: palette.textPrimary }}>
              {s.browserOrPlatform ?? s.deviceLabel} {s.current ? '(Current Session)' : ''}
            </Text>
            <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 8 }}>
              {s.deviceType ?? s.platform} • {s.approximateLocation ?? 'Location unavailable'} •{' '}
              {new Date(s.lastActiveAt).toLocaleString()}
            </Text>
            <AppButton
              title={s.current ? 'Sign Out This Device' : 'Revoke Session'}
              variant="danger"
              size="sm"
              disabled={busy}
              onPress={async () => {
                const res = await mobileServices.user.revokeSession(s.id);
                if (res.ok) {
                  if (s.current) {
                    await logout();
                    return;
                  }
                  setOverview((prev) =>
                    prev ? { ...prev, sessions: prev.sessions.filter((x) => x.id !== s.id) } : prev
                  );
                }
              }}
            />
          </AppCard>
        ))
      )}

      {overview && overview.recentActivity.length > 0 && (
        <AppCard>
          <Text style={{ fontSize: 15, fontWeight: '800', color: palette.textPrimary, marginBottom: 8 }}>
            Recent Security Activity
          </Text>
          {overview.recentActivity.slice(0, 8).map((item) => (
            <View key={item.id} style={{ paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: palette.border }}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: palette.textPrimary }}>
                {item.summary}
              </Text>
              <Text style={{ fontSize: 11, color: palette.textMuted }}>
                {new Date(item.createdAt).toLocaleString()} • {item.result}
              </Text>
            </View>
          ))}
        </AppCard>
      )}
    </ScrollView>
  );
};

export const ThemeSettingsScreen: React.FC = () => {
  const { palette, theme, setTheme } = useMobileApp();
  return (
    <View style={{ flex: 1, backgroundColor: palette.background, padding: spacing.lg, gap: 12 }}>
      <AppButton
        title="Light Theme"
        variant={theme === 'light' ? 'primary' : 'outline'}
        onPress={() => {
          setTheme('light');
          void mobileServices.user.updatePreferences({ themePreference: 'light' });
        }}
      />
      <AppButton
        title="Dark Theme"
        variant={theme === 'dark' ? 'primary' : 'outline'}
        onPress={() => {
          setTheme('dark');
          void mobileServices.user.updatePreferences({ themePreference: 'dark' });
        }}
      />
    </View>
  );
};

export const LanguageSettingsScreen: React.FC = () => {
  const { palette, language, setLanguage } = useMobileApp();
  const langs: Array<{ code: 'en' | 'es' | 'hi' | 'fr' | 'de'; label: string }> = [
    { code: 'en', label: 'English' },
    { code: 'es', label: 'Español' },
    { code: 'hi', label: 'हिन्दी' },
    { code: 'fr', label: 'Français' },
    { code: 'de', label: 'Deutsch' },
  ];
  return (
    <View style={{ flex: 1, backgroundColor: palette.background, padding: spacing.lg, gap: 10 }}>
      {langs.map((l) => (
        <AppButton
          key={l.code}
          title={l.label}
          variant={language === l.code ? 'primary' : 'outline'}
          onPress={() => {
            setLanguage(l.code);
            void mobileServices.user.updatePreferences({ language: l.code });
          }}
        />
      ))}
    </View>
  );
};

export const HelpCentreScreen: React.FC = () => {
  const nav = useNavigation<NativeStackNavigationProp<AppStackParamList>>();
  const { palette } = useMobileApp();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [categories, setCategories] = useState<HelpCategorySummaryDto[]>([]);
  const [articles, setArticles] = useState<HelpArticleDto[]>([]);
  const [faqs, setFaqs] = useState<HelpFaqDto[]>([]);
  const [loading, setLoading] = useState(true);

  const loadHelp = async (qVal = query, catVal = category) => {
    setLoading(true);
    const res = await mobileServices.help.search({
      q: qVal.trim() || undefined,
      category: catVal || undefined,
    });
    setLoading(false);
    if (res.ok) {
      setCategories(res.data.categories);
      setArticles(res.data.articles);
      setFaqs(res.data.faqs);
    }
  };

  useEffect(() => {
    void loadHelp('', '');
  }, []);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      <Text style={{ fontSize: 22, fontWeight: '800', color: palette.textPrimary, marginBottom: 10 }}>
        Help &amp; Support Center
      </Text>

      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <AppButton title="Guided Troubleshooting" size="sm" onPress={() => nav.navigate('Troubleshooting')} />
        <AppButton title="My Support Tickets" size="sm" variant="outline" onPress={() => nav.navigate('MySupportTickets')} />
        <AppButton title="New Ticket" size="sm" variant="outline" onPress={() => nav.navigate('CreateSupportTicket')} />
      </View>

      <AppInput label="Search Help Articles & FAQs" value={query} onChangeText={setQuery} placeholder="Bluetooth, Wi-Fi, OTP, battery..." />
      <View style={{ marginBottom: 12 }}>
        <AppButton title={loading ? 'Searching...' : 'Search'} size="sm" onPress={() => void loadHelp(query, category)} />
      </View>

      {categories.length > 0 && (
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
          <AppButton
            title="All"
            size="sm"
            variant={!category ? 'primary' : 'outline'}
            onPress={() => { setCategory(''); void loadHelp(query, ''); }}
          />
          {categories.slice(0, 8).map((c) => (
            <AppButton
              key={c.categoryKey}
              title={c.categoryLabel}
              size="sm"
              variant={category === c.categoryKey ? 'primary' : 'outline'}
              onPress={() => { setCategory(c.categoryKey); void loadHelp(query, c.categoryKey); }}
            />
          ))}
        </View>
      )}

      {articles.length === 0 ? (
        <EmptyState title="No matching articles" description="Try another keyword or open a support ticket." />
      ) : (
        articles.slice(0, 8).map((a) => (
          <View key={a.slug} style={{ marginBottom: 8 }}>
            <AppCard>
              <Text style={{ fontSize: 11, fontWeight: '700', color: palette.accent }}>{a.categoryLabel}</Text>
              <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginTop: 2 }}>{a.title}</Text>
              <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 4, marginBottom: 8 }}>{a.summary}</Text>
              <AppButton title="Read Guide" size="sm" variant="outline" onPress={() => nav.navigate('HelpArticleDetail', { slug: a.slug })} />
            </AppCard>
          </View>
        ))
      )}

      {faqs.length > 0 && (
        <View style={{ marginTop: 10 }}>
          <AppCard>
            <Text style={{ fontSize: 16, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
              Frequently Asked Questions
            </Text>
            {faqs.slice(0, 6).map((f) => (
              <View key={f.slug} style={{ marginBottom: 10 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: palette.textPrimary }}>{f.question}</Text>
                <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>{f.answer}</Text>
              </View>
            ))}
          </AppCard>
        </View>
      )}
    </ScrollView>
  );
};

export const AboutScreen: React.FC = () => {
  const { palette } = useMobileApp();
  return (
    <View style={{ flex: 1, backgroundColor: palette.background, padding: spacing.lg }}>
      <AppCard>
        <Text style={{ fontSize: 18, fontWeight: '800', color: palette.textPrimary }}>
          SMART SWITCH Mobile
        </Text>
        <Text style={{ fontSize: 13, color: palette.textMuted, marginTop: 4 }}>
          Version 1.0.0 • Commercial Smart Charging Control Ecosystem
        </Text>
      </AppCard>
    </View>
  );
};

export const LogoutConfirmScreen: React.FC<
  NativeStackScreenProps<AppStackParamList, 'LogoutConfirm'>
> = ({ navigation }) => {
  const { palette, logout } = useMobileApp();
  return (
    <View style={{ flex: 1, backgroundColor: palette.background, padding: spacing.xl, justifyContent: 'center' }}>
      <AppCard>
        <Text style={{ fontSize: 18, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
          Sign out of SMART SWITCH?
        </Text>
        <Text style={{ fontSize: 14, color: palette.textSecondary, marginBottom: 16 }}>
          Your saved hardware rules will keep running locally on paired switches.
        </Text>
        <View style={{ gap: 10 }}>
          <AppButton title="Confirm Log Out" variant="danger" onPress={() => void logout()} />
          <AppButton title="Cancel" variant="outline" onPress={() => navigation.goBack()} />
        </View>
      </AppCard>
    </View>
  );
};
