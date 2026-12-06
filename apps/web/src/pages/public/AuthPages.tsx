import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  BatteryCharging,
  CheckCircle2,
  KeyRound,
  Lock,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import {
  evaluatePasswordPolicy,
  maskEmailAddress,
} from '@smart-switch/shared-types';
import { AppButton, AppInput, OtpInputGroup } from '../../components';
import { useAuth } from '../../context/AuthContext';
import { useAdmin } from '../../context/AdminContext';
import { warmBackendServer, webServices } from '../../services/webServices';
import { warmFirebaseAuth } from '../../services/firebaseAuth';

function scrollAuthPageToTop(behavior: ScrollBehavior = 'smooth'): void {
  if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
    try {
      window.scrollTo({ top: 0, left: 0, behavior });
    } catch {
      window.scrollTo(0, 0);
    }
  }
  if (typeof document !== 'undefined') {
    document.documentElement.scrollTop = 0;
    if (document.body) document.body.scrollTop = 0;
  }
}

const GoogleLogoIcon: React.FC = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    aria-hidden="true"
    style={{ display: 'block', flexShrink: 0 }}
  >
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
    />
  </svg>
);

function validateEnteredEmail(
  rawEmail: string,
  requireNonEmpty = false,
  emptyMessage = 'Please enter a valid email address.'
): string | undefined {
  const trimmed = rawEmail.trim();
  if (!trimmed) {
    return requireNonEmpty ? emptyMessage : undefined;
  }
  if (/\s/.test(rawEmail) || trimmed.includes('..') || !/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(trimmed)) {
    return 'Entered email address is wrong or invalid. Enter a valid email (example: name@gmail.com).';
  }
  return undefined;
}

const AUTH_SIDE_CONTENT: Record<
  'login' | 'register',
  {
    eyebrow: string;
    heading: string;
    description: string;
    highlights: Array<{ icon: 'zap' | 'battery' | 'shield' | 'key'; title: string; detail: string }>;
  }
> = {
  login: {
    eyebrow: 'Cloud + BLE Control',
    heading: 'Your smart charging command center.',
    description:
      'Sign in to view live device status, control relay switching, optimize charging targets, and review energy usage from one workspace.',
    highlights: [
      {
        icon: 'zap',
        title: 'Live Controller & Relay Sync',
        detail: 'Monitor connected units over Wi-Fi cloud or nearby Bluetooth in real time.',
      },
      {
        icon: 'battery',
        title: 'Longevity & Tariff Schedules',
        detail: 'Keep your 20%–80% battery rules, timers, and off-peak charging windows active.',
      },
      {
        icon: 'key',
        title: 'OTP-Verified Account Security',
        detail: 'Every sign-in is verified via 6-digit email OTP with signed hardware commands.',
      },
    ],
  },
  register: {
    eyebrow: 'Smart Charging Ecosystem',
    heading: 'Take control of your charging.',
    description:
      'Create your account to pair Smart Switch hardware via Wi-Fi or Bluetooth, automate safe charging thresholds, and track energy costs.',
    highlights: [
      {
        icon: 'battery',
        title: 'Automated Thresholds (20%–80%)',
        detail: 'Stop overcharging automatically with customizable start/stop targets and timers.',
      },
      {
        icon: 'zap',
        title: 'Quick Wi-Fi & Bluetooth Pairing',
        detail: 'Claim your controller with a QR payload or pair directly over local BLE.',
      },
      {
        icon: 'shield',
        title: 'Hardware-First Safety Protection',
        detail: 'Enforces thermal cutoffs, stale-telemetry fail-safes, and replay-proof commands.',
      },
    ],
  },
};

function renderSideHighlightIcon(kind: 'zap' | 'battery' | 'shield' | 'key') {
  if (kind === 'battery') return <BatteryCharging size={16} />;
  if (kind === 'key') return <KeyRound size={16} />;
  if (kind === 'shield') return <ShieldCheck size={16} />;
  return <Zap size={16} />;
}

