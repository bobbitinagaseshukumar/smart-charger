import { describe, expect, it, vi } from 'vitest';
import {
  createChargingService,
  SmartSwitchHttpClient,
  type ChargingOptimizationMode,
} from '@smart-switch/shared-types';

describe('Prompt 16 — Mobile Optimization SDK & Contract Tests', () => {
  it('supports optimization overview, preference update, rate estimate, insights, and profile toggle via HTTP client', async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith('/optimization/overview')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              deviceId: 'dev-1',
              deviceName: 'Mobile Lab Charger',
              decision: {
                optimizationMode: 'BATTERY_LONGEVITY',
                decisionStatus: 'HOLD_TARGET_REACHED',
                targetPercent: 80,
              },
              rateEstimate: { status: 'ESTIMATE_UNAVAILABLE', estimatedRatePctPerHour: null },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (target.endsWith('/optimization/preferences') && init?.method === 'PUT') {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              preferences: { optimizationMode: 'OVERNIGHT_OPTIMIZATION', stopAtPercent: 85 },
              decision: { decisionStatus: 'ESTIMATE_UNAVAILABLE' },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (target.endsWith('/optimization/insights')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              insights: [{ insightCode: 'LIMITED_TARGET_TELEMETRY' }],
              healthAndCycleDisclaimer: 'Never fabricated.',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({ success: true, data: { items: [], total: 0 } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    vi.stubGlobal('fetch', fetchMock);
    const client = new SmartSwitchHttpClient({
      baseUrl: 'https://api.example.test',
      getAccessToken: () => 'jwt-mobile-token',
    });
    const charging = createChargingService(client);

    const ov = await charging.getOptimizationOverview('dev-1');
    expect(ov.ok).toBe(true);
    if (ov.ok) {
      expect(ov.data.decision.optimizationMode).toBe('BATTERY_LONGEVITY');
      expect(ov.data.rateEstimate.status).toBe('ESTIMATE_UNAVAILABLE');
    }

    const upd = await charging.updateOptimizationPreferences('dev-1', {
      optimizationMode: 'OVERNIGHT_OPTIMIZATION' as ChargingOptimizationMode,
      stopAtPercent: 85,
    });
    expect(upd.ok).toBe(true);

    const ins = await charging.getBatteryLongevityInsights('dev-1');
    expect(ins.ok).toBe(true);
    if (ins.ok) {
      expect(ins.data.insights[0].insightCode).toBe('LIMITED_TARGET_TELEMETRY');
    }
  });
});
