import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { TariffAwareChargingPlanDto } from '@smart-switch/shared-types';
import { TariffChargingPlannerPage } from '../pages/dashboard/TariffChargingPlannerPage';
import { webServices } from '../services/webServices';

const SAMPLE_PLAN: TariffAwareChargingPlanDto = {
  id: '11111111-1111-4111-8111-111111111101',
  deviceId: '44444444-4444-4444-8444-444444444444',
  targetProfileId: null,
  tariffProfileId: '99999999-9999-4999-8999-999999999901',
  tariffName: 'City TOU Plan',
  tariffVersion: 1,
  linkedScheduleId: null,
  optimizationObjective: 'LOWEST_COST',
  planStatus: 'PLAN_RECOMMENDED',
  userTimezone: 'UTC',
  windowStartAt: '2026-12-06T16:00:00Z',
  departureAt: '2026-12-07T06:00:00Z',
  plannedStartAt: '2026-12-06T23:00:00Z',
  plannedEndAt: '2026-12-07T01:00:00Z',
  targetBatteryPercent: 85,
  estimatedDurationMinutes: 120,
  estimatedEnergyWh: 180,
  measuredEnergyWh: null,
  estimatedElectricityCost: 0.02,
  currency: 'USD',
  measurementProvenance: 'ESTIMATED_ENERGY',
  confidenceLevel: 'MEDIUM',
  costCoverageStatus: 'ESTIMATED_FULL',
  departureFeasible: true,
  requiresReview: false,
  reviewReason: null,
  assumptions: ['Estimated controller output power (90W).'],
  limitations: ['Target SoC optional; user configured duration.'],
  windows: [
    {
      windowStart: '2026-12-06T23:00:00Z',
      windowEnd: '2026-12-07T01:00:00Z',
      tariffPeriodLabel: 'Off-Peak',
      tariffPeriodType: 'OFF_PEAK',
      ratePerKwh: 0.1,
      estimatedEnergyWh: 180,
      estimatedCost: 0.02,
      currency: 'USD',
      selectionStatus: 'SELECTED',
      rejectionReason: null,
    },
    {
      windowStart: '2026-12-06T17:00:00Z',
      windowEnd: '2026-12-06T19:00:00Z',
      tariffPeriodLabel: 'Peak',
      tariffPeriodType: 'PEAK',
      ratePerKwh: 0.45,
      estimatedEnergyWh: 180,
      estimatedCost: 0.08,
      currency: 'USD',
      selectionStatus: 'REJECTED',
      rejectionReason: 'Peak tariff window skipped in favor of lower-cost period.',
    },
  ],
  alternatives: [
    {
      label: 'Immediate Window',
      objective: 'DEPARTURE_READY',
      plannedStartAt: '2026-12-06T16:00:00Z',
      plannedEndAt: '2026-12-06T18:00:00Z',
      estimatedDurationMinutes: 120,
      estimatedEnergyWh: 180,
      estimatedElectricityCost: 0.07,
      currency: 'USD',
      departureFeasible: true,
      reason: 'Starts immediately.',
    },
  ],
  failureOrBlockReason: null,
  generatedAt: '2026-12-06T16:00:00Z',
  acceptedAt: null,
  expiresAt: '2026-12-07T06:00:00Z',
};

vi.mock('../context/DashboardContext', () => ({
  useDashboard: () => ({
    devices: [{ id: SAMPLE_PLAN.deviceId, name: 'Garage Smart Charger' }],
  }),
}));

describe('Prompt 18 — Web Tariff-Aware Charging Planner UI', () => {
  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders recommended plan, selected vs rejected windows, accepts and schedules, and supports cancellation', async () => {
    vi.spyOn(webServices.analytics, 'listTariffs').mockResolvedValue({ ok: true, data: [] });
    vi.spyOn(webServices.analytics, 'listTariffChargingPlans').mockResolvedValue({
      ok: true,
      data: { items: [SAMPLE_PLAN], total: 1 },
    });
    vi.spyOn(webServices.analytics, 'getTariffChargingPlan').mockResolvedValue({
      ok: true,
      data: { plan: SAMPLE_PLAN, events: [] },
    });
    const acceptSpy = vi.spyOn(webServices.analytics, 'acceptTariffChargingPlan').mockResolvedValue({
      ok: true,
      data: { ...SAMPLE_PLAN, planStatus: 'PLAN_SCHEDULED', linkedScheduleId: 'sched-1' },
    });
    const cancelSpy = vi.spyOn(webServices.analytics, 'cancelTariffChargingPlan').mockResolvedValue({
      ok: true,
      data: { ...SAMPLE_PLAN, planStatus: 'PLAN_CANCELLED' },
    });

    render(
      <MemoryRouter initialEntries={[`/app/devices/${SAMPLE_PLAN.deviceId}/tariff-planner`]}>
        <Routes>
          <Route path="/app/devices/:deviceId/tariff-planner" element={<TariffChargingPlannerPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText(/PLAN_RECOMMENDED/i).length).toBeGreaterThan(0);
    });
    expect(screen.getByText(/Peak tariff window skipped/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Accept & Schedule/i }));
    await waitFor(() => {
      expect(acceptSpy).toHaveBeenCalledWith(SAMPLE_PLAN.deviceId, SAMPLE_PLAN.id, {
        replaceExisting: false,
      });
    });

    fireEvent.click(screen.getByRole('button', { name: /Reject \/ Cancel/i }));
    await waitFor(() => {
      expect(cancelSpy).toHaveBeenCalled();
    });
  });
});
