import crypto from 'node:crypto';

export interface ParsedSemVer {
  major: number;
  minor: number;
  patch: number;
  prerelease: string | null;
}

export function parseSemVer(version: string | null | undefined): ParsedSemVer | null {
  if (!version) return null;
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([a-zA-Z0-9.-]+))?$/.exec(version.trim());
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? null,
  };
}

/**
 * Returns > 0 if a > b, < 0 if a < b, 0 if equal.
 * Follows SemVer precedence where prerelease < stable for identical core numbers.
 */
export function compareSemVer(a: string, b: string): number {
  const pa = parseSemVer(a);
  const pb = parseSemVer(b);
  if (!pa || !pb) return a.localeCompare(b);
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;
  if (pa.prerelease === pb.prerelease) return 0;
  if (pa.prerelease === null) return 1;
  if (pb.prerelease === null) return -1;
  return pa.prerelease.localeCompare(pb.prerelease);
}

export function isRevisionCompatible(
  compatibleRevisions: string[],
  deviceRevision: string | null
): boolean {
  if (!compatibleRevisions || compatibleRevisions.length === 0) return false;
  if (compatibleRevisions.includes('*')) return true;
  if (!deviceRevision) return false;
  const norm = deviceRevision.trim().toLowerCase();
  return compatibleRevisions.some((rev) => rev.trim().toLowerCase() === norm);
}

export function isBootloaderCompatible(
  minBootloaderVersion: string | null,
  deviceBootloaderVersion: string | null
): boolean {
  if (!minBootloaderVersion) return true;
  if (!deviceBootloaderVersion) return false;
  return compareSemVer(deviceBootloaderVersion, minBootloaderVersion) >= 0;
}

export function isCurrentFirmwareCompatible(
  minCurrentVersion: string | null | undefined,
  deviceCurrentVersion: string | null | undefined
): boolean {
  if (!minCurrentVersion) return true;
  if (!deviceCurrentVersion) return false;
  return compareSemVer(deviceCurrentVersion, minCurrentVersion) >= 0;
}

export function isFlashCapacitySufficient(
  requiredFlashKb: number | null | undefined,
  deviceFlashKb: number | null | undefined
): boolean {
  if (!requiredFlashKb || requiredFlashKb <= 0) return true;
  if (deviceFlashKb === null || deviceFlashKb === undefined || !Number.isFinite(deviceFlashKb)) {
    return false;
  }
  return deviceFlashKb >= requiredFlashKb;
}

export function hasRequiredFeatures(
  requiredFeatures: string[] | null | undefined,
  deviceFeatures: string[] | null | undefined
): boolean {
  if (!requiredFeatures || requiredFeatures.length === 0) return true;
  if (!deviceFeatures || deviceFeatures.length === 0) return false;
  const available = new Set(deviceFeatures.map((f) => f.trim().toLowerCase()).filter(Boolean));
  return requiredFeatures.every((req) => available.has(req.trim().toLowerCase()));
}

export const OTA_TERMINAL_STATUSES = [
  'completed',
  'failed',
  'cancelled',
  'recovery_required',
] as const;

const OTA_ALLOWED_TRANSITIONS: Record<string, ReadonlyArray<string>> = {
  pending: ['pending', 'downloading', 'transferring', 'verifying', 'installing', 'failed', 'cancelled'],
  downloading: [
    'downloading',
    'transferring',
    'verifying',
    'installing',
    'rebooting',
    'verifying_installation',
    'completed',
    'failed',
    'cancelled',
    'recovery_required',
  ],
  transferring: [
    'transferring',
    'verifying',
    'installing',
    'rebooting',
    'verifying_installation',
    'failed',
    'cancelled',
    'recovery_required',
  ],
  verifying: [
    'verifying',
    'installing',
    'rebooting',
    'verifying_installation',
    'completed',
    'failed',
    'cancelled',
    'recovery_required',
  ],
  installing: [
    'installing',
    'rebooting',
    'verifying_installation',
    'completed',
    'failed',
    'cancelled',
    'recovery_required',
  ],
  rebooting: [
    'rebooting',
    'verifying_installation',
    'completed',
    'failed',
    'cancelled',
    'recovery_required',
  ],
  verifying_installation: [
    'verifying_installation',
    'completed',
    'failed',
    'cancelled',
    'recovery_required',
  ],
};

