import { describe, expect, it, vi } from 'vitest';
import { createMonitoringService, SmartSwitchHttpClient } from '@smart-switch/shared-types';

describe('Prompt 19 — Mobile Device Diagnostics, Offline State & Retry SDK Tests', () => {
  it('44-46. retrieves diagnostic overview, surfaces offline failures, and completes diagnostic run on retry', async () => {
    let simulateOffline = true;

    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith('/diagnostics') && (!init?.method || init.method === 'GET')) {
        if (simulateOffline) {
          throw new Error('Network request failed (offline)');
        }
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              deviceId: 'dev-m19',
              publicDeviceId: 'SW_MOB_19',
              deviceName: 'Travel USB-C Charger',
              overallStatus: 'DEGRADED',
              lastCheckedAt: '2026-12-06T12:00:00Z',
              connectivity: { connectionStatus: 'offline', connectionState: 'OFFLINE', credentialStatus: 'ACTIVE' },
              telemetry: { freshness: 'STALE', measurementProvenance: 'MEASURED_HARDWARE' },
              safetyAndFaults: { safetyLocked: false, activeCriticalFaultCount: 0 },
              usbPdCompatibility: { verifiedProtocol: 'USB_PD_3_0', verifiedMaxPowerW: 60 },
              recommendations: [{ findingCode: 'DEVICE_OFFLINE', title: 'Controller Is Offline' }],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (target.endsWith('/diagnostics/run') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              deviceId: 'dev-m19',
              overallStatus: 'HEALTHY',
              latestRunId: 'run-mob-1',
            },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(JSON.stringify({ success: true, data: {} }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    vi.stubGlobal('fetch', fetchMock);
    const client = new SmartSwitchHttpClient({
      baseUrl: 'https://api.example.test',
      getAccessToken: () => 'synthetic-mobile-jwt',
    });
    const monitoring = createMonitoringService(client);

    // 45. Offline failure propagates cleanly
    const offlineAttempt = await monitoring.getDeviceDiagnosticsOverview('dev-m19');
    expect(offlineAttempt.ok).toBe(false);

    // 44 & 46. Network recovers -> overview loads + explicit run succeeds
    simulateOffline = false;
    const retryOverview = await monitoring.getDeviceDiagnosticsOverview('dev-m19');
    expect(retryOverview.ok).toBe(true);
    if (retryOverview.ok) {
      expect(retryOverview.data.overallStatus).toBe('DEGRADED');
      expect(retryOverview.data.recommendations[0]?.findingCode).toBe('DEVICE_OFFLINE');
    }

    const explicitRun = await monitoring.runDeviceDiagnostics('dev-m19', {
      runType: 'MANUAL',
      idempotencyKey: 'mob-retry-0001',
    });
    expect(explicitRun.ok).toBe(true);
    if (explicitRun.ok) {
      expect(explicitRun.data.latestRunId).toBe('run-mob-1');
    }
  });
});
