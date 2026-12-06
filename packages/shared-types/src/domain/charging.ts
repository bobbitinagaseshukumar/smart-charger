export type ChargingMode =
  | 'MANUAL_ON'
  | 'MANUAL_OFF'
  | 'AUTO_SOC'
  | 'SCHEDULE'
  | 'DURATION'
  | 'PAUSED';

export type RelayState = 'ON' | 'OFF' | 'FAULT' | 'UNKNOWN';

export type ConnectionTransport = 'WIFI_CLOUD' | 'BLE' | 'BOTH' | 'DISCONNECTED';

export type BatteryReadingSource =
  | 'DEVICE_HARDWARE'
  | 'MOBILE_LOCAL'
  | 'OS_INTEGRATION'
  | 'LIVE_OS'
  | 'LAST_REPORTED'
  | 'UNAVAILABLE';

export type CanonicalBatterySource =
  | 'DEVICE_HARDWARE'
  | 'MOBILE_LOCAL'
  | 'OS_INTEGRATION'
  | 'UNAVAILABLE';

export type TargetDeviceKind =
  | 'unverified'
  | 'controller_phone'
  | 'laptop'
  | 'tablet'
  | 'earbuds'
  | 'smartwatch'
  | 'other';

export function normalizeBatterySourceCategory(
  rawSource: string | null | undefined
): CanonicalBatterySource {
  if (!rawSource) return 'UNAVAILABLE';
  switch (rawSource) {
    case 'DEVICE_HARDWARE':
    case 'hardware_sensor':
      return 'DEVICE_HARDWARE';
    case 'OS_INTEGRATION':
    case 'os_integration':
    case 'cloud_sync':
      return 'OS_INTEGRATION';
    case 'MOBILE_LOCAL':
    case 'mobile_local':
    case 'phone_os_android':
    case 'phone_os_ios':
    case 'phone_shortcut_ios':
    case 'LIVE_OS':
    case 'LAST_REPORTED':
      return 'MOBILE_LOCAL';
    default:
      return 'UNAVAILABLE';
  }
}

export function formatBatterySourceLabel(
  rawSource: string | null | undefined
): string {
  switch (normalizeBatterySourceCategory(rawSource)) {
    case 'DEVICE_HARDWARE':
      return 'Hardware';
    case 'OS_INTEGRATION':
      return 'OS Integration';
    case 'MOBILE_LOCAL':
      return 'Mobile Phone (Local)';
    default:
      return 'Unavailable';
  }
}

export type ChargingLifecycleState =
  | 'DISCONNECTED'
  | 'IDLE'
  | 'READY'
  | 'STARTING'
  | 'CHARGING'
  | 'STOPPING'
  | 'COMPLETED'
  | 'FAILED'
  | 'SAFETY_LOCKED'
  | 'AWAITING_HARDWARE_ACK';

export type CommandLifecycleStatus =
  | 'IDLE'
  | 'SENDING'
  | 'AWAITING_ACK'
  | 'CONFIRMED'
  | 'EXPIRED'
  | 'REJECTED'
  | 'FAILED';

export interface BatteryTelemetrySnapshot {
  percentage: number | null;
  source: BatteryReadingSource;
  sourceCategory?: CanonicalBatterySource;
  sourceLabel?: string;
  platform: 'ANDROID' | 'IOS' | 'WEB' | 'UNKNOWN';
  deviceId?: string | null;
  chargingState?: 'charging' | 'not_charging' | 'idle' | 'fault' | 'unknown';
  recordedAt: string | null;
  isValid?: boolean;
  isStale: boolean;
}

export type DeviceHealthStatus = 'HEALTHY' | 'WARNING' | 'CRITICAL' | 'UNKNOWN';

export type DeviceConnectionState = 'ONLINE' | 'CONNECTING' | 'DEGRADED' | 'OFFLINE' | 'UNKNOWN';

export const BLE_GATT_VERSION = 1 as const;

export const BLE_SERVICE_UUID = '7b4c0001-8f2a-4c11-9d10-5a2e3f010000';

export const BLE_CHARACTERISTICS = {
  DEVICE_INFO: '7b4c0010-8f2a-4c11-9d10-5a2e3f010000',
  DEVICE_IDENTITY: '7b4c0011-8f2a-4c11-9d10-5a2e3f010000',
  AUTH_CHALLENGE: '7b4c0012-8f2a-4c11-9d10-5a2e3f010000',
  AUTH_RESPONSE: '7b4c0013-8f2a-4c11-9d10-5a2e3f010000',
  WIFI_PROVISIONING: '7b4c0003-8f2a-4c11-9d10-5a2e3f010000',
  COMMAND_REQUEST: '7b4c0014-8f2a-4c11-9d10-5a2e3f010000',
  COMMAND_RESPONSE: '7b4c0015-8f2a-4c11-9d10-5a2e3f010000',
  DEVICE_STATUS: '7b4c0016-8f2a-4c11-9d10-5a2e3f010000',
  TELEMETRY_NOTIFY: '7b4c0017-8f2a-4c11-9d10-5a2e3f010000',
  AUTOMATION_CONFIG: '7b4c0018-8f2a-4c11-9d10-5a2e3f010000',
  CONFIG_ACK: '7b4c0019-8f2a-4c11-9d10-5a2e3f010000',
  SAFETY_FAULT_STATUS: '7b4c001a-8f2a-4c11-9d10-5a2e3f010000',
} as const;

export const BLE_PROVISIONING_REQUIRED_CHARACTERISTICS = [
  BLE_CHARACTERISTICS.DEVICE_IDENTITY,
  BLE_CHARACTERISTICS.WIFI_PROVISIONING,
  BLE_CHARACTERISTICS.DEVICE_STATUS,
] as const;

export type DeviceConnectionLabel =
  | 'ONLINE'
  | 'OFFLINE'
  | 'CONNECTING'
  | 'DEGRADED'
  | 'PAIRING'
  | 'UPDATING'
  | 'WARNING'
  | 'CRITICAL_FAULT'
  | 'UNKNOWN';

