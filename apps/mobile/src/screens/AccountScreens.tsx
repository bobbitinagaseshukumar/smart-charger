import React, { useEffect, useState } from 'react';
import { ScrollView, Switch, Text, View } from 'react-native';
import type { AccountPreferences } from '@smart-switch/shared-types';
import { spacing } from '@smart-switch/shared-types';
import { useMobileApp } from '../context/MobileAppContext';
import { mobileServices } from '../services/mobileServices';
import { AppButton, AppCard, AppInput, AppLoader, ErrorState } from '../components/MobileUI';

export const ChangeEmailScreen: React.FC = () => {
  const { palette, user, refreshProfile } = useMobileApp();
  const [newEmail, setNewEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ error?: boolean; text: string } | null>(null);

  const requiresPassword = (user?.authProviders ?? ['email']).includes('email');

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
      keyboardShouldPersistTaps="handled"
    >
      <AppCard>
        <Text style={{ fontSize: 18, fontWeight: '800', color: palette.textPrimary, marginBottom: 6 }}>
          Email Address Management
        </Text>
        <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 14 }}>
          Verification is managed securely via authentication email confirmation. Your profile updates only after verification is completed.
        </Text>

        <View
          style={{
            padding: 12,
            borderRadius: 10,
            backgroundColor: palette.background,
            marginBottom: 14,
          }}
        >
          <Text style={{ fontSize: 11, color: palette.textMuted }}>CURRENT VERIFIED EMAIL</Text>
          <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary }}>
            {user?.email ?? '—'}
          </Text>
          {user?.pendingEmail && (
            <Text style={{ fontSize: 12, color: palette.warning, marginTop: 4 }}>
              Pending verification: {user.pendingEmail}
            </Text>
          )}
        </View>

        <AppInput
          label="New Email Address"
          keyboardType="email-address"
          autoCapitalize="none"
          value={newEmail}
          onChangeText={setNewEmail}
          placeholder="new-email@company.com"
        />

        {requiresPassword && (
          <AppInput
            label="Current Password (Reauthentication)"
            secureTextEntry
            value={currentPassword}
            onChangeText={setCurrentPassword}
          />
        )}

        {msg && (
          <Text style={{ color: msg.error ? palette.danger : palette.success, marginBottom: 12, fontSize: 13 }}>
            {msg.text}
          </Text>
        )}

        <AppButton
          title="Request Email Change"
          loading={saving}
          disabled={saving}
          onPress={async () => {
            if (saving) return;
            setMsg(null);
            if (!newEmail.trim() || !newEmail.includes('@')) {
              return setMsg({ error: true, text: 'Enter a valid new email address.' });
            }
            if (requiresPassword && !currentPassword) {
              return setMsg({ error: true, text: 'Enter your current password to verify.' });
            }
            setSaving(true);
            const res = await mobileServices.user.requestEmailChange({
              newEmail: newEmail.trim(),
              currentPassword: currentPassword || undefined,
            });
            setSaving(false);
            if (res.ok) {
              setNewEmail('');
              setCurrentPassword('');
              await refreshProfile();
              setMsg({ text: res.data.message });
            } else {
              setMsg({ error: true, text: res.error.message });
            }
          }}
        />
      </AppCard>
    </ScrollView>
  );
};

