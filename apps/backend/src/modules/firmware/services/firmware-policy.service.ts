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
