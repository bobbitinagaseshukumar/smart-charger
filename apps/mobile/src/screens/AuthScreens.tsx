import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Switch, Text, View } from 'react-native';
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
  const { palette, login, authLoading } = useMobileApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async () => {
    if (authLoading) return;
    setError(null);
    const trimmed = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) || password.length < 6) {
      setError('Enter a valid email address and your password.');
      return;
    }
    const res = await login({ email: trimmed, password });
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
        <Text style={{ fontSize: 12, fontWeight: '800', color: palette.accent, letterSpacing: 1, marginBottom: 6 }}>
          SMART SWITCH
        </Text>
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
            onChangeText={setEmail}
          />
          <AppInput
            label="Password"
            secureTextEntry
            autoComplete="password"
            textContentType="password"
            value={password}
            onChangeText={setPassword}
          />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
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
          <AppButton title="Sign In" loading={authLoading} disabled={authLoading} onPress={handleLogin} />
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
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

export const RegisterScreen: React.FC<NativeStackScreenProps<AuthStackParamList, 'Register'>> = ({
  navigation,
}) => {
  const { palette, register, authLoading } = useMobileApp();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const policy = evaluatePasswordPolicy(password);

  const handleRegister = async () => {
    if (authLoading) return;
    setError(null);
    if (fullName.trim().length < 2) return setError('Enter your full name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('Enter a valid email address.');
    if (!policy.valid) return setError(`Password requirements: ${policy.errors.join(', ')}.`);
    if (password !== confirmPassword) return setError('Passwords do not match.');
    if (!acceptedTerms) return setError('Accept the Terms and Privacy Policy to continue.');

    const res = await register({ fullName: fullName.trim(), email: email.trim(), password });
    if (res.ok) {
      if (res.data.requiresEmailVerification) {
        navigation.navigate('EmailVerification', { email: email.trim() });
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
            onChangeText={setEmail}
          />
          <AppInput
            label="Password"
            secureTextEntry
            value={password}
            onChangeText={setPassword}
            hint={password ? `Strength: ${policy.label} (min 12 chars, upper, lower, number, symbol)` : undefined}
          />
          <AppInput
            label="Confirm Password"
            secureTextEntry
            value={confirmPassword}
            onChangeText={setConfirmPassword}
          />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 }}>
            <Switch value={acceptedTerms} onValueChange={setAcceptedTerms} />
            <Text style={{ fontSize: 13, color: palette.textSecondary, flex: 1 }}>
              I accept the Terms &amp; Conditions and Privacy Policy
            </Text>
          </View>
          {error && <Text style={{ color: palette.danger, fontSize: 13, marginBottom: 12 }}>{error}</Text>}
          <AppButton title="Create Account" loading={authLoading} disabled={authLoading} onPress={handleRegister} />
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
  const { palette } = useMobileApp();
  const [status, setStatus] = useState<string | null>(null);
  return (
    <View style={{ flex: 1, backgroundColor: palette.background, padding: spacing.xl, justifyContent: 'center' }}>
      <AppCard>
        <Text style={{ fontSize: 20, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
          Verify Your Email
        </Text>
        <Text style={{ fontSize: 14, color: palette.textSecondary, marginBottom: 16 }}>
          We sent a verification link to {route.params.email}. Open your inbox and verify before signing in.
        </Text>
        {status && <Text style={{ color: palette.info, marginBottom: 10 }}>{status}</Text>}
        <View style={{ gap: 10 }}>
          <AppButton
            title="Resend Verification Email"
            variant="outline"
            onPress={async () => {
              const res = await mobileServices.auth.resendVerification(route.params.email);
              setStatus(res.ok ? res.data.message : res.error.message);
            }}
          />
          <AppButton title="Continue to Login" onPress={() => navigation.navigate('Login')} />
        </View>
      </AppCard>
    </View>
  );
};

export const ForgotPasswordScreen: React.FC<
  NativeStackScreenProps<AuthStackParamList, 'ForgotPassword'>
> = ({ navigation }) => {
  const { palette } = useMobileApp();
  const [stage, setStage] = useState<'request' | 'verify' | 'new_password'>('request');
  const [email, setEmail] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [challengeToken, setChallengeToken] = useState('');
  const [otp, setOtp] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [expirySec, setExpirySec] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (stage !== 'verify') return;
    const t = setInterval(() => {
      setExpirySec((prev) => (prev > 0 ? prev - 1 : 0));
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [stage]);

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
                Enter your registered email address. We&apos;ll send you a verification code to reset your password.
              </Text>
              <AppInput
                label="Registered Email Address"
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                value={email}
                onChangeText={setEmail}
              />
              {feedback && <Text style={{ color: palette.danger, marginBottom: 12, fontSize: 13 }}>{feedback}</Text>}
              <View style={{ gap: 10 }}>
                <AppButton
                  title="Send OTP"
                  loading={loading}
                  disabled={loading}
                  onPress={async () => {
                    if (loading) return;
                    const trimmed = email.trim();
                    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
                      return setFeedback('Enter a valid email address.');
                    }
                    setFeedback(null);
                    setLoading(true);
                    const res = await mobileServices.auth.requestPasswordOtp({ email: trimmed });
                    setLoading(false);
                    if (res.ok) {
                      setChallengeToken(res.data.challengeToken);
                      setMaskedEmail(res.data.maskedEmail || maskEmailAddress(trimmed));
                      setExpirySec(res.data.expiresInSeconds);
                      setResendCooldown(res.data.resendCooldownSeconds);
                      setOtp('');
                      setFeedback(res.data.message);
                      setStage('verify');
                    } else {
                      setFeedback(res.error.message);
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
              <Text style={{ fontSize: 13, fontWeight: '700', color: expirySec > 0 ? palette.accent : palette.danger, marginBottom: 14 }}>
                {expirySec > 0
                  ? `Expires in ${String(Math.floor(expirySec / 60)).padStart(2, '0')}:${String(expirySec % 60).padStart(2, '0')}`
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
              {feedback && <Text style={{ color: palette.info, marginBottom: 12, fontSize: 13 }}>{feedback}</Text>}
              <View style={{ gap: 10 }}>
                <AppButton
                  title="Verify OTP"
                  loading={loading}
                  disabled={loading}
                  onPress={async () => {
                    if (loading) return;
                    const clean = otp.replace(/\D/g, '').slice(0, 6);
                    if (!/^\d{6}$/.test(clean)) return setFeedback('Enter the 6-digit verification code.');
                    setLoading(true);
                    const res = await mobileServices.auth.verifyPasswordOtp({
                      email: email.trim(),
                      challengeToken,
                      otp: clean,
                    });
                    setLoading(false);
                    if (res.ok && res.data.verified) {
                      setResetToken(res.data.resetToken);
                      setFeedback(null);
                      setStage('new_password');
                    } else if (!res.ok) {
                      setFeedback(res.error.message);
                    }
                  }}
                />
                <AppButton
                  title={resendCooldown > 0 ? `Resend OTP (${resendCooldown}s)` : 'Resend OTP'}
                  variant="outline"
                  disabled={loading || resendCooldown > 0}
                  onPress={async () => {
                    if (loading || resendCooldown > 0) return;
                    setLoading(true);
                    const res = await mobileServices.auth.resendPasswordOtp({
                      email: email.trim(),
                      challengeToken,
                    });
                    setLoading(false);
                    if (res.ok) {
                      setChallengeToken(res.data.challengeToken);
                      setExpirySec(res.data.expiresInSeconds);
                      setResendCooldown(res.data.resendCooldownSeconds);
                      setOtp('');
                      setFeedback(res.data.message);
                    } else {
                      setFeedback(res.error.message);
                    }
                  }}
                />
                <AppButton
                  title="Change Email"
                  variant="secondary"
                  onPress={() => {
                    setStage('request');
                    setOtp('');
                    setFeedback(null);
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
                Choose a strong password to secure your Smart Switch account.
              </Text>
              <AppInput
                label="New Password"
                secureTextEntry
                value={newPassword}
                onChangeText={setNewPassword}
                hint={`Strength: ${policy.label} — 12+ chars, upper, lower, number, special`}
              />
              <AppInput
                label="Confirm New Password"
                secureTextEntry
                value={confirmPassword}
                onChangeText={setConfirmPassword}
              />
              {feedback && <Text style={{ color: palette.danger, marginBottom: 12, fontSize: 13 }}>{feedback}</Text>}
              <AppButton
                title="Save New Password"
                loading={loading}
                disabled={loading}
                onPress={async () => {
                  if (loading) return;
                  if (!policy.valid) return setFeedback(`Password requirements: ${policy.errors.join(', ')}.`);
                  if (newPassword !== confirmPassword) return setFeedback('Passwords do not match.');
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
                    navigation.navigate('Login');
                  } else if (!res.ok) {
                    setFeedback(res.error.message);
                  }
                }}
              />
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