export interface SmartSwitchDevice {
  id: string;
  publicDeviceId: string;
  name: string;
  model: string;
  firmwareVersion: string | null;
  relayState: RelayState;
  activeMode: ChargingMode;
  isOnline: boolean;
  connectionState?: DeviceConnectionState;
  transport: ConnectionTransport;
  lastSeenAt: string | null;
  lastHeartbeatAt?: string | null;
  lastTelemetryAt?: string | null;
  lastCommandAckAt?: string | null;
  firmwareHealthState?: string | null;
  lastDisconnectReason?: string | null;
  lastSynchronizedAt: string | null;
  lastStateSeq: number;
  pairedAt: string;
  remainingDurationSec: number | null;
  roomId?: string | null;
  roomName?: string | null;
  groupIds?: string[];
  connectionStatusLabel?: DeviceConnectionLabel;
  bluetoothState?: 'connected' | 'disconnected' | 'pairing' | 'unavailable' | string;
  wifiState?: 'connected' | 'connecting' | 'disconnected' | 'error' | string;
  cloudState?: 'connected' | 'reconnecting' | 'disconnected' | 'error' | string;
  wifiSsid?: string | null;
  healthStatus?: DeviceHealthStatus;
  deviceStatus?: string;
  provisioningStatus?: string;
  latestBatteryPercent?: number | null;
  latestBatterySource?: CanonicalBatterySource | null;
  batteryTelemetryIsStale?: boolean;
  batteryTelemetryReportedAt?: string | null;
  targetDeviceKind?: TargetDeviceKind;
  pairedPhoneClientId?: string | null;
  activeTargetProfile?: TargetDeviceProfile | null;
  chargingCapability?: UsbChargingCapabilitySnapshot | null;
  chargingLifecycleState?: ChargingLifecycleState;
  liveElectrical?: LiveElectricalSnapshot | null;
  pendingCommand?: {
    commandId: string;
    commandIdentifier: string;
    commandType: string;
    status: string;
    expiresAt: string;
  } | null;
  lastErrorMessage?: string | null;
  lastErrorAt?: string | null;
}

export type StaleTelemetryPolicy = 'PAUSE_AUTOMATION' | 'HOLD_OFF' | 'KEEP_LAST_SAFE_STATE';

export interface ChargingRuleConfig {
  deviceId: string;
  mode: ChargingMode;
  startPercent: number;
  stopPercent: number;
  durationMinutes: number;
  autoRevertToAuto: boolean;
  maxContinuousOnSec: number;
  staleTelemetryTimeoutSec: number;
  ruleVersion: number;
  updatedAt: string;
  staleTelemetryPolicy?: StaleTelemetryPolicy;
  desiredChargingState?: 'ON' | 'OFF';
  automationState?: string;
  syncStatus?: string;
  appliedVersion?: number;
  durationExpiresAt?: string | null;
  durationStatus?: string;
  safetyLocked?: boolean;
  safetyLockReason?: string | null;
}

export interface ChargingSchedule {
  id: string;
  deviceId: string;
  targetProfileId?: string | null;
  label: string;
  startTimeLocal: string; // HH:mm
  endTimeLocal: string;   // HH:mm
  daysOfWeek: number[];   // 0 (Sun) - 6 (Sat)
  repeatWeekly: boolean;
  enabled: boolean;
  timezone: string;
  isOneTime?: boolean;
  scheduledDate?: string | null;
  scheduleAction?: 'CHARGE_WINDOW' | 'START_ONLY' | 'STOP_ONLY';
  priority?: number;
  conflictsWithIds?: string[];
  nextRunAt?: string | null;
  lastExecutedAt?: string | null;
  lastMissedAt?: string | null;
  archivedAt?: string | null;
}

export interface ChargingHistoryEntry {
  id: string;
  deviceId: string;
  deviceName: string;
  eventType:
    | 'CHARGING_STARTED'
    | 'CHARGING_STOPPED'
    | 'AUTOMATION_TRIGGER'
    | 'MANUAL_OPERATION'
    | 'DEVICE_CONNECTED'
    | 'DEVICE_DISCONNECTED'
    | 'SAFETY_CUTOFF';
  triggerSource:
    | 'AUTO_THRESHOLD'
    | 'MANUAL_APP'
    | 'MANUAL_WEB'
    | 'MANUAL_BUTTON'
    | 'SCHEDULE'
    | 'DURATION_TIMER'
    | 'SAFETY_WATCHDOG'
    | 'CONNECTIVITY';
  startedAt: string;
  stoppedAt: string | null;
  durationSeconds: number | null;
  startPercent: number | null;
  stopPercent: number | null;
  notes: string | null;
}

export type NotificationCategory =
  | 'CHARGING'
  | 'AUTOMATION'
  | 'DEVICE'
  | 'SAFETY_FAULT'
  | 'SECURITY'
  | 'ACCOUNT'
  | 'MAINTENANCE'
  | 'CHARGING_STARTED'
  | 'CHARGING_STOPPED'
  | 'TARGET_REACHED'
  | 'SCHEDULE_STARTED'
  | 'SCHEDULE_COMPLETED'
  | 'DEVICE_DISCONNECTED'
  | 'DEVICE_RECONNECTED'
  | 'PAIRING_COMPLETED'
  | 'DEVICE_ERROR'
  | 'SECURITY_ALERT';

export type NotificationSeverity = 'info' | 'warning' | 'critical';
export type NotificationPriority = 'CRITICAL' | 'WARNING' | 'IMPORTANT' | 'INFO' | 'SUMMARY';

export interface AppNotification {
  id: string;
  deviceId: string | null;
  deviceName: string | null;
  publicDeviceId?: string | null;
  category: NotificationCategory;
  severity?: NotificationSeverity;
  priority?: NotificationPriority;
  notificationType?: string;
  title: string;
  body: string;
  isRead: boolean;
  readAt?: string | null;
  createdAt: string;
  deepLink?: string | null;
  deliveryStatus?: string | null;
  metadata?: Record<string, unknown>;
}

