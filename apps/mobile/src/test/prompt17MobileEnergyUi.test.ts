import { describe, expect, it, vi } from 'vitest';
import { createAnalyticsService, SmartSwitchHttpClient } from '@smart-switch/shared-types';

describe('Prompt 17 — Mobile Energy & Cost Analytics SDK Tests', () => {
  it('fetches energy dashboard, creates tariff profile, queries aggregates, and retrieves insights', async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const target = String(url);
      if (target.includes('/api/analytics/energy/dashboard')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              todayEnergyWh: 150,
              monthEnergyWh: 1200,
              estimatedMonthCostAmount: 0.24,
              currency: 'USD',
              primaryMeasurementSource: 'HARDWARE_ENERGY_COUNTER',
              dailyBuckets: [],
              insights: [],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (target.endsWith('/api/analytics/energy/tariffs') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            success: true,
            data: { id: 'tar-m1', tariffName: 'Mobile Flat', currency: 'USD', pricePerKwh: 0.2 },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (target.includes('/api/analytics/energy/consumption')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: { granularity: 'weekly', buckets: [{ bucketKey: '2026-W49', totalEnergyWh: 420 }], missingDataExplanation: null },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({ success: true, data: { insights: [], disclaimer: 'Estimated only.' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    vi.stubGlobal('fetch', fetchMock);
    const client = new SmartSwitchHttpClient({
      baseUrl: 'https://api.example.test',
      getAccessToken: () => 'jwt-mobile-token',
    });
    const analytics = createAnalyticsService(client);

    const dash = await analytics.getEnergyDashboard({ timezone: 'UTC' });
    expect(dash.ok).toBe(true);
    if (dash.ok) {
      expect(dash.data.todayEnergyWh).toBe(150);
      expect(dash.data.primaryMeasurementSource).toBe('HARDWARE_ENERGY_COUNTER');
    }

    const tar = await analytics.createTariff({
      tariffName: 'Mobile Flat',
      currency: 'USD',
      pricingType: 'FLAT',
      pricePerKwh: 0.2,
      effectiveStartDate: '2026-12-01',
    });
    expect(tar.ok).toBe(true);

    const agg = await analytics.getEnergyAggregates({ granularity: 'weekly' });
    expect(agg.ok).toBe(true);
    if (agg.ok) expect(agg.data.buckets[0].totalEnergyWh).toBe(420);

    const ins = await analytics.getEnergySavingInsights();
    expect(ins.ok).toBe(true);
  });
});
