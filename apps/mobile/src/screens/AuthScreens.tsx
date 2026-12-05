import React, { useCallback, useEffect, useState } from 'react';
import { AppState, KeyboardAvoidingView, Platform, ScrollView, Switch, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  evaluatePasswordPolicy,
  maskEmailAddress,
  spacing,
} from '@smart-switch/shared-types';
import { useMobileApp } from '../context/MobileAppContext';
import { AppButton, AppCard, AppInput, AppLoader } from '../components/MobileUI';
import { mobileServices } from '../services/mobileServices';
import type { AuthStackParamList } from '../navigation/types';

function validateEnteredEmail(
  rawEmail: string,
  requireNonEmpty = false
): string | null {
  const trimmed = rawEmail.trim();
  if (!trimmed) {
    return requireNonEmpty ? 'Please enter a valid email address.' : null;
  }
  if (
    /\s/.test(rawEmail) ||
    trimmed.includes('..') ||
    !/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(trimmed)
  ) {
    return 'Entered email address is wrong or invalid. Enter a valid email (example: name@gmail.com).';
  }
  return null;
}

function computeRemainingSeconds(targetMs: number): number {
  if (!targetMs) return 0;
  return Math.max(0, Math.ceil((targetMs - Date.now()) / 1000));
}

function formatCountdown(totalSec: number): string {
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function useWallClockCountdown(active: boolean) {
  const [expiresAtMs, setExpiresAtMs] = useState(0);
  const [resendAtMs, setResendAtMs] = useState(0);
  const [expirySec, setExpirySec] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(0);

  const syncRemaining = useCallback(() => {
    setExpirySec(computeRemainingSeconds(expiresAtMs));
    setResendCooldown(computeRemainingSeconds(resendAtMs));
  }, [expiresAtMs, resendAtMs]);

  const startTimers = useCallback((expiresInSeconds: number, resendCooldownSeconds: number) => {
    const now = Date.now();
    const nextExp = now + Math.max(0, expiresInSeconds) * 1000;
    const nextResend = now + Math.max(0, resendCooldownSeconds) * 1000;
    setExpiresAtMs(nextExp);
    setResendAtMs(nextResend);
    setExpirySec(Math.max(0, expiresInSeconds));
    setResendCooldown(Math.max(0, resendCooldownSeconds));
  }, []);

  useEffect(() => {
    if (!active) return;
    syncRemaining();
    const interval = setInterval(syncRemaining, 1000);
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        syncRemaining();
      }
    });
    return () => {
      clearInterval(interval);
      appStateSub.remove();
    };
  }, [active, syncRemaining]);

  return { expirySec, resendCooldown, startTimers };
}

const MobilePasswordStrengthMeter: React.FC<{ password: string }> = ({ password }) => {
  const { palette } = useMobileApp();
  const policy = evaluatePasswordPolicy(password);
  const barColor = !policy.valid
    ? palette.danger
    : policy.label === 'Fair'
    ? palette.warning
    : palette.success;

  const items = [
    { ok: policy.checks.minLength, label: 'At least 6 characters (required)' },
    { ok: policy.checks.hasUppercase, label: 'Uppercase letter (A-Z, recommended)' },
    { ok: policy.checks.hasLowercase, label: 'Lowercase letter (a-z, recommended)' },
    { ok: policy.checks.hasNumber, label: 'Number (0-9, recommended)' },
    { ok: policy.checks.hasSpecial, label: 'Special character (!@#$..., recommended)' },
  ];

  return (
    <View
      style={{
        backgroundColor: palette.surfaceMuted,
        borderRadius: 10,
        padding: 10,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: palette.border,
      }}
    >
      <Text style={{ fontSize: 12, fontWeight: '700', color: barColor, marginBottom: 6 }}>
        Password strength: {policy.label}
      </Text>
      {items.map((item) => (
        <Text
          key={item.label}
          style={{
            fontSize: 12,
            color: item.ok ? palette.success : palette.textMuted,
            marginBottom: 2,
          }}
        >
          {item.ok ? '✓' : '○'} {item.label}
        </Text>
      ))}
    </View>
  );
};