export interface ParsedQrPayload {
  version: number;
  publicDeviceId: string;
  claimCode: string;
  bleNamePrefix?: string;
  pairingReference?: string;
  expiresAt?: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

export function validateThresholdRule(
  startPercent: number,
  stopPercent: number,
  minGap = 5
): ValidationResult {
  const errors: Record<string, string> = {};

  if (!Number.isInteger(startPercent) || startPercent < 0 || startPercent > 100) {
    errors.startPercent = 'Start percentage must be a whole number between 0 and 100.';
  }

  if (!Number.isInteger(stopPercent) || stopPercent < 0 || stopPercent > 100) {
    errors.stopPercent = 'Stop percentage must be a whole number between 0 and 100.';
  }

  if (!errors.startPercent && !errors.stopPercent) {
    if (startPercent === stopPercent) {
      errors.stopPercent = 'Stop percentage cannot equal start percentage.';
    } else if (startPercent > stopPercent) {
      errors.startPercent = 'Start percentage must be lower than stop percentage.';
    } else if (stopPercent - startPercent < minGap) {
      errors.stopPercent = `Maintain at least a ${minGap}% hysteresis gap between start and stop.`;
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateScheduleInput(schedule: {
  startTimeLocal: string;
  endTimeLocal: string;
  daysOfWeek: number[];
}): ValidationResult {
  const errors: Record<string, string> = {};
  const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;

  if (!timeRegex.test(schedule.startTimeLocal)) {
    errors.startTimeLocal = 'Enter a valid 24-hour start time (HH:MM).';
  }
  if (!timeRegex.test(schedule.endTimeLocal)) {
    errors.endTimeLocal = 'Enter a valid 24-hour end time (HH:MM).';
  }
  if (
    !errors.startTimeLocal &&
    !errors.endTimeLocal &&
    schedule.startTimeLocal === schedule.endTimeLocal
  ) {
    errors.endTimeLocal = 'End time cannot be identical to start time.';
  }
  if (!schedule.daysOfWeek || schedule.daysOfWeek.length === 0) {
    errors.daysOfWeek = 'Select at least one day of the week.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateDurationMinutes(minutes: number): ValidationResult {
  const errors: Record<string, string> = {};
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 720) {
    errors.durationMinutes = 'Duration must be between 1 and 720 minutes (12 hours).';
  }
  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

/**
 * Parses QR onboarding payloads (JSON or smartswitch:// URI).
 * Rejects QR payloads containing forbidden fields like wifi_password or permanent secrets.
 */
export function parsePairingQrPayload(raw: string): {
  ok: true;
  payload: ParsedQrPayload;
} | {
  ok: false;
  error: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'QR code is empty.' };
  }

  try {
    const lowerRaw = trimmed.toLowerCase();
    const forbiddenKeys = [
      'wifi_password',
      'psk',
      'private_key',
      'access_token',
      'refresh_token',
      'service_role_key',
      'hmac_secret',
      'device_auth_hash',
      'device_secret',
    ];
    for (const forbidden of forbiddenKeys) {
      if (lowerRaw.includes(forbidden)) {
        return { ok: false, error: `Rejected insecure QR code containing forbidden field (${forbidden}).` };
      }
    }

    let record: Record<string, unknown>;
    if (trimmed.startsWith('smartswitch://')) {
      const url = new URL(trimmed);
      record = {
        v: Number(url.searchParams.get('v') ?? '1'),
        pid: url.searchParams.get('pid'),
        claim_code: url.searchParams.get('claim'),
        ble_name: url.searchParams.get('ble') ?? undefined,
        ref: url.searchParams.get('ref') ?? undefined,
        exp: url.searchParams.get('exp') ?? undefined,
      };
    } else {
      record = JSON.parse(trimmed) as Record<string, unknown>;
    }

    const version = Number(record.v ?? 1);
    if (!Number.isInteger(version) || version < 1 || version > 2) {
      return { ok: false, error: 'Unsupported SMART SWITCH QR protocol version.' };
    }

    const expRaw = typeof record.exp === 'string' || typeof record.exp === 'number' ? String(record.exp) : null;
    let expiresAtIso: string | undefined;
    if (expRaw) {
      const expMs = /^\d+$/.test(expRaw) ? Number(expRaw) * 1000 : new Date(expRaw).getTime();
      if (!Number.isFinite(expMs)) {
        return { ok: false, error: 'QR code contains an invalid expiration timestamp.' };
      }
      if (expMs <= Date.now()) {
        return { ok: false, error: 'QR pairing code has expired. Generate or print a fresh pairing label.' };
      }
      expiresAtIso = new Date(expMs).toISOString();
    }

    const pid = typeof record.pid === 'string' ? record.pid.trim() : '';
    const claimCode = typeof record.claim_code === 'string' ? record.claim_code.trim() : '';

    if (!pid || !/^sw_[a-zA-Z0-9_-]{4,64}$/.test(pid)) {
      return { ok: false, error: 'Unrecognized SMART SWITCH device identifier in QR code.' };
    }
    if (!claimCode || claimCode.length < 8) {
      return { ok: false, error: 'Missing or invalid pairing claim code in QR code.' };
    }

    return {
      ok: true,
      payload: {
        version,
        publicDeviceId: pid,
        claimCode,
        bleNamePrefix: typeof record.ble_name === 'string' ? record.ble_name : undefined,
        pairingReference: typeof record.ref === 'string' ? record.ref.trim() : undefined,
        expiresAt: expiresAtIso,
      },
    };
  } catch {
    return { ok: false, error: 'QR code format is not a valid SMART SWITCH onboarding code.' };
  }
}

export interface PasswordPolicyChecks {
  minLength: boolean;
  hasUppercase: boolean;
  hasLowercase: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
}

export interface PasswordStrengthResult {
  valid: boolean;
  score: number;
  label: 'Weak' | 'Fair' | 'Good' | 'Strong';
  checks: PasswordPolicyChecks;
  errors: string[];
}

export function evaluatePasswordPolicy(password: string): PasswordStrengthResult {
  const checks: PasswordPolicyChecks = {
    minLength: password.length >= 6,
    hasUppercase: /[A-Z]/.test(password),
    hasLowercase: /[a-z]/.test(password),
    hasNumber: /[0-9]/.test(password),
    hasSpecial: /[^A-Za-z0-9]/.test(password),
  };

  const errors: string[] = [];
  if (!checks.minLength) errors.push('Minimum 6 characters');

  const score = Object.values(checks).filter(Boolean).length;
  const label: PasswordStrengthResult['label'] =
    !checks.minLength ? 'Weak' : score <= 2 ? 'Fair' : score <= 4 ? 'Good' : 'Strong';

  return {
    valid: errors.length === 0,
    score,
    label,
    checks,
    errors,
  };
}

export function maskEmailAddress(email: string): string {
  const trimmed = email.trim();
  const atIdx = trimmed.indexOf('@');
  if (atIdx <= 0) return '***';
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx + 1);
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

export type AnalyticsDateRangePreset =
  | 'TODAY'
  | 'YESTERDAY'
  | '7D'
  | '30D'
  | 'THIS_MONTH'
  | 'PREV_MONTH'
  | '3M'
  | '6M'
  | 'CUSTOM';

function getTimezoneParts(epochMs: number, timeZone: string) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const map = new Map(fmt.formatToParts(new Date(epochMs)).map((p) => [p.type, p.value]));
  return {
    year: Number(map.get('year') ?? 1970),
    month: Number(map.get('month') ?? 1),
    day: Number(map.get('day') ?? 1),
    hour: Number(map.get('hour') === '24' ? 0 : map.get('hour') ?? 0),
    minute: Number(map.get('minute') ?? 0),
    second: Number(map.get('second') ?? 0),
  };
}

/**
 * Resolves exact UTC instant matching wall-clock midnight (00:00:00 or 23:59:59.999)
 * in the target IANA timezone cleanly across DST transitions.
 */
export function zonedWallTimeToUtcIso(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  ms: number,
  timeZone: string
): string {
  let guess = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  for (let i = 0; i < 3; i += 1) {
    const actual = getTimezoneParts(guess, timeZone);
    const desiredAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
    const actualAsUtc = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      actual.second
    );
    const diff = desiredAsUtc - actualAsUtc;
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess).toISOString();
}

export function resolveAnalyticsDateRange(
  preset: AnalyticsDateRangePreset,
  timeZone = 'UTC',
  customFromDate?: string,
  customToDate?: string,
  nowMs = Date.now()
): { fromIso: string; toIso: string; timezone: string } {
  let safeTz = 'UTC';
  try {
    Intl.DateTimeFormat('en-US', { timeZone }).format(new Date(nowMs));
    safeTz = timeZone;
  } catch {
    safeTz = 'UTC';
  }

  const today = getTimezoneParts(nowMs, safeTz);
  const startOfDay = (y: number, m: number, d: number) =>
    zonedWallTimeToUtcIso(y, m, d, 0, 0, 0, 0, safeTz);
  const endOfDay = (y: number, m: number, d: number) =>
    zonedWallTimeToUtcIso(y, m, d, 23, 59, 59, 999, safeTz);
  const shiftDays = (y: number, m: number, d: number, delta: number) => {
    const dt = new Date(Date.UTC(y, m - 1, d + delta));
    return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
  };

  if (preset === 'CUSTOM' && customFromDate && customToDate) {
    const [fy, fm, fd] = customFromDate.split('-').map(Number);
    const [ty, tm, td] = customToDate.split('-').map(Number);
    if (fy && fm && fd && ty && tm && td) {
      return { fromIso: startOfDay(fy, fm, fd), toIso: endOfDay(ty, tm, td), timezone: safeTz };
    }
  }

  if (preset === 'TODAY') {
    return {
      fromIso: startOfDay(today.year, today.month, today.day),
      toIso: endOfDay(today.year, today.month, today.day),
      timezone: safeTz,
    };
  }
  if (preset === 'YESTERDAY') {
    const y = shiftDays(today.year, today.month, today.day, -1);
    return { fromIso: startOfDay(y.y, y.m, y.d), toIso: endOfDay(y.y, y.m, y.d), timezone: safeTz };
  }
  if (preset === 'THIS_MONTH') {
    return {
      fromIso: startOfDay(today.year, today.month, 1),
      toIso: endOfDay(today.year, today.month, today.day),
      timezone: safeTz,
    };
  }
  if (preset === 'PREV_MONTH') {
    const prevMonthEnd = shiftDays(today.year, today.month, 1, -1);
    return {
      fromIso: startOfDay(prevMonthEnd.y, prevMonthEnd.m, 1),
      toIso: endOfDay(prevMonthEnd.y, prevMonthEnd.m, prevMonthEnd.d),
      timezone: safeTz,
    };
  }

  const daysBack =
    preset === '30D' ? 29 : preset === '3M' ? 89 : preset === '6M' ? 179 : 6;
  const start = shiftDays(today.year, today.month, today.day, -daysBack);
  return {
    fromIso: startOfDay(start.y, start.m, start.d),
    toIso: endOfDay(today.year, today.month, today.day),
    timezone: safeTz,
  };
}

export type AdminRole = 'super_admin' | 'admin' | 'support_admin' | 'read_only_admin';

export type AdminPermission =
  | 'users:read'
  | 'users:manage'
  | 'users:delete'
  | 'devices:read'
  | 'devices:manage'
  | 'devices:command_emergency_off'
  | 'charging:read'
  | 'notifications:read'
  | 'notifications:manage'
  | 'support:read'
  | 'support:manage'
  | 'audit:read'
  | 'firmware:manage'
  | 'settings:read'
  | 'settings:manage'
  | 'roles:manage';

export const ADMIN_ROLE_LABELS: Record<AdminRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  support_admin: 'Support Admin',
  read_only_admin: 'Read-only Administrator',
};

