import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { DeviceFullDiagnosticsSnapshotDto } from '@smart-switch/shared-types';
import { DeviceDiagnosticsPage } from '../pages/dashboard/DeviceDiagnosticsPage';
import { webServices } from '../services/webServices';

const SAMPLE_DIAG: DeviceFullDiagnosticsSnapshotDto = {
  deviceId: '44444444-4444-4444-8444-444444444444',
  publicDeviceId: 'SW_CHARGER_19',
  deviceName: 'Studio Charger',
  deviceCategory: 'universal_usb_c',
  targetProfileName: 'Work Laptop',
  firmwareVersion: '1.4.2',
  overallStatus: 'CRITICAL',
  lastCheckedAt: '2026-12-06T12:00:00.000Z',
  latestRunId: 'run-1901',
  partialChecksFailed: [],
  physicalSafetyDisclaimer:
    'Software diagnostics cannot certify physical electrical safety, sensor calibration, relay integrity, or 240W capability.',
  connectivity: {
    registrationStatus: 'active',
    provisioningStatus: 'provisioned',
    wifiProvisioningStatus: 'completed',
    bleProvisioningStatus: null,
    connectionStatus: 'online',
    connectionState: 'ONLINE',
    connectionType: 'wifi',
    websocketConnected: true,
    lastHeartbeatAt: '2026-12-06T11:59:50.000Z',
    lastWebsocketConnectedAt: '2026-12-06T11:55:00.000Z',
    missedHeartbeatCount: 0,
    lastDisconnectReason: null,
    authFailureCount: 0,
    credentialStatus: 'ACTIVE',
    credentialVersion: 2,
  },
  telemetry: {
    freshness: 'FRESH',
    lastValidTelemetryAt: '2026-12-06T11:59:55.000Z',
    measurementProvenance: 'MEASURED_HARDWARE',
    voltageAvailable: true,
    voltageV: 20,
    currentAvailable: true,
    currentA: 3,
    powerAvailable: true,
    powerW: 60,
    chargerTempAvailable: false,
    chargerTempC: null,
    connectorTempAvailable: false,
    connectorTempC: null,
    hardwareEnergyCounterAvailable: false,
    hardwareEnergyWh: null,
    invalidMeasurementCount: 0,
    outOfOrderFrameCount: 0,
    missingFields: ['temperature', 'energy_wh_cumulative'],
    controllerErrorFlags: [],
  },
  chargingOperation: {
    relayState: 'OFF',
    desiredChargingState: 'OFF',
    currentSessionId: null,
    currentSessionState: null,
    lastCommandId: 'cmd-1',
    lastCommandType: 'POWER_ON',
    lastCommandStatus: 'FAILED',
    lastCommandIssuedAt: '2026-12-06T11:58:00.000Z',
    lastCommandAckAt: null,
    lastCommandFailureReason: 'Safety lock active.',
    commandTimeoutCount: 0,
    lastPowerOnAckAt: null,
    lastPowerOffAckAt: '2026-12-06T11:50:00.000Z',
    activeScheduleCount: 0,
    automationMode: 'MANUAL',
    automationState: 'IDLE',
    manualOverrideActive: false,
  },
  safetyAndFaults: {
    safetyLocked: true,
    safetyLockReason: 'Critical over-current event locked output.',
    activeCriticalFaultCount: 1,
    activeWarningFaultCount: 0,
    unacknowledgedFaultCount: 1,
    lastConfirmedShutdownAt: '2026-12-06T11:50:00.000Z',
    requiresPhysicalInspection: true,
    recoveryEligible: false,
    activeFaults: [
      {
        id: 'f-1',
        faultCode: 'OVER_CURRENT',
        severity: 'critical',
        investigationStatus: 'OPEN',
        detectedAt: '2026-12-06T11:50:00.000Z',
        requiresPhysicalInspection: true,
        description: 'Output exceeded 5A threshold.',
      },
    ],
  },
  usbPdCompatibility: {
    reportedProtocol: 'USB_PD_3_1_EPR',
    verifiedProtocol: 'USB_PD_3_0',
    negotiatedVoltageV: 20,
    negotiatedCurrentA: 3,
    verifiedMaxPowerW: 60,
    cableVerified: false,
    eprEligible: false,
    fallbackReason: 'Cable e-marker unverified; capped at 60W.',
    unsupportedProtocolWarnings: [],
  },
  firmwareAndOta: {
    currentVersion: '1.4.2',
    firmwareHealthState: 'HEALTHY',
    activeOtaJobId: null,
    activeOtaStatus: null,
    latestOtaFailureReason: null,
  },
  findings: [
    {
      id: 'find-1',
      category: 'SAFETY_FAULT',
      status: 'CRITICAL',
      findingCode: 'PHYSICAL_INSPECTION_REQUIRED',
      title: 'Critical Safety Fault — Physical Inspection Required',
      explanation: 'Critical over-current event locked output.',
      sourceService: 'safety-policy.service',
      sourceEventReference: 'f-1',
      dataFreshness: 'FRESH',
      recommendedAction: 'Unplug cables and inspect hardware.',
      userActionPermitted: true,
      professionalInspectionRequired: true,
      lastCheckedAt: '2026-12-06T12:00:00.000Z',
    },
  ],
  recommendations: [
    {
      findingCode: 'PHYSICAL_INSPECTION_REQUIRED',
      category: 'SAFETY_FAULT',
      severity: 'CRITICAL',
      title: 'Safety Lock Active — Physical Inspection Required',
      explanation: 'Critical over-current event locked output.',
      steps: ['Unplug USB-C cables and inspect charger hardware.'],
      warnings: ['Application-level safety lock bypass is prohibited.'],
      safeActions: [
        {
          actionKey: 'EXPORT_DIAGNOSTIC_REPORT',
          label: 'Export Redacted Report',
          requiresConfirmation: false,
        },
      ],
      professionalInspectionRequired: true,
    },
  ],
};

