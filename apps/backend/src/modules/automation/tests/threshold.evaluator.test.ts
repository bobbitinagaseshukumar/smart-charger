import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TelemetryFreshness } from '../domain/automation.enums.js';
import { evaluateBatteryThreshold } from '../engine/threshold.evaluator.js';

describe('Threshold Evaluator', () => {
  const thresholds = { startPercentage: 20, stopPercentage: 85 };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-03T10:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const freshAt = (pct: number | null, offsetMs = 0) => ({
    percentage: pct,
    reportedAt: new Date(Date.now() - offsetMs).toISOString(),
    source: 'phone_os_android',
  });

  it('starts charging when battery is below or exactly at start threshold (20%)', () => {
    const below = evaluateBatteryThreshold({
      thresholds,
      previousDecision: 'OFF',
      telemetry: freshAt(18),
    });
    expect(below.desiredState).toBe('ON');
    expect(below.canDecide).toBe(true);

    const exact = evaluateBatteryThreshold({
      thresholds,
      previousDecision: 'OFF',
      telemetry: freshAt(20),
    });
    expect(exact.desiredState).toBe('ON');
  });

  it('preserves previous decision between thresholds (hysteresis)', () => {
    const stayOn = evaluateBatteryThreshold({
      thresholds,
      previousDecision: 'ON',
      telemetry: freshAt(55),
    });
    expect(stayOn.desiredState).toBe('ON');

    const stayOff = evaluateBatteryThreshold({
      thresholds,
      previousDecision: 'OFF',
      telemetry: freshAt(50),
    });
    expect(stayOff.desiredState).toBe('OFF');
  });

  it('stops charging at or above stop threshold (85%)', () => {
    const atStop = evaluateBatteryThreshold({
      thresholds,
      previousDecision: 'ON',
      telemetry: freshAt(85),
    });
    expect(atStop.desiredState).toBe('OFF');

    const aboveStop = evaluateBatteryThreshold({
      thresholds,
      previousDecision: 'ON',
      telemetry: freshAt(92),
    });
    expect(aboveStop.desiredState).toBe('OFF');
  });

  it('rejects invalid thresholds (start >= stop or out of 0..100)', () => {
    expect(() =>
      evaluateBatteryThreshold({
        thresholds: { startPercentage: 85, stopPercentage: 85 },
        previousDecision: 'OFF',
        telemetry: freshAt(50),
      })
    ).toThrow();

    expect(() =>
      evaluateBatteryThreshold({
        thresholds: { startPercentage: -5, stopPercentage: 85 },
        previousDecision: 'OFF',
        telemetry: freshAt(50),
      })
    ).toThrow();
  });

  it('never interprets missing/null telemetry as 0% and blocks stale or out-of-order readings', () => {
    const missing = evaluateBatteryThreshold({
      thresholds,
      previousDecision: 'OFF',
      telemetry: { percentage: null, reportedAt: null, source: null },
    });
    expect(missing.telemetry.freshness).toBe(TelemetryFreshness.UNAVAILABLE);
    expect(missing.desiredState).toBe('OFF');
    expect(missing.canDecide).toBe(false);

    const stale = evaluateBatteryThreshold({
      thresholds,
      previousDecision: 'OFF',
      telemetry: freshAt(10, 20 * 60 * 1000), // 20 min old > 15 min window
    });
    expect(stale.telemetry.freshness).toBe(TelemetryFreshness.STALE);
    expect(stale.canDecide).toBe(false);
    expect(stale.desiredState).toBe('OFF');

    const outOfOrder = evaluateBatteryThreshold({
      thresholds,
      previousDecision: 'OFF',
      telemetry: {
        percentage: 15,
        reportedAt: new Date(Date.now() - 120_000).toISOString(),
        source: 'phone_os_android',
        lastAcceptedReportedAt: new Date(Date.now() - 30_000).toISOString(),
      },
    });
    expect(outOfOrder.telemetry.freshness).toBe(TelemetryFreshness.OUT_OF_ORDER);
    expect(outOfOrder.canDecide).toBe(false);
  });
});
