import React, { useId } from 'react';
import { BatteryCharging, Loader2, Power, ShieldAlert, WifiOff } from 'lucide-react';
import { formatSwitchControlLabel, type SwitchControlUiState } from '@smart-switch/shared-types';

export type VisualDeviceState = 'disconnected' | 'connecting' | 'off' | 'switching' | 'on' | 'fault';

export const SmartSwitch3DDeviceIllustration: React.FC<{
  state: VisualDeviceState;
  label?: string;
  sublabel?: string;
}> = ({ state, label, sublabel }) => {
  const uid = useId().replace(/:/g, '');
  const topGradId = `ssChassisTop-${uid}`;
  const sideGradId = `ssChassisSide-${uid}`;
  const bezelGradId = `ssBezel-${uid}`;
  const auraGradId = `ssAura-${uid}`;
  const sheenGradId = `ssGlassSheen-${uid}`;

  const isEnergized = state === 'on';
  const isConnecting = state === 'connecting' || state === 'switching';
  const isFault = state === 'fault';
  const ringStroke = isEnergized
    ? '#10b981'
    : isFault
    ? '#ef4444'
    : isConnecting
    ? '#38bdf8'
    : state === 'off'
    ? '#0ea5e9'
    : '#64748b';

  const coreGlow = isEnergized
    ? 'rgba(16, 185, 129, 0.48)'
    : isFault
    ? 'rgba(239, 68, 68, 0.38)'
    : isConnecting
    ? 'rgba(56, 189, 248, 0.36)'
    : 'rgba(14, 165, 233, 0.16)';

  return (
    <div
      className={`ss-3d-stage ss-3d-state-${state}`}
      style={{ '--ss-core-glow': coreGlow } as React.CSSProperties}
      role="img"
      aria-label={label ?? `Smart Charging Switch 3D status: ${state}`}
    >
      <div className="ss-3d-orbit ss-3d-orbit-outer" aria-hidden="true" />
      <div className="ss-3d-orbit ss-3d-orbit-inner" aria-hidden="true" />
      <div className="ss-3d-chassis">
        <svg
          viewBox="0 0 260 240"
          width="100%"
          height="100%"
          aria-hidden="true"
          style={{ maxWidth: 240, display: 'block', margin: '0 auto', overflow: 'visible' }}
        >
          <defs>
            <linearGradient id={topGradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#263449" />
              <stop offset="50%" stopColor="#0f172a" />
              <stop offset="100%" stopColor="#070d19" />
            </linearGradient>
            <linearGradient id={sideGradId} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#334155" />
              <stop offset="65%" stopColor="#111827" />
              <stop offset="100%" stopColor="#050914" />
            </linearGradient>
            <linearGradient id={bezelGradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={ringStroke} stopOpacity="0.98" />
              <stop offset="50%" stopColor="#6366f1" stopOpacity="0.88" />
              <stop offset="100%" stopColor={ringStroke} stopOpacity="0.98" />
            </linearGradient>
            <linearGradient id={sheenGradId} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.16" />
              <stop offset="45%" stopColor="#ffffff" stopOpacity="0.03" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </linearGradient>
            <radialGradient id={auraGradId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={ringStroke} stopOpacity={isEnergized ? '0.52' : '0.24'} />
              <stop offset="70%" stopColor={ringStroke} stopOpacity="0.07" />
              <stop offset="100%" stopColor={ringStroke} stopOpacity="0" />
            </radialGradient>
          </defs>

          <ellipse cx="130" cy="214" rx="86" ry="18" fill={`url(#${auraGradId})`} />

          {/* Lower extruded chassis depth body */}
          <rect
            x="44"
            y="43"
            width="172"
            height="160"
            rx="34"
            fill={`url(#${sideGradId})`}
            stroke="rgba(148, 163, 184, 0.32)"
            strokeWidth="1.5"
          />

          {/* Top metallic chamfer plate */}
          <rect
            x="44"
            y="25"
            width="172"
            height="160"
            rx="34"
            fill={`url(#${topGradId})`}
            stroke={`url(#${bezelGradId})`}
            strokeWidth="2.5"
          />

          {/* Specular glass reflection layer */}
          <rect
            x="48"
            y="29"
            width="164"
            height="86"
            rx="30"
            fill={`url(#${sheenGradId})`}
          />

          <rect
            x="53"
            y="35"
            width="154"
            height="142"
            rx="27"
            fill="none"
            stroke="rgba(255, 255, 255, 0.11)"
            strokeWidth="1"
          />

          {/* Core energy ring */}
          <circle
            cx="130"
            cy="104"
            r="47"
            fill="rgba(2, 6, 23, 0.72)"
            stroke={ringStroke}
            strokeWidth={isEnergized ? '4.2' : '2.8'}
            strokeDasharray={isConnecting ? '10 6' : undefined}
          />
          <circle
            cx="130"
            cy="104"
            r="35"
            fill={`url(#${auraGradId})`}
            stroke="rgba(148, 163, 184, 0.25)"
            strokeWidth="1"
          />

          {isFault ? (
            <path
              d="M130 85 L147 117 H113 Z"
              fill="none"
              stroke={ringStroke}
              strokeWidth="2.8"
              strokeLinejoin="round"
            />
          ) : (
            <path
              d="M134 83 L118 106 H130 L126 125 L142 102 H130 Z"
              fill={ringStroke}
              opacity={state === 'disconnected' ? 0.55 : 1}
            />
          )}

          {/* Output terminal bar + 3 status micro-LEDs */}
          <rect
            x="102"
            y="161"
            width="56"
            height="10"
            rx="5"
            fill="#020617"
            stroke={isEnergized ? '#10b981' : isFault ? '#ef4444' : 'rgba(148, 163, 184, 0.35)'}
            strokeWidth="1.4"
          />
          <circle cx="116" cy="48" r="2.8" fill={state === 'disconnected' ? '#64748b' : '#38bdf8'} />
          <circle cx="130" cy="48" r="3.4" fill={ringStroke} />
          <circle cx="144" cy="48" r="2.8" fill={isFault ? '#ef4444' : isEnergized ? '#10b981' : '#334155'} />
        </svg>
      </div>
      {(label || sublabel) && (
        <div style={{ textAlign: 'center', marginTop: 10 }}>
          {label && (
            <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>
              {label}
            </div>
          )}
          {sublabel && (
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{sublabel}</div>
          )}
        </div>
      )}
    </div>
  );
};

export const SmartSwitch3DPowerOrb: React.FC<{
  switchState: SwitchControlUiState;
  confirmedRelayState: string;
  onToggle: () => void;
}> = ({ switchState, confirmedRelayState, onToggle }) => {
  const isBusy = switchState === 'SENDING_COMMAND' || switchState === 'WAITING_CONFIRMATION';
  const confirmedOn = switchState === 'ON';
  const isOffline = switchState === 'DEVICE_OFFLINE';
  const isFault = switchState === 'HARDWARE_FAULT';
  const isFailed = switchState === 'COMMAND_FAILED';
  const disabled = isBusy || isOffline || isFault;

  const stateClass = isOffline
    ? 'is-offline'
    : isFault
    ? 'is-fault'
    : isFailed
    ? 'is-failed'
    : isBusy
    ? 'is-switching'
    : confirmedOn
    ? 'is-on'
    : 'is-off';

  const statusText =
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

  const ariaLabel = isFault
    ? 'Turn charging disabled — hardware fault locked'
    : isOffline
    ? 'Turn charging unavailable — device is offline'
    : isBusy
    ? `${confirmedOn ? 'Turn charging OFF' : 'Turn charging ON'} — ${statusText}`
    : confirmedOn
    ? 'Turn charging OFF (currently Charging ON)'
    : 'Turn charging ON (currently Charging OFF)';

  return (
    <button
      type="button"
      aria-label={ariaLabel}
      aria-pressed={confirmedOn}
      aria-busy={isBusy}
      disabled={disabled}
      onClick={onToggle}
      className={`ss-3d-power-orb ${stateClass}`}
    >
      <span className="ss-3d-orb-halo" aria-hidden="true" />
      <span className="ss-3d-orb-face">
        {isFault ? (
          <ShieldAlert size={34} aria-hidden="true" />
        ) : isOffline ? (
          <WifiOff size={32} aria-hidden="true" />
        ) : isBusy ? (
          <Loader2 size={34} className="ss-spin-icon" aria-hidden="true" />
        ) : (
          <Power size={36} aria-hidden="true" />
        )}
        <span className="ss-3d-orb-label">{statusText}</span>
        <span className="ss-3d-orb-sub">{subText}</span>
      </span>
    </button>
  );
};

export const AnimatedBatteryCapsule: React.FC<{
  percentage: number | null;
  verifiedAvailable: boolean;
  chargingActive: boolean;
  statusText: string;
  sourceLabel: string;
}> = ({ percentage, verifiedAvailable, chargingActive, statusText, sourceLabel }) => {
  const safePct =
    verifiedAvailable && percentage !== null
      ? Math.max(0, Math.min(100, Math.round(percentage)))
      : null;

  return (
    <div className="ss-battery-capsule-wrap">
      <div
        role={safePct !== null ? 'meter' : 'status'}
        aria-valuemin={safePct !== null ? 0 : undefined}
        aria-valuemax={safePct !== null ? 100 : undefined}
        aria-valuenow={safePct !== null ? safePct : undefined}
        className={`ss-battery-capsule ${
          safePct === null ? 'is-unavailable' : chargingActive ? 'is-charging' : 'is-ready'
        }`}
        aria-label={
          safePct !== null
            ? `Target device battery ${safePct}%`
            : `Target device battery ${statusText}`
        }
      >
        {safePct !== null && (
          <div
            className="ss-battery-fill"
            style={{ width: `${Math.max(8, safePct)}%` }}
          />
        )}
        <div className="ss-battery-overlay">
          <BatteryCharging size={18} aria-hidden="true" />
          <span style={{ fontWeight: 800, fontSize: 16 }}>
            {safePct !== null ? `${safePct}%` : statusText}
          </span>
        </div>
      </div>
      <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 6 }}>
        Source: {verifiedAvailable ? sourceLabel : statusText}
      </div>
    </div>
  );
};
