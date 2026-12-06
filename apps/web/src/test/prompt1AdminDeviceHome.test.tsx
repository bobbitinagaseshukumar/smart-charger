import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

describe('Prompt 1/3 — Admin Login Redesign, Device Connection Home & 3D Experience', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    webServices.websocket.disconnect();
    vi.spyOn(webServices.websocket, 'connect').mockResolvedValue(undefined);
    window.localStorage.clear();
    window.sessionStorage.clear();
    cleanup();
  });

  it('navigates admin after login to redesigned Connect Your Smart Switch Home with Dashboard highlighted', async () => {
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
                accessToken: 'admin-jwt-1',
                refreshToken: 'admin-ref-1',
                otpVerified: true,
                user: {
                  id: 'adm-u-1',
                  fullName: 'Chief Admin',
                  email: 'admin@smartswitch.test',
                  timezone: 'Asia/Calcutta',
                },
                admin: {
                  userId: 'adm-u-1',
                  email: 'admin@smartswitch.test',
                  fullName: 'Chief Admin',
                  role: 'super_admin',
                  roleLabel: 'Super Admin',
                  permissions: ['users:read', 'devices:read', 'charging:read', 'settings:read', 'audit:read'],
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
                totalDevices: 0,
                connectedDevices: 0,
                activeChargingDevices: 0,
                unreadNotifications: 0,
                devices: [],
                recentActivity: [],
              },
            }),
          };
        }
        if (url.includes('/api/notifications')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ success: true, data: { items: [], unreadCount: 0 } }),
          };
        }
        return { ok: true, status: 200, json: async () => ({ success: true, data: [] }) };
      })
    );

    renderAt('/admin/login');
    expect(screen.getByRole('heading', { name: /SMART SWITCH Admin Portal/i })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Administrator Email/i), {
      target: { value: 'admin@smartswitch.test' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'StrongAdmin#2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Verify & Enter Admin Portal/i }));

    // Opens directly to redesigned Connection-First Smart Switch Home (not old Platform Administration overview)
    expect(await screen.findByRole('heading', { level: 1, name: /Connect Your Smart Switch/i })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Platform Administration/i })).not.toBeInTheDocument();

    // Home sidebar nav item is highlighted as active destination; Dashboard is separate and NOT highlighted
    const homeNav = screen.getByRole('link', { name: /^Home$/i });
    const dashNav = screen.getByRole('link', { name: /^Dashboard$/i });
    expect(homeNav).toHaveAttribute('aria-current', 'page');
    expect(dashNav).not.toHaveAttribute('aria-current', 'page');

    // Wi-Fi and Bluetooth pairing controls + Connect Device are clearly displayed
    expect(screen.getByRole('button', { name: /Connect Device/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Wi-Fi Connection/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Bluetooth Connection/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Check Connection/i })).toBeInTheDocument();

    // Test Wi-Fi failure -> validation message & Bluetooth mode switching
    fireEvent.click(screen.getByRole('button', { name: /Pair via Wi-Fi/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/device identifier/i);

    fireEvent.click(screen.getByRole('button', { name: /Bluetooth Connection/i }));
    expect(screen.getByRole('button', { name: /Search Bluetooth Devices/i })).toBeInTheDocument();
  });

  it('transitions connected screen cleanly, shows Unavailable when sensors missing, guards Target without telemetry, and supports timer + ON/OFF confirmation', async () => {
    let deviceRelay: 'OFF' | 'ON' = 'OFF';
    let deviceOnline = true;
    let remainingDurationSec: number | null = null;
    let durationStatus = 'NONE';
    let targetBatteryPct: number | null = null;
    let batterySource: string = 'UNAVAILABLE';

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
                accessToken: 'admin-jwt-2',
                refreshToken: 'admin-ref-2',
                otpVerified: true,
                user: { id: 'adm-u-2', fullName: 'Admin Two', email: 'admin2@example.com', timezone: 'UTC' },
                admin: {
                  userId: 'adm-u-2',
                  email: 'admin2@example.com',
                  fullName: 'Admin Two',
                  role: 'super_admin',
                  roleLabel: 'Super Admin',
                  permissions: ['users:read', 'devices:read', 'charging:read', 'settings:read'],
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
                    id: 'dev-100',
                    publicDeviceId: 'sw_lab_01',
                    name: 'Lab Bench Charger',
                    model: 'SS-PRO-1',
                    firmwareRevision: '1.2.0',
                    isOnline: deviceOnline,
                    transport: 'CLOUD',
                    relayState: deviceRelay,
                    activeMode: 'AUTO_SOC',
                    latestBatteryPercent: targetBatteryPct,
                    latestBatterySource: batterySource,
                    batteryTelemetryIsStale: false,
                    remainingDurationSec,
                    durationStatus,
                    liveElectrical: null,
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
              data: { mode: 'AUTO_SOC', startPercent: 20, stopPercent: 80, durationMinutes: 60, autoRevertToAuto: true, maxContinuousOnSec: 43200 },
            }),
          };
        }
        if (url.endsWith('/automation') && method === 'PUT') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: { mode: 'AUTO_SOC', startPercent: 20, stopPercent: 90, durationMinutes: 60, autoRevertToAuto: true, maxContinuousOnSec: 43200 },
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
                safetyLocked: false,
                telemetry: { percentage: targetBatteryPct, sourceCategory: batterySource, freshness: targetBatteryPct !== null ? 'FRESH' : 'STALE', reportedAt: null },
                duration: { remainingSeconds: remainingDurationSec, status: durationStatus, expiresAt: null },
              },
            }),
          };
        }
        if (url.includes('/charging/on')) {
          deviceRelay = 'ON';
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: { status: 'CONFIRMED', message: 'Hardware confirmed charging ON.' },
            }),
          };
        }
        if (url.includes('/charging/duration') && method === 'POST') {
          remainingDurationSec = 1800;
          durationStatus = 'ACTIVE';
          return { ok: true, status: 200, json: async () => ({ success: true, data: { active: true } }) };
        }
        if (url.includes('/charging/duration') && method === 'DELETE') {
          remainingDurationSec = 0;
          durationStatus = 'CANCELLED';
          return { ok: true, status: 200, json: async () => ({ success: true, data: { cancelled: true } }) };
        }
        if (url.includes('/api/notifications/critical-alerts')) {
          return { ok: true, status: 200, json: async () => ({ success: true, data: [] }) };
        }
        if (url.includes('/api/notifications')) {
          return { ok: true, status: 200, json: async () => ({ success: true, data: { items: [], unreadCount: 0 } }) };
        }
        return { ok: true, status: 200, json: async () => ({ success: true, data: [] }) };
      })
    );

    renderAt('/admin/login');
    fireEvent.change(screen.getByLabelText(/Administrator Email/i), { target: { value: 'admin2@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'StrongAdmin#2026' } });
    fireEvent.click(screen.getByRole('button', { name: /Verify & Enter Admin Portal/i }));

    // Connected charging control view renders
    expect(await screen.findByRole('heading', { name: /Lab Bench Charger/i })).toBeInTheDocument();
    expect(screen.getByText('Device Connected')).toBeInTheDocument();
    expect(screen.getByText('Charging OFF')).toBeInTheDocument();

    // Unavailable telemetry shown honestly without invention
    expect(screen.getAllByText('Unavailable').length).toBeGreaterThanOrEqual(4);
    expect(screen.getByText(/No valid target-device battery percentage telemetry is available/i)).toBeInTheDocument();

    // Charging Target buttons stay disabled without genuine target telemetry
    expect(screen.getByRole('button', { name: 'Target 80%' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Target 90%' })).toBeDisabled();

    // Trigger ON command and verify confirmed transition
    fireEvent.click(screen.getByRole('button', { name: /Turn charging ON/i }));
    expect(await screen.findByText(/Charging ON \(Confirmed\)/i)).toBeInTheDocument();

    // Start and cancel charging timer
    fireEvent.click(screen.getByRole('button', { name: '30m' }));
    fireEvent.click(screen.getByRole('button', { name: /Start 30m Timer/i }));
    expect(await screen.findByRole('button', { name: /Cancel Timer/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Cancel Timer/i }));
    expect(await screen.findByText(/Status: CANCELLED/i)).toBeInTheDocument();

    // Simulate genuine target battery telemetry arriving & refresh -> Target 90% enables and saves
    targetBatteryPct = 62;
    batterySource = 'OS_INTEGRATION';
    fireEvent.click(screen.getByRole('button', { name: /^Refresh$/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Target 90%' })).toBeEnabled();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Target 90%' }));
    fireEvent.click(screen.getByRole('button', { name: /Save Target Rule/i }));
    expect(await screen.findByText(/Charging target saved: stop at 90%/i)).toBeInTheDocument();

    // Simulate device disconnect -> immediately falls back to Connect Your Smart Switch screen
    deviceOnline = false;
    fireEvent.click(screen.getByRole('button', { name: /^Refresh$/i }));
    expect(await screen.findByRole('heading', { level: 1, name: /Connect Your Smart Switch/i })).toBeInTheDocument();
  });

  it('never allows unauthenticated user into protected admin dashboard and handles pending ACK state without displaying ON prematurely', async () => {
    renderAt('/admin/dashboard');
    expect(screen.getByRole('heading', { name: /SMART SWITCH Admin Portal/i })).toBeInTheDocument();
    cleanup();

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
                accessToken: 'admin-jwt-3',
                refreshToken: 'admin-ref-3',
                otpVerified: true,
                user: { id: 'a-1', email: 'admin@example.com', fullName: 'Admin', timezone: 'UTC' },
                admin: {
                  userId: 'a-1',
                  email: 'admin@example.com',
                  fullName: 'Admin',
                  role: 'super_admin',
                  roleLabel: 'Super Admin',
                  permissions: ['users:read', 'devices:read', 'charging:read', 'settings:read'],
                  isActive: true,
                  source: 'database',
                },
              },
            }),
          };
        }
        if (url.includes('/api/admin/session')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                userId: 'a-1',
                email: 'admin@example.com',
                fullName: 'Admin',
                role: 'super_admin',
                roleLabel: 'Super Admin',
                permissions: ['users:read', 'devices:read', 'charging:read', 'settings:read'],
                isActive: true,
                source: 'database',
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
                    id: 'dev-pending',
                    publicDeviceId: 'sw_pend',
                    name: 'Pending Switch',
                    model: 'SS-1',
                    firmwareRevision: '1.0.0',
                    isOnline: true,
                    transport: 'CLOUD',
                    relayState: 'OFF',
                    activeMode: 'MANUAL_OFF',
                    latestBatteryPercent: null,
                    latestBatterySource: 'UNAVAILABLE',
                    batteryTelemetryIsStale: false,
                    remainingDurationSec: null,
                    durationStatus: 'NONE',
                    liveElectrical: null,
                  },
                ],
                recentActivity: [],
              },
            }),
          };
        }
        if (url.includes('/charging/on')) {
          return {
            ok: true,
            status: 202,
            json: async () => ({
              success: true,
              data: { status: 'AWAITING_ACK', message: 'Awaiting hardware confirmation ACK.' },
            }),
          };
        }
        if (url.includes('/api/notifications/critical-alerts')) {
          return { ok: true, status: 200, json: async () => ({ success: true, data: [] }) };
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

    expect(await screen.findByRole('heading', { name: /Pending Switch/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Turn charging ON/i }));
    expect(await screen.findByText(/Switch: WAITING FOR DEVICE CONFIRMATION/i)).toBeInTheDocument();
    // Never shows ON prematurely while hardware relay remains OFF
    expect(screen.getAllByText('Not Charging').length).toBeGreaterThan(0);
  });
});