export const ADMIN_ROLE_PERMISSIONS: Record<AdminRole, AdminPermission[]> = {
  super_admin: [
    'users:read',
    'users:manage',
    'users:delete',
    'devices:read',
    'devices:manage',
    'devices:command_emergency_off',
    'charging:read',
    'notifications:read',
    'notifications:manage',
    'support:read',
    'support:manage',
    'audit:read',
    'firmware:manage',
    'settings:read',
    'settings:manage',
    'roles:manage',
  ],
  admin: [
    'users:read',
    'users:manage',
    'devices:read',
    'devices:manage',
    'devices:command_emergency_off',
    'charging:read',
    'notifications:read',
    'notifications:manage',
    'support:read',
    'support:manage',
    'audit:read',
    'firmware:manage',
    'settings:read',
    'settings:manage',
  ],
  support_admin: [
    'users:read',
    'devices:read',
    'charging:read',
    'notifications:read',
    'support:read',
    'support:manage',
    'audit:read',
    'settings:read',
  ],
  read_only_admin: [
    'users:read',
    'devices:read',
    'charging:read',
    'notifications:read',
    'support:read',
    'audit:read',
    'settings:read',
  ],
};

export function resolveEffectiveAdminPermissions(
  role: AdminRole,
  extraPermissions: AdminPermission[] = []
): AdminPermission[] {
  const base = ADMIN_ROLE_PERMISSIONS[role] ?? [];
  const merged = new Set<AdminPermission>(base);
  for (const perm of extraPermissions) {
    // Only super_admin may hold roles:manage or users:delete
    if (role !== 'super_admin' && (perm === 'roles:manage' || perm === 'users:delete')) {
      continue;
    }
    merged.add(perm);
  }
  return Array.from(merged);
}

