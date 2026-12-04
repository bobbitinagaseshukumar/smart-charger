import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Globe,
  KeyRound,
  Laptop,
  LogOut,
  Mail,
  Monitor,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Smartphone,
  Tablet,
  Trash2,
  User,
} from 'lucide-react';
import type {
  AccountPreferences,
  DeletableDataCategory,
  SecurityOverviewResponse,
} from '@smart-switch/shared-types';
import { evaluatePasswordPolicy } from '@smart-switch/shared-types';
import { PasswordStrengthMeter } from '../public/AuthPages';
import {
  AppButton,
  AppHeader,
  AppInput,
  AppLoader,
  ConfirmationDialog,
  ErrorState,
} from '../../components';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { webServices } from '../../services/webServices';

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

const COMMON_TIMEZONES = [
  'UTC',
  'Asia/Kolkata',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
];

function formatDateTime(iso: string | null | undefined, dateFormat = 'YYYY-MM-DD', timeFormat: '12h' | '24h' = '24h'): string {
  if (!iso) return 'Not available';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Not available';
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const datePart =
    dateFormat === 'MM/DD/YYYY'
      ? `${mm}/${dd}/${yyyy}`
      : dateFormat === 'DD/MM/YYYY'
      ? `${dd}/${mm}/${yyyy}`
      : `${yyyy}-${mm}-${dd}`;
  const timePart = date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: timeFormat === '12h',
  });
  return `${datePart} ${timePart}`;
}

function getUserInitials(name?: string | null, email?: string | null): string {
  const src = (name || email || 'SS').trim();
  const parts = src.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return src.slice(0, 2).toUpperCase();
}

const AccountSectionTabs: React.FC = () => (
  <nav className="account-tabs" aria-label="Account sections">
    <NavLink
      to="/app/profile"
      className={({ isActive }) => `account-tab ${isActive ? 'active' : ''}`}
    >
      <User size={15} />
      <span>Profile &amp; Photo</span>
    </NavLink>
    <NavLink
      to="/app/security"
      className={({ isActive }) => `account-tab ${isActive ? 'active' : ''}`}
    >
      <ShieldCheck size={15} />
      <span>Security, Email &amp; Sessions</span>
    </NavLink>
    <NavLink
      to="/app/preferences"
      className={({ isActive }) => `account-tab ${isActive ? 'active' : ''}`}
    >
      <Sliders size={15} />
      <span>Preferences</span>
    </NavLink>
  </nav>
);

const SessionDeviceIcon: React.FC<{ deviceType?: string }> = ({ deviceType }) => {
  const norm = (deviceType ?? '').toLowerCase();
  if (norm === 'mobile') return <Smartphone size={18} />;
  if (norm === 'tablet') return <Tablet size={18} />;
  if (norm === 'desktop') return <Laptop size={18} />;
  return <Monitor size={18} />;
};