const AuthSidePanel: React.FC<{ mode?: 'login' | 'register' }> = ({ mode = 'login' }) => {
  useEffect(() => {
    warmBackendServer();
  }, []);

  const content = AUTH_SIDE_CONTENT[mode];

  return (
    <aside className="auth-brand-panel" aria-label="Smart Switch platform highlights">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
            <span
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                background: '#2563eb',
                color: '#ffffff',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 4px 12px rgba(37, 99, 235, 0.4)',
              }}
            >
              <Zap size={18} />
            </span>
            <span style={{ fontWeight: 800, letterSpacing: '0.06em', fontSize: 15 }}>
              SMART SWITCH
            </span>
          </div>
          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: '0.04em',
              padding: '4px 10px',
              borderRadius: 999,
              background: 'rgba(56, 189, 248, 0.16)',
              border: '1px solid rgba(147, 197, 253, 0.3)',
              color: '#bae6fd',
            }}
          >
            {content.eyebrow}
          </span>
        </div>

        {/* Crisp lightweight SVG product visual */}
        <div
          style={{
            background: 'rgba(255, 255, 255, 0.08)',
            border: '1px solid rgba(255, 255, 255, 0.14)',
            borderRadius: 14,
            padding: 16,
          }}
        >
          <svg
            viewBox="0 0 280 112"
            role="img"
            aria-label="Smart Switch automated charging overview"
            style={{ width: '100%', height: 'auto', display: 'block' }}
          >
            <rect x="8" y="10" width="264" height="92" rx="14" fill="#0f2342" stroke="#3b82f6" strokeOpacity="0.45" />
            <rect x="24" y="30" width="64" height="52" rx="10" fill="#1d4ed8" />
            <path d="M59 38L47 57h9l-3 17 13-19h-9l2-17z" fill="#ffffff" />
            <rect x="104" y="32" width="144" height="12" rx="6" fill="#1e3a66" />
            <rect x="104" y="32" width="112" height="12" rx="6" fill="#38bdf8" />
            <text x="104" y="64" fill="#e2e8f0" fontSize="11" fontFamily="sans-serif" fontWeight="600">
              Auto Threshold: 20% – 80%
            </text>
            <text x="104" y="82" fill="#93c5fd" fontSize="10" fontFamily="sans-serif">
              Hardware Safety Protection Active
            </text>
          </svg>
        </div>

        <div>
          <h2 style={{ margin: '0 0 8px', fontSize: 23, fontWeight: 800, lineHeight: 1.25 }}>
            {content.heading}
          </h2>
          <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: '#cbd5e1' }}>
            {content.description}
          </p>
        </div>

        <div style={{ display: 'grid', gap: 10 }}>
          {content.highlights.map((item) => (
            <div
              key={item.title}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 10,
                padding: '10px 12px',
                borderRadius: 12,
                background: 'rgba(15, 23, 42, 0.34)',
                border: '1px solid rgba(147, 197, 253, 0.18)',
              }}
            >
              <span
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 8,
                  background: 'rgba(56, 189, 248, 0.16)',
                  color: '#7dd3fc',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  marginTop: 1,
                }}
              >
                {renderSideHighlightIcon(item.icon)}
              </span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#f8fafc', lineHeight: 1.3 }}>
                  {item.title}
                </div>
                <div style={{ fontSize: 12, color: '#cbd5e1', lineHeight: 1.45, marginTop: 2 }}>
                  {item.detail}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          paddingTop: 14,
          borderTop: '1px solid rgba(255, 255, 255, 0.14)',
          fontSize: 12,
          color: '#dbeafe',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <ShieldCheck size={15} /> Hardware-enforced cutoffs
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <CheckCircle2 size={15} /> Wi-Fi &amp; BLE Ready
        </span>
      </div>
    </aside>
  );
};

const AuthBrandHeader: React.FC = () => (
  <div className="auth-header-row">
    <span className="brand-icon">
      <Zap size={18} />
    </span>
    <span style={{ fontWeight: 800, fontSize: 16, letterSpacing: '0.03em' }}>
      SMART SWITCH
    </span>
  </div>
);

export function formatCountdown(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

const PASSWORD_REQUIREMENT_STEPS = [
  { key: 'minLength' as const, label: 'Minimum 6 characters (6 characters is enough)', required: true },
  { key: 'hasUppercase' as const, label: 'Uppercase letter A–Z (recommended)', required: false },
  { key: 'hasLowercase' as const, label: 'Lowercase letter a–z (recommended)', required: false },
  { key: 'hasNumber' as const, label: 'Number 0–9 (recommended)', required: false },
  { key: 'hasSpecial' as const, label: 'Special character !@#$... (recommended)', required: false },
];

export const PasswordStrengthMeter: React.FC<{ password: string }> = ({ password }) => {
  const policy = evaluatePasswordPolicy(password);
  const segColor =
    policy.score <= 1
      ? '#dc2626'
      : policy.score <= 3
      ? '#d97706'
      : policy.score === 4
      ? '#0284c7'
      : '#059669';

  const firstPendingIndex = PASSWORD_REQUIREMENT_STEPS.findIndex(
    (step) => !policy.checks[step.key]
  );
  const visibleSteps =
    firstPendingIndex === -1
      ? PASSWORD_REQUIREMENT_STEPS
      : PASSWORD_REQUIREMENT_STEPS.slice(0, firstPendingIndex + 1);

  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--text-muted)' }}>
        <span>Password strength</span>
        <strong style={{ color: password ? segColor : 'var(--text-muted)' }}>
          {password ? policy.label : 'Enter strong password'}
        </strong>
      </div>
      <div className="pw-strength-bar" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((idx) => (
          <div
            key={idx}
            className="pw-strength-seg"
            style={{
              backgroundColor: password && policy.score >= idx ? segColor : 'var(--border)',
            }}
          />
        ))}
      </div>
      <ul className="pw-req-list">
        {visibleSteps.map((step) => {
          const met = policy.checks[step.key];
          return (
            <li
              key={step.key}
              style={{
                color: met ? 'var(--success)' : 'var(--text-muted)',
                fontWeight: step.required || met ? 600 : 400,
              }}
            >
              {met ? '✓' : '○'} {step.label}
            </li>
          );
        })}
      </ul>
    </div>
  );
};

