import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../app.js';
import { estimateEnergyFromTelemetry } from '../services/energy-estimation.service.js';
import {
  aggregateSessionsByGranularity,
  computeSessionOverview,
} from '../services/charging-statistics.service.js';
import { buildCsvDocument } from '../services/report-generation.service.js';

describe('Analytics, Energy Estimation, Reports & Authorization (Simulated Fixtures)', () => {
  it('computes overview and daily/weekly/monthly aggregations accurately across devices', () => {
    const devices = [
      { id: 'd1', device_name: 'Desk Charger', connection_status: 'online', last_seen_at: '2026-12-03T12:00:00Z' },
      { id: 'd2', device_name: 'Travel Switch', connection_status: 'offline', last_seen_at: '2026-12-01T08:00:00Z' },
    ];
    const sessions = [
      {
        id: 's1',
        device_id: 'd1',
        started_at: '2026-12-03T08:00:00Z',
        stopped_at: '2026-12-03T09:00:00Z',
        duration_seconds: 3600,
        trigger_mode: 'automatic',
        session_status: 'completed',
        stop_reason: 'target_reached',
        estimated_energy_wh: 10.5,
      },
      {
        id: 's2',
        device_id: 'd2',
        started_at: '2026-12-03T10:00:00Z',
        stopped_at: null,
        duration_seconds: null,
        trigger_mode: 'manual',
        session_status: 'active',
        stop_reason: null,
        estimated_energy_wh: null,
      },
    ];

    const ov = computeSessionOverview(devices, sessions);
    expect(ov.totalChargingSessions).toBe(2);
    expect(ov.activeChargingSessions).toBe(1);
    expect(ov.totalDurationSeconds).toBe(3600);
    expect(ov.averageDurationSeconds).toBe(3600);
    expect(ov.onlineDevices).toBe(1);
    expect(ov.offlineDevices).toBe(1);
    expect(ov.mostRecentDevice?.id).toBe('d1');

    const map = new Map([['d1', 'Desk Charger'], ['d2', 'Travel Switch']]);
    expect(aggregateSessionsByGranularity(sessions, map, 'daily').series[0]).toEqual({
      bucket: '2026-12-03',
      sessions: 2,
      totalDurationSeconds: 3600,
      estimatedEnergyWh: 10.5,
    });
    expect(aggregateSessionsByGranularity(sessions, map, 'weekly').series[0].bucket).toBe('2026-W49');
    expect(aggregateSessionsByGranularity(sessions, map, 'monthly').series[0].bucket).toBe('2026-12');
  });

  it('estimates Wh via P=V*I trapezoidal integration, skips >300s gaps, and rejects insufficient samples', () => {
    const empty = estimateEnergyFromTelemetry([
      { voltageV: 5, currentA: null, reportedAt: '2026-12-03T10:00:00Z' },
    ]);
    expect(empty.available).toBe(false);
    expect(empty.estimatedEnergyWh).toBeNull();

    // 10V * 1A = 10W constant for 180s => 10 * 180 / 3600 = 0.5 Wh
    // Then a 600s outage gap (>300s) is safely skipped rather than extrapolated!
    const est = estimateEnergyFromTelemetry([
      { voltageV: 10, currentA: 1, reportedAt: '2026-12-03T10:00:00Z' },
      { voltageV: 10, currentA: 1, reportedAt: '2026-12-03T10:03:00Z' },
      { voltageV: 10, currentA: 1, reportedAt: '2026-12-03T10:13:00Z' },
    ]);

    expect(est.available).toBe(true);
    expect(est.estimatedEnergyWh).toBe(0.5);
    expect(est.skippedGapCount).toBe(1);
    expect(est.isEstimated).toBe(true);
  });

  it('escapes RFC 4180 CSV cells safely for report exports', () => {
    const csv = buildCsvDocument(
      ['Device', 'Description'],
      [['Desk, "Main"', 'Line1\nLine2']]
    );
    expect(csv).toBe('Device,Description\r\n"Desk, ""Main""","Line1\nLine2"');
  });

  it('rejects unauthenticated access to analytics and report export endpoints', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('SUPABASE_ANON_KEY', 'anon');
    const app = createApp();

    const analyticsRes = await request(app).get('/api/analytics/overview');
    expect(analyticsRes.status).toBe(401);

    const exportRes = await request(app).get('/api/reports/charging-history?format=csv');
    expect(exportRes.status).toBe(401);
  });
});
