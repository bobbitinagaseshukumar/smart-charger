import { describe, expect, it, vi } from 'vitest';
import { createAnalyticsService, SmartSwitchHttpClient } from '@smart-switch/shared-types';

describe('Prompt 18 — Mobile Tariff-Aware Charging Planner SDK Tests', () => {
  it('supports generate, accept, cancel, and honest unconfigured/offline error propagation', async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith('/charging-plans/generate') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              id: 'plan-m1',
              planStatus: 'PLAN_RECOMMENDED',
              estimatedDurationMinutes: 120,
              estimatedElectricityCost: 0.03,
              currency: 'USD',
              measurementProvenance: 'ESTIMATED_ENERGY',
              costCoverageStatus: 'ESTIMATED_FULL',
            },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (target.endsWith('/charging-plans/plan-m1/accept')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: { id: 'plan-m1', planStatus: 'PLAN_SCHEDULED', linkedScheduleId: 'sched-1' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: { id: 'plan-m1', planStatus: 'PLAN_CANCELLED' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    vi.stubGlobal('fetch', fetchMock);
    const client = new SmartSwitchHttpClient({
      baseUrl: 'https://api.example.test',
      getAccessToken: () => 'jwt-mobile-token',
    });
    const analytics = createAnalyticsService(client);

    const gen = await analytics.generateTariffChargingPlan('dev-1', {
      optimizationObjective: 'LOWEST_COST',
      departureAt: '2026-12-07T06:00:00Z',
      desiredDurationMinutes: 120,
    });
    expect(gen.ok).toBe(true);
    if (gen.ok) expect(gen.data.planStatus).toBe('PLAN_RECOMMENDED');

    const acc = await analytics.acceptTariffChargingPlan('dev-1', 'plan-m1');
    expect(acc.ok).toBe(true);
    if (acc.ok) expect(acc.data.planStatus).toBe('PLAN_SCHEDULED');

    const can = await analytics.cancelTariffChargingPlan('dev-1', 'plan-m1');
    expect(can.ok).toBe(true);
    if (can.ok) expect(can.data.planStatus).toBe('PLAN_CANCELLED');

    const offlineClient = new SmartSwitchHttpClient({ baseUrl: '', getAccessToken: () => null });
    const offlineAnalytics = createAnalyticsService(offlineClient);
    const offRes = await offlineAnalytics.listTariffChargingPlans('dev-1');
    expect(offRes.ok).toBe(false);
  });
});