export const SplashScreen: React.FC = () => {
  const { palette } = useMobileApp();
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: palette.background,
        alignItems: 'center',
        justifyContent: 'center',
        padding: spacing.xl,
      }}
    >
      <Text style={{ fontSize: 28, fontWeight: '800', color: palette.accent }}>
        SMART SWITCH
      </Text>
      <Text style={{ fontSize: 14, color: palette.textMuted, marginTop: 6 }}>
        Intelligent Charging Control
      </Text>
      <AppLoader label="Restoring secure session..." />
    </View>
  );
};

export const WelcomeScreen: React.FC<NativeStackScreenProps<AuthStackParamList, 'Welcome'>> = ({
  navigation,
}) => {
  const { palette } = useMobileApp();
  return (
    <ScrollView
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: 'center',
        padding: spacing.xl,
        backgroundColor: palette.background,
      }}
    >
      <Text style={{ fontSize: 13, fontWeight: '700', color: palette.accent, marginBottom: 8 }}>
        SMART SWITCH ECOSYSTEM
      </Text>
      <Text style={{ fontSize: 32, fontWeight: '800', color: palette.textPrimary, marginBottom: 12 }}>
        Take control of your charging.
      </Text>
      <Text style={{ fontSize: 15, color: palette.textSecondary, marginBottom: 28, lineHeight: 22 }}>
        Manage your devices, automate charging, and monitor charging activity from one place.
      </Text>

      <View style={{ gap: 12 }}>
        <AppButton title="Sign In" size="lg" onPress={() => navigation.navigate('Login')} />
        <AppButton
          title="Create Account"
          variant="outline"
          size="lg"
          onPress={() => navigation.navigate('Register')}
        />
      </View>
    </ScrollView>
  );
};