function resolvePostLoginDestination(state: unknown): string {
  const rawFrom = (state as { from?: string } | null)?.from;
  if (typeof rawFrom === 'string' && rawFrom.startsWith('/app/') && !rawFrom.startsWith('/app//')) {
    return rawFrom;
  }
  return '/app';
}

export const LoginPage: React.FC = () => {
  const {
    login,
    loginWithGoogle,
    verifyLoginOtp,
    resendLoginOtp,
    clearPendingLoginChallenge,
    pendingLoginChallenge,
    isLoading,
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const postLoginTarget = resolvePostLoginDestination(location.state);
  const [email, setEmail] = useState('');
  const [emailTouched, setEmailTouched] = useState(false);
  const [emailApiError, setEmailApiError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [otp, setOtp] = useState('');
  const [expirySec, setExpirySec] = useState(300);
  const [resendCooldown, setResendCooldown] = useState(30);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    warmFirebaseAuth();
  }, []);

  const liveEmailError =
    emailApiError ??
    (emailTouched || /\s/.test(email) ? validateEnteredEmail(email, emailTouched) : undefined);

  useEffect(() => {
    if (!pendingLoginChallenge) return;
    setExpirySec(pendingLoginChallenge.expiresInSeconds ?? 300);
    setResendCooldown(pendingLoginChallenge.resendCooldownSeconds ?? 30);
    setOtp('');
    setSuccessMsg(pendingLoginChallenge.message);
    setErrorMsg(null);
    scrollAuthPageToTop('smooth');
  }, [pendingLoginChallenge]);

  useEffect(() => {
    if (!pendingLoginChallenge) return;
    const timer = window.setInterval(() => {
      setExpirySec((prev) => (prev > 0 ? prev - 1 : 0));
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [pendingLoginChallenge]);

  const handleGoogleSignIn = async () => {
    if (submitting || isLoading) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    const res = await loginWithGoogle();
    if (res.ok) {
      if (!('requiresOtp' in res.data && res.data.requiresOtp)) {
        navigate(postLoginTarget, { replace: true });
      }
    } else {
      setErrorMsg(res.error.message);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || isLoading) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setEmailTouched(true);
    setEmailApiError(null);

    const trimmedEmail = email.trim();
    const emailValidationErr = validateEnteredEmail(email, true);
    if (emailValidationErr) {
      setErrorMsg(emailValidationErr);
      scrollAuthPageToTop('smooth');
      return;
    }
    if (!password) {
      setErrorMsg('Please enter your password.');
      scrollAuthPageToTop('smooth');
      return;
    }

    setSubmitting(true);
    const res = await login({ email: trimmedEmail, password }, { rememberMe });
    setSubmitting(false);

    if (res.ok) {
      if (!('requiresOtp' in res.data && res.data.requiresOtp)) {
        navigate(postLoginTarget, { replace: true });
      }
    } else {
      if (
        res.error.message.toLowerCase().includes('email address you entered') ||
        res.error.message.toLowerCase().includes('not registered') ||
        res.error.message.toLowerCase().includes('valid email')
      ) {
        setEmailApiError(res.error.message);
      }
      setErrorMsg(res.error.message);
      scrollAuthPageToTop('smooth');
    }
  };

  const handleVerifyLoginOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || isLoading || !pendingLoginChallenge) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    if (expirySec <= 0) {
      setErrorMsg('This verification code has expired. Tap Resend OTP to receive a new code.');
      return;
    }

    const cleanOtp = otp.replace(/\D/g, '').slice(0, 6);
    if (!/^\d{6}$/.test(cleanOtp)) {
      setErrorMsg('Please enter the 6-digit numeric verification code.');
      return;
    }

    setSubmitting(true);
    const res = await verifyLoginOtp(
      {
        email: pendingLoginChallenge.email,
        challengeToken: pendingLoginChallenge.challengeToken,
        otp: cleanOtp,
      },
      { rememberMe }
    );
    setSubmitting(false);

    if (res.ok) {
      navigate(postLoginTarget, { replace: true });
    } else {
      setErrorMsg(res.error.message);
    }
  };

  const handleResendLoginOtp = async () => {
    if (submitting || isLoading || resendCooldown > 0 || !pendingLoginChallenge) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);
    const res = await resendLoginOtp();
    setSubmitting(false);
    if (res && res.ok && 'requiresOtp' in res.data && res.data.requiresOtp) {
      setOtp('');
      setExpirySec(res.data.expiresInSeconds ?? 300);
      setResendCooldown(res.data.resendCooldownSeconds ?? 30);
      setSuccessMsg(res.data.message);
    } else if (res && !res.ok) {
      setErrorMsg(res.error.message);
    }
  };

  const busy = submitting || isLoading;

  return (
    <section className="auth-page">
      <div className="auth-shell">
        <AuthSidePanel mode="login" />
        <div className="auth-form-panel">
          <AuthBrandHeader />

          {!pendingLoginChallenge ? (
            <>
              <h1 className="auth-title">Welcome Back</h1>
              <p className="auth-subtitle">Sign in to manage your smart charging devices.</p>

              <form onSubmit={handleSubmit} noValidate>
                <AppInput
                  label="Email Address"
                  type="email"
                  autoComplete="email"
                  placeholder="name@example.com"
                  value={email}
                  error={liveEmailError}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setEmailApiError(null);
                  }}
                  onBlur={() => setEmailTouched(true)}
                  required
                />
                <AppInput
                  label="Password"
                  type="password"
                  showPasswordToggle
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />

                <div className="auth-row-between">
                  <label className="auth-checkbox">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                    />
                    <span>Remember me</span>
                  </label>
                  <Link to="/forgot-password" style={{ color: 'var(--accent)', fontWeight: 600 }}>
                    Forgot password?
                  </Link>
                </div>

                {errorMsg && errorMsg !== liveEmailError && (
                  <div role="alert" className="field-error" style={{ marginBottom: 14 }}>
                    {errorMsg}
                  </div>
                )}

                <AppButton type="submit" loading={busy} disabled={busy} style={{ width: '100%' }}>
                  Sign In
                </AppButton>
              </form>

              <div className="auth-divider">OR</div>

              <AppButton
                type="button"
                variant="outline"
                loading={busy}
                disabled={busy}
                icon={<GoogleLogoIcon />}
                className="auth-google-btn"
                onClick={() => void handleGoogleSignIn()}
                style={{ width: '100%' }}
              >
                Continue with Google
              </AppButton>

              <p style={{ marginTop: 22, marginBottom: 0, fontSize: 13.5, textAlign: 'center', color: 'var(--text-secondary)' }}>
                Don&apos;t have an account?{' '}
                <Link to="/register" style={{ color: 'var(--accent)', fontWeight: 600 }}>
                  Create account
                </Link>
              </p>
            </>
          ) : (
            <>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: 'var(--accent)', marginBottom: 8 }}>
                <KeyRound size={18} />
                <span style={{ fontSize: 12.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  {pendingLoginChallenge.loginMethod === 'google' ? 'Google Sign-In Verification' : 'Two-Step Email Verification'}
                </span>
              </div>
              <h1 className="auth-title">Verify Your Sign-In</h1>
              <p className="auth-subtitle">
                Enter the 6-digit numeric verification code sent to{' '}
                <strong>{pendingLoginChallenge.maskedEmail}</strong> to open your charging dashboard.
              </p>

              <div
                style={{
                  padding: '10px 14px',
                  borderRadius: 10,
                  background: 'var(--accent-soft)',
                  fontSize: 12.5,
                  color: 'var(--text-secondary)',
                  marginBottom: 16,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <span>
                  Expires in:{' '}
                  <strong style={{ color: expirySec === 0 ? 'var(--danger)' : 'var(--accent)' }}>
                    {expirySec > 0 ? formatCountdown(expirySec) : 'Expired'}
                  </strong>
                </span>
                <span>One-time numeric OTP</span>
              </div>

              <form onSubmit={handleVerifyLoginOtp} noValidate>
                <OtpInputGroup
                  value={otp}
                  onChange={setOtp}
                  disabled={busy}
                />

                {errorMsg && (
                  <div role="alert" className="field-error" style={{ marginBottom: 12 }}>
                    {errorMsg}
                  </div>
                )}
                {successMsg && (
                  <div role="status" style={{ fontSize: 13, color: 'var(--success)', marginBottom: 12 }}>
                    {successMsg}
                  </div>
                )}

                <AppButton
                  type="submit"
                  loading={busy}
                  disabled={busy || expirySec === 0 || otp.length < 6}
                  style={{ width: '100%' }}
                >
                  Verify OTP &amp; Open Dashboard
                </AppButton>
              </form>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginTop: 16 }}>
                <AppButton
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    clearPendingLoginChallenge();
                    setOtp('');
                    setErrorMsg(null);
                    setSuccessMsg(null);
                  }}
                >
                  Use another account
                </AppButton>
                <AppButton
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy || resendCooldown > 0}
                  onClick={() => void handleResendLoginOtp()}
                >
                  {resendCooldown > 0 ? `Resend OTP (${resendCooldown}s)` : 'Resend OTP'}
                </AppButton>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
};

