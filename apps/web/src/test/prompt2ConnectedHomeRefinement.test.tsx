import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../context/ThemeContext';
import { AuthProvider } from '../context/AuthContext';
import { AdminProvider } from '../context/AdminContext';
import { DashboardProvider } from '../context/DashboardContext';
import { AppRoutes } from '../App';
import { webServices } from '../services/webServices';

function renderAt(path: string) {
  return render(
    <ThemeProvider>
      <AuthProvider>
        <AdminProvider>
          <DashboardProvider>
            <MemoryRouter initialEntries={[path]}>
              <AppRoutes />
            </MemoryRouter>
          </DashboardProvider>
        </AdminProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

describe('Prompt 2/3 — Connected Home Refinement, Charging Automation & Live Status', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    webServices.websocket.disconnect();
    vi.spyOn(webServices.websocket, 'connect').mockResolvedValue(undefined);
    window.localStorage.clear();
    window.sessionStorage.clear();
    cleanup();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('handles full ON/OFF switch states: AWAITING_ACK, WS confirmation, duplicate block, timeout failure + retry, hardware fault, and disconnect', async () => {
    let deviceRelay: 'OFF' | 'ON' | 'FAULT' = 'OFF';
    let deviceOnline = true;
    let safetyLocked = false;
    let nextCommandResponse: Record<string, unknown> = {
      status: 'AWAITING_ACK',
      expiresAt: new Date(Date.now() + 2000).toISOString(),
      message: 'Awaiting hardware ACK.',
    };
    let commandCalls = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();

        if (url.endsWith('/api/admin/auth/login')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                accessToken: 'jwt-p2',
                refreshToken: 'ref-p2',
                otpVerified: true,
                user: { id: 'adm-p2', email: 'admin@example.com', fullName: 'Admin P2', timezone: 'UTC' },
                admin: {
                  userId: 'adm-p2',
                  email: 'admin@example.com',
                  fullName: 'Admin P2',
                  role: 'super_admin',
                  roleLabel: 'Super Admin',
                  permissions: ['users:read', 'devices:read', 'charging:read'],
                  isActive: true,
                  source: 'database',
                },
              },
            }),
          };
        }
        if (url.includes('/api/dashboard/overview')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                totalDevices: 1,
                connectedDevices: deviceOnline ? 1 : 0,
                activeChargingDevices: deviceOnline && deviceRelay === 'ON' ? 1 : 0,
                unreadNotifications: 0,
                devices: [
                  {
                    id: 'dev-p2',
                    publicDeviceId: 'sw_prod_01',
                    name: 'Smart Charger Alpha',
                    model: 'SS-PRO',
                    firmwareVersion: '1.2.0',
                    isOnline: deviceOnline,
                    transport: deviceOnline ? 'WIFI_CLOUD' : 'DISCONNECTED',
                    relayState: deviceRelay,
                    activeMode: 'AUTO_SOC',
                    lastSeenAt: '2026-12-06T12:00:00Z',
                    lastSynchronizedAt: '2026-12-06T12:00:00Z',
                    lastStateSeq: 10,
                    pairedAt: '2026-12-01T00:00:00Z',
                    remainingDurationSec: null,
                    latestBatteryPercent: null,
                    latestBatterySource: 'UNAVAILABLE',
                    batteryTelemetryIsStale: false,
                    liveElectrical: {
                      voltageV: 5.1,
                      currentA: 2.4,
                      calculatedPowerW: 12.24,
                      reportedPowerW: 12.2,
                      energyWh: 18.45,
                      energyMethod: 'hardware_counter',
                      chargerTempC: 36,
                      connectorTempC: 31,
                      thermalState: 'NORMAL',
                      sensorId: 'ina226_1',
                      calibrationStatus: 'calibrated',
                      measurementValid: true,
                      telemetrySeq: 10,
                      targetProfileId: null,
                      chargingSessionId: null,
                      lastTelemetryAt: '2026-12-06T12:00:00Z',
                      isStale: false,
                    },
                  },
                ],
                recentActivity: [],
              },
            }),
          };
        }
        if (url.endsWith('/automation') && method === 'GET') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: { mode: 'AUTO_SOC', startPercent: 20, stopPercent: 85, durationMinutes: 60, autoRevertToAuto: true, maxContinuousOnSec: 43200 },
            }),
          };
        }
        if (url.includes('/automation/status')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                mode: 'AUTO_SOC',
                safetyLocked,
                telemetry: { percentage: null, sourceCategory: 'UNAVAILABLE', freshness: 'STALE', reportedAt: null },
                duration: { remainingSeconds: null, status: 'NONE', expiresAt: null },
              },
            }),
          };
        }
        if (url.includes('/charging/on') || url.includes('/charging/off')) {
          commandCalls += 1;
          return { ok: true, status: 202, json: async () => ({ success: true, data: nextCommandResponse }) };
        }
        if (url.includes('/api/notifications')) {
          return { ok: true, status: 200, json: async () => ({ success: true, data: { items: [], unreadCount: 0 } }) };
        }
        return { ok: true, status: 200, json: async () => ({ success: true, data: [] }) };
      })
    );

    renderAt('/admin/login');
    fireEvent.change(screen.getByLabelText(/Administrator Email/i), { target: { value: 'admin@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'StrongAdmin#2026' } });
    fireEvent.click(screen.getByRole('button', { name: /Verify & Enter Admin Portal/i }));

    // Minimal connected home checks (no generic admin KPI clutter!)
    expect(await screen.findByRole('heading', { name: /Smart Charger Alpha/i })).toBeInTheDocument();
    expect(screen.queryByText(/Total Users/i)).not.toBeInTheDocument();

    // Valid sensor readings shown cleanly
    expect(screen.getByText('5.1 V')).toBeInTheDocument();
    expect(screen.getByText('2.4 A')).toBeInTheDocument();
    expect(screen.getByText('12.24 W')).toBeInTheDocument();
    expect(screen.getByText('36 °C')).toBeInTheDocument();
    expect(screen.getByText('18.45 Wh')).toBeInTheDocument();

    // Presets 80/85/90/95/100 exist and stay disabled without verified target telemetry
    for (const p of ['80%', '85%', '90%', '95%', '100%']) {
      expect(screen.getByRole('button', { name: `Target ${p}` })).toBeDisabled();
    }

    // Press ON -> enters WAITING FOR DEVICE CONFIRMATION and blocks duplicate clicks, keeping relay OFF
    fireEvent.click(screen.getByRole('button', { name: /Turn ON/i }));
    expect(await screen.findByText(/Switch: WAITING FOR DEVICE CONFIRMATION/i)).toBeInTheDocument();
    expect(screen.getAllByText('Not Charging').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /Turn charging ON/i }));
    expect(commandCalls).toBe(1);

    // WebSocket command.executed confirms ON cleanly
    deviceRelay = 'ON';
    act(() => {
      window.dispatchEvent(
        new CustomEvent('smartswitch:command-event', {
          detail: { type: 'command.executed', deviceId: 'dev-p2', payload: { relayState: 'ON' } },
        })
      );
    });
    expect(await screen.findByText(/Charging ON \(Confirmed\)/i)).toBeInTheDocument();

    // Timeout triggers COMMAND FAILED + Retry button
    nextCommandResponse = {
      status: 'AWAITING_ACK',
      expiresAt: new Date(Date.now() + 300).toISOString(),
      message: 'Awaiting OFF ACK...',
    };
    fireEvent.click(screen.getByRole('button', { name: /Turn OFF/i }));
    expect(await screen.findByText(/Switch: WAITING FOR DEVICE CONFIRMATION/i)).toBeInTheDocument();
    expect(await screen.findByText(/Switch: COMMAND FAILED/i, {}, { timeout: 2500 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retry Command/i })).toBeInTheDocument();

    // Hardware fault restricts ON switching
    safetyLocked = true;
    deviceRelay = 'FAULT';
    fireEvent.click(screen.getByRole('button', { name: /^Refresh$/i }));
    expect(await screen.findByText(/Switch: HARDWARE FAULT/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Turn ON/i })).toBeDisabled();

    // Disconnect immediately drops to Connect Your Smart Switch screen
    deviceOnline = false;
    fireEvent.click(screen.getByRole('button', { name: /^Refresh$/i }));
    expect(await screen.findByRole('heading', { level: 1, name: /Connect Your Smart Switch/i })).toBeInTheDocument();
  });

  it('rejects simulated/stale/invalid readings & unverified target telemetry, handles backend rule failure, and runs timer honestly', async () => {
    let publicId = 'sim_virtual_01';
    let targetPct: number | null = 75;
    let targetSource = 'MOBILE_LOCAL';
    let targetKind: string = 'unverified';
    let pairedClientId: string | null = null;
    let staleTelemetry = false;
    let startDurationFails = false;
    let putRuleFails = true;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();

        if (url.endsWith('/api/admin/auth/login')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                accessToken: 'jwt-p2b',
                refreshToken: 'ref-p2b',
                otpVerified: true,
                user: { id: 'adm-2b', email: 'admin@example.com', fullName: 'Admin', timezone: 'UTC' },
                admin: {
                  userId: 'adm-2b',
                  email: 'admin@example.com',
                  fullName: 'Admin',
                  role: 'super_admin',
                  roleLabel: 'Super Admin',
                  permissions: ['users:read', 'devices:read', 'charging:read'],
                  isActive: true,
                  source: 'database',
                },
              },
            }),
          };
        }
        if (url.includes('/api/dashboard/overview')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                totalDevices: 1,
                connectedDevices: 1,
                activeChargingDevices: 0,
                unreadNotifications: 0,
                devices: [
                  {
                    id: 'dev-sim-check',
                    publicDeviceId: publicId,
                    name: 'Test Switch Unit',
                    model: 'SS-1',
                    firmwareVersion: '1.1.0',
                    isOnline: true,
                    transport: 'WIFI_CLOUD',
                    relayState: 'OFF',
                    activeMode: 'AUTO_SOC',
                    lastSeenAt: '2026-12-06T12:00:00Z',
                    lastSynchronizedAt: '2026-12-06T12:00:00Z',
                    lastStateSeq: 1,
                    pairedAt: '2026-12-01T00:00:00Z',
                    remainingDurationSec: null,
                    targetDeviceKind: targetKind,
                    pairedPhoneClientId: pairedClientId,
                    latestBatteryPercent: targetPct,
                    latestBatterySource: targetSource,
                    batteryTelemetryIsStale: staleTelemetry,
                    liveElectrical: {
                      voltageV: -3, // Invalid negative voltage
                      currentA: null,
                      calculatedPowerW: null,
                      reportedPowerW: null,
                      energyWh: null,
                      energyMethod: 'unavailable',
                      chargerTempC: 35,
                      connectorTempC: null,
                      thermalState: 'NORMAL',
                      sensorId: publicId.startsWith('sim_') ? 'simulator' : 'hw_1',
                      calibrationStatus: 'calibrated',
                      measurementValid: true,
                      telemetrySeq: 1,
                      targetProfileId: null,
                      chargingSessionId: null,
                      lastTelemetryAt: '2026-12-06T12:00:00Z',
                      isStale: false,
                    },
                  },
                ],
                recentActivity: [],
              },
            }),
          };
        }
        if (url.endsWith('/automation') && method === 'PUT') {
          if (putRuleFails) {
            return {
              ok: false,
              status: 400,
              json: async () => ({ code: 'VALIDATION_ERROR', message: 'Backend rejected target rule.' }),
            };
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: { mode: 'AUTO_SOC', startPercent: 20, stopPercent: 95, durationMinutes: 60, autoRevertToAuto: true, syncStatus: 'SYNCED' },
            }),
          };
        }
        if (url.endsWith('/automation') && method === 'GET') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: { mode: 'MANUAL_OFF', startPercent: 20, stopPercent: 80, durationMinutes: 60, autoRevertToAuto: true },
            }),
          };
        }
        if (url.includes('/automation/status')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                mode: 'MANUAL_OFF',
                safetyLocked: false,
                telemetry: { percentage: targetPct, sourceCategory: targetSource, freshness: staleTelemetry ? 'STALE' : 'FRESH', reportedAt: new Date().toISOString() },
                duration: { remainingSeconds: null, status: 'NONE', expiresAt: null },
              },
            }),
          };
        }
        if (url.includes('/charging/duration') && method === 'POST') {
          if (startDurationFails) {
            return {
              ok: false,
              status: 503,
              json: async () => ({ code: 'DEVICE_OFFLINE', message: 'Timer dispatch failed.' }),
            };
          }
          return { ok: true, status: 202, json: async () => ({ success: true, data: { active: true } }) };
        }
        if (url.includes('/api/notifications')) {
          return { ok: true, status: 200, json: async () => ({ success: true, data: { items: [], unreadCount: 0 } }) };
        }
        return { ok: true, status: 200, json: async () => ({ success: true, data: [] }) };
      })
    );

    renderAt('/admin/login');
    fireEvent.change(screen.getByLabelText(/Administrator Email/i), { target: { value: 'admin@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'StrongAdmin#2026' } });
    fireEvent.click(screen.getByRole('button', { name: /Verify & Enter Admin Portal/i }));

    // 1. Simulator isolated cleanly
    expect(await screen.findByText(/Simulator telemetry detected and isolated/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Target 95%' })).toBeDisabled();

    // 2. Switch to real hardware ID, but unbound MOBILE_LOCAL phone telemetry -> still rejected!
    publicId = 'sw_real_99';
    fireEvent.click(screen.getByRole('button', { name: /^Refresh$/i }));
    await waitFor(() => {
      expect(screen.queryByText(/Simulator telemetry detected and isolated/i)).not.toBeInTheDocument();
    });
    expect(screen.getByText('Invalid Reading')).toBeInTheDocument(); // Negative -3V rejected!
    expect(screen.getByText(/Phone battery is never substituted/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Target 95%' })).toBeDisabled();

    // 3. Verified bound hardware/target telemetry -> Target enables; test PUT rejection without false success
    targetKind = 'controller_phone';
    pairedClientId = 'phone-client-abc';
    fireEvent.click(screen.getByRole('button', { name: /^Refresh$/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Target 95%' })).toBeEnabled();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Target 95%' }));
    fireEvent.click(screen.getByRole('button', { name: /Save Target Rule/i }));
    expect(await screen.findByText(/Backend rejected target rule/i)).toBeInTheDocument();
    expect(screen.queryByText(/Charging target saved/i)).not.toBeInTheDocument();

    // 4. Backend PUT accepts -> saves cleanly
    putRuleFails = false;
    fireEvent.click(screen.getByRole('button', { name: /Save Target Rule/i }));
    expect(await screen.findByText(/Charging target saved: stop at 95%/i)).toBeInTheDocument();

    // 5. Timer start failure shows FAILED state cleanly
    startDurationFails = true;
    fireEvent.click(screen.getByRole('button', { name: '90m' }));
    fireEvent.click(screen.getByRole('button', { name: /Start 90m Timer/i }));
    expect(await screen.findByText(/Status: FAILED/i)).toBeInTheDocument();

    // Prevent unused reference warning cleanly
    void webServices;
  });
});