export const LoginScreen: React.FC<NativeStackScreenProps<AuthStackParamList, 'Login'>> = ({
  navigation,
}) => {
  const {
    palette,
    login,
    loginWithGoogle,
    verifyLoginOtp,
    resendLoginOtp,
    pendingLoginChallenge,
    clearPendingLoginChallenge,
    authLoading,
  } = useMobileApp();
  const [email, setEmail] = useState('');
  const [emailTouched, setEmailTouched] = useState(false);
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [otp, setOtp] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const { expirySec, resendCooldown, startTimers } = useWallClockCountdown(
    Boolean(pendingLoginChallenge)
  );

  useEffect(() => {
    if (!pendingLoginChallenge) return;
    startTimers(
      pendingLoginChallenge.expiresInSeconds ?? 300,
      pendingLoginChallenge.resendCooldownSeconds ?? 30
    );
    setStatusMsg(pendingLoginChallenge.message);
  }, [pendingLoginChallenge?.challengeToken, startTimers]);

  const emailError = emailTouched ? validateEnteredEmail(email, true) ?? undefined : undefined;

  const handleLogin = async () => {
    if (authLoading) return;
    setError(null);
    setStatusMsg(null);
    setEmailTouched(true);

    const emailErr = validateEnteredEmail(email, true);
    if (emailErr) {
      setError(emailErr);
      return;
    }
    if (!password || password.length < 1) {
      setError('Enter your password.');
      return;
    }

    const res = await login({ email: email.trim(), password });
    if (res.ok) {
      if ('requiresOtp' in res.data && res.data.requiresOtp) {
        setOtp('');
        setPassword('');
      }
    } else {
      setError(res.error.message);
    }
  };

  const handleVerifyOtp = async () => {
    if (authLoading || !pendingLoginChallenge) return;
    setError(null);
    setStatusMsg(null);

    if (expirySec <= 0) {
      setError('This verification code has expired. Tap Resend OTP to receive a new code.');
      return;
    }

    const cleanOtp = otp.replace(/\D/g, '').slice(0, 6);
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError('Enter the 6-digit numeric verification code.');
      return;
    }

    const res = await verifyLoginOtp({
      email: pendingLoginChallenge.email,
      challengeToken: pendingLoginChallenge.challengeToken,
      otp: cleanOtp,
    });

    if (!res.ok) {
      setError(res.error.message);
    }
  };

  const handleResendOtp = async () => {
    if (authLoading || resendCooldown > 0 || !pendingLoginChallenge) return;
    setError(null);
    setStatusMsg(null);
    const res = await resendLoginOtp();
    if (!res) return;
    if (res.ok) {
      setOtp('');
      setStatusMsg('Verification code resent to your email.');
    } else {
      setError(res.error.message);
    }
  };

  const handleGoogleSignIn = async () => {
    if (authLoading) return;
    setError(null);
    setStatusMsg(null);
    const res = await loginWithGoogle();
    if (!res.ok) {
      setError(res.error.message);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: palette.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: spacing.xl, flexGrow: 1, justifyContent: 'center' }}
      >
        <Text
          style={{
            fontSize: 12,
            fontWeight: '800',
            color: palette.accent,
            letterSpacing: 1,
            marginBottom: 6,
          }}
        >
          SMART SWITCH
        </Text>

        {!pendingLoginChallenge ? (
          <>
            <Text style={{ fontSize: 26, fontWeight: '800', color: palette.textPrimary, marginBottom: 6 }}>
              Welcome Back
            </Text>
            <Text style={{ fontSize: 14, color: palette.textMuted, marginBottom: 20 }}>
              Sign in to manage your smart charging devices.
            </Text>

            <AppCard>
              <AppInput
                label="Email Address"
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                textContentType="emailAddress"
                value={email}
                error={emailError}
                onChangeText={(text) => {
                  setEmail(text);
                  if (error) setError(null);
                }}
                onBlur={() => setEmailTouched(true)}
              />
              <AppInput
                label="Password"
                secureTextEntry
                autoComplete="password"
                textContentType="password"
                value={password}
                onChangeText={setPassword}
              />
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 14,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Switch value={rememberMe} onValueChange={setRememberMe} />
                  <Text style={{ fontSize: 13, color: palette.textSecondary }}>Remember me</Text>
                </View>
                <Text
                  style={{ color: palette.accent, fontWeight: '600', fontSize: 13 }}
                  onPress={() => navigation.navigate('ForgotPassword')}
                >
                  Forgot password?
                </Text>
              </View>
              {error && <Text style={{ color: palette.danger, fontSize: 13, marginBottom: 12 }}>{error}</Text>}
              <View style={{ gap: 10 }}>
                <AppButton title="Sign In" loading={authLoading} disabled={authLoading} onPress={handleLogin} />
                <AppButton
                  title="Continue with Google"
                  variant="outline"
                  disabled={authLoading}
                  onPress={handleGoogleSignIn}
                />
              </View>
            </AppCard>

            <View style={{ alignItems: 'center', marginTop: 14 }}>
              <Text style={{ color: palette.textSecondary, fontSize: 13 }}>
                Don&apos;t have an account?{' '}
                <Text
                  style={{ color: palette.accent, fontWeight: '700' }}
                  onPress={() => navigation.navigate('Register')}
                >
                  Create account
                </Text>
              </Text>
            </View>
          </>
        ) : (
          <>
            <Text style={{ fontSize: 24, fontWeight: '800', color: palette.textPrimary, marginBottom: 6 }}>
              Verify Your Sign-In
            </Text>
            <Text style={{ fontSize: 14, color: palette.textMuted, marginBottom: 16 }}>
              {pendingLoginChallenge.loginMethod === 'google'
                ? 'Google Sign-In verified. Enter the 6-digit email OTP sent to '
                : 'Enter the 6-digit verification code sent to '}
              <Text style={{ fontWeight: '700', color: palette.textPrimary }}>
                {pendingLoginChallenge.maskedEmail}
              </Text>
              .
            </Text>

            <AppCard>
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: '700',
                  color: expirySec > 0 ? palette.accent : palette.danger,
                  marginBottom: 12,
                }}
              >
                {expirySec > 0
                  ? `Expires in ${formatCountdown(expirySec)}`
                  : 'Code expired — tap Resend OTP to continue'}
              </Text>
              <AppInput
                label="6-Digit Verification Code"
                keyboardType="number-pad"
                maxLength={6}
                textContentType="oneTimeCode"
                autoComplete={Platform.OS === 'android' ? 'sms-otp' : 'one-time-code'}
                value={otp}
                onChangeText={(txt) => setOtp(txt.replace(/\D/g, '').slice(0, 6))}
                style={{ textAlign: 'center', fontSize: 22, letterSpacing: 8, fontWeight: '700' }}
              />
              {error && <Text style={{ color: palette.danger, fontSize: 13, marginBottom: 10 }}>{error}</Text>}
              {statusMsg && !error && (
                <Text style={{ color: palette.info, fontSize: 13, marginBottom: 10 }}>{statusMsg}</Text>
              )}
              <View style={{ gap: 10 }}>
                <AppButton
                  title="Verify OTP & Sign In"
                  loading={authLoading}
                  disabled={authLoading || expirySec <= 0 || otp.replace(/\D/g, '').length < 6}
                  onPress={handleVerifyOtp}
                />
                <AppButton
                  title={resendCooldown > 0 ? `Resend OTP (${resendCooldown}s)` : 'Resend OTP'}
                  variant="outline"
                  disabled={authLoading || resendCooldown > 0}
                  onPress={handleResendOtp}
                />
                <AppButton
                  title="Use Another Account"
                  variant="secondary"
                  disabled={authLoading}
                  onPress={() => {
                    clearPendingLoginChallenge();
                    setOtp('');
                    setError(null);
                    setStatusMsg(null);
                  }}
                />
              </View>
            </AppCard>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

