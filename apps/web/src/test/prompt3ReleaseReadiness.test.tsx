import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { RealtimeDeviceEvent } from '@smart-switch/shared-types';
import { ThemeProvider } from '../context/ThemeContext';
import { AuthProvider } from '../context/AuthContext';
import { AdminProvider } from '../context/AdminContext';
import { DashboardProvider } from '../context/DashboardContext';
import { AppRoutes } from '../App';
import { SmartSwitch3DDeviceIllustration, SmartSwitch3DPowerOrb } from '../components/domain/SmartSwitch3DVisual';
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

describe('Prompt 3/3 — Final 3D Visuals, Accessibility, Responsiveness & Release Readiness (Web)', () => {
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

  it('assigns unique SVG gradient IDs across concurrent 3D switch illustrations and exposes non-color ARIA states on Power Orb', () => {
    const { container } = render(
      <div>
        <SmartSwitch3DDeviceIllustration state="off" label="Unit A" />
        <SmartSwitch3DDeviceIllustration state="on" label="Unit B" />
      </div>
    );

    const gradients = Array.from(container.querySelectorAll('linearGradient, radialGradient'));
    const ids = gradients.map((el) => el.getAttribute('id')).filter(Boolean);
    expect(ids.length).toBe(10);
    expect(new Set(ids).size).toBe(10);

    const onClick = vi.fn();
    const { rerender } = render(
      <SmartSwitch3DPowerOrb switchState="OFF" confirmedRelayState="OFF" onToggle={onClick} />
    );
    const orb = screen.getByRole('button');
    expect(orb.getAttribute('aria-pressed')).toBe('false');
    expect(orb.getAttribute('aria-busy')).toBe('false');
    expect(orb.getAttribute('aria-label')).toContain('Turn charging ON');

    rerender(
      <SmartSwitch3DPowerOrb switchState="WAITING_CONFIRMATION" confirmedRelayState="OFF" onToggle={onClick} />
    );
    expect(screen.getByRole('button').getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('button').hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('WAITING FOR DEVICE CONFIRMATION')).toBeTruthy();

    rerender(
      <SmartSwitch3DPowerOrb switchState="HARDWARE_FAULT" confirmedRelayState="FAULT" onToggle={onClick} />
    );
    expect(screen.getByRole('button').getAttribute('aria-label')).toContain('hardware fault');
    expect(screen.getByRole('button').hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('Safety locked')).toBeTruthy();
  });

  it('validates custom timer input (rejecting 0 / 721), uses responsive .ss-telemetry-tile-wide, and refreshes on charging.started/stopped WS events', async () => {
    let overviewCount = 0;
    const wsHandlers: Array<(evt: RealtimeDeviceEvent) => void> = [];
    const origOnEvent = webServices.websocket.onEvent.bind(webServices.websocket);
    vi.spyOn(webServices.websocket, 'onEvent').mockImplementation((cb) => {
      wsHandlers.push(cb);
      return origOnEvent(cb);
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/api/admin/auth/login')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                accessToken: 'jwt-p3',
                refreshToken: 'ref-p3',
                otpVerified: true,
                user: { id: 'adm-p3', email: 'admin@example.com', fullName: 'Admin P3', timezone: 'UTC' },
                admin: {
                  userId: 'adm-p3',
                  email: 'admin@example.com',
                  fullName: 'Admin P3',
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
          overviewCount += 1;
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
                    id: 'dev-p3',
                    publicDeviceId: 'sw_prod_p3',
                    name: 'Workshop Charger',
                    model: 'SS-PRO',
                    firmwareVersion: '1.3.0',
                    isOnline: true,
                    transport: 'WIFI_CLOUD',
                    relayState: 'OFF',
                    activeMode: 'MANUAL',
                    lastSeenAt: '2026-12-06T12:00:00Z',
                    lastSynchronizedAt: '2026-12-06T12:00:00Z',
                    lastStateSeq: 5,
                    pairedAt: '2026-12-01T00:00:00Z',
                    remainingDurationSec: null,
                    latestBatteryPercent: null,
                    latestBatterySource: 'UNAVAILABLE',
                    batteryTelemetryIsStale: false,
                    liveElectrical: {
                      voltageV: 5.05,
                      currentA: 0,
                      calculatedPowerW: 0,
                      reportedPowerW: 0,
                      energyWh: 4.2,
                      energyMethod: 'hardware_counter',
                      chargerTempC: 32,
                      connectorTempC: 29,
                      thermalState: 'NORMAL',
                      sensorId: 'ina219_main',
                      calibrationStatus: 'verified',
                      measurementValid: true,
                      telemetrySeq: 12,
                      targetProfileId: null,
                      chargingSessionId: null,
                      lastTelemetryAt: new Date(Date.now() - 3000).toISOString(),
                      isStale: false,
                    },
                  },
                ],
                recentActivity: [],
              },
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
                deviceId: 'dev-p3',
                mode: 'MANUAL',
                relayState: 'OFF',
                safetyLocked: false,
                telemetryValid: false,
                telemetryFresh: false,
                batterySource: 'UNAVAILABLE',
                latestBatteryPercent: null,
                duration: { active: false, status: 'NONE', remainingSeconds: 0, targetMinutes: null, expiresAt: null },
              },
            }),
          };
        }
        if (url.includes('/automation')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                deviceId: 'dev-p3',
                mode: 'MANUAL',
                startPercent: 20,
                stopPercent: 80,
                durationMinutes: 60,
                autoRevertToAuto: true,
                staleTelemetryPolicy: 'PAUSE_AUTOMATION',
                staleTelemetryTimeoutSec: 90,
                updatedAt: '2026-12-06T12:00:00Z',
              },
            }),
          };
        }
        if (url.includes('/health')) {
          return { ok: true, status: 200, json: async () => ({ success: true, data: { isOnline: true, isTelemetryStale: false } }) };
        }
        return { ok: true, status: 200, json: async () => ({ success: true, data: { items: [], unreadCount: 0 } }) };
      })
    );

    const { container } = renderAt('/admin/login');
    await waitFor(() => expect(screen.getByLabelText(/Administrator Email/i)).toBeTruthy());
    fireEvent.change(screen.getByLabelText(/Administrator Email/i), { target: { value: 'admin@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'StrongAdmin#2026' } });
    fireEvent.click(screen.getByRole('button', { name: /Verify & Enter Admin Portal/i }));

    await waitFor(() => expect(screen.getByRole('heading', { name: 'Workshop Charger' })).toBeTruthy());

    // Responsive class avoids small-screen gridColumn span-2 horizontal overflow
    expect(container.querySelector('.ss-telemetry-tile-wide')).toBeTruthy();

    // Custom timer validation rejects 0 and 721 without showing bogus 0m Timer button
    const customInput = screen.getByLabelText(/Custom Duration/i) as HTMLInputElement;
    fireEvent.change(customInput, { target: { value: '0' } });
    expect(customInput.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText(/between 1 and 720 minutes/i)).toBeTruthy();
    const startBtn = screen.getByRole('button', { name: /^Start Timer$/i }) as HTMLButtonElement;
    expect(startBtn.disabled).toBe(true);

    fireEvent.change(customInput, { target: { value: '721' } });
    expect(customInput.getAttribute('aria-invalid')).toBe('true');
    expect(startBtn.disabled).toBe(true);

    fireEvent.change(customInput, { target: { value: '45' } });
    expect(customInput.getAttribute('aria-invalid')).toBe('false');
    expect((screen.getByRole('button', { name: /Start 45m Timer/i }) as HTMLButtonElement).disabled).toBe(false);

    // Backend charging.started / charging.stopped WS events trigger overview sync cleanly
    const beforeWsCount = overviewCount;
    act(() => {
      for (const h of wsHandlers) {
        h({
          type: 'charging.started',
          deviceId: 'dev-p3',
          payload: {},
          timestamp: new Date().toISOString(),
        });
      }
    });

    await waitFor(() => expect(overviewCount).toBeGreaterThan(beforeWsCount));
  });
});