export const AccountProfilePage: React.FC = () => {
  const { user, refreshProfile } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [phoneNumber, setPhoneNumber] = useState(user?.phoneNumber ?? '');
  const [timezone, setTimezone] = useState(
    user?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC'
  );

  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Avatar state
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarMsg, setAvatarMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    void refreshProfile();
  }, []);

  useEffect(() => {
    if (!user) return;
    setFullName(user.fullName ?? '');
    setPhoneNumber(user.phoneNumber ?? '');
    setTimezone(user.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC');
  }, [user?.id, user?.fullName, user?.phoneNumber, user?.timezone]);

  const timezoneChoices = useMemo(() => {
    const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const set = new Set([...COMMON_TIMEZONES, localTz, timezone].filter(Boolean));
    return Array.from(set);
  }, [timezone]);

  const isDirty =
    fullName.trim() !== (user?.fullName ?? '') ||
    (phoneNumber.trim() || '') !== (user?.phoneNumber ?? '') ||
    timezone.trim() !== (user?.timezone ?? 'UTC');

  const handleCancelChanges = () => {
    setFullName(user?.fullName ?? '');
    setPhoneNumber(user?.phoneNumber ?? '');
    setTimezone(user?.timezone ?? 'UTC');
    setProfileMsg(null);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (profileSaving) return;
    setProfileMsg(null);

    const trimmedName = fullName.trim();
    if (!trimmedName || trimmedName.length > 120) {
      setProfileMsg({ type: 'error', text: 'Full name must be between 1 and 120 characters.' });
      return;
    }

    const trimmedPhone = phoneNumber.trim();
    if (trimmedPhone && !/^\+?[0-9\s\-()]{7,20}$/.test(trimmedPhone)) {
      setProfileMsg({
        type: 'error',
        text: 'Phone number must be 7-20 digits or formatting characters (+, spaces, hyphens).',
      });
      return;
    }

    setProfileSaving(true);
    const res = await webServices.user.updateProfile({
      fullName: trimmedName,
      phoneNumber: trimmedPhone ? trimmedPhone : null,
      timezone: timezone.trim() || 'UTC',
    });
    setProfileSaving(false);

    if (res.ok) {
      await refreshProfile();
      setProfileMsg({ type: 'success', text: 'Profile details saved and synchronized.' });
    } else {
      setProfileMsg({ type: 'error', text: res.error.message });
    }
  };

  const handleSelectAvatarFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    setAvatarMsg(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      setAvatarMsg({ type: 'error', text: 'Unsupported file format. Please choose a PNG, JPEG, or WEBP image.' });
      e.target.value = '';
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setAvatarMsg({ type: 'error', text: 'Selected image exceeds the 2 MB maximum file limit.' });
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPreviewDataUrl(reader.result);
        setSelectedFileName(file.name);
      }
    };
    reader.onerror = () => {
      setAvatarMsg({ type: 'error', text: 'Unable to read the selected image file.' });
    };
    reader.readAsDataURL(file);
  };

  const handleUploadAvatar = async () => {
    if (!previewDataUrl || avatarBusy) return;
    setAvatarBusy(true);
    setAvatarMsg(null);
    const res = await webServices.user.uploadAvatar({
      dataUrl: previewDataUrl,
      fileName: selectedFileName ?? undefined,
    });
    setAvatarBusy(false);

    if (res.ok) {
      setPreviewDataUrl(null);
      setSelectedFileName(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      await refreshProfile();
      setAvatarMsg({ type: 'success', text: 'Profile photo uploaded and saved securely.' });
    } else {
      setAvatarMsg({ type: 'error', text: res.error.message });
    }
  };

  const handleRemoveAvatar = async () => {
    if (avatarBusy) return;
    setAvatarBusy(true);
    setAvatarMsg(null);
    const res = await webServices.user.removeAvatar();
    setAvatarBusy(false);

    if (res.ok) {
      setPreviewDataUrl(null);
      setSelectedFileName(null);
      await refreshProfile();
      setAvatarMsg({ type: 'success', text: 'Profile photo removed.' });
    } else {
      setAvatarMsg({ type: 'error', text: res.error.message });
    }
  };

  const displayedAvatar = previewDataUrl ?? user?.avatarUrl ?? null;

  return (
    <div>
      <AppHeader
        title="Account Profile"
        subtitle="Manage your identity, profile photo, contact details, and verification status."
      />
      <AccountSectionTabs />

      {/* Profile Overview Card */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="profile-overview-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <div className="account-avatar" aria-label="Profile avatar">
              {displayedAvatar ? (
                <img src={displayedAvatar} alt={user?.fullName || 'Profile photo'} />
              ) : (
                <span>{getUserInitials(user?.fullName, user?.email)}</span>
              )}
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h2 className="card-title" style={{ margin: 0 }}>
                  {user?.fullName || 'SMART SWITCH Account'}
                </h2>
                <span className="badge badge-success">
                  {user?.accountStatus === 'active' ? 'Active' : user?.accountStatus ?? 'Active'}
                </span>
                {user?.emailVerified && (
                  <span className="badge badge-info">Verified Email</span>
                )}
              </div>
              <p style={{ margin: '4px 0 6px', fontSize: 14, color: 'var(--text-secondary)' }}>
                {user?.email}
              </p>
              {user?.pendingEmail && (
                <p style={{ margin: 0, fontSize: 12, color: 'var(--warning)' }}>
                  Pending email verification: <strong>{user.pendingEmail}</strong> (confirm via link in your email)
                </p>
              )}
            </div>
          </div>

          <div className="profile-meta-grid">
            <div>
              <div className="meta-label">User ID</div>
              <code className="meta-value">{user?.id ?? '—'}</code>
            </div>
            <div>
              <div className="meta-label">Account Created</div>
              <div className="meta-value">{formatDateTime(user?.createdAt, user?.dateFormat, (user?.timeFormat as '12h' | '24h') ?? '24h')}</div>
            </div>
            <div>
              <div className="meta-label">Last Login</div>
              <div className="meta-value">{formatDateTime(user?.lastLoginAt, user?.dateFormat, (user?.timeFormat as '12h' | '24h') ?? '24h')}</div>
            </div>
            <div>
              <div className="meta-label">Last Profile Update</div>
              <div className="meta-value">{formatDateTime(user?.updatedAt, user?.dateFormat, (user?.timeFormat as '12h' | '24h') ?? '24h')}</div>
            </div>
          </div>
        </div>
      </div>

      <div className="grid-2">
        {/* Edit Personal Details */}
        <form className="card" onSubmit={handleSaveProfile} noValidate>
          <h2 className="card-title" style={{ marginBottom: 4 }}>Personal Information</h2>
          <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 0, marginBottom: 16 }}>
            Changes sync immediately across the SMART SWITCH web dashboard and mobile apps.
          </p>

          <AppInput
            label="Full Name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Your full name"
            required
          />

          <div className="field">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label htmlFor="profile-email-readonly" className="field-label">Email Address</label>
              <Link to="/app/security#email" style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 600 }}>
                Change Email &rarr;
              </Link>
            </div>
            <input
              id="profile-email-readonly"
              className="input"
              value={user?.email ?? ''}
              disabled
              readOnly
            />
          </div>

          <AppInput
            label="Phone Number (Optional)"
            type="tel"
            value={phoneNumber}
            onChange={(e) => setPhoneNumber(e.target.value)}
            placeholder="+1 555 019 2834"
            hint="Used strictly for account contact details."
          />

          <div className="field">
            <label htmlFor="profile-timezone" className="field-label">Timezone</label>
            <select
              id="profile-timezone"
              className="select"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
            >
              {timezoneChoices.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </div>

          {profileMsg && (
            <p
              role={profileMsg.type === 'error' ? 'alert' : 'status'}
              style={{
                fontSize: 13,
                color: profileMsg.type === 'error' ? 'var(--danger)' : 'var(--success)',
                marginBottom: 12,
              }}
            >
              {profileMsg.text}
            </p>
          )}

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <AppButton type="submit" loading={profileSaving} disabled={profileSaving || !isDirty}>
              Save Changes
            </AppButton>
            <AppButton
              type="button"
              variant="outline"
              disabled={!isDirty || profileSaving}
              onClick={handleCancelChanges}
            >
              Cancel Changes
            </AppButton>
          </div>
        </form>

        {/* Profile Photo Management */}
        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 4 }}>Profile Photo</h2>
          <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 0, marginBottom: 16 }}>
            Stored in private user-isolated Supabase Storage. Accepted formats: PNG, JPEG, or WEBP up to 2 MB.
          </p>

          <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 18 }}>
            <div className="account-avatar account-avatar-lg">
              {displayedAvatar ? (
                <img src={displayedAvatar} alt="Selected avatar preview" />
              ) : (
                <span>{getUserInitials(user?.fullName, user?.email)}</span>
              )}
            </div>
            <div>
              <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>
                {previewDataUrl ? 'Preview Ready to Save' : user?.avatarUrl ? 'Active Profile Photo' : 'Default Initials Avatar'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {selectedFileName ?? (user?.avatarUrl ? 'Signed private access active' : 'No custom photo uploaded')}
              </div>
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            aria-label="Choose profile photo"
            style={{ display: 'none' }}
            onChange={handleSelectAvatarFile}
          />

          {avatarMsg && (
            <p
              role={avatarMsg.type === 'error' ? 'alert' : 'status'}
              style={{
                fontSize: 13,
                color: avatarMsg.type === 'error' ? 'var(--danger)' : 'var(--success)',
                marginBottom: 12,
              }}
            >
              {avatarMsg.text}
            </p>
          )}

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <AppButton
              type="button"
              variant="outline"
              disabled={avatarBusy}
              onClick={() => fileInputRef.current?.click()}
            >
              <Camera size={15} />
              <span>{user?.avatarUrl ? 'Replace Photo' : 'Choose Photo'}</span>
            </AppButton>

            {previewDataUrl && (
              <>
                <AppButton type="button" loading={avatarBusy} onClick={() => void handleUploadAvatar()}>
                  Upload Photo
                </AppButton>
                <AppButton
                  type="button"
                  variant="ghost"
                  disabled={avatarBusy}
                  onClick={() => {
                    setPreviewDataUrl(null);
                    setSelectedFileName(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                >
                  Cancel Preview
                </AppButton>
              </>
            )}

            {user?.avatarUrl && !previewDataUrl && (
              <AppButton
                type="button"
                variant="danger"
                loading={avatarBusy}
                onClick={() => void handleRemoveAvatar()}
              >
                <Trash2 size={15} />
                <span>Remove Photo</span>
              </AppButton>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export const AccountSecurityPage: React.FC = () => {
  const { user, logout, refreshProfile } = useAuth();
  const navigate = useNavigate();

  const [overview, setOverview] = useState<SecurityOverviewResponse | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [overviewErr, setOverviewErr] = useState<string | null>(null);

  // Email change state
  const [newEmail, setNewEmail] = useState('');
  const [emailPassword, setEmailPassword] = useState('');
  const [changingEmail, setChangingEmail] = useState(false);
  const [emailFeedback, setEmailFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [pwFeedback, setPwFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  // Session actions state
  const [sessionBusy, setSessionBusy] = useState(false);
  const [sessionMsg, setSessionMsg] = useState<string | null>(null);
  const [confirmSignOutAllOpen, setConfirmSignOutAllOpen] = useState(false);

  // Data export & Account deletion state
  const [exportingData, setExportingData] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [selectedDeleteCategories, setSelectedDeleteCategories] = useState<DeletableDataCategory[]>([
    'charging_history',
    'notifications',
  ]);
  const [confirmSelectedDeleteOpen, setConfirmSelectedDeleteOpen] = useState(false);
  const [deletingSelectedData, setDeletingSelectedData] = useState(false);
  const [selectedDeleteNotice, setSelectedDeleteNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteEmailConfirm, setDeleteEmailConfirm] = useState('');
  const [deletePhrase, setDeletePhrase] = useState('');
  const [deleteAcknowledged, setDeleteAcknowledged] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const loadSecurity = async () => {
    setLoadingOverview(true);
    setOverviewErr(null);
    const res = await webServices.user.getSecurityOverview();
    setLoadingOverview(false);
    if (res.ok) {
      setOverview(res.data);
    } else {
      // Fall back to /api/me/sessions if overview unavailable in older mock
      const sessRes = await webServices.user.getSessions();
      if (sessRes.ok) {
        setOverview({
          lastSuccessfulLoginAt: user?.lastLoginAt ?? null,
          authProviders: user?.authProviders ?? ['email'],
          emailVerified: user?.emailVerified ?? true,
          pendingEmail: user?.pendingEmail ?? null,
          passwordResetHistory: [],
          recentActivity: [],
          sessions: sessRes.data,
        });
      } else {
        setOverviewErr(res.error.message);
      }
    }
  };

  useEffect(() => {
    void loadSecurity();
  }, []);

  const requiresPasswordForSensitive = (overview?.authProviders ?? user?.authProviders ?? ['email']).includes(
    'email'
  );

  const handleRequestEmailChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (changingEmail) return;
    setEmailFeedback(null);

    if (!newEmail.trim() || !newEmail.includes('@')) {
      setEmailFeedback({ type: 'error', text: 'Please enter a valid new email address.' });
      return;
    }
    if (requiresPasswordForSensitive && !emailPassword) {
      setEmailFeedback({ type: 'error', text: 'Current password is required to change your email.' });
      return;
    }

    setChangingEmail(true);
    const res = await webServices.user.requestEmailChange({
      newEmail: newEmail.trim(),
      currentPassword: emailPassword || undefined,
    });
    setChangingEmail(false);

    if (res.ok) {
      setNewEmail('');
      setEmailPassword('');
      await Promise.all([refreshProfile(), loadSecurity()]);
      setEmailFeedback({ type: 'success', text: res.data.message });
    } else {
      setEmailFeedback({ type: 'error', text: res.error.message });
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPassword) return;
    setPwFeedback(null);

    if (!currentPassword) {
      setPwFeedback({ type: 'error', text: 'Please enter your current password.' });
      return;
    }
    const policy = evaluatePasswordPolicy(newPassword);
    if (!policy.valid) {
      setPwFeedback({ type: 'error', text: `New password requirements: ${policy.errors.join(', ')}.` });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwFeedback({ type: 'error', text: 'New password and confirm password do not match.' });
      return;
    }

    setSavingPassword(true);
    const res = await webServices.auth.changePassword({
      currentPassword,
      newPassword,
      confirmPassword: confirmNewPassword,
    });
    setSavingPassword(false);

    if (res.ok) {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      void loadSecurity();
      setPwFeedback({ type: 'success', text: res.data.message });
    } else {
      setPwFeedback({ type: 'error', text: res.error.message });
    }
  };

  const handleRevokeSession = async (sessionId: string, isCurrent: boolean) => {
    setSessionBusy(true);
    setSessionMsg(null);
    const res = await webServices.user.revokeSession(sessionId);
    setSessionBusy(false);
    if (res.ok) {
      if (isCurrent) {
        await logout();
        navigate('/login');
        return;
      }
      setOverview((prev) =>
        prev ? { ...prev, sessions: prev.sessions.filter((s) => s.id !== sessionId) } : prev
      );
      setSessionMsg('Session revoked.');
    }
  };

  const handleRevokeOthers = async () => {
    setSessionBusy(true);
    setSessionMsg(null);
    const res = await webServices.user.revokeOtherSessions();
    setSessionBusy(false);
    if (res.ok) {
      await loadSecurity();
      setSessionMsg('Signed out all other active devices.');
    } else {
      setSessionMsg(res.error.message);
    }
  };

  const handleRevokeAll = async () => {
    setConfirmSignOutAllOpen(false);
    setSessionBusy(true);
    await webServices.user.revokeAllSessions();
    await logout();
    navigate('/login');
  };

  const handleDeleteSelectedData = async () => {
    if (deletingSelectedData || selectedDeleteCategories.length === 0) return;
    setConfirmSelectedDeleteOpen(false);
    setSelectedDeleteNotice(null);
    setDeletingSelectedData(true);
    const res = await webServices.user.deleteSelectedData({
      categories: selectedDeleteCategories,
      confirm: true,
    });
    setDeletingSelectedData(false);
    if (res.ok) {
      setSelectedDeleteNotice({ type: 'success', text: res.data.message });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('smartswitch:refresh-dashboard'));
      }
      void loadSecurity();
    } else {
      setSelectedDeleteNotice({ type: 'error', text: res.error.message });
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (deletingAccount) return;
    setDeleteError(null);

    if (!deleteAcknowledged) {
      setDeleteError('Please confirm that you understand the retention and device unbinding policy.');
      return;
    }
    if (deletePhrase.trim() !== 'DELETE' && deletePhrase.trim() !== 'DELETE MY ACCOUNT') {
      setDeleteError('Type DELETE to confirm permanent account deletion.');
      return;
    }
    if (requiresPasswordForSensitive && !deletePassword) {
      setDeleteError('Enter your current password to verify account ownership.');
      return;
    }

    setDeletingAccount(true);
    const res = await webServices.user.deleteAccount({
      currentPassword: deletePassword || undefined,
      confirmEmail: deleteEmailConfirm || undefined,
      confirmationText: deletePhrase.trim(),
    });
    setDeletingAccount(false);

    if (res.ok) {
      await logout();
      navigate('/login');
    } else {
      setDeleteError(res.error.message);
    }
  };

  return (
    <div>
      <AppHeader
        title="Security Settings"
        subtitle="Manage your verified email, password, active devices, security audit log, and account lifecycle."
      />
      <AccountSectionTabs />

      <div className="grid-2" style={{ marginBottom: 20 }}>
        {/* Change Email Section */}
        <form id="email" className="card" onSubmit={handleRequestEmailChange} noValidate>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <h2 className="card-title" style={{ margin: 0 }}>Email Address Management</h2>
            <Mail size={18} color="var(--accent)" />
          </div>
          <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 0, marginBottom: 14 }}>
            Changing your email triggers official Supabase Auth verification. Your profile updates only after verification is completed.
          </p>

          <div style={{ padding: '10px 12px', borderRadius: 10, background: 'var(--surface-muted)', marginBottom: 14 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Current Verified Email</div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>{user?.email}</div>
            {(overview?.pendingEmail || user?.pendingEmail) && (
              <div style={{ fontSize: 12, color: 'var(--warning)', marginTop: 4 }}>
                Pending verification for <strong>{overview?.pendingEmail || user?.pendingEmail}</strong>
              </div>
            )}
          </div>

          <AppInput
            label="New Email Address"
            type="email"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            placeholder="new-email@company.com"
            required
          />

          {requiresPasswordForSensitive && (
            <AppInput
              label="Current Password (Reauthentication)"
              type="password"
              showPasswordToggle
              autoComplete="current-password"
              value={emailPassword}
              onChange={(e) => setEmailPassword(e.target.value)}
              required
            />
          )}

          {emailFeedback && (
            <p
              role={emailFeedback.type === 'error' ? 'alert' : 'status'}
              style={{
                fontSize: 13,
                color: emailFeedback.type === 'error' ? 'var(--danger)' : 'var(--success)',
                marginBottom: 12,
              }}
            >
              {emailFeedback.text}
            </p>
          )}

          <AppButton type="submit" loading={changingEmail} disabled={changingEmail}>
            Request Email Change
          </AppButton>
        </form>

        {/* Change Password & OTP Recovery */}
        <form className="card" onSubmit={handlePasswordChange} noValidate>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <h2 className="card-title" style={{ margin: 0 }}>Password Settings</h2>
            <KeyRound size={18} color="var(--accent)" />
          </div>
          <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 0, marginBottom: 14 }}>
            Update your password or use Email OTP verification if you forgot your existing password.
          </p>

          <AppInput
            label="Current Password"
            type="password"
            showPasswordToggle
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
          />
          <AppInput
            label="New Password"
            type="password"
            showPasswordToggle
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
          />
          {newPassword.length > 0 && <PasswordStrengthMeter password={newPassword} />}
          <AppInput
            label="Confirm New Password"
            type="password"
            showPasswordToggle
            autoComplete="new-password"
            value={confirmNewPassword}
            onChange={(e) => setConfirmNewPassword(e.target.value)}
            required
          />
          {pwFeedback && (
            <p
              role={pwFeedback.type === 'error' ? 'alert' : 'status'}
              style={{
                fontSize: 13,
                color: pwFeedback.type === 'error' ? 'var(--danger)' : 'var(--success)',
                marginBottom: 12,
              }}
            >
              {pwFeedback.text}
            </p>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <AppButton type="submit" loading={savingPassword} disabled={savingPassword}>
              Update Password
            </AppButton>
            <Link to="/forgot-password" style={{ fontSize: 13, color: 'var(--accent)', fontWeight: 600 }}>
              Forgot password? Reset via Email OTP &rarr;
            </Link>
          </div>
        </form>
      </div>

      {/* Active Sessions & Security Activity */}
      <div className="grid-2" style={{ marginBottom: 20 }}>
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
            <div>
              <h2 className="card-title" style={{ margin: 0 }}>Active Sessions</h2>
              <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '4px 0 0' }}>
                Verified clients signed into your account. Locations shown only when supplied by network headers.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <AppButton
                size="sm"
                variant="outline"
                disabled={sessionBusy}
                onClick={() => void handleRevokeOthers()}
              >
                Sign Out Others
              </AppButton>
              <AppButton
                size="sm"
                variant="danger"
                disabled={sessionBusy}
                onClick={() => setConfirmSignOutAllOpen(true)}
              >
                <LogOut size={14} />
                <span>Sign Out All</span>
              </AppButton>
            </div>
          </div>

          {sessionMsg && (
            <p style={{ fontSize: 13, color: 'var(--info)', marginBottom: 10 }}>{sessionMsg}</p>
          )}

          {loadingOverview ? (
            <AppLoader label="Loading sessions..." />
          ) : overviewErr ? (
            <ErrorState message={overviewErr} onRetry={() => void loadSecurity()} />
          ) : !overview || overview.sessions.length === 0 ? (
            <p style={{ fontSize: 14, color: 'var(--text-muted)' }}>No active sessions found.</p>
          ) : (
            overview.sessions.map((s) => (
              <div key={s.id} className="activity-row">
                <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                  <div style={{ paddingTop: 2, color: 'var(--accent)' }}>
                    <SessionDeviceIcon deviceType={s.deviceType ?? s.platform} />
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 14 }}>{s.browserOrPlatform ?? s.deviceLabel}</strong>
                      {s.current && <span className="badge badge-success">Current Session</span>}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                      {s.deviceType ?? s.platform}
                      {s.loginMethod ? ` • ${s.loginMethod}` : ''}
                      {` • ${s.approximateLocation ?? 'Location unavailable'}`}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      Last active {formatDateTime(s.lastActiveAt, user?.dateFormat, (user?.timeFormat as '12h' | '24h') ?? '24h')}
                    </div>
                  </div>
                </div>
                <AppButton
                  variant="outline"
                  size="sm"
                  disabled={sessionBusy}
                  onClick={() => void handleRevokeSession(s.id, s.current)}
                >
                  {s.current ? 'Sign Out' : 'Revoke'}
                </AppButton>
              </div>
            ))
          )}
        </div>

        {/* Last Login, Password Reset History & Recent Activity */}
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h2 className="card-title" style={{ margin: 0 }}>Recent Account Activity</h2>
            <Clock size={18} color="var(--accent)" />
          </div>

          <div style={{ padding: '10px 12px', borderRadius: 10, background: 'var(--surface-muted)', marginBottom: 14 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Last Successful Login</div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>
              {formatDateTime(
                overview?.lastSuccessfulLoginAt ?? user?.lastLoginAt,
                user?.dateFormat,
                (user?.timeFormat as '12h' | '24h') ?? '24h'
              )}
            </div>
            {overview && overview.passwordResetHistory.length > 0 && (
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                Last password event: <strong>{overview.passwordResetHistory[0].summary}</strong> (
                {formatDateTime(overview.passwordResetHistory[0].createdAt, user?.dateFormat, (user?.timeFormat as '12h' | '24h') ?? '24h')})
              </div>
            )}
          </div>

          {!overview || overview.recentActivity.length === 0 ? (
            <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
              Account actions (logins, password updates, email requests, and session revocations) will appear here.
            </p>
          ) : (
            <div style={{ maxHeight: 320, overflowY: 'auto' }}>
              {overview.recentActivity.slice(0, 10).map((item) => (
                <div key={item.id} className="activity-row">
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{item.summary}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {formatDateTime(item.createdAt, user?.dateFormat, (user?.timeFormat as '12h' | '24h') ?? '24h')}
                    </div>
                  </div>
                  <span
                    className={`badge ${
                      item.result === 'success'
                        ? 'badge-success'
                        : item.result === 'denied'
                        ? 'badge-warning'
                        : 'badge-danger'
                    }`}
                  >
                    {item.result}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Personal Data Export & Privacy */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h2 className="card-title" style={{ marginBottom: 4 }}>Privacy &amp; Personal Data Export</h2>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', maxWidth: 720, margin: 0 }}>
              Download a structured JSON copy of your profile, notification preferences, registered hardware metadata, charging sessions, support tickets, notifications, and security activity. Home Wi-Fi passwords and internal device secrets are never stored in cloud exports.{' '}
              <Link to="/privacy">Read Privacy &amp; Data Protection Policy</Link>
            </p>
          </div>
          <AppButton
            variant="outline"
            loading={exportingData}
            disabled={exportingData}
            onClick={async () => {
              setExportingData(true);
              setExportNotice(null);
              const res = await webServices.user.exportPersonalData();
              setExportingData(false);
              if (!res.ok) {
                setExportNotice(res.error.message || 'Unable to export personal data.');
                return;
              }
              try {
                const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `smart-switch-personal-data-${new Date().toISOString().slice(0, 10)}.json`;
                a.click();
                URL.revokeObjectURL(url);
                setExportNotice(`Personal data exported cleanly (${res.data.devices.length} devices, ${res.data.chargingSessions.length} sessions).`);
              } catch {
                setExportNotice('Export generated. Browser download could not be triggered in this environment.');
              }
            }}
          >
            Download Personal Data (JSON)
          </AppButton>
        </div>
        {exportNotice && <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '10px 0 0' }}>{exportNotice}</p>}
      </div>

      {/* Delete Selected Personal Data (Account Stays Active) */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
          <div>
            <h2 className="card-title" style={{ marginBottom: 4 }}>Delete Selected Personal Data</h2>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', maxWidth: 740, margin: 0 }}>
              Permanently remove chosen personal history and automation records from your own account while keeping your SMART SWITCH login and device registrations intact. Security audit logs and shared platform settings are never modified.
            </p>
          </div>
          <AppButton
            variant="outline"
            loading={deletingSelectedData}
            disabled={deletingSelectedData || selectedDeleteCategories.length === 0}
            onClick={() => setConfirmSelectedDeleteOpen(true)}
          >
            <Trash2 size={14} />
            <span>Delete Selected Data</span>
          </AppButton>
        </div>

        <div style={{ display: 'grid', gap: 8, marginBottom: 10 }}>
          {(
            [
              { id: 'charging_history', label: 'Charging History (completed & past charging session logs)' },
              { id: 'notifications', label: 'Notifications (in-app alert & notification feed entries)' },
              { id: 'device_events', label: 'Device Activity History (connection & state transition logs)' },
              { id: 'automation_schedules', label: 'Saved Charging Schedules (all time-window schedules)' },
              { id: 'automation_rules', label: 'Automation Rules (custom battery threshold rule entries)' },
            ] as Array<{ id: DeletableDataCategory; label: string }>
          ).map((opt) => {
            const checked = selectedDeleteCategories.includes(opt.id);
            return (
              <label key={opt.id} className="auth-checkbox" style={{ fontSize: 13.5 }}>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() =>
                    setSelectedDeleteCategories((prev) =>
                      checked ? prev.filter((c) => c !== opt.id) : [...prev, opt.id]
                    )
                  }
                />
                <span>{opt.label}</span>
              </label>
            );
          })}
        </div>

        {selectedDeleteNotice && (
          <p
            role={selectedDeleteNotice.type === 'error' ? 'alert' : 'status'}
            style={{
              fontSize: 13,
              color: selectedDeleteNotice.type === 'error' ? 'var(--danger)' : 'var(--success)',
              margin: '8px 0 0',
            }}
          >
            {selectedDeleteNotice.text}
          </p>
        )}

        <ConfirmationDialog
          open={confirmSelectedDeleteOpen}
          title="Confirm Selected Data Deletion"
          message={`Permanently delete ${selectedDeleteCategories.length} selected personal data category(ies) (${selectedDeleteCategories.join(', ').replace(/_/g, ' ')})? Your account and registered hardware remain active, and this cannot be undone.`}
          confirmLabel="Yes, Delete Selected Data"
          variant="danger"
          onConfirm={() => void handleDeleteSelectedData()}
          onCancel={() => setConfirmSelectedDeleteOpen(false)}
        />
      </div>

      {/* Delete Account Workflow */}
      <div className="card" style={{ borderColor: 'rgba(239, 68, 68, 0.4)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--danger)', marginBottom: 4 }}>
              <ShieldAlert size={18} />
              <h2 className="card-title" style={{ margin: 0, color: 'var(--danger)' }}>Delete Account</h2>
            </div>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', maxWidth: 760, margin: '4px 0 0' }}>
              Deleting your account permanently removes your profile, schedules, automation rules, and revokes all sessions.
              Your paired SMART SWITCH hardware controllers remain safe: cloud ownership is unbound and relays are turned OFF without resetting or deleting physical hardware.
              Required security audit records are anonymized and retained per policy.
            </p>
          </div>
          {!showDeleteConfirm && (
            <AppButton variant="danger" onClick={() => setShowDeleteConfirm(true)}>
              <Trash2 size={15} />
              <span>Begin Account Deletion</span>
            </AppButton>
          )}
        </div>

        {showDeleteConfirm && (
          <form onSubmit={handleDeleteAccount} style={{ marginTop: 18, paddingTop: 18, borderTop: '1px solid var(--border)' }} noValidate>
            <div className="grid-2">
              {requiresPasswordForSensitive ? (
                <AppInput
                  label="Current Password (Required)"
                  type="password"
                  showPasswordToggle
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  required
                />
              ) : (
                <AppInput
                  label="Confirm Account Email"
                  type="email"
                  value={deleteEmailConfirm}
                  onChange={(e) => setDeleteEmailConfirm(e.target.value)}
                  placeholder={user?.email ?? ''}
                  required
                />
              )}

              <AppInput
                label='Type "DELETE" to confirm permanent deletion'
                value={deletePhrase}
                onChange={(e) => setDeletePhrase(e.target.value)}
                placeholder="DELETE"
                required
              />
            </div>

            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 13, marginBottom: 14, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={deleteAcknowledged}
                onChange={(e) => setDeleteAcknowledged(e.target.checked)}
                style={{ marginTop: 3 }}
              />
              <span>
                I understand this action cannot be undone, my hardware devices will be unbound safely, and a deletion confirmation email will be sent to {user?.email}.
              </span>
            </label>

            {deleteError && (
              <p role="alert" style={{ fontSize: 13, color: 'var(--danger)', marginBottom: 12 }}>
                {deleteError}
              </p>
            )}

            <div style={{ display: 'flex', gap: 10 }}>
              <AppButton type="submit" variant="danger" loading={deletingAccount} disabled={deletingAccount}>
                <AlertTriangle size={15} />
                <span>Permanently Delete Account</span>
              </AppButton>
              <AppButton
                type="button"
                variant="outline"
                disabled={deletingAccount}
                onClick={() => {
                  setShowDeleteConfirm(false);
                  setDeleteError(null);
                  setDeletePassword('');
                  setDeletePhrase('');
                  setDeleteAcknowledged(false);
                }}
              >
                Cancel
              </AppButton>
            </div>
          </form>
        )}
      </div>

      <ConfirmationDialog
        open={confirmSignOutAllOpen}
        title="Sign out from all active sessions?"
        message="This will immediately sign out all web browsers and mobile devices signed into your account, including this browser."
        confirmLabel="Sign Out Everywhere"
        variant="danger"
        onConfirm={() => void handleRevokeAll()}
        onCancel={() => setConfirmSignOutAllOpen(false)}
      />
    </div>
  );
};

export const AccountPreferencesPage: React.FC = () => {
  const { user, refreshProfile } = useAuth();
  const { setTheme } = useTheme();
  const [prefs, setPrefs] = useState<AccountPreferences | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadPrefs = async () => {
    setLoading(true);
    setError(null);
    const res = await webServices.user.getPreferences();
    setLoading(false);
    if (res.ok) {
      setPrefs(res.data);
    } else {
      setError(res.error.message);
    }
  };

  useEffect(() => {
    void loadPrefs();
  }, []);

  const timezoneChoices = useMemo(() => {
    const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const currentTz = prefs?.timezone ?? user?.timezone ?? 'UTC';
    return Array.from(new Set([...COMMON_TIMEZONES, localTz, currentTz].filter(Boolean)));
  }, [prefs?.timezone, user?.timezone]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prefs || saving) return;
    setSaving(true);
    setFeedback(null);
    const res = await webServices.user.updatePreferences({
      themePreference: prefs.themePreference,
      language: prefs.language,
      timezone: prefs.timezone,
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
      } else if (typeof window !== 'undefined') {
        setTheme(window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      }
      await refreshProfile();
      setFeedback('Preferences saved and synchronized across Web & Mobile.');
    } else {
      setFeedback(res.error.message);
    }
  };

  return (
    <div>
      <AppHeader
        title="Account Preferences"
        subtitle="Configure theme, localization, time formats, default landing dashboard, and notifications."
      />
      <AccountSectionTabs />

      {loading ? (
        <AppLoader label="Loading preferences..." />
      ) : error || !prefs ? (
        <ErrorState message={error ?? 'Unable to load preferences.'} onRetry={() => void loadPrefs()} />
      ) : (
        <form onSubmit={handleSave}>
          <div className="grid-2" style={{ marginBottom: 20 }}>
            <div className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <h2 className="card-title" style={{ margin: 0 }}>Appearance &amp; Localization</h2>
                <Globe size={18} color="var(--accent)" />
              </div>

              <div className="field">
                <label className="field-label">Theme Preference</label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {(['light', 'dark', 'system'] as const).map((mode) => (
                    <AppButton
                      key={mode}
                      type="button"
                      size="sm"
                      variant={prefs.themePreference === mode ? 'primary' : 'outline'}
                      onClick={() => {
                        setPrefs({ ...prefs, themePreference: mode });
                        if (mode === 'light' || mode === 'dark') setTheme(mode);
                      }}
                    >
                      {mode.charAt(0).toUpperCase() + mode.slice(1)}
                    </AppButton>
                  ))}
                </div>
              </div>

              <div className="field">
                <label htmlFor="pref-language" className="field-label">Language</label>
                <select
                  id="pref-language"
                  className="select"
                  value={prefs.language}
                  onChange={(e) =>
                    setPrefs({ ...prefs, language: e.target.value as AccountPreferences['language'] })
                  }
                >
                  <option value="en">English (EN)</option>
                  <option value="es">Español (ES)</option>
                  <option value="hi">हिन्दी (HI)</option>
                  <option value="fr">Français (FR)</option>
                  <option value="de">Deutsch (DE)</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="pref-timezone" className="field-label">Timezone</label>
                <select
                  id="pref-timezone"
                  className="select"
                  value={prefs.timezone}
                  onChange={(e) => setPrefs({ ...prefs, timezone: e.target.value })}
                >
                  {timezoneChoices.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid-2">
                <div className="field">
                  <label htmlFor="pref-datefmt" className="field-label">Date Format</label>
                  <select
                    id="pref-datefmt"
                    className="select"
                    value={prefs.dateFormat}
                    onChange={(e) =>
                      setPrefs({ ...prefs, dateFormat: e.target.value as AccountPreferences['dateFormat'] })
                    }
                  >
                    <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                    <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                    <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="pref-timefmt" className="field-label">Time Format</label>
                  <select
                    id="pref-timefmt"
                    className="select"
                    value={prefs.timeFormat}
                    onChange={(e) =>
                      setPrefs({ ...prefs, timeFormat: e.target.value as AccountPreferences['timeFormat'] })
                    }
                  >
                    <option value="24h">24-hour</option>
                    <option value="12h">12-hour (AM/PM)</option>
                  </select>
                </div>
              </div>

              <div className="field">
                <label htmlFor="pref-dashview" className="field-label">Default Dashboard View</label>
                <select
                  id="pref-dashview"
                  className="select"
                  value={prefs.defaultDashboardView}
                  onChange={(e) =>
                    setPrefs({
                      ...prefs,
                      defaultDashboardView: e.target.value as AccountPreferences['defaultDashboardView'],
                    })
                  }
                >
                  <option value="overview">Dashboard Overview</option>
                  <option value="devices">My Devices</option>
                  <option value="control">Charging Control</option>
                  <option value="automation">Automation Settings</option>
                  <option value="history">Charging History</option>
                </select>
              </div>
            </div>

            <div className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <h2 className="card-title" style={{ margin: 0 }}>Notification &amp; Email Preferences</h2>
                <CheckCircle2 size={18} color="var(--accent)" />
              </div>
              <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 0, marginBottom: 14 }}>
                Hardware safety cutoffs and essential security alerts remain enabled to protect your account and controller.
              </p>

              {(
                [
                  ['emailAlertsEnabled', 'Email Notifications (Brevo)'],
                  ['inAppEnabled', 'In-App Real-Time Notifications'],
                  ['pushEnabled', 'Mobile Push Notifications'],
                  ['chargingUpdatesEnabled', 'Charging Start, Stop & Target Reached'],
                  ['automationUpdatesEnabled', 'Schedule & Automation Updates'],
                  ['deviceConnectivityEnabled', 'Device Online & Offline Transitions'],
                  ['informationalEmails', 'Informational Emails'],
                  ['warningEmails', 'Warning Emails'],
                  ['accountSecurityEmails', 'Account & Security Notices'],
                  ['dailySummaryEnabled', 'Daily Charging Summary Email'],
                  ['monthlySummaryEnabled', 'Monthly Charging Report Email'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '8px 0',
                    borderBottom: '1px solid var(--border)',
                    fontSize: 13,
                    cursor: 'pointer',
                  }}
                >
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(prefs.notifications[key])}
                    onChange={(e) =>
                      setPrefs({
                        ...prefs,
                        notifications: {
                          ...prefs.notifications,
                          [key]: e.target.checked,
                        },
                      })
                    }
                  />
                </label>
              ))}
            </div>
          </div>

          {feedback && (
            <p role="status" style={{ fontSize: 13, color: 'var(--info)', marginBottom: 12 }}>
              {feedback}
            </p>
          )}

          <div style={{ display: 'flex', gap: 10 }}>
            <AppButton type="submit" loading={saving} disabled={saving}>
              Save Preferences
            </AppButton>
          </div>
        </form>
      )}
    </div>
  );
};
