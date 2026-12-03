import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from 'react-native';
import { buttonSizes, radius, spacing } from '@smart-switch/shared-types';
import { useMobileApp } from '../context/MobileAppContext';

export const AppButton: React.FC<{
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'outline' | 'danger' | 'success';
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
  loading?: boolean;
  accessibilityLabel?: string;
}> = ({
  title,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  accessibilityLabel,
}) => {
  const { palette } = useMobileApp();
  const sz = buttonSizes[size];

  const bgMap = {
    primary: palette.accent,
    secondary: palette.surfaceMuted,
    outline: 'transparent',
    danger: palette.danger,
    success: palette.success,
  };
  const textMap = {
    primary: palette.accentText,
    secondary: palette.textPrimary,
    outline: palette.textPrimary,
    danger: '#FFFFFF',
    success: '#FFFFFF',
  };

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      style={({ pressed }) => [
        {
          minHeight: Math.max(44, sz.height),
          paddingHorizontal: sz.paddingHorizontal,
          borderRadius: radius.md,
          backgroundColor: bgMap[variant],
          borderWidth: variant === 'outline' ? 1 : 0,
          borderColor: palette.borderStrong,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: disabled || loading ? 0.55 : pressed ? 0.85 : 1,
        },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={textMap[variant]} />
      ) : (
        <Text style={{ color: textMap[variant], fontWeight: '600', fontSize: sz.fontSize }}>
          {title}
        </Text>
      )}
    </Pressable>
  );
};

export const AppInput: React.FC<
  TextInputProps & { label: string; error?: string; hint?: string }
> = ({ label, error, hint, style, secureTextEntry, ...rest }) => {
  const { palette } = useMobileApp();
  const [revealed, setRevealed] = useState(false);
  const isPassword = Boolean(secureTextEntry);

  return (
    <View style={{ marginBottom: spacing.md }}>
      <Text style={{ fontSize: 13, fontWeight: '600', color: palette.textSecondary, marginBottom: 6 }}>
        {label}
      </Text>
      <View style={{ position: 'relative', justifyContent: 'center' }}>
        <TextInput
          placeholderTextColor={palette.textMuted}
          secureTextEntry={isPassword ? !revealed : false}
          style={[
            {
              minHeight: 46,
              borderRadius: radius.md,
              borderWidth: 1,
              borderColor: error ? palette.danger : palette.borderStrong,
              backgroundColor: palette.surface,
              color: palette.textPrimary,
              paddingHorizontal: 12,
              paddingRight: isPassword ? 64 : 12,
              fontSize: 15,
            },
            style,
          ]}
          {...rest}
        />
        {isPassword && (
          <Pressable
            onPress={() => setRevealed((prev) => !prev)}
            accessibilityRole="button"
            accessibilityLabel={revealed ? `Hide ${label}` : `Show ${label}`}
            style={{ position: 'absolute', right: 12, paddingVertical: 6, paddingHorizontal: 4 }}
          >
            <Text style={{ fontSize: 12, fontWeight: '700', color: palette.accent }}>
              {revealed ? 'Hide' : 'Show'}
            </Text>
          </Pressable>
        )}
      </View>
      {error ? (
        <Text style={{ color: palette.danger, fontSize: 12, marginTop: 4 }}>{error}</Text>
      ) : hint ? (
        <Text style={{ color: palette.textMuted, fontSize: 12, marginTop: 4 }}>{hint}</Text>
      ) : null}
    </View>
  );
};

export const AppCard: React.FC<{ children: React.ReactNode; highlighted?: boolean }> = ({
  children,
  highlighted = false,
}) => {
  const { palette } = useMobileApp();
  return (
    <View
      style={{
        backgroundColor: palette.surface,
        borderColor: highlighted ? palette.accent : palette.border,
        borderWidth: 1,
        borderRadius: radius.lg,
        padding: spacing.lg,
        marginBottom: spacing.md,
      }}
    >
      {children}
    </View>
  );
};

export const AppLoader: React.FC<{ label?: string }> = ({ label = 'Loading...' }) => {
  const { palette } = useMobileApp();
  return (
    <View style={{ padding: spacing.xxl, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
      <ActivityIndicator size="large" color={palette.accent} />
      <Text style={{ color: palette.textMuted, fontSize: 14 }}>{label}</Text>
    </View>
  );
};

export const EmptyState: React.FC<{
  title: string;
  description: string;
  actionTitle?: string;
  onAction?: () => void;
}> = ({ title, description, actionTitle, onAction }) => {
  const { palette } = useMobileApp();
  return (
    <AppCard>
      <View style={{ alignItems: 'center', paddingVertical: spacing.lg, gap: 8 }}>
        <Text style={{ fontSize: 16, fontWeight: '700', color: palette.textPrimary }}>{title}</Text>
        <Text style={{ fontSize: 14, color: palette.textMuted, textAlign: 'center' }}>
          {description}
        </Text>
        {actionTitle && onAction && (
          <View style={{ marginTop: 8 }}>
            <AppButton title={actionTitle} size="sm" onPress={onAction} />
          </View>
        )}
      </View>
    </AppCard>
  );
};

export const ErrorState: React.FC<{
  title?: string;
  message: string;
  code?: string;
  onRetry?: () => void;
}> = ({ title = 'Unable to load', message, code, onRetry }) => {
  const { palette } = useMobileApp();
  return (
    <View
      style={{
        backgroundColor: palette.surface,
        borderColor: palette.danger,
        borderWidth: 1,
        borderRadius: radius.lg,
        padding: spacing.lg,
        marginBottom: spacing.md,
        gap: 8,
      }}
    >
      <Text style={{ fontSize: 15, fontWeight: '700', color: palette.danger }}>
        {title} {code ? `(${code})` : ''}
      </Text>
      <Text style={{ fontSize: 14, color: palette.textSecondary }}>{message}</Text>
      {onRetry && <AppButton title="Retry" variant="outline" size="sm" onPress={onRetry} />}
    </View>
  );
};

export const ConfirmationDialog: React.FC<{
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ visible, title, message, confirmLabel = 'Confirm', onConfirm, onCancel }) => {
  const { palette } = useMobileApp();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.dialog,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Text style={{ fontSize: 17, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
            {title}
          </Text>
          <Text style={{ fontSize: 14, color: palette.textSecondary, marginBottom: 18 }}>
            {message}
          </Text>
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10 }}>
            <AppButton title="Cancel" variant="secondary" size="sm" onPress={onCancel} />
            <AppButton title={confirmLabel} variant="danger" size="sm" onPress={onConfirm} />
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.6)',
    justifyContent: 'center',
    padding: 20,
  },
  dialog: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 20,
  },
});
