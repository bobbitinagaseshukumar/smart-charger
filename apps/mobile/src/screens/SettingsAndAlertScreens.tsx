import React, { useEffect, useState } from 'react';
import { ScrollView, Switch, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  evaluatePasswordPolicy,
  spacing,
  type NotificationPreferences,
  type SecuritySessionInfo,
} from '@smart-switch/shared-types';
import { useMobileApp } from '../context/MobileAppContext';
import { mobileServices } from '../services/mobileServices';
import { AppButton, AppCard, AppInput, EmptyState } from '../components/MobileUI';
import { NotificationItem } from '../components/MobileDomain';
import type { AppStackParamList } from '../navigation/types';

export const NotificationsScreen: React.FC = () => {
  const { palette, notifications, refreshNotifications } = useMobileApp();

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 14 }}>
        <Text style={{ fontSize: 22, fontWeight: '800', color: palette.textPrimary }}>
          Notifications ({notifications.filter((n) => !n.isRead).length} unread)
        </Text>
        {notifications.length > 0 && (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <AppButton
              title="Read All"
              variant="outline"
              size="sm"
              onPress={async () => {
                const res = await mobileServices.notification.markAllRead?.();
                if (res?.ok) await refreshNotifications();
              }}
            />
            <AppButton
              title="Clear All"
              variant="outline"
              size="sm"
              onPress={async () => {
                const res = await mobileServices.notification.clearAll();
                if (res.ok) await refreshNotifications();
              }}
            />
          </View>
        )}
      </View>

      {notifications.length === 0 ? (
        <EmptyState
          title="No Notifications"
          description="Alerts for charging events, connectivity changes, and security updates appear here."
        />
      ) : (
        notifications.map((n) => (
          <NotificationItem
            key={n.id}
            item={n}
            onMarkRead={async () => {
              const res = await mobileServices.notification.markRead(n.id);
              if (res.ok) await refreshNotifications();
            }}
          />
        ))
      )}
    </ScrollView>
  );
};

export const NotificationSettingsScreen: React.FC = () => {
  const { palette, devices } = useMobileApp();
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [testEmailStatus, setTestEmailStatus] = useState<string | null>(null);
  const [sendingTest, setSendingTest] = useState(false);

  useEffect(() => {
    void mobileServices.notification.getPreferences().then((res) => {
      if (res.ok) setPrefs(res.data);
    });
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
      {!prefs ? (
        <EmptyState
          title="Preferences Unavailable"
          description="Connect to the SMART SWITCH backend to load and update notification preferences."
        />
      ) : (
        <>
          <AppCard>
            <Text style={{ fontSize: 16, fontWeight: '800', color: palette.textPrimary, marginBottom: 6 }}>
              Email &amp; Push Notification Settings
            </Text>
            <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 14 }}>
              Critical hardware safety faults and mandatory security alerts cannot be silenced.
            </Text>

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 }}>
              <Text style={{ color: palette.textPrimary }}>Push Notifications</Text>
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
              <Text style={{ color: palette.textPrimary }}>Charging Updates</Text>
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
              <Text style={{ color: palette.textPrimary }}>Warning Emails</Text>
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
              title="Save Notification Preferences"
              onPress={async () => {
                const res = await mobileServices.notification.updatePreferences(prefs);
                setMsg(res.ok ? 'Email preferences saved.' : res.error.message);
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
  const { palette, user } = useMobileApp();
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [timezone, setTimezone] = useState(
    user?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  );
  const [msg, setMsg] = useState<string | null>(null);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      <AppCard>
        <AppInput label="Full Name" value={fullName} onChangeText={setFullName} />
        <AppInput label="Timezone" value={timezone} onChangeText={setTimezone} />
        {msg && <Text style={{ color: palette.info, marginBottom: 10 }}>{msg}</Text>}
        <AppButton
          title="Save Profile"
          onPress={async () => {
            const res = await mobileServices.user.updateProfile({ fullName, timezone });
            setMsg(res.ok ? 'Profile updated.' : res.error.message);
          }}
        />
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
              ? `Strength: ${policy.label} — 12+ chars, upper, lower, number, symbol`
              : 'Minimum 12 characters with upper, lower, number & symbol'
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
  const { palette } = useMobileApp();
  const [sessions, setSessions] = useState<SecuritySessionInfo[]>([]);

  useEffect(() => {
    void mobileServices.user.getSessions().then((res) => {
      if (res.ok) setSessions(res.data);
    });
  }, []);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      {sessions.length === 0 ? (
        <EmptyState
          title="Active Sessions"
          description="Session management list will appear once connected to the authenticated backend."
        />
      ) : (
        sessions.map((s) => (
          <AppCard key={s.id}>
            <Text style={{ fontWeight: '700', color: palette.textPrimary }}>{s.deviceLabel}</Text>
            <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 8 }}>
              {s.platform} • {new Date(s.lastActiveAt).toLocaleString()}
            </Text>
            {!s.current && (
              <AppButton
                title="Revoke Session"
                variant="danger"
                size="sm"
                onPress={async () => {
                  const res = await mobileServices.user.revokeSession(s.id);
                  if (res.ok) setSessions((prev) => prev.filter((x) => x.id !== s.id));
                }}
              />
            )}
          </AppCard>
        ))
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
        onPress={() => setTheme('light')}
      />
      <AppButton
        title="Dark Theme"
        variant={theme === 'dark' ? 'primary' : 'outline'}
        onPress={() => setTheme('dark')}
      />
    </View>
  );
};

export const LanguageSettingsScreen: React.FC = () => {
  const { palette, language, setLanguage } = useMobileApp();
  const langs = [
    { code: 'en', label: 'English' },
    { code: 'es', label: 'Español' },
    { code: 'hi', label: 'हिन्दी' },
  ];
  return (
    <View style={{ flex: 1, backgroundColor: palette.background, padding: spacing.lg, gap: 10 }}>
      {langs.map((l) => (
        <AppButton
          key={l.code}
          title={l.label}
          variant={language === l.code ? 'primary' : 'outline'}
          onPress={() => setLanguage(l.code)}
        />
      ))}
    </View>
  );
};

export const HelpCentreScreen: React.FC = () => {
  const { palette } = useMobileApp();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      <AppCard>
        <Text style={{ fontSize: 16, fontWeight: '700', color: palette.textPrimary, marginBottom: 6 }}>
          Background Battery Monitoring (Android &amp; iOS)
        </Text>
        <Text style={{ fontSize: 13, color: palette.textSecondary, lineHeight: 20 }}>
          Android uses a Foreground Service when automatic percentage mode is armed. iOS restricts
          continuous background polling; use BLE background wake or Apple Shortcuts automations for
          reliable unattended percentage triggers.
        </Text>
      </AppCard>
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
