import { describe, expect, it } from 'vitest';
import {
  AutomationMachineState,
  AutomationMode,
  DurationStatus,
  SyncStatus,
} from '../domain/automation.enums.js';
import { evaluateDeviceAutomation } from '../engine/automation.engine.js';

describe('Charging State Machine', () => {
  const baseCtx = {
    deviceId: 'dev-1',
    deviceIdentifier: 'sw_state_01',
    isOnline: true,
    confirmedRelayState: 'OFF' as const,
    lastConfirmedCommandId: null,
    mode: AutomationMode.AUTO_SOC,
    thresholds: { startPercentage: 20, stopPercentage: 85 },
    previousDecision: 'OFF' as const,
    telemetry: {
      percentage: 19,
      reportedAt: '2026-12-03T10:00:00.000Z',
      source: 'phone_os_android',
    },
    schedules: [],
    manualOverride: null,
    duration: {
      status: DurationStatus.IDLE,
      durationMinutes: 60,
      startedAt: null,
      expiresAt: null,
      offDispatchedAt: null,
    },
    safety: {
      hardwareFault: false,
      safetyLocked: false,
      safetyLockReason: null,
      explicitSafetyShutdown: false,
    },
    configurationVersion: 1,
    appliedVersion: 1,
    syncStatus: SyncStatus.SYNCHRONIZED,
    nowMs: new Date('2026-12-03T10:01:00.000Z').getTime(),
  };

  it('distinguishes desired ON state from controller-reported OFF until hardware confirms', () => {
    const out = evaluateDeviceAutomation(baseCtx);
    expect(out.desiredState).toBe('ON');
    expect(out.machineState).toBe(AutomationMachineState.ON);
    expect(baseCtx.confirmedRelayState).toBe('OFF');
  });

  it('transitions to WAITING_FOR_BATTERY_DATA when AUTO_SOC lacks fresh telemetry', () => {
    const out = evaluateDeviceAutomation({
      ...baseCtx,
      telemetry: { percentage: null, reportedAt: null, source: null },
    });
    expect(out.desiredState).toBe('OFF');
    expect(out.machineState).toBe(AutomationMachineState.WAITING_FOR_BATTERY_DATA);
  });

  it('transitions to DEVICE_OFFLINE, SAFETY_LOCKED, and FAULT appropriately', () => {
    expect(evaluateDeviceAutomation({ ...baseCtx, isOnline: false }).machineState).toBe(
      AutomationMachineState.DEVICE_OFFLINE
    );
    expect(
      evaluateDeviceAutomation({
        ...baseCtx,
        safety: { ...baseCtx.safety, safetyLocked: true, safetyLockReason: 'Overcurrent' },
      }).machineState
    ).toBe(AutomationMachineState.SAFETY_LOCKED);
    expect(
      evaluateDeviceAutomation({
        ...baseCtx,
        safety: { ...baseCtx.safety, hardwareFault: true },
      }).machineState
    ).toBe(AutomationMachineState.FAULT);
  });
});