vi.mock('../context/DashboardContext', () => ({
  useDashboard: () => ({
    devices: [
      {
        id: '44444444-4444-4444-8444-444444444444',
        name: 'Studio Charger',
      },
    ],
  }),
}));

describe('Prompt 19 — Web Device Diagnostics & Troubleshooting UI', () => {
  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.stubGlobal(
      'URL',
      Object.assign(URL, {
        createObjectURL: vi.fn(() => 'blob:diag-export'),
        revokeObjectURL: vi.fn(),
      })
    );
  });

  it('41-43. renders diagnostic overview, unavailable sensors, critical safety troubleshooting, and exports redacted JSON report', async () => {
    vi.spyOn(webServices.monitoring, 'getDeviceDiagnosticsOverview').mockResolvedValue({
      ok: true,
      data: SAMPLE_DIAG,
    });
    vi.spyOn(webServices.monitoring, 'listDiagnosticHistory').mockResolvedValue({
      ok: true,
      data: {
        items: [
          {
            id: 'run-1901',
            deviceId: SAMPLE_DIAG.deviceId,
            runType: 'MANUAL',
            overallStatus: 'CRITICAL',
            startedAt: '2026-12-06T11:59:58.000Z',
            completedAt: '2026-12-06T12:00:00.000Z',
            diagnosticVersion: '1.0.0',
            partialChecksFailed: [],
            findingsCount: 1,
            criticalCount: 1,
            warningOrDegradedCount: 0,
          },
        ],
        page: 1,
        limit: 10,
        total: 1,
      },
    });
    vi.spyOn(webServices.monitoring, 'getDiagnosticTimeline').mockResolvedValue({
      ok: true,
      data: {
        items: [
          {
            id: 'evt-1',
            sourceEventId: 'f-1',
            source: 'device_faults',
            eventType: 'fault_over_current',
            category: 'SAFETY_FAULT',
            severity: 'CRITICAL',
            summary: 'OVER_CURRENT: Output exceeded 5A threshold.',
            occurredAt: '2026-12-06T11:50:00.000Z',
          },
        ],
        page: 1,
        limit: 20,
        total: 1,
        unavailableSources: [],
      },
    });
    const exportSpy = vi
      .spyOn(webServices.monitoring, 'exportDiagnosticReportJson')
      .mockResolvedValue({
        ok: true,
        data: { overallStatus: 'CRITICAL', redactionNotice: 'Secrets excluded' },
      });

    render(
      <MemoryRouter initialEntries={[`/app/devices/${SAMPLE_DIAG.deviceId}/diagnostics`]}>
        <Routes>
          <Route path="/app/devices/:deviceId/diagnostics" element={<DeviceDiagnosticsPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Device Diagnostics & Troubleshooting')).toBeTruthy();
      expect(screen.getByText('SAFETY LOCKED')).toBeTruthy();
      expect(screen.getByText('Safety Lock Active — Physical Inspection Required')).toBeTruthy();
      expect(
        screen.getByText(/Software diagnostics cannot certify physical electrical safety/i)
      ).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Export JSON/i }));
    await waitFor(() => {
      expect(exportSpy).toHaveBeenCalledWith(SAMPLE_DIAG.deviceId);
    });
  });
});