// ---------------------------------------------------------------------------
// Universal Target Device Categories, Capabilities & Independent Profiles
// ---------------------------------------------------------------------------

export type TargetDeviceCategory =
  | 'smartphone'
  | 'laptop'
  | 'tablet'
  | 'earbuds'
  | 'smartwatch'
  | 'other';

export type UsbConnectorType = 'USB_C' | 'USB_A' | 'UNKNOWN';

export type ChargingProtocolType =
  | 'UNKNOWN'
  | 'USB_DEFAULT_5V'
  | 'USB_PD'
  | 'USB_PD_3_0'
  | 'USB_PD_3_1_EPR'
  | 'UNSUPPORTED';

export const TARGET_DEVICE_CATEGORY_OPTIONS: ReadonlyArray<{
  value: TargetDeviceCategory;
  label: string;
  description: string;
}> = [
  {
    value: 'smartphone',
    label: 'Smartphone',
    description: 'Supports local phone OS battery sync only when explicitly bound.',
  },
  {
    value: 'laptop',
    label: 'Laptop',
    description: 'Uses timer/manual controls unless a verified OS/hardware integration reports battery.',
  },
  {
    value: 'tablet',
    label: 'Tablet',
    description: 'Battery telemetry depends on genuine hardware or supported tablet integration.',
  },
  {
    value: 'earbuds',
    label: 'Earbuds',
    description: 'Battery % is unavailable unless a genuine charger/device integration reports it.',
  },
  {
    value: 'smartwatch',
    label: 'Smartwatch',
    description: 'Uses conservative timer/manual charging unless verified telemetry exists.',
  },
  {
    value: 'other',
    label: 'Other USB Device',
    description: 'Unidentified or generic USB-powered load with conservative capability defaults.',
  },
];

export function isValidTargetDeviceCategory(value: unknown): value is TargetDeviceCategory {
  return (
    typeof value === 'string' &&
    (value === 'smartphone' ||
      value === 'laptop' ||
      value === 'tablet' ||
      value === 'earbuds' ||
      value === 'smartwatch' ||
      value === 'other')
  );
}

export function formatTargetDeviceCategoryLabel(category: string | null | undefined): string {
  switch (category) {
    case 'smartphone':
    case 'controller_phone':
      return 'Smartphone';
    case 'laptop':
      return 'Laptop';
    case 'tablet':
      return 'Tablet';
    case 'earbuds':
      return 'Earbuds';
    case 'smartwatch':
      return 'Smartwatch';
    case 'other':
      return 'Other USB Device';
    default:
      return 'Unidentified Device';
  }
}

export function formatChargingProtocolLabel(protocol: ChargingProtocolType | string | null | undefined): string {
  switch (protocol) {
    case 'USB_DEFAULT_5V':
      return 'USB Default (5V)';
    case 'USB_PD':
      return 'USB Power Delivery';
    case 'USB_PD_3_0':
      return 'USB PD 3.0';
    case 'USB_PD_3_1_EPR':
      return 'USB PD 3.1 EPR';
    case 'UNSUPPORTED':
      return 'Unsupported / Proprietary';
    default:
      return 'Unknown Protocol';
  }
}

/**
 * Computes conservative verified power ceiling bounded by every reported component limit
 * (charger output, USB cable rating, and target device sink capability).
 * Returns null if no component limits have been verified — never assumes 240W.
 */
export function computeVerifiedMaxPowerW(limits: {
  supplyMaxPowerW?: number | null;
  controllerMaxPowerW?: number | null;
  powerStageMaxPowerW?: number | null;
  connectorMaxPowerW?: number | null;
  firmwareMaxPowerW?: number | null;
  chargerMaxPowerW?: number | null;
  cableMaxPowerW?: number | null;
  deviceMaxPowerW?: number | null;
}): number | null {
  const candidates = [
    limits.supplyMaxPowerW,
    limits.controllerMaxPowerW,
    limits.powerStageMaxPowerW,
    limits.connectorMaxPowerW,
    limits.firmwareMaxPowerW,
    limits.chargerMaxPowerW,
    limits.cableMaxPowerW,
    limits.deviceMaxPowerW,
  ].filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);

  if (candidates.length === 0) return null;
  return Number(Math.min(...candidates, 240).toFixed(2));
}

export interface UsbChargingCapabilitySnapshot {
  connectorType: UsbConnectorType;
  detectedProtocol: ChargingProtocolType;
  supportedProtocols: ChargingProtocolType[];
  negotiatedVoltageV: number | null;
  negotiatedCurrentA: number | null;
  negotiatedPowerW: number | null;
  maxVerifiedPowerW: number | null;
  chargerMaxPowerW: number | null;
  cableMaxPowerW: number | null;
  deviceMaxPowerW: number | null;
  lastNegotiatedAt: string | null;
}