export const AccountPreferencesScreen: React.FC = () => {
  const { palette, setTheme, setLanguage, refreshProfile } = useMobileApp();
  const [prefs, setPrefs] = useState<AccountPreferences | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const loadPrefs = async () => {
    setLoading(true);
    setError(null);
    const res = await mobileServices.user.getPreferences();
    setLoading(false);
    if (res.ok) setPrefs(res.data);
    else setError(res.error.message);
  };

  useEffect(() => {
    void loadPrefs();
  }, []);

  if (loading) return <AppLoader label="Loading preferences..." />;
  if (error || !prefs) {
    return <ErrorState message={error ?? 'Unable to load preferences.'} onRetry={() => void loadPrefs()} />;
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      <AppCard>
        <Text style={{ fontSize: 16, fontWeight: '800', color: palette.textPrimary, marginBottom: 10 }}>
          Theme &amp; Localization
        </Text>

        <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 6 }}>Theme Preference</Text>
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
          {(['light', 'dark', 'system'] as const).map((mode) => (
            <AppButton
              key={mode}
              title={mode.charAt(0).toUpperCase() + mode.slice(1)}
              size="sm"
              variant={prefs.themePreference === mode ? 'primary' : 'outline'}
              onPress={() => {
                setPrefs({ ...prefs, themePreference: mode });
                if (mode === 'light' || mode === 'dark') setTheme(mode);
              }}
            />
          ))}
        </View>

        <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 6 }}>Language</Text>
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
          {(
            [
              ['en', 'EN'],
              ['es', 'ES'],
              ['hi', 'HI'],
              ['fr', 'FR'],
              ['de', 'DE'],
            ] as const
          ).map(([code, label]) => (
            <AppButton
              key={code}
              title={label}
              size="sm"
              variant={prefs.language === code ? 'primary' : 'outline'}
              onPress={() => setPrefs({ ...prefs, language: code })}
            />
          ))}
        </View>

        <AppInput
          label="Timezone"
          value={prefs.timezone}
          onChangeText={(v) => setPrefs({ ...prefs, timezone: v })}
        />

        <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 6 }}>Time Format</Text>
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
          {(['24h', '12h'] as const).map((fmt) => (
            <AppButton
              key={fmt}
              title={fmt === '24h' ? '24-hour' : '12-hour'}
              size="sm"
              variant={prefs.timeFormat === fmt ? 'primary' : 'outline'}
              onPress={() => setPrefs({ ...prefs, timeFormat: fmt })}
            />
          ))}
        </View>

        <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 6 }}>Date Format</Text>
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
          {(['YYYY-MM-DD', 'MM/DD/YYYY', 'DD/MM/YYYY'] as const).map((df) => (
            <AppButton
              key={df}
              title={df}
              size="sm"
              variant={prefs.dateFormat === df ? 'primary' : 'outline'}
              onPress={() => setPrefs({ ...prefs, dateFormat: df })}
            />
          ))}
        </View>

        <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 6 }}>Default Dashboard</Text>
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
          {(['overview', 'devices', 'control', 'automation', 'history'] as const).map((view) => (
            <AppButton
              key={view}
              title={view}
              size="sm"
              variant={prefs.defaultDashboardView === view ? 'primary' : 'outline'}
              onPress={() => setPrefs({ ...prefs, defaultDashboardView: view })}
            />
          ))}
        </View>
      </AppCard>

      <AppCard>
        <Text style={{ fontSize: 16, fontWeight: '800', color: palette.textPrimary, marginBottom: 10 }}>
          Notification Preferences
        </Text>
        {(
          [
            ['emailAlertsEnabled', 'Email Notifications (Brevo)'],
            ['inAppEnabled', 'In-App Notifications'],
            ['pushEnabled', 'Push Notifications'],
            ['chargingUpdatesEnabled', 'Charging Updates'],
            ['automationUpdatesEnabled', 'Automation & Schedule Alerts'],
            ['deviceConnectivityEnabled', 'Connectivity Changes'],
          ] as const
        ).map(([key, label]) => (
          <View
            key={key}
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 10,
            }}
          >
            <Text style={{ color: palette.textPrimary }}>{label}</Text>
            <Switch
              value={Boolean(prefs.notifications[key])}
              onValueChange={(v) =>
                setPrefs({
                  ...prefs,
                  notifications: { ...prefs.notifications, [key]: v },
                })
              }
            />
          </View>
        ))}

        {msg && <Text style={{ color: palette.info, marginBottom: 10 }}>{msg}</Text>}

        <AppButton
          title="Save Preferences"
          loading={saving}
          disabled={saving}
          onPress={async () => {
            if (saving) return;
            setSaving(true);
            const res = await mobileServices.user.updatePreferences({
              themePreference: prefs.themePreference,
              language: prefs.language,
              timezone: prefs.timezone.trim() || 'UTC',
              dateFormat: prefs.dateFormat,
              timeFormat: prefs.timeFormat,
              defaultDashboardView: prefs.defaultDashboardView,
              notifications: prefs.notifications,
            });
            setSaving(false);
            if (res.ok) {
              setPrefs(res.data);
              if (res.data.themePreference === 'light' || res.data.themePreference === 'dark') {
                setTheme(res.data.themePreference);
              }
              setLanguage(res.data.language);
              await refreshProfile();
              setMsg('Preferences saved and synced.');
            } else {
              setMsg(res.error.message);
            }
          }}
        />
      </AppCard>
    </ScrollView>
  );
};