export function canTransitionOtaStatus(
  fromStatus: string,
  toStatus: string,
  options?: { allowRejectedSpoofRecovery?: boolean }
): boolean {
  if (fromStatus === 'failed' && toStatus === 'completed' && options?.allowRejectedSpoofRecovery) {
    return true;
  }
  if ((OTA_TERMINAL_STATUSES as readonly string[]).includes(fromStatus)) {
    return false;
  }
  const allowed = OTA_ALLOWED_TRANSITIONS[fromStatus];
  if (!allowed) return false;
  return allowed.includes(toStatus);
}

export function deriveOtaPhaseLabel(status: string, progressPercent: number): string {
  switch (status) {
    case 'pending':
      return 'Queued — awaiting controller acknowledgement';
    case 'downloading':
      return progressPercent > 0 ? `Downloading firmware (${progressPercent}%)` : 'Downloading signed package';
    case 'transferring':
      return progressPercent > 0 ? `Transferring via BLE (${progressPercent}%)` : 'Transferring firmware chunks';
    case 'verifying':
      return 'Verifying SHA-256 & Ed25519 signature';
    case 'installing':
      return 'Writing inactive OTA flash partition';
    case 'rebooting':
      return 'Rebooting controller into staged partition';
    case 'verifying_installation':
      return 'Verifying booted firmware health';
    case 'completed':
      return 'Completed — controller verified new firmware';
    case 'failed':
      return 'Failed — controller retained fallback state';
    case 'cancelled':
      return 'Cancelled before completion';
    case 'recovery_required':
      return 'Recovery required — manual inspection needed';
    default:
      return status;
  }
}

export function isDeviceInRollout(
  releaseId: string,
  deviceId: string,
  channel: string,
  rolloutPolicy: {
    stage?: string;
    percentage?: number;
    betaDeviceIds?: string[];
  }
): boolean {
  const betaIds = Array.isArray(rolloutPolicy.betaDeviceIds) ? rolloutPolicy.betaDeviceIds : [];
  if (betaIds.includes(deviceId)) return true;

  const stage = rolloutPolicy.stage ?? 'internal';
  if (channel === 'emergency') return true;
  if (stage === 'internal') return false;
  if (stage === 'beta') return channel === 'beta' || channel === 'development';
  if (stage === 'full') return true;

  const pct = Math.max(0, Math.min(100, Number(rolloutPolicy.percentage ?? 0)));
  if (pct <= 0) return false;
  if (pct >= 100) return true;

  const hash = crypto.createHash('sha256').update(`${releaseId}:${deviceId}`).digest();
  const bucket = hash.readUInt16BE(0) % 100;
  return bucket < pct;
}

export function evaluateOtaSafetyAndPowerGates(input: {
  otaSupported: boolean;
  otaTransport: string;
  supportsWifiOta: boolean;
  supportsBleOta: boolean;
  requestedMethod?: 'wifi' | 'ble';
  connectionStatus: string;
  relayState: string;
  safetyLocked: boolean;
  activeFaultCount: number;
  requireOutputOff: boolean;
  latestVoltageV?: number | null;
}): { safe: boolean; reasons: string[] } {
  const reasons: string[] = [];

  if (!input.otaSupported) {
    reasons.push(
      'This controller has not reported a verified dual-partition OTA bootloader (ota_supported=false).'
    );
  }

  if (input.requestedMethod === 'wifi') {
    if (!input.supportsWifiOta || (input.otaTransport !== 'wifi' && input.otaTransport !== 'both')) {
      reasons.push('Wi-Fi OTA transport is not supported by this device or release.');
    }
    if (input.connectionStatus !== 'online') {
      reasons.push('Device must be online over Wi-Fi/cloud before initiating Wi-Fi OTA.');
    }
  } else if (input.requestedMethod === 'ble') {
    if (!input.supportsBleOta || (input.otaTransport !== 'ble' && input.otaTransport !== 'both')) {
      reasons.push('Bluetooth BLE DFU/OTA transport is not supported by this device or release.');
    }
  }

  if (input.safetyLocked || input.activeFaultCount > 0) {
    reasons.push('Active hardware safety lock or fault prevents firmware flashing until hardware recovers.');
  }

  if (input.requireOutputOff && input.relayState === 'ON') {
    reasons.push('Turn charging output OFF before flashing controller firmware.');
  }

  if (
    input.latestVoltageV !== null &&
    input.latestVoltageV !== undefined &&
    Number.isFinite(input.latestVoltageV) &&
    input.latestVoltageV < 4.5
  ) {
    reasons.push('Reported supply voltage is too low/unstable for safe flash memory write.');
  }

  return {
    safe: reasons.length === 0,
    reasons,
  };
}
