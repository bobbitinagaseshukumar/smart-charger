import React, { useEffect, useId, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Animated, Easing, Pressable, Text, View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { BatteryCharging, Power, ShieldAlert, WifiOff } from 'lucide-react-native';
import { formatSwitchControlLabel, type SwitchControlUiState } from '@smart-switch/shared-types';
import { useMobileApp } from '../context/MobileAppContext';

export type MobileVisualState = 'disconnected' | 'connecting' | 'off' | 'switching' | 'on' | 'fault';

export const MobileSmartSwitch3DIllustration: React.FC<{
  state: MobileVisualState;
  label: string;
  sublabel: string;
}> = ({ state, label, sublabel }) => {
  const { palette } = useMobileApp();
  const uid = useId().replace(/:/g, '');
  const topGradId = `mobTop-${uid}`;
  const sideGradId = `mobSide-${uid}`;
  const bezelGradId = `mobBezel-${uid}`;
  const auraGradId = `mobAura-${uid}`;
  const sheenGradId = `mobSheen-${uid}`;

  const pulseAnim = useRef(new Animated.Value(0)).current;
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled?.()
      .then((enabled) => {
        if (mounted) setReduceMotion(Boolean(enabled));
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (enabled) => {
      setReduceMotion(Boolean(enabled));
    });
    return () => {
      mounted = false;
      sub?.remove?.();
    };
  }, []);

  useEffect(() => {
    if (reduceMotion || (state !== 'on' && state !== 'connecting' && state !== 'switching')) {
      pulseAnim.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1400,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0,
          duration: 1400,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [state, reduceMotion, pulseAnim]);

  const isEnergized = state === 'on';
  const isConnecting = state === 'connecting' || state === 'switching';
  const isFault = state === 'fault';
  const ringColor = isEnergized
    ? palette.success
    : isFault
    ? palette.danger
    : isConnecting
    ? palette.accent
    : state === 'off'
    ? palette.info
    : palette.textMuted;

  const scale = pulseAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 1.04] });

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${label}. ${sublabel}`}
      style={{ alignItems: 'center', paddingVertical: 10 }}
    >
      <Animated.View style={{ transform: reduceMotion ? undefined : [{ scale }] }}>
        <Svg width={196} height={180} viewBox="0 0 260 240">
          <Defs>
            <LinearGradient id={topGradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <Stop offset="0%" stopColor="#263449" />
              <Stop offset="55%" stopColor="#0f172a" />
              <Stop offset="100%" stopColor="#070d19" />
            </LinearGradient>
            <LinearGradient id={sideGradId} x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0%" stopColor="#334155" />
              <Stop offset="65%" stopColor="#111827" />
              <Stop offset="100%" stopColor="#050914" />
            </LinearGradient>
            <LinearGradient id={bezelGradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <Stop offset="0%" stopColor={ringColor} stopOpacity="0.98" />
              <Stop offset="50%" stopColor="#6366f1" stopOpacity="0.88" />
              <Stop offset="100%" stopColor={ringColor} stopOpacity="0.98" />
            </LinearGradient>
            <LinearGradient id={sheenGradId} x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0%" stopColor="#ffffff" stopOpacity="0.16" />
              <Stop offset="45%" stopColor="#ffffff" stopOpacity="0.03" />
              <Stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </LinearGradient>
            <RadialGradient id={auraGradId} cx="50%" cy="50%" r="50%">
              <Stop offset="0%" stopColor={ringColor} stopOpacity={isEnergized ? '0.5' : '0.22'} />
              <Stop offset="100%" stopColor={ringColor} stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Ellipse cx="130" cy="214" rx="86" ry="18" fill={`url(#${auraGradId})`} />
          <Rect x="44" y="43" width="172" height="160" rx="34" fill={`url(#${sideGradId})`} />
          <Rect
            x="44"
            y="25"
            width="172"
            height="160"
            rx="34"
            fill={`url(#${topGradId})`}
            stroke={`url(#${bezelGradId})`}
            strokeWidth="2.8"
          />
          <Rect x="48" y="29" width="164" height="86" rx="30" fill={`url(#${sheenGradId})`} />
          <Rect
            x="53"
            y="35"
            width="154"
            height="142"
            rx="27"
            fill="none"
            stroke="rgba(255, 255, 255, 0.11)"
            strokeWidth="1"
          />
          <Circle
            cx="130"
            cy="104"
            r="47"
            fill="#020617"
            stroke={ringColor}
            strokeWidth={isEnergized ? 4.2 : 3}
            strokeDasharray={isConnecting ? '10,6' : undefined}
          />
          <Circle cx="130" cy="104" r="34" fill={`url(#${auraGradId})`} />
          {isFault ? (
            <Path
              d="M130 85 L147 117 H113 Z"
              fill="none"
              stroke={ringColor}
              strokeWidth="2.8"
              strokeLinejoin="round"
            />
          ) : (
            <Path
              d="M134 83 L118 106 H130 L126 125 L142 102 H130 Z"
              fill={ringColor}
              opacity={state === 'disconnected' ? 0.55 : 1}
            />
          )}
          <Rect x="102" y="161" width="56" height="10" rx="5" fill="#020617" stroke={ringColor} strokeWidth="1.5" />
          <Circle cx="116" cy="48" r="2.8" fill={state === 'disconnected' ? '#64748b' : '#38bdf8'} />
          <Circle cx="130" cy="48" r="3.4" fill={ringColor} />
          <Circle cx="144" cy="48" r="2.8" fill={isFault ? '#ef4444' : isEnergized ? '#10b981' : '#334155'} />
        </Svg>
      </Animated.View>
      <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary, marginTop: 4, textAlign: 'center' }}>
        {label}
      </Text>
      <Text style={{ fontSize: 12, color: palette.textMuted, marginTop: 2, textAlign: 'center' }}>
        {sublabel}
      </Text>
    </View>
  );
};