export const RegisterScreen: React.FC<NativeStackScreenProps<AuthStackParamList, 'Register'>> = ({
  navigation,
}) => {
  const { palette, register, loginWithGoogle, authLoading } = useMobileApp();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [emailTouched, setEmailTouched] = useState(false);
  const [password, setPassword] = useState('');
  const [passwordFocused, setPasswordFocused] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const policy = evaluatePasswordPolicy(password);
  const emailError = emailTouched ? validateEnteredEmail(email, true) ?? undefined : undefined;

  const handleRegister = async () => {
    if (authLoading) return;
    setError(null);
    setEmailTouched(true);

    if (fullName.trim().length < 2) return setError('Please enter your full name.');
    const emailErr = validateEnteredEmail(email, true);
    if (emailErr) return setError(emailErr);
    if (!policy.valid) return setError(`Password requirements: ${policy.errors.join(', ')}.`);
    if (password !== confirmPassword) return setError('Passwords do not match.');
    if (!acceptedTerms) return setError('Accept the Terms and Privacy Policy to continue.');

    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const res = await register({
      fullName: fullName.trim(),
      email: email.trim(),
      password,
      timezone,
    });
    if (res.ok) {
      if (res.data.challengeToken) {
        navigation.navigate('EmailVerification', {
          email: email.trim(),
          challengeToken: res.data.challengeToken,
          maskedEmail: res.data.maskedEmail || maskEmailAddress(email.trim()),
          expiresInSeconds: res.data.expiresInSeconds ?? 300,
          resendCooldownSeconds: res.data.resendCooldownSeconds ?? 30,
        });
      } else {
        navigation.navigate('Login');
      }
    } else {
      setError(res.error.message);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: palette.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: spacing.xl }}>
        <Text style={{ fontSize: 24, fontWeight: '800', color: palette.textPrimary, marginBottom: 16 }}>
          Create Account
        </Text>
        <AppCard>
          <AppInput label="Full Name" autoComplete="name" value={fullName} onChangeText={setFullName} />
          <AppInput
            label="Email Address"
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            value={email}
            error={emailError}
            onChangeText={(text) => {
              setEmail(text);
              if (error) setError(null);
            }}
            onBlur={() => setEmailTouched(true)}
          />
          <AppInput
            label="Password"
            secureTextEntry
            value={password}
            onFocus={() => setPasswordFocused(true)}
            onChangeText={setPassword}
            hint="Minimum 6 characters required"
          />
          {(passwordFocused || password.length > 0) && (
            <MobilePasswordStrengthMeter password={password} />
          )}
          <AppInput
            label="Confirm Password"
            secureTextEntry
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            error={
              confirmPassword.length > 0 && password !== confirmPassword
                ? 'Passwords do not match.'
                : undefined
            }
          />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 }}>
            <Switch value={acceptedTerms} onValueChange={setAcceptedTerms} />
            <Text style={{ fontSize: 13, color: palette.textSecondary, flex: 1 }}>
              I accept the Terms &amp; Conditions and Privacy Policy
            </Text>
          </View>
          {error && <Text style={{ color: palette.danger, fontSize: 13, marginBottom: 12 }}>{error}</Text>}
          <View style={{ gap: 10 }}>
            <AppButton
              title="Create Account"
              loading={authLoading}
              disabled={authLoading}
              onPress={handleRegister}
            />
            <AppButton
              title="Continue with Google"
              variant="outline"
              disabled={authLoading}
              onPress={async () => {
                if (authLoading) return;
                setError(null);
                const gRes = await loginWithGoogle();
                if (gRes.ok && 'requiresOtp' in gRes.data && gRes.data.requiresOtp) {
                  navigation.navigate('Login');
                } else if (!gRes.ok) {
                  setError(gRes.error.message);
                }
              }}
            />
          </View>
        </AppCard>
        <View style={{ alignItems: 'center', marginTop: 10 }}>
          <Text style={{ color: palette.textSecondary, fontSize: 13 }}>
            Existing account?{' '}
            <Text style={{ color: palette.accent, fontWeight: '700' }} onPress={() => navigation.navigate('Login')}>
              Sign In
            </Text>
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

