import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { EnergyDashboardOverviewDto } from '@smart-switch/shared-types';
import { EnergyManagementPage } from '../pages/dashboard/EnergyManagementPage';
import { webServices } from '../services/webServices';

const SAMPLE_DASHBOARD: EnergyDashboardOverviewDto = {
  todayEnergyWh: 220,
  weekEnergyWh: 640,
  monthEnergyWh: 1850,
  todayMeasuredWh: 200,
  todayEstimatedWh: 20,
  weekMeasuredWh: 600,
  weekEstimatedWh: 40,
  monthMeasuredWh: 1800,
  monthEstimatedWh: 50,
  estimatedMonthCostAmount: 0.37,
  currency: 'USD',
  activeTariff: {
    id: 'tar-1',
    tariffName: 'Home TOU Tariff',
    currency: 'USD',
    pricingType: 'TIME_OF_USE',
    pricePerKwh: 0.2,
    peakPricePerKwh: 0.35,
    offPeakPricePerKwh: 0.1,
    fixedDailyCharge: 0,
    effectiveStartDate: '2026-12-01',
    effectiveEndDate: null,
    timezone: 'UTC',
    isActive: true,
    version: 1,
    periods: [],
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  },
  tariffHistoryCount: 1,
  energyMeasurementCoveragePercent: 92,
  primaryMeasurementSource: 'HARDWARE_ENERGY_COUNTER',
  dailyBuckets: [
    {
      bucketKey: '2026-12-06',
      granularity: 'daily',
      measuredEnergyWh: 200,
      estimatedEnergyWh: 20,
      totalEnergyWh: 220,
      sessionCount: 1,
      dataCoveragePercent: 92,
      estimatedCostAmount: 0.04,
      currency: 'USD',
      hasMissingData: true,
    },
  ],
  weeklyBuckets: [],
  monthlyBuckets: [],
  yearlyBuckets: [],
  deviceBreakdown: [
    {
      deviceId: 'dev-1',
      deviceName: 'Desk Charger',
      targetProfileId: 'tp-1',
      targetDeviceName: 'MacBook Pro 16',
      targetCategory: 'laptop',
      sessionsCount: 4,
      measuredEnergyWh: 1800,
      estimatedEnergyWh: 50,
      totalEnergyWh: 1850,
      estimatedCostAmount: 0.37,
      currency: 'USD',
      dataCoveragePercent: 92,
    },
  ],
  recentSessionCosts: [],
  insights: [
    {
      id: 'ins-1',
      deviceId: null,
      insightCode: 'OFF_PEAK_TARIFF_OPPORTUNITY',
      severity: 'recommendation',
      title: 'Off-peak charging window could reduce estimated cost',
      observation: 'Peak hours accounted for 60% of monthly usage.',
      recommendation: 'Align Overnight Optimization with off-peak hours.',
      comparisonPeriod: 'This month',
      estimatedSavingsAmount: 0.12,
      currency: 'USD',
      assumptions: ['Informational only'],
      isInformationalOnly: true,
      createdAt: '2026-12-06T00:00:00Z',
    },
  ],
  missingDataExplanation: 'Coverage is 92%; gaps omitted rather than fabricated.',
  costDisclaimer: 'Estimated electricity costs do not constitute an official utility bill.',
};

vi.mock('../context/DashboardContext', () => ({
  useDashboard: () => ({
    devices: [{ id: 'dev-1', name: 'Desk Charger' }],
  }),
}));

describe('Prompt 17 — Web Energy Consumption & Tariff Dashboard UI', () => {
  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders measured vs estimated overview, target breakdown, insights, and creates tariff profiles', async () => {
    vi.spyOn(webServices.analytics, 'getEnergyDashboard').mockResolvedValue({
      ok: true,
      data: SAMPLE_DASHBOARD,
    });
    vi.spyOn(webServices.analytics, 'listTariffs').mockResolvedValue({
      ok: true,
      data: [SAMPLE_DASHBOARD.activeTariff!],
    });
    const createSpy = vi.spyOn(webServices.analytics, 'createTariff').mockResolvedValue({
      ok: true,
      data: SAMPLE_DASHBOARD.activeTariff!,
    });

    render(
      <MemoryRouter>
        <EnergyManagementPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText(/220 Wh/i).length).toBeGreaterThan(0);
    });

    expect(screen.getByText(/MacBook Pro 16/i)).toBeInTheDocument();
    expect(screen.getByText(/Off-peak charging window could reduce estimated cost/i)).toBeInTheDocument();
    expect(screen.getByText(/do not constitute an official utility bill/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Save Tariff Profile/i }));
    await waitFor(() => {
      expect(createSpy).toHaveBeenCalled();
    });
  });
});