export const MobilePowerOrbButton: React.FC<{
  switchState: SwitchControlUiState;
  confirmedRelayState: string;
  onPress: () => void;
}> = ({ switchState, confirmedRelayState, onPress }) => {
  const { palette } = useMobileApp();
  const isBusy = switchState === 'SENDING_COMMAND' || switchState === 'WAITING_CONFIRMATION';
  const confirmedOn = switchState === 'ON';
  const isOffline = switchState === 'DEVICE_OFFLINE';
  const isFault = switchState === 'HARDWARE_FAULT';
  const isFailed = switchState === 'COMMAND_FAILED';
  const disabled = isOffline || isFault || isBusy;

  const borderColor = isOffline
    ? palette.borderStrong
    : isFault || isFailed
    ? palette.danger
    : isBusy
    ? palette.warning
    : confirmedOn
    ? palette.success
    : palette.accent;

  const title =
    switchState === 'ON'
      ? 'CHARGING ON'
      : switchState === 'OFF'
      ? 'CHARGING OFF'
      : formatSwitchControlLabel(switchState);

  const subText = isOffline
    ? 'Connect first'
    : isFault
    ? 'Safety locked'
    : isBusy
    ? `Confirmed: ${confirmedRelayState}`
    : isFailed
    ? `Relay: ${confirmedRelayState} • Retry`
    : confirmedOn
    ? 'Tap to stop'
    : 'Tap to start';

  const accessibilityLabel = isFault
    ? 'Smart switch locked due to hardware fault'
    : isOffline
    ? 'Smart switch unavailable while device is offline'
    : isBusy
    ? `Smart switch command in progress: ${title}`
    : confirmedOn
    ? 'Turn charging OFF (currently Charging ON)'
    : 'Turn charging ON (currently Charging OFF)';

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={isBusy || isFault || isOffline ? undefined : 'Sends authenticated command and waits for device confirmation'}
      accessibilityState={{ disabled, busy: isBusy, selected: confirmedOn }}
      style={({ pressed }) => ({
        width: 148,
        height: 148,
        borderRadius: 74,
        borderWidth: 4,
        borderColor,
        backgroundColor: confirmedOn ? palette.surfaceMuted : palette.surface,
        alignItems: 'center',
        justifyContent: 'center',
        alignSelf: 'center',
        paddingHorizontal: 10,
        marginVertical: 10,
        opacity: disabled ? 0.58 : pressed ? 0.88 : 1,
        transform: [{ scale: pressed && !disabled ? 0.96 : 1 }],
        shadowColor: borderColor,
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: confirmedOn ? 0.45 : 0.22,
        shadowRadius: 14,
        elevation: 7,
      })}
    >
      <View
        style={{
          width: 128,
          height: 128,
          borderRadius: 64,
          borderWidth: 1,
          borderColor: palette.border,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: 6,
        }}
      >
        {isBusy ? (
          <ActivityIndicator size="small" color={borderColor} style={{ marginBottom: 4 }} />
        ) : isFault ? (
          <ShieldAlert size={26} color={borderColor} style={{ marginBottom: 4 }} />
        ) : isOffline ? (
          <WifiOff size={24} color={borderColor} style={{ marginBottom: 4 }} />
        ) : (
          <Power size={26} color={borderColor} style={{ marginBottom: 4 }} />
        )}
        <Text
          style={{
            fontSize: 11.5,
            fontWeight: '800',
            color: borderColor,
            letterSpacing: 0.4,
            textAlign: 'center',
          }}
        >
          {title}
        </Text>
        <Text style={{ fontSize: 10.5, color: palette.textMuted, marginTop: 3, textAlign: 'center' }}>
          {subText}
        </Text>
      </View>
    </Pressable>
  );
};

export const MobileBatteryCapsule: React.FC<{
  percentage: number | null;
  verifiedAvailable: boolean;
  chargingActive: boolean;
  statusText: string;
  sourceLabel: string;
}> = ({ percentage, verifiedAvailable, chargingActive, statusText, sourceLabel }) => {
  const { palette } = useMobileApp();
  const safePct =
    verifiedAvailable && percentage !== null
      ? Math.max(0, Math.min(100, Math.round(percentage)))
      : null;

  return (
    <View style={{ marginVertical: 4 }}>
      <View
        accessible
        accessibilityRole={safePct !== null ? 'progressbar' : 'text'}
        accessibilityLabel={
          safePct !== null ? `Target device battery ${safePct} percent` : `Target device battery ${statusText}`
        }
        accessibilityValue={safePct !== null ? { min: 0, max: 100, now: safePct } : undefined}
        style={{
          height: 40,
          borderRadius: 10,
          borderWidth: 1.5,
          borderColor: safePct === null ? palette.border : chargingActive ? palette.success : palette.accent,
          backgroundColor: palette.surfaceMuted,
          overflow: 'hidden',
          justifyContent: 'center',
          paddingHorizontal: 12,
        }}
      >
        {safePct !== null && (
          <View
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              bottom: 0,
              width: `${Math.max(8, safePct)}%`,
              backgroundColor: chargingActive ? palette.success : palette.accent,
              opacity: 0.3,
            }}
          />
        )}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <BatteryCharging size={16} color={palette.textPrimary} />
          <Text style={{ fontSize: 14, fontWeight: '800', color: palette.textPrimary }}>
            {safePct !== null ? `${safePct}%` : statusText}
          </Text>
        </View>
      </View>
      <Text style={{ fontSize: 11.5, color: palette.textMuted, marginTop: 4 }}>
        Source: {verifiedAvailable ? sourceLabel : statusText}
      </Text>
    </View>
  );
};
