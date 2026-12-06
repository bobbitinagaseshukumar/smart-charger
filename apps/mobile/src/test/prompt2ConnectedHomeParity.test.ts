import { describe, expect, it } from 'vitest';
import {
  describeTimerExecutionState,
  formatSwitchControlLabel,
  resolveSwitchControlState,
  validateLiveElectricalMetrics,
  validateTargetBatteryTelemetry,
  type SmartSwitchDevice,
} from '@smart-switch/shared-types';

const baseDevice: SmartSwitchDevice = {
  id: 'dev-m1',
  publicDeviceId: 'sw_mobile_01',
  name: 'Bedroom Switch',
  model: 'SS-PRO',
  firmwareVersion: '1.2.0',
  relayState: 'OFF',
  activeMode: 'AUTO_SOC',
  isOnline: true,
  transport: 'WIFI_CLOUD',
  lastSeenAt: '2026-12-06T12:00:00Z',
  lastSynchronizedAt: '2026-12-06T12:00:00Z',
  lastStateSeq: 1,
  pairedAt: '2026-12-01T00:00:00Z',
  remainingDurationSec: null,
};

describe('Prompt 2/3 — Shared Web & Mobile State, Telemetry & Timer Validation', () => {
  it('resolves all 7 switch control states strictly from confirmed state and never shows ON prematurely', () => {
    expect(resolveSwitchControlState({ device: null, cmdStatus: 'IDLE' })).toBe('DEVICE_OFFLINE');
    expect(resolveSwitchControlState({ device: { ...baseDevice, isOnline: false }, cmdStatus: 'AWAITING_ACK' })).toBe('DEVICE_OFFLINE');
    expect(resolveSwitchControlState({ device: baseDevice, safetyLocked: true, cmdStatus: 'IDLE' })).toBe('HARDWARE_FAULT');
    expect(resolveSwitchControlState({ device: baseDevice, cmdStatus: 'SENDING' })).toBe('SENDING_COMMAND');
    expect(resolveSwitchControlState({ device: baseDevice, cmdStatus: 'AWAITING_ACK' })).toBe('WAITING_CONFIRMATION');
    expect(resolveSwitchControlState({ device: baseDevice, cmdStatus: 'EXPIRED' })).toBe('COMMAND_FAILED');
    expect(resolveSwitchControlState({ device: { ...baseDevice, relayState: 'ON' }, cmdStatus: 'CONFIRMED' })).toBe('ON');
    expect(formatSwitchControlLabel('WAITING_CONFIRMATION')).toBe('WAITING FOR DEVICE CONFIRMATION');
  });

  it('rejects unbound or mismatched mobile battery telemetry, stale data, and simulator devices for target automation', () => {
    // Unbound phone battery is rejected
    const unbound = validateTargetBatteryTelemetry({
      device: {
        ...baseDevice,
        latestBatteryPercent: 72,
        latestBatterySource: 'MOBILE_LOCAL',
        targetDeviceKind: 'unverified',
      },
      currentMobileClientId: 'phone-A',
    });
    expect(unbound.eligible).toBe(false);
    expect(unbound.status).toBe('unverified');

    // Different phone's battery is rejected
    const wrongPhone = validateTargetBatteryTelemetry({
      device: {
        ...baseDevice,
        latestBatteryPercent: 72,
        latestBatterySource: 'MOBILE_LOCAL',
        targetDeviceKind: 'controller_phone',
        pairedPhoneClientId: 'phone-OTHER',
      },
      currentMobileClientId: 'phone-A',
    });
    expect(wrongPhone.eligible).toBe(false);

    // Matching paired phone telemetry within freshness window succeeds
    const validPhone = validateTargetBatteryTelemetry({
      device: {
        ...baseDevice,
        latestBatteryPercent: 72,
        latestBatterySource: 'MOBILE_LOCAL',
        targetDeviceKind: 'controller_phone',
        pairedPhoneClientId: 'phone-A',
        batteryTelemetryReportedAt: new Date(Date.now() - 30_000).toISOString(),
      },
      currentMobileClientId: 'phone-A',
    });
    expect(validPhone.eligible).toBe(true);
    expect(validPhone.percentage).toBe(72);

    // Stale reading rejected
    const stale = validateTargetBatteryTelemetry({
      device: {
        ...baseDevice,
        latestBatteryPercent: 72,
        latestBatterySource: 'DEVICE_HARDWARE',
        batteryTelemetryIsStale: true,
      },
    });
    expect(stale.eligible).toBe(false);
    expect(stale.status).toBe('stale');

    // Simulated device rejected
    const simulated = validateTargetBatteryTelemetry({
      device: {
        ...baseDevice,
        publicDeviceId: 'sim_bench_1',
        latestBatteryPercent: 72,
        latestBatterySource: 'DEVICE_HARDWARE',
      },
    });
    expect(simulated.eligible).toBe(false);
    expect(simulated.status).toBe('simulated');
  });

  it('validates live electrical telemetry without substituting zero and separates simulator readings', () => {
    const missing = validateLiveElectricalMetrics({
      device: { ...baseDevice, liveElectrical: null },
    });
    expect(missing.voltage.display).toBe('Unavailable');
    expect(missing.power.value).toBeNull();

    const invalidAndMissing = validateLiveElectricalMetrics({
      device: {
        ...baseDevice,
        liveElectrical: {
          voltageV: -5,
          currentA: 2.5,
          calculatedPowerW: 12.5,
          reportedPowerW: null,
          energyWh: null,
          energyMethod: 'unavailable',
          chargerTempC: 300,
          connectorTempC: null,
          thermalState: 'NORMAL',
          sensorId: 'hw_1',
          calibrationStatus: 'calibrated',
          measurementValid: true,
          telemetrySeq: 1,
          targetProfileId: null,
          chargingSessionId: null,
          lastTelemetryAt: '2026-12-06T12:00:00Z',
          isStale: false,
        },
      },
    });
    expect(invalidAndMissing.voltage.display).toBe('Invalid Reading');
    expect(invalidAndMissing.chargerTemp.display).toBe('Invalid Reading');
    expect(invalidAndMissing.current.display).toBe('2.5 A');
    expect(invalidAndMissing.energy.display).toBe('Unavailable');

    const sim = validateLiveElectricalMetrics({
      device: { ...baseDevice, publicDeviceId: 'sim_007' },
    });
    expect(sim.isSimulated).toBe(true);
    expect(sim.voltage.display).toBe('Simulator Isolated');
  });

  it('distinguishes app countdown from backend hardware confirmation in timer execution descriptions', () => {
    expect(
      describeTimerExecutionState({
        status: 'ACTIVE',
        remainingSec: 0,
        relayState: 'ON',
        syncHealthy: true,
      })
    ).toMatch(/Verifying hardware cutoff/i);

    expect(
      describeTimerExecutionState({
        status: 'ACTIVE',
        remainingSec: 120,
        relayState: 'ON',
        syncHealthy: false,
      })
    ).toMatch(/app-side only/i);
  });
});