export const EmailVerificationScreen: React.FC<
  NativeStackScreenProps<AuthStackParamList, 'EmailVerification'>
> = ({ route, navigation }) => {
  const { palette, applyAuthSession } = useMobileApp();
  const [challengeToken, setChallengeToken] = useState(route.params.challengeToken);
  const [maskedEmail, setMaskedEmail] = useState(
    route.params.maskedEmail || maskEmailAddress(route.params.email)
  );
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(
    `Enter the 6-digit verification code sent to ${route.params.maskedEmail || maskEmailAddress(route.params.email)}.`
  );

  const { expirySec, resendCooldown, startTimers } = useWallClockCountdown(true);

  useEffect(() => {
    startTimers(
      route.params.expiresInSeconds ?? 300,
      route.params.resendCooldownSeconds ?? 30
    );
  }, [route.params.expiresInSeconds, route.params.resendCooldownSeconds, startTimers]);

  const handleVerify = async () => {
    if (loading) return;
    setError(null);
    setStatusMsg(null);

    if (expirySec <= 0) {
      setError('This verification code has expired. Tap Resend OTP to receive a new code.');
      return;
    }

    const cleanOtp = otp.replace(/\D/g, '').slice(0, 6);
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError('Enter the 6-digit numeric verification code.');
      return;
    }

    setLoading(true);
    const res = await mobileServices.auth.verifyRegistrationOtp({
      email: route.params.email,
      challengeToken,
      otp: cleanOtp,
    });
    setLoading(false);

    if (res.ok && res.data.registrationCompleted) {
      setOtp('');
      if (res.data.accessToken && res.data.refreshToken && res.data.user) {
        await applyAuthSession({
          accessToken: res.data.accessToken,
          refreshToken: res.data.refreshToken,
          expiresAt: res.data.expiresAt ?? Math.floor(Date.now() / 1000) + 3600,
          user: res.data.user,
          otpVerified: true,
        });
        return;
      }
      setStatusMsg(res.data.message);
      navigation.navigate('Login');
    } else if (!res.ok) {
      setError(res.error.message);
    }
  };

  const handleResend = async () => {
    if (loading || resendCooldown > 0) return;
    setError(null);
    setStatusMsg(null);
    setLoading(true);
    const res = await mobileServices.auth.resendRegistrationOtp({
      email: route.params.email,
      challengeToken,
    });
    setLoading(false);

    if (res.ok) {
      if (res.data.challengeToken) setChallengeToken(res.data.challengeToken);
      if (res.data.maskedEmail) setMaskedEmail(res.data.maskedEmail);
      startTimers(res.data.expiresInSeconds ?? 300, res.data.resendCooldownSeconds ?? 30);
      setOtp('');
      setStatusMsg(res.data.message);
    } else {
      setError(res.error.message);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: palette.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: spacing.xl }}
      >
        <AppCard>
          <Text style={{ fontSize: 22, fontWeight: '800', color: palette.textPrimary, marginBottom: 6 }}>
            Verify Your Email
          </Text>
          <Text style={{ fontSize: 14, color: palette.textSecondary, marginBottom: 8 }}>
            Enter the 6-digit OTP sent to {maskedEmail} to complete registration.
          </Text>
          <Text
            style={{
              fontSize: 13,
              fontWeight: '700',
              color: expirySec > 0 ? palette.accent : palette.danger,
              marginBottom: 14,
            }}
          >
            {expirySec > 0
              ? `Expires in ${formatCountdown(expirySec)}`
              : 'Code expired — tap Resend OTP to get a new code'}
          </Text>
          <AppInput
            label="6-Digit Verification Code"
            keyboardType="number-pad"
            maxLength={6}
            textContentType="oneTimeCode"
            autoComplete={Platform.OS === 'android' ? 'sms-otp' : 'one-time-code'}
            value={otp}
            onChangeText={(txt) => setOtp(txt.replace(/\D/g, '').slice(0, 6))}
            style={{ textAlign: 'center', fontSize: 22, letterSpacing: 8, fontWeight: '700' }}
          />
          {error && <Text style={{ color: palette.danger, fontSize: 13, marginBottom: 10 }}>{error}</Text>}
          {statusMsg && !error && (
            <Text style={{ color: palette.info, fontSize: 13, marginBottom: 10 }}>{statusMsg}</Text>
          )}
          <View style={{ gap: 10 }}>
            <AppButton
              title="Verify & Enter App"
              loading={loading}
              disabled={loading || expirySec <= 0 || otp.replace(/\D/g, '').length < 6}
              onPress={handleVerify}
            />
            <AppButton
              title={resendCooldown > 0 ? `Resend OTP (${resendCooldown}s)` : 'Resend OTP'}
              variant="outline"
              disabled={loading || resendCooldown > 0}
              onPress={handleResend}
            />
            <AppButton
              title="Edit Registration Details"
              variant="secondary"
              disabled={loading}
              onPress={() => navigation.goBack()}
            />
          </View>
        </AppCard>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

