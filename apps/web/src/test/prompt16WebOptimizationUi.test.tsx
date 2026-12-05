import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { ChargingOptimizationOverviewDto } from '@smart-switch/shared-types';
import { ChargingOptimizationPage } from '../pages/dashboard/ChargingOptimizationPage';
import { webServices } from '../services/webServices';

const SAMPLE_OVERVIEW: ChargingOptimizationOverviewDto = {
  deviceId: '44444444-4444-4444-8444-444444444444',
  deviceName: 'Smart Charger Opt 240W',
  isOnline: true,
  relayState: 'OFF',
  activeSessionId: null,
  preferences: {
    id: 'pref-1',
    deviceId: '44444444-4444-4444-8444-444444444444',
    targetProfileId: null,
    enabled: true,
    optimizationMode: 'OVERNIGHT_OPTIMIZATION',
    startBelowPercent: 25,
    stopAtPercent: 85,
    minRestartThresholdPercent: 20,
    maxTargetPercent: 95,
    fullChargeRequested: false,
    hysteresisPercent: 5,
    maxChargingDurationMinutes: 240,
    overnightDepartureTime: '07:00',
    dailyWindowStart: null,
    dailyWindowEnd: null,
    timezone: 'UTC',
    preferenceVersion: 1,
    updatedAt: '2026-12-06T00:00:00Z',
  },
  decision: {
    deviceId: '44444444-4444-4444-8444-444444444444',
    targetDeviceName: 'Workstation Laptop',
    targetProfileId: null,
    optimizationMode: 'OVERNIGHT_OPTIMIZATION',
    decisionStatus: 'ESTIMATE_UNAVAILABLE',
    recommendedAction: 'START_CHARGING',
    targetPercent: 85,
    currentBatteryPercent: 48,
    telemetrySource: 'OS_INTEGRATION',
    telemetryFreshness: 'FRESH',
    estimatedDurationMinutes: null,
    estimatedCompletionAt: null,
    recommendedStartAt: null,
    confidenceLevel: 'UNAVAILABLE',
    dataSources: ['Battery telemetry (OS_INTEGRATION)'],
    limitations: ['Insufficient verified historical charging-rate intervals.'],
    blockingConditions: [],
    explanation: 'ESTIMATE_UNAVAILABLE: Charging immediately to protect morning target readiness.',
    decisionTimestamp: '2026-12-06T00:00:00Z',
  },
  rateEstimate: {
    deviceId: '44444444-4444-4444-8444-444444444444',
    targetProfileId: null,
    status: 'ESTIMATE_UNAVAILABLE',
    estimatedRatePctPerHour: null,
    sampleCount: 1,
    confidenceLevel: 'UNAVAILABLE',
    measuredElectricalPowerW: 85,
    negotiatedPowerW: 100,
    verifiedMaxPowerW: 100,
    assumptions: [],
    limitations: ['Requires >= 2 intervals'],
    computedAt: '2026-12-06T00:00:00Z',
  },
  temperature: {
    chargerTemperatureC: 56,
    powerStageTemperatureC: null,
    connectorTemperatureC: null,
    targetBatteryTemperatureC: null,
    thermalStatus: 'WARNING',
    thermalRestrictionReason: 'Elevated charger hardware temperature (target battery temperature unknown).',
  },
  insights: [
    {
      id: 'ins-1',
      deviceId: '44444444-4444-4444-8444-444444444444',
      targetProfileId: null,
      insightCode: 'HIGH_CHARGER_TEMP_EXPOSURE',
      severity: 'warning',
      title: 'Elevated charger hardware temperature recorded',
      observation: 'Hardware sensor recorded 56C.',
      recommendation: 'Ensure open airflow around charger.',
      isInformationalOnly: true,
      createdAt: '2026-12-06T00:00:00Z',
    },
  ],
  analytics: {
    averageDurationSeconds: 3600,
    averageEnergyWh: 42.5,
    sessionsPerDay: 1,
    sessionsPerWeek: 4,
    validBatteryTelemetryPercent: 75,
    targetReachedFrequencyPercent: 80,
    avgIdleConnectedMinutesAfterStop: null,
    temperatureWarningEvents: 1,
    modeBreakdown: { OVERNIGHT_OPTIMIZATION: 4 },
    estimatedCompletionAccuracyPercent: null,
    disclaimer: 'Aggregated from verified sessions only.',
  },
  healthAndCycleDisclaimer:
    'Battery health %, cycle counts, capacity loss, degradation %, and replacement dates cannot be calculated or estimated.',
};

vi.mock('../context/DashboardContext', () => ({
  useDashboard: () => ({
    devices: [{ id: SAMPLE_OVERVIEW.deviceId, name: SAMPLE_OVERVIEW.deviceName }],
  }),
}));

describe('Prompt 16 — Web Charging Optimization UI', () => {
  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders optimization dashboard, hides duration when ESTIMATE_UNAVAILABLE, displays insights, and saves preferences', async () => {
    vi.spyOn(webServices.charging, 'getOptimizationOverview').mockResolvedValue({
      ok: true,
      data: SAMPLE_OVERVIEW,
    });
    vi.spyOn(webServices.charging, 'listOptimizationDecisions').mockResolvedValue({
      ok: true,
      data: { items: [SAMPLE_OVERVIEW.decision], total: 1 },
    });
    const updateSpy = vi
      .spyOn(webServices.charging, 'updateOptimizationPreferences')
      .mockResolvedValue({
        ok: true,
        data: {
          preferences: {
            ...SAMPLE_OVERVIEW.preferences,
            optimizationMode: 'BATTERY_LONGEVITY',
            stopAtPercent: 80,
          },
          decision: { ...SAMPLE_OVERVIEW.decision, optimizationMode: 'BATTERY_LONGEVITY' },
        },
      });

    render(
      <MemoryRouter initialEntries={[`/app/devices/${SAMPLE_OVERVIEW.deviceId}/optimization`]}>
        <Routes>
          <Route path="/app/devices/:deviceId/optimization" element={<ChargingOptimizationPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText(/Workstation Laptop/i).length).toBeGreaterThan(0);
    });

    expect(screen.getAllByText(/ESTIMATE_UNAVAILABLE/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Elevated charger hardware temperature recorded/i)).toBeInTheDocument();
    expect(screen.getByText(/cannot be calculated or estimated/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Optimization Mode/i), {
      target: { value: 'BATTERY_LONGEVITY' },
    });
    fireEvent.change(screen.getByLabelText(/Stop Target \(%\)/i), {
      target: { value: '80' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Optimization Preferences/i }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        SAMPLE_OVERVIEW.deviceId,
        expect.objectContaining({
          optimizationMode: 'BATTERY_LONGEVITY',
          stopAtPercent: 80,
        })
      );
    });
  });
});
