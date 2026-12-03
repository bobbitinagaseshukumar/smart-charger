import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { spacing } from '@smart-switch/shared-types';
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
        Automated, safe charging control from anywhere.
      </Text>
      <Text style={{ fontSize: 15, color: palette.textSecondary, marginBottom: 28, lineHeight: 22 }}>
        Pair your physical SMART SWITCH over QR &amp; Bluetooth, configure start/stop battery
        thresholds, and control power locally or over Wi-Fi cloud.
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
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async () => {
    setError(null);
    if (!email.includes('@') || password.length < 8) {
      setError('Enter a valid email and a password of at least 8 characters.');
      return;
    }
    const res = await login({ email: email.trim(), password });
    if (!res.ok) {
      setError(res.error.message);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: palette.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={{ padding: spacing.xl, flexGrow: 1, justifyContent: 'center' }}>
        <Text style={{ fontSize: 24, fontWeight: '800', color: palette.textPrimary, marginBottom: 6 }}>
          Sign In
        </Text>
        <Text style={{ fontSize: 14, color: palette.textMuted, marginBottom: 20 }}>
          Access your paired SMART SWITCH controllers.
        </Text>

        <AppCard>
          <AppInput
            label="Email"
            keyboardType="email-address"
            autoCapitalize="none"
            value={email}
            onChangeText={setEmail}
          />
          <AppInput
            label="Password"
            secureTextEntry
            value={password}
            onChangeText={setPassword}
          />
          {error && <Text style={{ color: palette.danger, fontSize: 13, marginBottom: 12 }}>{error}</Text>}
          <AppButton title="Sign In" loading={authLoading} onPress={handleLogin} />
        </AppCard>

        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 }}>
          <Text
            style={{ color: palette.accent, fontWeight: '600' }}
            onPress={() => navigation.navigate('ForgotPassword')}
          >
            Forgot password?
          </Text>
          <Text
            style={{ color: palette.accent, fontWeight: '600' }}
            onPress={() => navigation.navigate('Register')}
          >
            Create account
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
  const [error, setError] = useState<string | null>(null);

  const handleRegister = async () => {
    setError(null);
    if (fullName.trim().length < 2) return setError('Enter your full name.');
    if (!email.includes('@')) return setError('Enter a valid email address.');
    if (password.length < 8) return setError('Password must be at least 8 characters.');
    if (password !== confirmPassword) return setError('Passwords do not match.');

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
      <ScrollView contentContainerStyle={{ padding: spacing.xl }}>
        <Text style={{ fontSize: 24, fontWeight: '800', color: palette.textPrimary, marginBottom: 16 }}>
          Create Account
        </Text>
        <AppCard>
          <AppInput label="Full Name" value={fullName} onChangeText={setFullName} />
          <AppInput
            label="Email"
            keyboardType="email-address"
            autoCapitalize="none"
            value={email}
            onChangeText={setEmail}
          />
          <AppInput label="Password" secureTextEntry value={password} onChangeText={setPassword} />
          <AppInput
            label="Confirm Password"
            secureTextEntry
            value={confirmPassword}
            onChangeText={setConfirmPassword}
          />
          {error && <Text style={{ color: palette.danger, fontSize: 13, marginBottom: 12 }}>{error}</Text>}
          <AppButton title="Create Account" loading={authLoading} onPress={handleRegister} />
        </AppCard>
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
  const [email, setEmail] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  return (
    <View style={{ flex: 1, backgroundColor: palette.background, padding: spacing.xl, justifyContent: 'center' }}>
      <AppCard>
        <Text style={{ fontSize: 20, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
          Forgot Password
        </Text>
        <AppInput
          label="Email"
          keyboardType="email-address"
          autoCapitalize="none"
          value={email}
          onChangeText={setEmail}
        />
        {feedback && <Text style={{ color: palette.info, marginBottom: 12 }}>{feedback}</Text>}
        <View style={{ gap: 10 }}>
          <AppButton
            title="Send Reset Link"
            onPress={async () => {
              if (!email.includes('@')) return setFeedback('Enter a valid email.');
              const res = await mobileServices.auth.forgotPassword({ email: email.trim() });
              setFeedback(res.ok ? res.data.message : res.error.message);
            }}
          />
          <AppButton
            title="Have a Reset Token?"
            variant="outline"
            onPress={() => navigation.navigate('ResetPassword', {})}
          />
        </View>
      </AppCard>
    </View>
  );
};

export const ResetPasswordScreen: React.FC<
  NativeStackScreenProps<AuthStackParamList, 'ResetPassword'>
> = ({ route, navigation }) => {
  const { palette } = useMobileApp();
  const [token, setToken] = useState(route.params?.token ?? '');
  const [newPassword, setNewPassword] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  return (
    <View style={{ flex: 1, backgroundColor: palette.background, padding: spacing.xl, justifyContent: 'center' }}>
      <AppCard>
        <Text style={{ fontSize: 20, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
          Reset Password
        </Text>
        <AppInput label="Recovery Token" value={token} onChangeText={setToken} />
        <AppInput
          label="New Password"
          secureTextEntry
          value={newPassword}
          onChangeText={setNewPassword}
        />
        {feedback && <Text style={{ color: palette.info, marginBottom: 12 }}>{feedback}</Text>}
        <AppButton
          title="Update Password"
          onPress={async () => {
            if (newPassword.length < 8) return setFeedback('Minimum 8 characters required.');
            const res = await mobileServices.auth.resetPassword({ token, newPassword });
            if (res.ok) {
              navigation.navigate('Login');
            } else {
              setFeedback(res.error.message);
            }
          }}
        />
      </AppCard>
    </View>
  );
};
