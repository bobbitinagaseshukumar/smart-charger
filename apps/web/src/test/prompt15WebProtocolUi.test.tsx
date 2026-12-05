import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { DeviceProtocolCompatibilityOverviewDto } from '@smart-switch/shared-types';
import { DeviceProtocolCompatibilityPage } from '../pages/dashboard/DeviceProtocolCompatibilityPage';
import { webServices } from '../services/webServices';

const SAMPLE_OVERVIEW: DeviceProtocolCompatibilityOverviewDto = {
  deviceId: '44444444-4444-4444-8444-444444444444',
  deviceName: 'Universal Desk Charger',
  connectedTargetIdentity: 'MacBook Pro 16 (laptop)',
  targetCategory: 'laptop',
  requestedProtocolId: null,
  advertisedProtocols: ['USB_PD_3_1_EPR', 'USB_PD_PPS'],
  detectedProtocols: ['USB_PD_3_1_EPR'],
  verifiedProtocols: ['USB_PD_3_1_EPR', 'USB_PD_PPS', 'USB_TYPE_C_3A'],
  selectedProtocolId: 'USB_PD_3_1_EPR',
  selectedProtocolLabel: 'USB Power Delivery 3.1 EPR (up to 240W)',
  activeProtocolId: 'USB_PD_3_1_EPR',
  negotiationState: 'CONTRACT_ESTABLISHED',
  chargingMode: 'USB_PD_3_1_EPR (140W ceiling)',
  fallbackActive: false,
  fallbackReason: null,
  maxVerifiedPowerW: 140,
  conservativeAllowedPowerW: 140,
  hardwareMeasuredPowerW: 118.5,
  safetyRestricted: false,
  safetyRestrictions: [],
  cableSummary: 'Verified e-marker (5A)',
  capabilities: [],
  compatibilityMatrix: [
    {
      protocolId: 'USB_PD_3_1_EPR',
      displayName: 'USB Power Delivery 3.1 EPR (up to 240W)',
      protocolFamily: 'USB_PD',
      supported: true,
      detected: true,
      verified: true,
      status: 'ACTIVE',
      verificationLabel: 'Verified',
      requiredHardware: 'USB-PD 3.1 EPR controller + 48V buck-boost stage',
      requiredFirmware: 'PD 3.1 EPR stack & source capabilities',
      cableRequirements: 'Verified 5A / 240W EPR e-marked USB-C cable',
      targetRequirements: 'EPR sink device',
      maxVerifiedPowerW: 140,
      incompatibilityReason: null,
      fallbackRecommendation: null,
    },
    {
      protocolId: 'OPPO_SUPERVOOC',
      displayName: 'OPPO / Realme SuperVOOC',
      protocolFamily: 'PROPRIETARY',
      supported: false,
      detected: false,
      verified: false,
      status: 'UNSUPPORTED',
      verificationLabel: 'Unsupported',
      requiredHardware: 'Proprietary SuperVOOC controller IC',
      requiredFirmware: 'Licensed SuperVOOC handshake',
      cableRequirements: 'Proprietary high-current USB cable',
      targetRequirements: 'SuperVOOC-compatible smartphone',
      maxVerifiedPowerW: null,
      incompatibilityReason: 'Proprietary IC unavailable on standard USB-C PD controller.',
      fallbackRecommendation: 'Safe fallback: USB_PD_3_1_EPR',
    },
  ],
  disclaimer:
    'Listed protocols are verified only when authentic hardware/controller evidence confirms them.',
};

describe('Prompt 15 — Web Protocol Compatibility UI', () => {
  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders connected target device, verified vs unsupported badges, matrix, and submits safe protocol fallback', async () => {
    vi.spyOn(webServices.charging, 'getDeviceProtocolCompatibility').mockResolvedValue({
      ok: true,
      data: SAMPLE_OVERVIEW,
    });
    vi.spyOn(webServices.charging, 'listProtocolFallbackHistory').mockResolvedValue({
      ok: true,
      data: {
        items: [
          {
            id: 'fb-1',
            deviceId: SAMPLE_OVERVIEW.deviceId,
            previousProtocolId: 'OPPO_SUPERVOOC',
            fallbackProtocolId: 'USB_PD_3_1_EPR',
            scenario: 'PROPRIETARY_UNAVAILABLE',
            triggerReason: 'Proprietary protocol unsupported.',
            finalResult: 'FALLBACK_SELECTED',
            approvedPowerW: 140,
            createdAt: '2026-12-06T00:00:00Z',
          },
        ],
        selectionEvents: [],
        total: 1,
      },
    });
    const selectSpy = vi.spyOn(webServices.charging, 'selectSupportedProtocol').mockResolvedValue({
      ok: true,
      data: {
        selectedProtocolId: 'USB_PD_3_1_EPR',
        fallbackActivated: true,
        fallbackReason: 'OPPO_SUPERVOOC unsupported; downgraded safely to USB_PD_3_1_EPR.',
        approvedPowerW: 140,
        commandDispatched: true,
        overview: { ...SAMPLE_OVERVIEW, fallbackActive: true },
      },
    });

    render(
      <MemoryRouter initialEntries={[`/app/devices/${SAMPLE_OVERVIEW.deviceId}/protocols`]}>
        <Routes>
          <Route path="/app/devices/:deviceId/protocols" element={<DeviceProtocolCompatibilityPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText(/MacBook Pro 16 \(laptop\)/i).length).toBeGreaterThan(0);
    });

    expect(screen.getByText('Verified')).toBeInTheDocument();
    expect(screen.getByText('Unsupported')).toBeInTheDocument();
    expect(screen.getByText(/Safe Fallback Events \(1\)/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Target Charging Protocol/i), {
      target: { value: 'OPPO_SUPERVOOC' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Validate & Apply Protocol/i }));

    await waitFor(() => {
      expect(selectSpy).toHaveBeenCalledWith(SAMPLE_OVERVIEW.deviceId, {
        protocolId: 'OPPO_SUPERVOOC',
        requestedPowerW: undefined,
      });
    });
    expect(screen.getByText(/Safe fallback activated/i)).toBeInTheDocument();
  });
});
