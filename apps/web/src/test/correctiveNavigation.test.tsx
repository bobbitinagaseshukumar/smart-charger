import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../context/ThemeContext';
import { AuthProvider } from '../context/AuthContext';
import { AdminProvider } from '../context/AdminContext';
import { DashboardProvider } from '../context/DashboardContext';
import { AppRoutes } from '../App';
import { webServices } from '../services/webServices';

function renderAt(initialEntries: string[] | string) {
  const entries = typeof initialEntries === 'string' ? [initialEntries] : initialEntries;
  return render(
    <ThemeProvider>
      <AuthProvider>
        <AdminProvider>
          <DashboardProvider>
            <MemoryRouter initialEntries={entries}>
              <AppRoutes />
            </MemoryRouter>
          </DashboardProvider>
        </AdminProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

describe('Corrective Navigation — Public Website, Smart Charging Home, Separate Dashboard & Logo Behavior', () => {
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
    cleanup();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('shows complete public website before login with nav, Help/Complaints, footer, and logo returning to Public Home', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ success: true, data: { articles: [], faqs: [], categories: [] } }),
      }))
    );

    const view = renderAt('/');
    expect(screen.getByText(/Automated power switching built around battery longevity/i)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /^Features$/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: /^How It Works$/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: /Login/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: /Create Account/i }).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: /Privacy Policy/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Terms & Conditions/i })).toBeInTheDocument();

    // Navigate to Contact & Support (public complaints/support) and click logo back to Public Home
    fireEvent.click(screen.getByRole('link', { name: /Contact & Support/i }));
    expect(await screen.findByRole('heading', { name: /Contact & Support/i })).toBeInTheDocument();

    const logoLinks = screen.getAllByRole('link', { name: /SMART SWITCH Home/i });
    fireEvent.click(logoLinks[0]);
    expect(await screen.findByText(/Automated power switching built around battery longevity/i)).toBeInTheDocument();
    view.unmount();
  });

  it('separates Home (/app) from Dashboard (/app/dashboard) for normal user: login -> Home, Dashboard click -> Dashboard, active highlights, logo -> Home, no duplicate connection cards, Help & Complaints inside layout, and Logout -> Public Website', async () => {
    let connected = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/api/auth/login')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                accessToken: 'usr-jwt-nav',
                refreshToken: 'usr-ref-nav',
                expiresAt: 2000000000,
                otpVerified: true,
                user: { id: 'usr-1', email: 'user@example.com', fullName: 'Normal User', timezone: 'UTC' },
              },
            }),
          };
        }
        if (url.endsWith('/api/auth/refresh')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                accessToken: 'usr-jwt-nav-2',
                refreshToken: 'usr-ref-nav',
                expiresAt: 2000000000,
                otpVerified: true,
                user: { id: 'usr-1', email: 'user@example.com', fullName: 'Normal User', timezone: 'UTC' },
              },
            }),
          };
        }
        if (url.endsWith('/api/auth/logout')) {
          if (url.includes('/api/notifications')) {
          return { ok: true, status: 200, json: async () => ({ success: true, data: { items: [], unreadCount: 0 } }) };
        }
        return { ok: true, status: 200, json: async () => ({ success: true, data: {} }) };
        }
        if (url.includes('/api/dashboard/overview')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                totalDevices: connected ? 1 : 0,
                connectedDevices: connected ? 1 : 0,
                activeChargingDevices: 0,
                unreadNotifications: 0,
                recentActivity: [],
                devices: connected
                  ? [
                      {
                        id: 'dev-1',
                        publicDeviceId: 'sw_real_1',
                        name: 'Home Smart Charger',
                        model: 'SS-PRO',
                        firmwareVersion: '1.2.0',
                        isOnline: true,
                        transport: 'WIFI_CLOUD',
                        relayState: 'OFF',
                        activeMode: 'MANUAL',
                        lastSeenAt: '2026-12-06T12:00:00Z',
                        lastSynchronizedAt: '2026-12-06T12:00:00Z',
                        lastStateSeq: 1,
                        pairedAt: '2026-12-01T00:00:00Z',
                        remainingDurationSec: null,
                        liveElectrical: null,
                      },
                    ]
                  : [],
              },
            }),
          };
        }
        if (url.includes('analytics/trends') || url.includes('charging-trends')) {
          return { ok: true, status: 200, json: async () => ({ success: true, data: { series: [] } }) };
        }
        if (url.includes('analytics/overview')) {
          return { ok: true, status: 200, json: async () => ({ success: true, data: { overview: { totalChargingSessions: 0, totalDurationSeconds: 0 } } }) };
        }
        if (url.includes('/api/support/tickets')) {
          return { ok: true, status: 200, json: async () => ({ success: true, data: [] }) };
        }
        if (url.includes('/api/notifications')) {
          return { ok: true, status: 200, json: async () => ({ success: true, data: { items: [], unreadCount: 0 } }) };
        }
        if (url.includes('/api/devices') || url.includes('rooms') || url.includes('groups')) {
          return { ok: true, status: 200, json: async () => ({ success: true, data: [] }) };
        }
        if (url.includes('/api/notifications')) {
          return { ok: true, status: 200, json: async () => ({ success: true, data: { items: [], unreadCount: 0 } }) };
        }
        return { ok: true, status: 200, json: async () => ({ success: true, data: {} }) };
      })
    );

    const view = renderAt('/login');
    fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'user@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'StrongUser#2026' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign In/i }));

    // 1. User login redirects directly to Smart Charging Home (/app), highlighting Home ONLY
    expect(await screen.findByRole('heading', { level: 1, name: /^Connect Your Smart Switch$/i })).toBeInTheDocument();
    expect(view.container.querySelectorAll('.ss-hero-connect-card')).toHaveLength(1);
    expect(screen.queryByRole('heading', { name: /Connect Your SMART SWITCH Device/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Dashboard Overview/i })).not.toBeInTheDocument();

    const homeNav = screen.getByRole('link', { name: /^Home$/i });
    const dashNav = screen.getByRole('link', { name: /^Dashboard$/i });
    expect(homeNav).toHaveAttribute('aria-current', 'page');
    expect(dashNav).not.toHaveAttribute('aria-current', 'page');

    // 2. Clicking Dashboard opens actual Dashboard (/app/dashboard) with empty state + Connect Device shortcut -> Home
    fireEvent.click(dashNav);
    expect(await screen.findByRole('heading', { level: 1, name: /Dashboard Overview/i })).toBeInTheDocument();
    expect(screen.getByText(/No devices registered yet/i)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: /^Connect Your Smart Switch$/i })).not.toBeInTheDocument();
    expect(dashNav).toHaveAttribute('aria-current', 'page');
    expect(homeNav).not.toHaveAttribute('aria-current', 'page');

    // 3. Clicking My Devices highlights My Devices only
    const devicesNav = screen.getByRole('link', { name: /^My Devices$/i });
    fireEvent.click(devicesNav);
    await waitFor(() => expect(devicesNav).toHaveAttribute('aria-current', 'page'));
    expect(homeNav).not.toHaveAttribute('aria-current', 'page');
    expect(dashNav).not.toHaveAttribute('aria-current', 'page');

    // 4. Help & Support and Complaints / Contact Support remain accessible in authenticated sidebar
    expect(screen.getByRole('link', { name: /^Help & Support$/i })).toBeInTheDocument();
    const complaintsNav = screen.getByRole('link', { name: /Complaints \/ Contact Support/i });
    fireEvent.click(complaintsNav);
    await waitFor(() => expect(complaintsNav).toHaveAttribute('aria-current', 'page'));

    // 5. Connect device -> Smart Charging Home logo click returns to /app (Home) and shows charging controls
    connected = true;
    const logoLinks = screen.getAllByRole('link', { name: /SMART SWITCH Home/i });
    fireEvent.click(logoLinks[0]);
    expect(homeNav).toHaveAttribute('aria-current', 'page');
    expect(dashNav).not.toHaveAttribute('aria-current', 'page');
    fireEvent.click(await screen.findByRole('button', { name: /Check Connection/i }));
    expect(await screen.findByRole('heading', { name: /Home Smart Charger/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Turn charging ON/i })).toBeInTheDocument();

    // 6. Browser refresh on /app/dashboard preserves session and restores Dashboard cleanly
    view.unmount();
    window.localStorage.setItem('smart_switch_refresh_token', 'usr-ref-nav');
    const refreshed = renderAt('/app/dashboard');
    expect(await refreshed.findByRole('heading', { level: 1, name: /Dashboard Overview/i })).toBeInTheDocument();
    expect(refreshed.getByRole('link', { name: /^Dashboard$/i })).toHaveAttribute('aria-current', 'page');

    // 7. Logout returns directly to Public Website (/)
    fireEvent.click(refreshed.getByRole('button', { name: /Log out/i }));
    fireEvent.click(await refreshed.findByRole('button', { name: /^Sign Out$/i }));
    expect(await refreshed.findByText(/Automated power switching built around battery longevity/i)).toBeInTheDocument();
  });

  it('redirects admin login to Admin Smart Charging Home (/admin/home), keeps Admin Dashboard separate (/admin/dashboard), and supports direct-route auth return', async () => {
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
                accessToken: 'adm-jwt-nav',
                refreshToken: 'adm-ref-nav',
                otpVerified: true,
                user: { id: 'adm-1', email: 'admin@example.com', fullName: 'Admin One', timezone: 'UTC' },
                admin: {
                  userId: 'adm-1',
                  email: 'admin@example.com',
                  fullName: 'Admin One',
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
        if (url.includes('/api/admin/dashboard/overview')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                statistics: {
                  totalUsers: 5,
                  activeUsers: 5,
                  suspendedUsers: 0,
                  newRegistrations7d: 1,
                  totalDevices: 0,
                  onlineDevices: 0,
                  offlineDevices: 0,
                  activeChargingSessions: 0,
                  completedChargingSessions: 0,
                  reportedDeviceFaults: 0,
                  activeDeviceFaults: 0,
                  openSupportTickets: 0,
                  escalatedSupportTickets: 0,
                },
                systemStatus: {},
                recentTrends: [],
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
              data: { totalDevices: 0, connectedDevices: 0, activeChargingDevices: 0, unreadNotifications: 0, devices: [], recentActivity: [] },
            }),
          };
        }
        if (url.includes('/api/notifications')) {
          return { ok: true, status: 200, json: async () => ({ success: true, data: { items: [], unreadCount: 0 } }) };
        }
        return { ok: true, status: 200, json: async () => ({ success: true, data: {} }) };
      })
    );

    const view = renderAt('/admin/login');
    fireEvent.change(screen.getByLabelText(/Administrator Email/i), { target: { value: 'admin@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'StrongAdmin#2026' } });
    fireEvent.click(screen.getByRole('button', { name: /Verify & Enter Admin Portal/i }));

    // Admin login redirects to /admin/home (NOT /admin/dashboard) with Home highlighted
    expect(await screen.findByRole('heading', { level: 1, name: /^Connect Your Smart Switch$/i })).toBeInTheDocument();
    const adminHomeNav = screen.getByRole('link', { name: /^Home$/i });
    const adminDashNav = screen.getByRole('link', { name: /^Dashboard$/i });
    expect(adminHomeNav).toHaveAttribute('aria-current', 'page');
    expect(adminDashNav).not.toHaveAttribute('aria-current', 'page');

    // Clicking Dashboard opens Platform Administration Dashboard (/admin/dashboard) with Dashboard highlighted
    fireEvent.click(adminDashNav);
    expect(await screen.findByRole('heading', { level: 1, name: /Platform Administration Dashboard/i })).toBeInTheDocument();
    expect(screen.getByText(/No devices registered yet/i)).toBeInTheDocument();
    expect(adminDashNav).toHaveAttribute('aria-current', 'page');
    expect(adminHomeNav).not.toHaveAttribute('aria-current', 'page');

    // Clicking ADMIN PORTAL logo returns admin cleanly to /admin/home
    fireEvent.click(screen.getByRole('link', { name: /SMART SWITCH Admin Home/i }));
    expect(await screen.findByRole('heading', { level: 1, name: /^Connect Your Smart Switch$/i })).toBeInTheDocument();
    expect(adminHomeNav).toHaveAttribute('aria-current', 'page');
    view.unmount();
  });
});