type RegisterStage = 'form' | 'verify' | 'completed';

export const RegisterPage: React.FC = () => {
  const { register, applyAuthSession, loginWithGoogle, isLoading } = useAuth();
  const navigate = useNavigate();
  const [stage, setStage] = useState<RegisterStage>('form');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [emailTouched, setEmailTouched] = useState(false);
  const [emailApiError, setEmailApiError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [passwordFocused, setPasswordFocused] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [challengeToken, setChallengeToken] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [expirySec, setExpirySec] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    warmFirebaseAuth();
  }, []);

  const liveEmailError =
    emailApiError ??
    (emailTouched || /\s/.test(email) ? validateEnteredEmail(email, emailTouched) : undefined);

  useEffect(() => {
    if (stage !== 'verify') return;
    scrollAuthPageToTop('smooth');
    const timer = window.setInterval(() => {
      setExpirySec((prev) => (prev > 0 ? prev - 1 : 0));
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [stage]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || isLoading) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setEmailTouched(true);
    setEmailApiError(null);

    if (fullName.trim().length < 2) {
      setErrorMsg('Please enter your full name.');
      return;
    }
    const emailValidationErr = validateEnteredEmail(email, true);
    if (emailValidationErr) {
      setErrorMsg(emailValidationErr);
      return;
    }
    const policy = evaluatePasswordPolicy(password);
    if (!policy.valid) {
      setErrorMsg(`Password requirements: ${policy.errors.join(', ')}.`);
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Password and confirmation password do not match.');
      return;
    }
    if (!acceptedTerms) {
      setErrorMsg('Please accept the Terms & Conditions and Privacy Policy to continue.');
      return;
    }

    setSubmitting(true);
    const res = await register({
      fullName: fullName.trim(),
      email: email.trim(),
      password,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    setSubmitting(false);

    if (res.ok) {
      if (res.data.challengeToken) {
        setChallengeToken(res.data.challengeToken);
        setMaskedEmail(res.data.maskedEmail || maskEmailAddress(email.trim()));
        setExpirySec(res.data.expiresInSeconds ?? 300);
        setResendCooldown(res.data.resendCooldownSeconds ?? 30);
        setOtp('');
        setSuccessMsg(res.data.message);
        setStage('verify');
      } else {
        setSuccessMsg(res.data.message);
        setStage('completed');
      }
    } else {
      if (
        res.error.code === 'ALREADY_REGISTERED' ||
        res.error.code === 'CONFLICT' ||
        res.error.message.toLowerCase().includes('email')
      ) {
        setEmailApiError(res.error.message);
      }
      setErrorMsg(res.error.message);
    }
  };

  const handleVerifyRegistrationOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || isLoading) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    if (expirySec <= 0) {
      setErrorMsg('This verification code has expired. Tap Resend OTP to receive a new code.');
      return;
    }

    const cleanOtp = otp.replace(/\D/g, '').slice(0, 6);
    if (!/^\d{6}$/.test(cleanOtp)) {
      setErrorMsg('Please enter the 6-digit numeric verification code.');
      return;
    }

    setSubmitting(true);
    const res = await webServices.auth.verifyRegistrationOtp({
      email: email.trim(),
      challengeToken,
      otp: cleanOtp,
    });
    setSubmitting(false);

    if (res.ok && res.data.registrationCompleted) {
      setChallengeToken('');
      setOtp('');
      setPassword('');
      setConfirmPassword('');
      if (res.data.accessToken && res.data.refreshToken && res.data.user) {
        applyAuthSession(
          {
            accessToken: res.data.accessToken,
            refreshToken: res.data.refreshToken,
            expiresAt: res.data.expiresAt ?? Math.floor(Date.now() / 1000) + 3600,
            user: res.data.user,
            otpVerified: true,
          },
          true
        );
        navigate('/app', { replace: true });
        return;
      }
      setSuccessMsg(res.data.message);
      setStage('completed');
    } else if (!res.ok) {
      setErrorMsg(res.error.message);
    }
  };

  const handleResendRegistrationOtp = async () => {
    if (submitting || resendCooldown > 0 || !challengeToken) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);
    const res = await webServices.auth.resendRegistrationOtp({
      email: email.trim(),
      challengeToken,
    });
    setSubmitting(false);

    if (res.ok) {
      if (res.data.challengeToken) setChallengeToken(res.data.challengeToken);
      setMaskedEmail(res.data.maskedEmail || maskEmailAddress(email.trim()));
      setExpirySec(res.data.expiresInSeconds ?? 300);
      setResendCooldown(res.data.resendCooldownSeconds ?? 30);
      setOtp('');
      setSuccessMsg(res.data.message);
    } else {
      setErrorMsg(res.error.message);
    }
  };

  const busy = submitting || isLoading;

  return (
    <section className="auth-page">
      <div className="auth-shell">
        <AuthSidePanel mode="register" />
        <div className="auth-form-panel">
          <AuthBrandHeader />

          {stage === 'form' && (
            <>
              <h1 className="auth-title">Create your account</h1>
              <p className="auth-subtitle">Start automating safe charging across your Smart Switch devices.</p>

              <form onSubmit={handleSubmit} noValidate>
                <AppInput
                  label="Full Name"
                  autoComplete="name"
                  placeholder="Seshu Kumar"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
                <AppInput
                  label="Email Address"
                  type="email"
                  autoComplete="email"
                  placeholder="name@example.com"
                  value={email}
                  error={liveEmailError}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setEmailApiError(null);
                  }}
                  onBlur={() => setEmailTouched(true)}
                  required
                />
                <AppInput
                  label="Password"
                  type="password"
                  showPasswordToggle
                  autoComplete="new-password"
                  placeholder="Minimum 6 characters"
                  value={password}
                  onFocus={() => setPasswordFocused(true)}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />

                {(passwordFocused || password.length > 0) && (
                  <PasswordStrengthMeter password={password} />
                )}

                <AppInput
                  label="Confirm Password"
                  type="password"
                  showPasswordToggle
                  autoComplete="new-password"
                  placeholder="Re-enter your password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                />

                {confirmPassword.length > 0 && password !== confirmPassword && (
                  <div role="alert" className="field-error" style={{ marginBottom: 12 }}>
                    Passwords do not match.
                  </div>
                )}

                <label className="auth-checkbox" style={{ marginBottom: 16 }}>
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(e) => setAcceptedTerms(e.target.checked)}
                  />
                  <span>
                    I accept the{' '}
                    <Link to="/terms" style={{ color: 'var(--accent)', fontWeight: 600 }}>
                      Terms &amp; Conditions
                    </Link>{' '}
                    and{' '}
                    <Link to="/privacy" style={{ color: 'var(--accent)', fontWeight: 600 }}>
                      Privacy Policy
                    </Link>
                    .
                  </span>
                </label>

                {errorMsg && errorMsg !== liveEmailError && (
                  <div role="alert" className="field-error" style={{ marginBottom: 14 }}>
                    {errorMsg}
                  </div>
                )}

                <AppButton type="submit" loading={busy} disabled={busy} style={{ width: '100%' }}>
                  Create Account
                </AppButton>
              </form>

              <div className="auth-divider">OR</div>

              <AppButton
                type="button"
                variant="outline"
                loading={busy}
                disabled={busy}
                icon={<GoogleLogoIcon />}
                className="auth-google-btn"
                onClick={async () => {
                  if (busy) return;
                  setErrorMsg(null);
                  const res = await loginWithGoogle();
                  if (res.ok) {
                    if ('requiresOtp' in res.data && res.data.requiresOtp) {
                      navigate('/login');
                    } else {
                      navigate('/app', { replace: true });
                    }
                  } else {
                    setErrorMsg(res.error.message);
                  }
                }}
                style={{ width: '100%' }}
              >
                Continue with Google
              </AppButton>

              <p style={{ marginTop: 22, marginBottom: 0, fontSize: 13.5, textAlign: 'center', color: 'var(--text-secondary)' }}>
                Already have an account?{' '}
                <Link to="/login" style={{ color: 'var(--accent)', fontWeight: 600 }}>
                  Sign in
                </Link>
              </p>
            </>
          )}

          {stage === 'verify' && (
            <>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: 'var(--accent)', marginBottom: 8 }}>
                <KeyRound size={18} />
                <span style={{ fontSize: 12.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Email Verification
                </span>
              </div>
              <h1 className="auth-title">Enter 6-Digit OTP</h1>
              <p className="auth-subtitle">
                Enter the 6-digit verification code sent to <strong>{maskedEmail || maskEmailAddress(email)}</strong> to complete your registration.
              </p>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 8,
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: 'var(--surface-muted)',
                  fontSize: 13,
                  marginBottom: 16,
                }}
              >
                <span>Code expires in:</span>
                <strong style={{ color: expirySec > 0 ? 'var(--text-primary)' : 'var(--danger)' }}>
                  {expirySec > 0 ? formatCountdown(expirySec) : 'Expired'}
                </strong>
              </div>

              <form onSubmit={handleVerifyRegistrationOtp} noValidate>
                <OtpInputGroup
                  value={otp}
                  onChange={setOtp}
                  disabled={busy}
                  idPrefix="reg-otp"
                />

                {errorMsg && (
                  <div role="alert" className="field-error" style={{ marginBottom: 14 }}>
                    {errorMsg}
                  </div>
                )}
                {successMsg && (
                  <div role="status" style={{ fontSize: 13.5, color: 'var(--success)', marginBottom: 14, fontWeight: 500 }}>
                    {successMsg}
                  </div>
                )}

                <AppButton type="submit" loading={busy} disabled={busy} style={{ width: '100%' }}>
                  Verify OTP &amp; Complete Registration
                </AppButton>
              </form>

              <div className="auth-row-between" style={{ marginTop: 18, marginBottom: 0 }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={busy || resendCooldown > 0}
                  onClick={() => void handleResendRegistrationOtp()}
                >
                  {resendCooldown > 0 ? `Resend OTP (${resendCooldown}s)` : 'Resend OTP'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={busy}
                  onClick={() => {
                    setStage('form');
                    setErrorMsg(null);
                    setSuccessMsg(null);
                    setOtp('');
                  }}
                >
                  Change Email
                </button>
              </div>
            </>
          )}

          {stage === 'completed' && (
            <div style={{ textAlign: 'center', padding: '12px 0' }}>
              <div style={{ color: 'var(--success)', marginBottom: 12 }}>
                <CheckCircle2 size={44} />
              </div>
              <h1 className="auth-title">Registration Complete</h1>
              <p className="auth-subtitle" style={{ marginBottom: 22 }}>
                {successMsg ?? 'Your email is verified and your SMART SWITCH account is active.'}
              </p>
              <AppButton style={{ width: '100%' }} onClick={() => navigate('/login')}>
                Sign In to Your Account
              </AppButton>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

type RecoveryStage = 'request' | 'verify' | 'new_password' | 'completed';

export const ForgotPasswordPage: React.FC = () => {
  const { applyAuthSession } = useAuth();
  const { refreshAdminSession } = useAdmin();
  const location = useLocation();
  const navigate = useNavigate();
  const isAdminPortal = new URLSearchParams(location.search).get('portal') === 'admin';
  const [stage, setStage] = useState<RecoveryStage>('request');
  const [email, setEmail] = useState('');
  const [emailTouched, setEmailTouched] = useState(false);
  const [maskedEmail, setMaskedEmail] = useState('');
  const [challengeToken, setChallengeToken] = useState('');
  const [otp, setOtp] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordFocused, setNewPasswordFocused] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [expirySec, setExpirySec] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  useEffect(() => {
    warmBackendServer();
  }, []);

  const liveEmailError =
    emailTouched || /\s/.test(email)
      ? validateEnteredEmail(email, emailTouched, 'Please enter a valid registered email address.')
      : undefined;

  useEffect(() => {
    if (stage !== 'verify') return;
    scrollAuthPageToTop('smooth');
    const timer = window.setInterval(() => {
      setExpirySec((prev) => (prev > 0 ? prev - 1 : 0));
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [stage]);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setFeedback(null);
    setEmailTouched(true);

    const trimmed = email.trim();
    const emailValidationErr = validateEnteredEmail(
      email,
      true,
      'Please enter a valid registered email address.'
    );
    if (emailValidationErr) {
      setFeedback({ type: 'error', text: emailValidationErr });
      return;
    }

    setLoading(true);
    const res = await webServices.auth.requestPasswordOtp({ email: trimmed });
    setLoading(false);

    if (res.ok) {
      setChallengeToken(res.data.challengeToken);
      setMaskedEmail(res.data.maskedEmail || maskEmailAddress(trimmed));
      setExpirySec(res.data.expiresInSeconds);
      setResendCooldown(res.data.resendCooldownSeconds);
      setOtp('');
      setFeedback({ type: 'success', text: res.data.message });
      setStage('verify');
    } else {
      setFeedback({ type: 'error', text: res.error.message });
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setFeedback(null);

    if (expirySec <= 0) {
      setFeedback({ type: 'error', text: 'This verification code has expired. Tap Resend OTP to receive a new code.' });
      return;
    }

    const cleanOtp = otp.replace(/\D/g, '').slice(0, 6);
    if (!/^\d{6}$/.test(cleanOtp)) {
      setFeedback({ type: 'error', text: 'Enter the 6-digit numeric verification code.' });
      return;
    }

    setLoading(true);
    const res = await webServices.auth.verifyPasswordOtp({
      email: email.trim(),
      challengeToken,
      otp: cleanOtp,
    });
    setLoading(false);

    if (res.ok && res.data.verified) {
      setResetToken(res.data.resetToken);
      setFeedback(null);
      setStage('new_password');
      scrollAuthPageToTop('smooth');
    } else if (!res.ok) {
      setFeedback({ type: 'error', text: res.error.message });
    }
  };

  const handleResendOtp = async () => {
    if (loading || resendCooldown > 0) return;
    setFeedback(null);
    setLoading(true);
    const res = await webServices.auth.resendPasswordOtp({
      email: email.trim(),
      challengeToken,
    });
    setLoading(false);

    if (res.ok) {
      setChallengeToken(res.data.challengeToken);
      setMaskedEmail(res.data.maskedEmail || maskEmailAddress(email.trim()));
      setExpirySec(res.data.expiresInSeconds);
      setResendCooldown(res.data.resendCooldownSeconds);
      setOtp('');
      setFeedback({ type: 'success', text: res.data.message });
    } else {
      setFeedback({ type: 'error', text: res.error.message });
    }
  };

  const handleCompleteReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setFeedback(null);

    const policy = evaluatePasswordPolicy(newPassword);
    if (!policy.valid) {
      setFeedback({ type: 'error', text: `Password requirements: ${policy.errors.join(', ')}.` });
      return;
    }
    if (newPassword !== confirmPassword) {
      setFeedback({ type: 'error', text: 'New password and confirm password do not match.' });
      return;
    }

    setLoading(true);
    const res = await webServices.auth.completePasswordReset({
      resetToken,
      newPassword,
      confirmPassword,
    });
    setLoading(false);

    if (res.ok && res.data.passwordUpdated) {
      setResetToken('');
      setChallengeToken('');
      setOtp('');
      setNewPassword('');
      setConfirmPassword('');
      if (res.data.session) {
        applyAuthSession(res.data.session, true);
        if (isAdminPortal) {
          const adminCtx = await refreshAdminSession();
          if (adminCtx) {
            navigate('/admin/home', { replace: true });
            return;
          }
        }
        navigate('/app', { replace: true });
        return;
      }
      setFeedback({ type: 'success', text: res.data.message });
      setStage('completed');
    } else if (!res.ok) {
      setFeedback({ type: 'error', text: res.error.message });
    }
  };

  return (
    <section className="auth-page">
      <div className="auth-shell auth-shell-single">
        <div className="auth-form-panel">
          <AuthBrandHeader />

          {stage === 'request' && (
            <>
              <h1 className="auth-title">Forgot Your Password?</h1>
              <p className="auth-subtitle">
                Enter your registered email address. We&apos;ll send you a verification code to reset your password.
              </p>
              <form onSubmit={handleRequestOtp} noValidate>
                <AppInput
                  label="Registered Email Address"
                  type="email"
                  autoComplete="email"
                  placeholder="name@example.com"
                  value={email}
                  error={liveEmailError}
                  onChange={(e) => setEmail(e.target.value)}
                  onBlur={() => setEmailTouched(true)}
                  required
                />
                {feedback && feedback.text !== liveEmailError && (
                  <p
                    role={feedback.type === 'error' ? 'alert' : 'status'}
                    style={{
                      fontSize: 13.5,
                      color: feedback.type === 'error' ? 'var(--danger)' : 'var(--success)',
                      marginBottom: 14,
                    }}
                  >
                    {feedback.text}
                  </p>
                )}
                <AppButton type="submit" loading={loading} disabled={loading} style={{ width: '100%' }}>
                  Send OTP
                </AppButton>
              </form>
              <div style={{ marginTop: 20, fontSize: 13.5, textAlign: 'center' }}>
                <Link to="/login" style={{ color: 'var(--accent)', fontWeight: 600 }}>
                  Back to Login
                </Link>
              </div>
            </>
          )}

          {stage === 'verify' && (
            <>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: 'var(--accent)', marginBottom: 8 }}>
                <KeyRound size={18} />
                <span style={{ fontSize: 12.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Step 2 of 3
                </span>
              </div>
              <h1 className="auth-title">Verify Your Email</h1>
              <p className="auth-subtitle">
                Enter the 6-digit verification code sent to <strong>{maskedEmail}</strong>.
              </p>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: 'var(--surface-muted)',
                  fontSize: 13,
                  marginBottom: 16,
                }}
              >
                <span>Code expires in:</span>
                <strong style={{ color: expirySec > 0 ? 'var(--text-primary)' : 'var(--danger)' }}>
                  {expirySec > 0 ? formatCountdown(expirySec) : 'Expired'}
                </strong>
              </div>

              <form onSubmit={handleVerifyOtp} noValidate>
                <OtpInputGroup
                  value={otp}
                  onChange={setOtp}
                  disabled={loading}
                  idPrefix="reset-otp"
                />

                {feedback && (
                  <p
                    role={feedback.type === 'error' ? 'alert' : 'status'}
                    style={{
                      fontSize: 13.5,
                      color: feedback.type === 'error' ? 'var(--danger)' : 'var(--success)',
                      marginBottom: 14,
                    }}
                  >
                    {feedback.text}
                  </p>
                )}

                <AppButton type="submit" loading={loading} disabled={loading} style={{ width: '100%' }}>
                  Verify OTP
                </AppButton>
              </form>

              <div className="auth-row-between" style={{ marginTop: 18, marginBottom: 0 }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={loading || resendCooldown > 0}
                  onClick={() => void handleResendOtp()}
                >
                  {resendCooldown > 0 ? `Resend OTP (${resendCooldown}s)` : 'Resend OTP'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={loading}
                  onClick={() => {
                    setStage('request');
                    setFeedback(null);
                    setOtp('');
                  }}
                >
                  Change Email
                </button>
              </div>
            </>
          )}

          {stage === 'new_password' && (
            <>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: 'var(--accent)', marginBottom: 8 }}>
                <Lock size={18} />
                <span style={{ fontSize: 12.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Step 3 of 3
                </span>
              </div>
              <h1 className="auth-title">Create New Password</h1>
              <p className="auth-subtitle">
                Choose a strong password to secure your Smart Switch account.
              </p>

              <form onSubmit={handleCompleteReset} noValidate>
                <AppInput
                  label="New Password"
                  type="password"
                  showPasswordToggle
                  autoComplete="new-password"
                  placeholder="Minimum 6 characters"
                  value={newPassword}
                  onFocus={() => setNewPasswordFocused(true)}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />

                {(newPasswordFocused || newPassword.length > 0) && (
                  <PasswordStrengthMeter password={newPassword} />
                )}

                <AppInput
                  label="Confirm New Password"
                  type="password"
                  showPasswordToggle
                  autoComplete="new-password"
                  placeholder="Re-enter new password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                />

                {feedback && (
                  <p
                    role={feedback.type === 'error' ? 'alert' : 'status'}
                    style={{
                      fontSize: 13.5,
                      color: feedback.type === 'error' ? 'var(--danger)' : 'var(--success)',
                      marginBottom: 14,
                    }}
                  >
                    {feedback.text}
                  </p>
                )}

                <AppButton type="submit" loading={loading} disabled={loading} style={{ width: '100%' }}>
                  Save New Password
                </AppButton>
              </form>
            </>
          )}

          {stage === 'completed' && (
            <div style={{ textAlign: 'center', padding: '12px 0' }}>
              <div style={{ color: 'var(--success)', marginBottom: 12 }}>
                <CheckCircle2 size={44} />
              </div>
              <h1 className="auth-title">Password Updated Successfully</h1>
              <p className="auth-subtitle" style={{ marginBottom: 22 }}>
                {feedback?.text ?? 'Your password has been updated. Please sign in using your new password.'}
              </p>
              <AppButton style={{ width: '100%' }} onClick={() => navigate('/login')}>
                Sign In with New Password
              </AppButton>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