export const ForgotPasswordScreen: React.FC<
  NativeStackScreenProps<AuthStackParamList, 'ForgotPassword'>
> = ({ navigation }) => {
  const { palette } = useMobileApp();
  const [stage, setStage] = useState<'request' | 'verify' | 'new_password' | 'completed'>('request');
  const [email, setEmail] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [challengeToken, setChallengeToken] = useState('');
  const [otp, setOtp] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const { expirySec, resendCooldown, startTimers } = useWallClockCountdown(stage === 'verify');
  const policy = evaluatePasswordPolicy(newPassword);

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: palette.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: spacing.xl }}
      >
        <AppCard>
          {stage === 'request' && (
            <>
              <Text style={{ fontSize: 22, fontWeight: '800', color: palette.textPrimary, marginBottom: 6 }}>
                Forgot Your Password?
              </Text>
              <Text style={{ fontSize: 13.5, color: palette.textSecondary, marginBottom: 16 }}>
                Enter your registered email address. If an active account matches, we will send a 6-digit verification code.
              </Text>
              <AppInput
                label="Registered Email Address"
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                value={email}
                onChangeText={setEmail}
              />
              {error && <Text style={{ color: palette.danger, marginBottom: 12, fontSize: 13 }}>{error}</Text>}
              <View style={{ gap: 10 }}>
                <AppButton
                  title="Send OTP"
                  loading={loading}
                  disabled={loading}
                  onPress={async () => {
                    if (loading) return;
                    const trimmed = email.trim();
                    const emailErr = validateEnteredEmail(trimmed, true);
                    if (emailErr) return setError(emailErr);

                    setError(null);
                    setInfoMsg(null);
                    setLoading(true);
                    const res = await mobileServices.auth.requestPasswordOtp({ email: trimmed });
                    setLoading(false);
                    if (res.ok) {
                      setChallengeToken(res.data.challengeToken);
                      setMaskedEmail(res.data.maskedEmail || maskEmailAddress(trimmed));
                      startTimers(res.data.expiresInSeconds, res.data.resendCooldownSeconds);
                      setOtp('');
                      setInfoMsg(res.data.message);
                      setStage('verify');
                    } else {
                      setError(res.error.message);
                    }
                  }}
                />
                <AppButton title="Back to Login" variant="outline" onPress={() => navigation.navigate('Login')} />
              </View>
            </>
          )}

          {stage === 'verify' && (
            <>
              <Text style={{ fontSize: 22, fontWeight: '800', color: palette.textPrimary, marginBottom: 6 }}>
                Verify Your Email
              </Text>
              <Text style={{ fontSize: 13.5, color: palette.textSecondary, marginBottom: 8 }}>
                Enter the 6-digit verification code sent to {maskedEmail}.
              </Text>
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: '700',
                  color: expirySec > 0 ? palette.accent : palette.danger,
                  marginBottom: 14,
                }}
              >
                {expirySec > 0
                  ? `Expires in ${formatCountdown(expirySec)}`
                  : 'Code expired — resend to get a new code'}
              </Text>
              <AppInput
                label="6-Digit Verification Code"
                keyboardType="number-pad"
                maxLength={6}
                textContentType="oneTimeCode"
                autoComplete={Platform.OS === 'android' ? 'sms-otp' : 'one-time-code'}
                value={otp}
                onChangeText={(txt) => setOtp(txt.replace(/\D/g, '').slice(0, 6))}
                style={{ textAlign: 'center', fontSize: 22, letterSpacing: 8, fontWeight: '700' }}
              />
              {error && <Text style={{ color: palette.danger, marginBottom: 10, fontSize: 13 }}>{error}</Text>}
              {infoMsg && !error && (
                <Text style={{ color: palette.info, marginBottom: 10, fontSize: 13 }}>{infoMsg}</Text>
              )}
              <View style={{ gap: 10 }}>
                <AppButton
                  title="Verify OTP"
                  loading={loading}
                  disabled={loading || expirySec <= 0 || otp.replace(/\D/g, '').length < 6}
                  onPress={async () => {
                    if (loading) return;
                    if (expirySec <= 0) {
                      return setError('This verification code has expired. Tap Resend OTP for a new code.');
                    }
                    const clean = otp.replace(/\D/g, '').slice(0, 6);
                    if (!/^\d{6}$/.test(clean)) return setError('Enter the 6-digit verification code.');

                    setError(null);
                    setLoading(true);
                    const res = await mobileServices.auth.verifyPasswordOtp({
                      email: email.trim(),
                      challengeToken,
                      otp: clean,
                    });
                    setLoading(false);
                    if (res.ok && res.data.verified) {
                      setResetToken(res.data.resetToken);
                      setError(null);
                      setInfoMsg(null);
                      setStage('new_password');
                    } else if (!res.ok) {
                      setError(res.error.message);
                    }
                  }}
                />
                <AppButton
                  title={resendCooldown > 0 ? `Resend OTP (${resendCooldown}s)` : 'Resend OTP'}
                  variant="outline"
                  disabled={loading || resendCooldown > 0}
                  onPress={async () => {
                    if (loading || resendCooldown > 0) return;
                    setError(null);
                    setLoading(true);
                    const res = await mobileServices.auth.resendPasswordOtp({
                      email: email.trim(),
                      challengeToken,
                    });
                    setLoading(false);
                    if (res.ok) {
                      setChallengeToken(res.data.challengeToken);
                      startTimers(res.data.expiresInSeconds, res.data.resendCooldownSeconds);
                      setOtp('');
                      setInfoMsg(res.data.message);
                    } else {
                      setError(res.error.message);
                    }
                  }}
                />
                <AppButton
                  title="Change Email"
                  variant="secondary"
                  disabled={loading}
                  onPress={() => {
                    setStage('request');
                    setOtp('');
                    setError(null);
                    setInfoMsg(null);
                  }}
                />
              </View>
            </>
          )}

          {stage === 'new_password' && (
            <>
              <Text style={{ fontSize: 22, fontWeight: '800', color: palette.textPrimary, marginBottom: 6 }}>
                Create New Password
              </Text>
              <Text style={{ fontSize: 13.5, color: palette.textSecondary, marginBottom: 14 }}>
                Choose a new password with at least 6 characters to secure your Smart Switch account.
              </Text>
              <AppInput
                label="New Password"
                secureTextEntry
                value={newPassword}
                onChangeText={setNewPassword}
                hint="Minimum 6 characters required"
              />
              {newPassword.length > 0 && <MobilePasswordStrengthMeter password={newPassword} />}
              <AppInput
                label="Confirm New Password"
                secureTextEntry
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                error={
                  confirmPassword.length > 0 && newPassword !== confirmPassword
                    ? 'Passwords do not match.'
                    : undefined
                }
              />
              {error && <Text style={{ color: palette.danger, marginBottom: 12, fontSize: 13 }}>{error}</Text>}
              <AppButton
                title="Save New Password"
                loading={loading}
                disabled={loading}
                onPress={async () => {
                  if (loading) return;
                  if (!policy.valid) return setError(`Password requirements: ${policy.errors.join(', ')}.`);
                  if (newPassword !== confirmPassword) return setError('Passwords do not match.');

                  setError(null);
                  setLoading(true);
                  const res = await mobileServices.auth.completePasswordReset({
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
                    setInfoMsg('Your password has been reset successfully. You can now sign in.');
                    setStage('completed');
                  } else if (!res.ok) {
                    setError(res.error.message);
                  }
                }}
              />
            </>
          )}

          {stage === 'completed' && (
            <>
              <Text style={{ fontSize: 22, fontWeight: '800', color: palette.success, marginBottom: 8 }}>
                Password Updated
              </Text>
              <Text style={{ fontSize: 14, color: palette.textSecondary, marginBottom: 18 }}>
                {infoMsg || 'Your password has been reset successfully. Please sign in with your new password.'}
              </Text>
              <AppButton title="Return to Sign In" onPress={() => navigation.navigate('Login')} />
            </>
          )}
        </AppCard>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

export const ResetPasswordScreen: React.FC<
  NativeStackScreenProps<AuthStackParamList, 'ResetPassword'>
> = ({ navigation }) => {
  const { palette } = useMobileApp();
  return (
    <View style={{ flex: 1, backgroundColor: palette.background, padding: spacing.xl, justifyContent: 'center' }}>
      <AppCard>
        <Text style={{ fontSize: 20, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
          Password Reset Moved to Email OTP
        </Text>
        <Text style={{ fontSize: 14, color: palette.textSecondary, marginBottom: 16 }}>
          Use the Forgot Password screen to request and verify a 6-digit code sent to your email.
        </Text>
        <AppButton title="Go to Forgot Password" onPress={() => navigation.navigate('ForgotPassword')} />
      </AppCard>
    </View>
  );
};