export interface TargetDeviceProfile {
  id: string;
  chargerDeviceId: string;
  ownerId: string;
  category: TargetDeviceCategory;
  displayName: string;
  manufacturer: string | null;
  model: string | null;
  isControllerPhone: boolean;
  pairedPhoneClientId: string | null;
  isActive: boolean;
  connectionStatus: 'connected' | 'disconnected' | 'unknown';
  batteryTelemetryAvailable: boolean;
  batteryTelemetrySource: CanonicalBatterySource;
  chargingCapability: UsbChargingCapabilitySnapshot;
  preferredMode: ChargingMode;
  startPercent: number;
  stopPercent: number;
  durationMinutes: number;
  notificationsEnabled: boolean;
  automationPreferences: {
    autoRevertToAuto?: boolean;
    staleTelemetryPolicy?: StaleTelemetryPolicy;
  };
  lastConnectedAt: string | null;
  lastCommunicationAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Authoritative transition map for the hardware-backed charging lifecycle state machine.
 */
export const VALID_CHARGING_LIFECYCLE_TRANSITIONS: Record<
  ChargingLifecycleState,
  readonly ChargingLifecycleState[]
> = {
  DISCONNECTED: [
    'IDLE',
    'READY',
    'STARTING',
    'STOPPING',
    'SAFETY_LOCKED',
    'AWAITING_HARDWARE_ACK',
    'FAILED',
  ],
  IDLE: ['DISCONNECTED', 'READY', 'STARTING', 'AWAITING_HARDWARE_ACK', 'SAFETY_LOCKED', 'FAILED'],
  READY: ['DISCONNECTED', 'IDLE', 'STARTING', 'AWAITING_HARDWARE_ACK', 'SAFETY_LOCKED', 'FAILED'],
  STARTING: [
    'AWAITING_HARDWARE_ACK',
    'CHARGING',
    'STOPPING',
    'FAILED',
    'SAFETY_LOCKED',
    'DISCONNECTED',
    'READY',
    'IDLE',
  ],
  AWAITING_HARDWARE_ACK: [
    'CHARGING',
    'STOPPING',
    'COMPLETED',
    'IDLE',
    'READY',
    'FAILED',
    'SAFETY_LOCKED',
    'DISCONNECTED',
  ],
  CHARGING: ['STOPPING', 'AWAITING_HARDWARE_ACK', 'COMPLETED', 'SAFETY_LOCKED', 'FAILED', 'DISCONNECTED'],
  STOPPING: ['COMPLETED', 'IDLE', 'READY', 'FAILED', 'SAFETY_LOCKED', 'DISCONNECTED'],
  COMPLETED: ['READY', 'IDLE', 'STARTING', 'AWAITING_HARDWARE_ACK', 'SAFETY_LOCKED', 'DISCONNECTED'],
  FAILED: ['READY', 'IDLE', 'STARTING', 'AWAITING_HARDWARE_ACK', 'STOPPING', 'SAFETY_LOCKED', 'DISCONNECTED'],
  SAFETY_LOCKED: ['STOPPING', 'IDLE', 'READY', 'FAILED', 'DISCONNECTED'],
};

/**
 * Checks whether transitioning between two charging lifecycle states is permitted.
 */
export function isValidChargingLifecycleTransition(
  from: ChargingLifecycleState,
  to: ChargingLifecycleState
): boolean {
  if (from === to) return true;
  return VALID_CHARGING_LIFECYCLE_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Formats a charging lifecycle state into human-readable status copy.
 */
export function formatChargingLifecycleLabel(
  state: ChargingLifecycleState | string | null | undefined
): string {
  switch (state) {
    case 'CHARGING':
      return 'Charging (Confirmed)';
    case 'STARTING':
      return 'Starting (Pending Hardware)';
    case 'AWAITING_HARDWARE_ACK':
      return 'Awaiting Hardware ACK';
    case 'STOPPING':
      return 'Stopping (Pending Hardware)';
    case 'COMPLETED':
      return 'Completed';
    case 'FAILED':
      return 'Command / Session Failed';
    case 'SAFETY_LOCKED':
      return 'Safety Locked';
    case 'DISCONNECTED':
      return 'Disconnected';
    case 'READY':
      return 'Ready';
    case 'IDLE':
    default:
      return 'Idle';
  }
}

export interface PowerValidationInput {
  chargerMaxPowerW?: number | null;
  cableMaxPowerW?: number | null;
  deviceMaxPowerW?: number | null;
  negotiatedVoltageV?: number | null;
  negotiatedCurrentA?: number | null;
  negotiatedPowerW?: number | null;
  requestedPowerW?: number | null;
  detectedProtocol?: ChargingProtocolType | string | null;
  connectorType?: UsbConnectorType | string | null;
}

export interface PowerValidationResult {
  allowed: boolean;
  code:
    | 'OK'
    | 'INVALID_POWER_REQUEST'
    | 'POWER_LIMIT_EXCEEDED'
    | 'POWER_LIMIT_UNVERIFIED'
    | 'UNSUPPORTED_PROTOCOL';
  reason: string;
  maxVerifiedPowerW: number | null;
  limitingComponent: 'charger' | 'cable' | 'device' | 'baseline_usb' | null;
  isVerifiedCap: boolean;
}

export type ElectricalCalibrationStatus =
  | 'calibrated'
  | 'uncalibrated'
  | 'factory_default'
  | 'fault'
  | 'unknown';

export type EnergyMeasurementMethod =
  | 'hardware_counter'
  | 'calculated_trapezoidal'
  | 'unavailable';

export type ThermalSeverityState =
  | 'NORMAL'
  | 'WARNING'
  | 'CRITICAL'
  | 'UNAVAILABLE'
  | 'SENSOR_FAULT'
  | 'STALE';

/**
 * Snapshot of live hardware electrical and thermal measurements without substituting
 * negotiated or theoretical values when real sensors are unavailable.
 */
export interface LiveElectricalSnapshot {
  voltageV: number | null;
  currentA: number | null;
  calculatedPowerW: number | null;
  reportedPowerW: number | null;
  energyWh: number | null;
  energyMethod: EnergyMeasurementMethod;
  chargerTempC: number | null;
  connectorTempC: number | null;
  thermalState: ThermalSeverityState;
  sensorId: string | null;
  calibrationStatus: ElectricalCalibrationStatus;
  measurementValid: boolean;
  telemetrySeq: number | null;
  targetProfileId: string | null;
  chargingSessionId: string | null;
  lastTelemetryAt: string | null;
  isStale: boolean;
}

export interface ElectricalTelemetrySample {
  deviceId: string;
  targetProfileId: string | null;
  chargingSessionId: string | null;
  reportedAt: string;
  voltageV: number | null;
  currentA: number | null;
  calculatedPowerW: number | null;
  reportedPowerW: number | null;
  energyWh: number | null;
  energyMethod: EnergyMeasurementMethod;
  chargerTemperatureC: number | null;
  connectorTemperatureC: number | null;
  sensorId: string | null;
  measurementSource: string;
  measurementValid: boolean;
  calibrationStatus: ElectricalCalibrationStatus;
  negotiatedProtocol: ChargingProtocolType;
  negotiatedVoltageV: number | null;
  negotiatedCurrentA: number | null;
  negotiatedPowerW: number | null;
  maxVerifiedPowerW: number | null;
  telemetrySeq: number | null;
  thermalState: ThermalSeverityState;
  isStale: boolean;
}

export type SwitchControlUiState =
  | 'OFF'
  | 'ON'
  | 'SENDING_COMMAND'
  | 'WAITING_CONFIRMATION'
  | 'COMMAND_FAILED'
  | 'DEVICE_OFFLINE'
  | 'HARDWARE_FAULT';

export function formatSwitchControlLabel(state: SwitchControlUiState): string {
  switch (state) {
    case 'ON':
      return 'ON';
    case 'OFF':
      return 'OFF';
    case 'SENDING_COMMAND':
      return 'SENDING COMMAND';
    case 'WAITING_CONFIRMATION':
      return 'WAITING FOR DEVICE CONFIRMATION';
    case 'COMMAND_FAILED':
      return 'COMMAND FAILED';
    case 'DEVICE_OFFLINE':
      return 'DEVICE OFFLINE';
    case 'HARDWARE_FAULT':
      return 'HARDWARE FAULT';
  }
}

export function resolveSwitchControlState(input: {
  device: SmartSwitchDevice | null | undefined;
  safetyLocked?: boolean;
  cmdStatus: CommandLifecycleStatus;
  nowMs?: number;
}): SwitchControlUiState {
  const { device, safetyLocked = false, cmdStatus, nowMs = Date.now() } = input;
  if (!device || !device.isOnline) {
    return 'DEVICE_OFFLINE';
  }
  if (safetyLocked || device.relayState === 'FAULT') {
    return 'HARDWARE_FAULT';
  }
  if (cmdStatus === 'FAILED' || cmdStatus === 'REJECTED' || cmdStatus === 'EXPIRED') {
    return 'COMMAND_FAILED';
  }
  if (cmdStatus === 'SENDING') {
    return 'SENDING_COMMAND';
  }
  if (cmdStatus === 'AWAITING_ACK') {
    return 'WAITING_CONFIRMATION';
  }
  if (device.pendingCommand) {
    const expMs = device.pendingCommand.expiresAt
      ? new Date(device.pendingCommand.expiresAt).getTime()
      : Infinity;
    if (!Number.isFinite(expMs) || expMs > nowMs) {
      return 'WAITING_CONFIRMATION';
    }
  }
  return device.relayState === 'ON' ? 'ON' : 'OFF';
}

export interface TargetTelemetryValidationResult {
  eligible: boolean;
  percentage: number | null;
  sourceCategory: CanonicalBatterySource;
  sourceLabel: string;
  reportedAt: string | null;
  status: 'verified' | 'unavailable' | 'stale' | 'unverified' | 'simulated';
  reason: string;
}

const DEFAULT_BATTERY_STALE_TIMEOUT_MS = 15 * 60 * 1000;
const TELEMETRY_FUTURE_SKEW_MS = 5 * 60 * 1000;

export function isSimulatedDeviceOrSensor(
  publicDeviceId?: string | null,
  sensorId?: string | null
): boolean {
  const pid = (publicDeviceId ?? '').trim().toLowerCase();
  const sid = (sensorId ?? '').trim().toLowerCase();
  return (
    pid.startsWith('sim_') ||
    pid.startsWith('sim-') ||
    sid.startsWith('sim_') ||
    sid.startsWith('sim-') ||
    sid === 'simulator'
  );
}

export function validateTargetBatteryTelemetry(input: {
  device: SmartSwitchDevice | null | undefined;
  status?: {
    telemetry?: {
      percentage?: number | null;
      sourceCategory?: string | null;
      freshness?: string | null;
      reportedAt?: string | null;
    } | null;
  } | null;
  staleTimeoutSec?: number;
  currentMobileClientId?: string | null;
  nowMs?: number;
}): TargetTelemetryValidationResult {
  const { device, status, staleTimeoutSec, currentMobileClientId, nowMs = Date.now() } = input;
  if (!device || !device.isOnline) {
    return {
      eligible: false,
      percentage: null,
      sourceCategory: 'UNAVAILABLE',
      sourceLabel: 'Unavailable',
      reportedAt: null,
      status: 'unavailable',
      reason: 'Target-device battery automation requires an online Smart Switch connection.',
    };
  }

  if (isSimulatedDeviceOrSensor(device.publicDeviceId, device.liveElectrical?.sensorId)) {
    return {
      eligible: false,
      percentage: null,
      sourceCategory: 'UNAVAILABLE',
      sourceLabel: 'Simulated (Excluded)',
      reportedAt: null,
      status: 'simulated',
      reason: 'Simulated telemetry cannot be used for real hardware battery target automation.',
    };
  }

  const rawPct = status?.telemetry?.percentage ?? device.latestBatteryPercent ?? null;
  const rawSource = status?.telemetry?.sourceCategory ?? device.latestBatterySource ?? 'UNAVAILABLE';
  const sourceCategory = normalizeBatterySourceCategory(rawSource);
  const sourceLabel = formatBatterySourceLabel(sourceCategory);
  const reportedAt = status?.telemetry?.reportedAt ?? device.batteryTelemetryReportedAt ?? null;

  if (rawPct === null || typeof rawPct !== 'number' || !Number.isFinite(rawPct) || rawPct < 0 || rawPct > 100) {
    return {
      eligible: false,
      percentage: null,
      sourceCategory: 'UNAVAILABLE',
      sourceLabel: 'Unavailable',
      reportedAt,
      status: 'unavailable',
      reason: 'No valid target-device battery percentage telemetry is available.',
    };
  }

  if (sourceCategory === 'UNAVAILABLE') {
    return {
      eligible: false,
      percentage: null,
      sourceCategory: 'UNAVAILABLE',
      sourceLabel: 'Unavailable',
      reportedAt,
      status: 'unverified',
      reason: 'Target-device battery source is unverified.',
    };
  }

  if (sourceCategory === 'MOBILE_LOCAL') {
    const isBoundPhoneTarget =
      device.targetDeviceKind === 'controller_phone' && Boolean(device.pairedPhoneClientId);
    const matchesCurrentPhone =
      !currentMobileClientId || device.pairedPhoneClientId === currentMobileClientId;
    if (!isBoundPhoneTarget || !matchesCurrentPhone) {
      return {
        eligible: false,
        percentage: null,
        sourceCategory: 'MOBILE_LOCAL',
        sourceLabel,
        reportedAt,
        status: 'unverified',
        reason:
          'Target telemetry must come from the paired charging target. Phone battery is never substituted for another target device.',
      };
    }
  }

  const explicitlyStale =
    Boolean(device.batteryTelemetryIsStale) || status?.telemetry?.freshness === 'STALE';
  let timestampStale = false;
  if (reportedAt) {
    const reportedMs = new Date(reportedAt).getTime();
    const maxAgeMs =
      staleTimeoutSec && staleTimeoutSec > 0
        ? staleTimeoutSec * 1000
        : DEFAULT_BATTERY_STALE_TIMEOUT_MS;
    if (
      !Number.isFinite(reportedMs) ||
      reportedMs > nowMs + TELEMETRY_FUTURE_SKEW_MS ||
      nowMs - reportedMs > maxAgeMs
    ) {
      timestampStale = true;
    }
  }

  if (explicitlyStale || timestampStale) {
    return {
      eligible: false,
      percentage: Math.round(rawPct),
      sourceCategory,
      sourceLabel,
      reportedAt,
      status: 'stale',
      reason: 'Target-device battery telemetry is stale. Waiting for a fresh verified reading.',
    };
  }

  return {
    eligible: true,
    percentage: Math.round(rawPct),
    sourceCategory,
    sourceLabel,
    reportedAt,
    status: 'verified',
    reason: 'Verified fresh target-device battery telemetry active.',
  };
}

export type TelemetryMetricQuality = 'valid' | 'unavailable' | 'stale' | 'invalid' | 'simulated';

export interface SanitizedTelemetryMetric {
  value: number | null;
  status: TelemetryMetricQuality;
  display: string;
}

export interface SanitizedLiveTelemetry {
  voltage: SanitizedTelemetryMetric;
  current: SanitizedTelemetryMetric;
  power: SanitizedTelemetryMetric;
  chargerTemp: SanitizedTelemetryMetric;
  connectorTemp: SanitizedTelemetryMetric;
  energy: SanitizedTelemetryMetric;
  lastUpdatedAt: string | null;
  isSimulated: boolean;
  isStale: boolean;
}

function sanitizeNumberMetric(
  raw: number | null | undefined,
  unit: string,
  min: number,
  max: number,
  decimals: number,
  flags: { simulated: boolean; stale: boolean; invalid: boolean }
): SanitizedTelemetryMetric {
  if (flags.simulated) {
    return { value: null, status: 'simulated', display: 'Simulator Isolated' };
  }
  if (raw === null || raw === undefined) {
    return { value: null, status: 'unavailable', display: 'Unavailable' };
  }
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < min || raw > max || flags.invalid) {
    return { value: null, status: 'invalid', display: 'Invalid Reading' };
  }
  if (flags.stale) {
    return { value: null, status: 'stale', display: 'Stale' };
  }
  const rounded = decimals > 0 ? Number(raw.toFixed(decimals)) : Number(raw.toFixed(2));
  const formatted = decimals > 0 ? rounded.toFixed(decimals) : String(rounded);
  return { value: rounded, status: 'valid', display: `${formatted} ${unit}` };
}

export function validateLiveElectricalMetrics(input: {
  device: SmartSwitchDevice | null | undefined;
  health?: {
    liveElectrical?: LiveElectricalSnapshot | null;
    metrics?: {
      outputVoltage?: { available?: boolean; value?: number | null };
      outputCurrent?: { available?: boolean; value?: number | null };
      computedOutputPower?: { available?: boolean; value?: number | null };
      controllerTemperature?: { available?: boolean; value?: number | null };
    };
  } | null;
  wsConnected?: boolean;
}): SanitizedLiveTelemetry {
  const { device, health, wsConnected = true } = input;
  const live = device?.liveElectrical ?? health?.liveElectrical ?? null;
  const simulated = Boolean(
    device && isSimulatedDeviceOrSensor(device.publicDeviceId, live?.sensorId)
  );
  const stale = Boolean(!device?.isOnline || live?.isStale || (!wsConnected && live !== null));
  const invalid = Boolean(live && live.measurementValid === false);
  const flags = { simulated, stale, invalid };

  const rawVolt =
    live?.voltageV ??
    (health?.metrics?.outputVoltage?.available ? health.metrics.outputVoltage.value : null);
  const rawCurr =
    live?.currentA ??
    (health?.metrics?.outputCurrent?.available ? health.metrics.outputCurrent.value : null);
  const rawPower =
    live?.calculatedPowerW ??
    (health?.metrics?.computedOutputPower?.available
      ? health.metrics.computedOutputPower.value
      : null);
  const rawTemp =
    live?.chargerTempC ??
    (health?.metrics?.controllerTemperature?.available
      ? health.metrics.controllerTemperature.value
      : null);
  const rawConnTemp = live?.connectorTempC ?? null;
  const rawEnergy = live?.energyWh ?? null;

  return {
    voltage: sanitizeNumberMetric(rawVolt, 'V', 0, 100, 0, flags),
    current: sanitizeNumberMetric(rawCurr, 'A', 0, 50, 0, flags),
    power: sanitizeNumberMetric(rawPower, 'W', 0, 5000, 0, flags),
    chargerTemp: sanitizeNumberMetric(rawTemp, '°C', -40, 160, 0, flags),
    connectorTemp: sanitizeNumberMetric(rawConnTemp, '°C', -40, 160, 0, flags),
    energy: sanitizeNumberMetric(rawEnergy, 'Wh', 0, 1000000, 2, {
      simulated,
      stale: Boolean(!device?.isOnline),
      invalid,
    }),
    lastUpdatedAt: !simulated ? live?.lastTelemetryAt ?? device?.lastTelemetryAt ?? null : null,
    isSimulated: simulated,
    isStale: stale,
  };
}

export type TimerUiStatus = 'IDLE' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED' | 'FAILED';

export function describeTimerExecutionState(input: {
  status: TimerUiStatus;
  remainingSec: number;
  relayState: RelayState | string;
  syncHealthy: boolean;
}): string {
  const { status, remainingSec, relayState, syncHealthy } = input;
  if (!syncHealthy && status === 'ACTIVE') {
    return 'Sync Interrupted — Countdown is app-side only; reconnecting to verify hardware timer.';
  }
  switch (status) {
    case 'ACTIVE':
      if (remainingSec <= 0) {
        return 'Countdown Elapsed — Verifying hardware cutoff confirmation with controller...';
      }
      return relayState === 'ON'
        ? 'Backend timer active • Controller output confirmed ON'
        : 'Backend timer requested • Awaiting controller ON confirmation';
    case 'COMPLETED':
      return relayState === 'OFF'
        ? 'Timer completed • Hardware output confirmed OFF'
        : 'Countdown ended • Verifying hardware output OFF state';
    case 'CANCELLED':
      return relayState === 'OFF'
        ? 'Timer cancelled • Hardware output confirmed OFF'
        : 'Timer cancelled • Waiting for hardware OFF confirmation';
    case 'FAILED':
      return 'Timer command rejected or failed — check controller connection.';
    case 'IDLE':
    default:
      return 'Idle — Hardware timer not active.';
  }
}




