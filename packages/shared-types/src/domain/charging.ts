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
  | 'LIVE_OS'
  | 'LAST_REPORTED'
  | 'UNAVAILABLE';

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
  platform: 'ANDROID' | 'IOS' | 'WEB' | 'UNKNOWN';
  recordedAt: string | null;
  isStale: boolean;
}

export type DeviceHealthStatus = 'HEALTHY' | 'WARNING' | 'CRITICAL' | 'UNKNOWN';

export type DeviceConnectionLabel =
  | 'ONLINE'
  | 'OFFLINE'
  | 'CONNECTING'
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
  transport: ConnectionTransport;
  lastSeenAt: string | null;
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
  batteryTelemetryIsStale?: boolean;
  batteryTelemetryReportedAt?: string | null;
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
    let record: Record<string, unknown>;
    if (trimmed.startsWith('smartswitch://')) {
      const url = new URL(trimmed);
      record = {
        v: Number(url.searchParams.get('v') ?? '1'),
        pid: url.searchParams.get('pid'),
        claim_code: url.searchParams.get('claim'),
        ble_name: url.searchParams.get('ble') ?? undefined,
        wifi_password: url.searchParams.get('wifi_password') ?? undefined,
        psk: url.searchParams.get('psk') ?? undefined,
      };
    } else {
      record = JSON.parse(trimmed) as Record<string, unknown>;
    }

    if ('wifi_password' in record && record.wifi_password !== undefined) {
      return { ok: false, error: 'Rejected insecure QR code containing Wi-Fi credentials.' };
    }
    if ('psk' in record && record.psk !== undefined) {
      return { ok: false, error: 'Rejected insecure QR code containing network secrets.' };
    }

    const version = Number(record.v ?? 1);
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
        version: Number.isFinite(version) ? version : 1,
        publicDeviceId: pid,
        claimCode,
        bleNamePrefix: typeof record.ble_name === 'string' ? record.ble_name : undefined,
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
    minLength: password.length >= 12,
    hasUppercase: /[A-Z]/.test(password),
    hasLowercase: /[a-z]/.test(password),
    hasNumber: /[0-9]/.test(password),
    hasSpecial: /[^A-Za-z0-9]/.test(password),
  };

  const errors: string[] = [];
  if (!checks.minLength) errors.push('Minimum 12 characters');
  if (!checks.hasUppercase) errors.push('At least one uppercase letter');
  if (!checks.hasLowercase) errors.push('At least one lowercase letter');
  if (!checks.hasNumber) errors.push('At least one number');
  if (!checks.hasSpecial) errors.push('At least one special character');

  const score = Object.values(checks).filter(Boolean).length;
  const label: PasswordStrengthResult['label'] =
    score <= 2 ? 'Weak' : score === 3 ? 'Fair' : score === 4 ? 'Good' : 'Strong';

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

