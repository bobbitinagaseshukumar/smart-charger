import { describe, expect, it } from 'vitest';
import {
  AutomationMode,
  DurationStatus,
  OverridePolicy,
  SyncStatus,
  WinningRuleCategory,
} from '../domain/automation.enums.js';
import { evaluateDeviceAutomation } from '../engine/automation.engine.js';

describe('Priority Resolver & Conflict Resolution', () => {
  const nowIso = '2026-12-03T10:00:00.000Z';
  const nowMs = new Date(nowIso).getTime();

  const makeCtx = (overrides: Record<string, unknown> = {}) => ({
    deviceId: 'dev-1',
    deviceIdentifier: 'sw_prio_01',
    isOnline: true,
    confirmedRelayState: 'OFF' as const,
    lastConfirmedCommandId: null,
    mode: AutomationMode.AUTO_SOC,
    thresholds: { startPercentage: 20, stopPercentage: 85 },
    previousDecision: 'OFF' as const,
    telemetry: { percentage: 15, reportedAt: nowIso, source: 'phone_os_android' },
    schedules: [
      {
        id: 's1',
        scheduleName: 'Day Window',
        startTime: '09:00',
        endTime: '17:00',
        timezone: 'UTC',
        repeatDays: [4],
        repeatWeekly: true,
        isOneTime: false,
        scheduledDate: null,
        enabled: true,
      },
    ],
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
    nowMs,
    ...overrides,
  });

  it('safety lock overrides MANUAL_ON', () => {
    const res = evaluateDeviceAutomation(
      makeCtx({
        mode: AutomationMode.MANUAL_ON,
        manualOverride: {
          state: 'ON',
          policy: OverridePolicy.UNTIL_CANCELLED,
          startedAt: nowIso,
          expiresAt: null,
          originatingUserId: 'u1',
          reason: null,
        },
        safety: {
          hardwareFault: false,
          safetyLocked: true,
          safetyLockReason: 'Overtemperature cutoff',
          explicitSafetyShutdown: false,
        },
      })
    );
    expect(res.desiredState).toBe('OFF');
    expect(res.winningRule).toBe(WinningRuleCategory.HARDWARE_SAFETY_LOCK);
  });

  it('MANUAL_OFF override blocks active schedule and AUTO_SOC', () => {
    const res = evaluateDeviceAutomation(
      makeCtx({
        mode: AutomationMode.SCHEDULE,
        manualOverride: {
          state: 'OFF',
          policy: OverridePolicy.UNTIL_CANCELLED,
          startedAt: nowIso,
          expiresAt: null,
          originatingUserId: 'u1',
          reason: 'User paused charging',
        },
      })
    );
    expect(res.desiredState).toBe('OFF');
    expect(res.winningRule).toBe(WinningRuleCategory.MANUAL_OFF_OVERRIDE);
  });

  it('MANUAL_ON override beats AUTO threshold, and expired override falls back to AUTO/Schedule', () => {
    const manualOn = evaluateDeviceAutomation(
      makeCtx({
        telemetry: { percentage: 95, reportedAt: nowIso, source: 'phone_os_android' },
        manualOverride: {
          state: 'ON',
          policy: OverridePolicy.DURATION,
          startedAt: '2026-12-03T09:50:00.000Z',
          expiresAt: '2026-12-03T10:30:00.000Z',
          originatingUserId: 'u1',
          reason: 'Travel top-up',
        },
      })
    );
    expect(manualOn.desiredState).toBe('ON');
    expect(manualOn.winningRule).toBe(WinningRuleCategory.MANUAL_ON_OVERRIDE);

    const expiredOverride = evaluateDeviceAutomation(
      makeCtx({
        telemetry: { percentage: 90, reportedAt: nowIso, source: 'phone_os_android' },
        manualOverride: {
          state: 'ON',
          policy: OverridePolicy.DURATION,
          startedAt: '2026-12-03T09:00:00.000Z',
          expiresAt: '2026-12-03T09:59:00.000Z',
          originatingUserId: 'u1',
          reason: 'Expired',
        },
      })
    );
    expect(expiredOverride.overrideExpired).toBe(true);
    expect(expiredOverride.desiredState).toBe('OFF');
    expect(expiredOverride.winningRule).toBe(WinningRuleCategory.AUTO_THRESHOLD);
  });

  it('defaults safely to OFF when no valid rule authorizes charging', () => {
    const res = evaluateDeviceAutomation(
      makeCtx({
        mode: AutomationMode.SCHEDULE,
        schedules: [],
      })
    );
    expect(res.desiredState).toBe('OFF');
    expect(res.winningRule).toBe(WinningRuleCategory.SAFE_DEFAULT_OFF);
  });
});