export const DeleteAccountScreen: React.FC = () => {
  const { palette, user, logout } = useMobileApp();
  const [currentPassword, setCurrentPassword] = useState('');
  const [confirmEmail, setConfirmEmail] = useState('');
  const [confirmationText, setConfirmationText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportInfo, setExportInfo] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const requiresPassword = (user?.authProviders ?? ['email']).includes('email');

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
      keyboardShouldPersistTaps="handled"
    >
      <AppCard>
        <Text style={{ fontSize: 16, fontWeight: '800', color: palette.textPrimary, marginBottom: 6 }}>
          Privacy &amp; Personal Data Export
        </Text>
        <Text style={{ fontSize: 12, color: palette.textSecondary, lineHeight: 18, marginBottom: 12 }}>
          Request an authenticated copy of your SMART SWITCH account profile, devices, charging sessions, notifications, and support records. Wi-Fi passwords are never stored in the cloud.
        </Text>
        {exportInfo && (
          <Text style={{ fontSize: 12, color: palette.success, marginBottom: 10 }}>{exportInfo}</Text>
        )}
        <AppButton
          title="Export Personal Data Summary"
          variant="outline"
          loading={exporting}
          disabled={exporting}
          onPress={async () => {
            if (exporting) return;
            setExporting(true);
            setExportInfo(null);
            const res = await mobileServices.user.exportPersonalData();
            setExporting(false);
            if (res.ok) {
              setExportInfo(
                `Export verified at ${res.data.exportedAt}: ${res.data.devices.length} devices, ${res.data.chargingSessions.length} charging sessions, ${res.data.supportTickets.length} support tickets.`
              );
            } else {
              setErrMsg(res.error.message);
            }
          }}
        />
      </AppCard>

      <AppCard>
        <Text style={{ fontSize: 18, fontWeight: '800', color: palette.danger, marginBottom: 8 }}>
          Delete SMART SWITCH Account
        </Text>
        <Text style={{ fontSize: 13, color: palette.textSecondary, lineHeight: 20, marginBottom: 14 }}>
          Deleting your account permanently removes your profile, schedules, and revokes all active sessions.
          Physical hardware switches are unbound cleanly with relays turned OFF — your hardware devices are never damaged or wiped.
          Security audit logs remain anonymized for legal compliance, and a confirmation email will be sent to {user?.email}.
        </Text>

        {requiresPassword ? (
          <AppInput
            label="Current Password (Required)"
            secureTextEntry
            value={currentPassword}
            onChangeText={setCurrentPassword}
          />
        ) : (
          <AppInput
            label="Confirm Account Email"
            autoCapitalize="none"
            keyboardType="email-address"
            value={confirmEmail}
            onChangeText={setConfirmEmail}
            placeholder={user?.email ?? ''}
          />
        )}

        <AppInput
          label='Type "DELETE" to Confirm'
          value={confirmationText}
          onChangeText={setConfirmationText}
          placeholder="DELETE"
          autoCapitalize="characters"
        />

        {errMsg && (
          <Text style={{ color: palette.danger, fontSize: 13, marginBottom: 12 }}>{errMsg}</Text>
        )}

        <AppButton
          title="Permanently Delete Account"
          variant="danger"
          loading={deleting}
          disabled={deleting}
          onPress={async () => {
            if (deleting) return;
            setErrMsg(null);
            if (confirmationText.trim() !== 'DELETE' && confirmationText.trim() !== 'DELETE MY ACCOUNT') {
              return setErrMsg('Type DELETE to confirm permanent account deletion.');
            }
            if (requiresPassword && !currentPassword) {
              return setErrMsg('Enter your current password to verify account ownership.');
            }
            setDeleting(true);
            const res = await mobileServices.user.deleteAccount({
              currentPassword: currentPassword || undefined,
              confirmEmail: confirmEmail || undefined,
              confirmationText: confirmationText.trim(),
            });
            setDeleting(false);
            if (res.ok) {
              await logout();
            } else {
              setErrMsg(res.error.message);
            }
          }}
        />
      </AppCard>
    </ScrollView>
  );
};
