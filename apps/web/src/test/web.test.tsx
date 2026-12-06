import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import {
  buildClientWsUrl,
  parsePairingQrPayload,
  validateDurationMinutes,
  validateScheduleInput,
  validateThresholdRule,
} from '@smart-switch/shared-types';
import { ThemeProvider } from '../context/ThemeContext';
import { AuthProvider } from '../context/AuthContext';
import { AdminProvider } from '../context/AdminContext';
import { DashboardProvider } from '../context/DashboardContext';
import { AppRoutes } from '../App';
import {
  AccountPreferencesPage,
  AccountProfilePage,
  AccountSecurityPage,
} from '../pages/dashboard/AccountManagementPages';
import { AddDevicePage } from '../pages/dashboard/DevicePages';
import { CriticalAlertsPage } from '../pages/dashboard/NotificationCenterPages';
import { AnalyticsDashboardPage } from '../pages/dashboard/AnalyticsAndReportsPages';
import { DeviceFirmwarePage } from '../pages/dashboard/FirmwarePages';
import { AdminSimulatorPage } from '../pages/admin/AdminSimulatorPage';
import { AdminLoginPage } from '../pages/admin/AdminAuthAndOverviewPages';
import { AdminChargingPage, AdminUsersPage } from '../pages/admin/AdminUsersAndDevicesPages';
import { AdminSettingsPage } from '../pages/admin/AdminCommsSupportAuditPages';
import { resolveActiveNavTarget } from '../utils/navigation';
import { webEnvConfig } from '../services/webServices';
import {
  BatteryPercentageCard,
  ChargingModeSelector,
  ChargingStatusCard,
  DeviceCard,
  NotificationItem,
  ScheduleCard,
} from '../components';

function renderAt(initialPath: string) {
  return render(
    <ThemeProvider>
      <AuthProvider>
        <AdminProvider>
          <DashboardProvider>
            <MemoryRouter initialEntries={[initialPath]}>
              <AppRoutes />
            </MemoryRouter>
          </DashboardProvider>
        </AdminProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

describe('Shared domain validation', () => {
  it('validates threshold percentages and hysteresis gap', () => {
    expect(validateThresholdRule(20, 85).valid).toBe(true);
    expect(validateThresholdRule(85, 85).valid).toBe(false);
    expect(validateThresholdRule(90, 85).valid).toBe(false);
    expect(validateThresholdRule(-1, 85).valid).toBe(false);
    expect(validateThresholdRule(20, 105).valid).toBe(false);
    expect(validateThresholdRule(83, 85).valid).toBe(false);
  });

  it('validates schedules and durations', () => {
    expect(
      validateScheduleInput({
        startTimeLocal: '22:00',
        endTimeLocal: '06:00',
        daysOfWeek: [1, 2, 3],
      }).valid
    ).toBe(true);
    expect(
      validateScheduleInput({
        startTimeLocal: '22:00',
        endTimeLocal: '22:00',
        daysOfWeek: [1],
      }).valid
    ).toBe(false);
    expect(validateDurationMinutes(45).valid).toBe(true);
    expect(validateDurationMinutes(0).valid).toBe(false);
  });

  it('parses valid QR payloads and rejects insecure Wi-Fi secrets in QR codes', () => {
    const valid = parsePairingQrPayload('smartswitch://pair?v=1&pid=sw_unit_01&claim=secretclaim123');
    expect(valid.ok).toBe(true);

    const insecure = parsePairingQrPayload(
      JSON.stringify({ v: 1, pid: 'sw_unit_01', claim_code: 'secretclaim123', wifi_password: 'mypassword' })
    );
    expect(insecure.ok).toBe(false);
  });
});

describe('SMART SWITCH Web Application Routes & Components', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    cleanup();
  });

  it('configures an API base URL in test mode without requiring a local .env file', () => {
    expect(webEnvConfig.hasApiBaseUrl).toBe(true);
  });

  it('renders public landing page with navigation and conceptual walkthrough', () => {
    renderAt('/');
    expect(screen.getByText(/Automated power switching built around battery longevity/i)).toBeInTheDocument();
    expect(screen.getByText('Conceptual')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /How It Works/i }).length).toBeGreaterThan(0);
  });

  it('redirects unauthenticated dashboard route to redesigned Welcome Back login page', () => {
    renderAt('/app');
    expect(screen.getByText(/Welcome Back/i)).toBeInTheDocument();
    expect(screen.getByText(/Sign in to manage your smart charging devices/i)).toBeInTheDocument();
  });

  it('validates login form and toggles password visibility cleanly', () => {
    renderAt('/login');
    expect(screen.getByText(/Your smart charging command center\./i)).toBeInTheDocument();
    const pwInput = screen.getByLabelText('Password') as HTMLInputElement;
    expect(pwInput.type).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: /Show Password/i }));
    expect(pwInput.type).toBe('text');

    fireEvent.click(screen.getByRole('button', { name: /Sign In/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/valid email address/i);
  });

  it('renders OTP forgot-password stage and validates email before dispatching OTP', () => {
    renderAt('/forgot-password');
    expect(screen.getByText(/Forgot Your Password\?/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Send OTP/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/valid registered email/i);
  });

  it('displays explicit battery telemetry provenance without fabricating numbers', () => {
    render(
      <BatteryPercentageCard telemetry={null} hardwareRelayState="OFF" />
    );
    expect(screen.getByText(/Device battery unavailable/i)).toBeInTheDocument();
    expect(screen.getByText(/Hardware Switch State: OFF/i)).toBeInTheDocument();
  });

  it('disables control buttons when hardware is offline', () => {
    render(
      <ChargingStatusCard
        device={{
          id: '1',
          publicDeviceId: 'sw_demo_01',
          name: 'Desk Unit',
          model: 'SS-1',
          firmwareVersion: null,
          relayState: 'OFF',
          activeMode: 'AUTO_SOC',
          isOnline: false,
          transport: 'DISCONNECTED',
          lastSeenAt: null,
          lastSynchronizedAt: null,
          lastStateSeq: 0,
          pairedAt: '2026-12-03T00:00:00Z',
          remainingDurationSec: null,
        }}
        commandStatus="IDLE"
        onPowerOn={() => {}}
        onPowerOff={() => {}}
        onSetAuto={() => {}}
      />
    );
    expect(screen.getByRole('button', { name: /Turn Power ON/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Turn Power OFF/i })).toBeDisabled();
  });

  it('protects /app/preferences route when unauthenticated', () => {
    renderAt('/app/preferences');
    expect(screen.getByText(/Welcome Back/i)).toBeInTheDocument();
  });

  it('renders Account Profile, Security & Account Deletion UI sections cleanly', () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 401, json: async () => ({}) })));
    render(
      <ThemeProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={['/app/profile']}>
            <AccountProfilePage />
          </MemoryRouter>
        </AuthProvider>
      </ThemeProvider>
    );
    expect(screen.getByRole('heading', { name: /Account Profile/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Profile Photo' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Choose Photo/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Save Changes/i })).toBeInTheDocument();

    render(
      <ThemeProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={['/app/security']}>
            <AccountSecurityPage />
          </MemoryRouter>
        </AuthProvider>
      </ThemeProvider>
    );
    expect(screen.getByRole('heading', { name: /Email Address Management/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Delete Account/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Begin Account Deletion/i }));
    expect(screen.getByLabelText(/Type "DELETE" to confirm/i)).toBeInTheDocument();

    render(
      <ThemeProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={['/app/preferences']}>
            <AccountPreferencesPage />
          </MemoryRouter>
        </AuthProvider>
      </ThemeProvider>
    );
    expect(screen.getByRole('heading', { name: /Account Preferences/i })).toBeInTheDocument();
  });

  it('renders DeviceCard with room badge and hides stale battery telemetry honestly, and validates QR in AddDevicePage', () => {
    const freshDevice = {
      id: 'dev-1',
      publicDeviceId: 'sw_bed_01',
      name: 'Bedroom Smart Switch',
      model: 'SMART-SWITCH-PRO',
      firmwareVersion: '2.1.0',
      relayState: 'ON' as const,
      activeMode: 'AUTO_SOC' as const,
      isOnline: true,
      transport: 'WIFI_CLOUD' as const,
      lastSeenAt: '2026-12-03T12:00:00Z',
      lastSynchronizedAt: null,
      lastStateSeq: 5,
      pairedAt: '2026-12-01T00:00:00Z',
      remainingDurationSec: null,
      roomName: 'Bedroom',
      bluetoothState: 'disconnected',
      wifiState: 'connected',
      latestBatteryPercent: 74,
      latestBatterySource: 'DEVICE_HARDWARE' as const,
      batteryTelemetryIsStale: false,
    };

    const { rerender } = render(<DeviceCard device={freshDevice} />);
    expect(screen.getByText('Bedroom')).toBeInTheDocument();
    expect(screen.getByText('Hardware: 74%')).toBeInTheDocument();

    rerender(
      <DeviceCard
        device={{
          ...freshDevice,
          batteryTelemetryIsStale: true,
        }}
      />
    );
    expect(screen.queryByText('Hardware: 74%')).not.toBeInTheDocument();

    render(
      <ThemeProvider>
        <AuthProvider>
          <DashboardProvider>
            <MemoryRouter initialEntries={['/app/devices/add']}>
              <AddDevicePage />
            </MemoryRouter>
          </DashboardProvider>
        </AuthProvider>
      </ThemeProvider>
    );
    expect(screen.getByRole('heading', { name: /Connect Your SMART SWITCH Device/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Pair via Wi-Fi/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/device identifier/i);
    fireEvent.click(screen.getByRole('button', { name: /Connect using Bluetooth/i }));
    expect(screen.getByRole('button', { name: /Search Bluetooth Devices/i })).toBeInTheDocument();
  });

  it('supports PAUSED mode, schedule conflict/hold-off badges, and telemetry fallback provenance honestly', () => {
    const onModeChange = vi.fn();
    render(<ChargingModeSelector value="AUTO_SOC" onChange={onModeChange} />);
    const pausedBtn = screen.getByRole('button', { name: /Automation Paused/i });
    expect(pausedBtn).toBeInTheDocument();
    fireEvent.click(pausedBtn);
    expect(onModeChange).toHaveBeenCalledWith('PAUSED');

    render(
      <ScheduleCard
        schedule={{
          id: 'sched-1',
          deviceId: 'dev-1',
          label: 'Peak Block Window',
          startTimeLocal: '22:00',
          endTimeLocal: '06:00',
          daysOfWeek: [1, 2, 3, 4, 5],
          repeatWeekly: true,
          enabled: true,
          timezone: 'Asia/Kolkata',
          scheduleAction: 'STOP_ONLY',
          priority: 50,
          conflictsWithIds: ['sched-2'],
        }}
        onToggle={vi.fn()}
        onDelete={vi.fn()}
      />
    );
    expect(screen.getByText('Hold OFF Window')).toBeInTheDocument();
    expect(screen.getByText('Priority 50')).toBeInTheDocument();
    expect(screen.getByText(/Overlap Conflict/i)).toBeInTheDocument();
    expect(screen.getByText(/Overnight/i)).toBeInTheDocument();

    render(
      <BatteryPercentageCard
        telemetry={null}
        hardwareRelayState="OFF"
        freshness="STALE"
        stalePolicy="PAUSE_AUTOMATION"
      />
    );
    expect(screen.getByText('Telemetry: STALE')).toBeInTheDocument();
    expect(screen.getByText('Fallback: PAUSE_AUTOMATION')).toBeInTheDocument();
    expect(screen.getByText('Device battery unavailable')).toBeInTheDocument();
  });

  it('renders NotificationItem actions, CriticalAlertsPage safety lock guarantee, and protects /app/alerts', () => {
    renderAt('/app/alerts');
    expect(screen.getByText(/Welcome Back/i)).toBeInTheDocument();

    const onRead = vi.fn();
    const onUnread = vi.fn();
    const onDelete = vi.fn();
    const { rerender } = render(
      <MemoryRouter>
        <NotificationItem
          item={{
            id: 'notif-1',
            deviceId: 'dev-1',
            deviceName: 'Bedroom Switch',
            category: 'SAFETY_FAULT',
            severity: 'critical',
            priority: 'CRITICAL',
            title: 'Overtemperature Protection Activated',
            body: 'Output disabled at 86°C.',
            isRead: false,
            createdAt: '2026-12-03T12:00:00.000Z',
            deliveryStatus: 'email:ACCEPTED_BY_BREVO',
          }}
          onMarkRead={onRead}
          onMarkUnread={onUnread}
          onDelete={onDelete}
        />
      </MemoryRouter>
    );
    expect(screen.getByText('Critical Alert')).toBeInTheDocument();
    expect(screen.getByText('CRITICAL')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Mark Read/i }));
    expect(onRead).toHaveBeenCalledWith('notif-1');

    rerender(
      <MemoryRouter>
        <NotificationItem
          item={{
            id: 'notif-1',
            deviceId: 'dev-1',
            deviceName: 'Bedroom Switch',
            category: 'SAFETY_FAULT',
            severity: 'critical',
            priority: 'CRITICAL',
            title: 'Overtemperature Protection Activated',
            body: 'Output disabled at 86°C.',
            isRead: true,
            createdAt: '2026-12-03T12:00:00.000Z',
          }}
          onMarkRead={onRead}
          onMarkUnread={onUnread}
          onDelete={onDelete}
        />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole('button', { name: /Mark Unread/i }));
    expect(onUnread).toHaveBeenCalledWith('notif-1');
    fireEvent.click(screen.getByRole('button', { name: /Delete notification/i }));
    expect(onDelete).toHaveBeenCalledWith('notif-1');

    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 401, json: async () => ({}) })));
    render(
      <ThemeProvider>
        <AuthProvider>
          <DashboardProvider>
            <MemoryRouter initialEntries={['/app/alerts']}>
              <CriticalAlertsPage />
            </MemoryRouter>
          </DashboardProvider>
        </AuthProvider>
      </ThemeProvider>
    );
    expect(screen.getByRole('heading', { name: /Critical Safety Alerts/i })).toBeInTheDocument();
    expect(screen.getByText(/Safety Lock Guarantee/i)).toBeInTheDocument();
  });

  it('protects /app/analytics and /app/reports routes and renders empty analytics honestly', async () => {
    cleanup();
    renderAt('/app/analytics');
    expect(screen.getByText(/Welcome Back/i)).toBeInTheDocument();

    cleanup();
    renderAt('/app/reports');
    expect(screen.getByText(/Welcome Back/i)).toBeInTheDocument();

    cleanup();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          data: {
            dateRange: { from: null, to: null },
            overview: {
              totalChargingSessions: 0,
              activeChargingSessions: 0,
              totalDurationSeconds: 0,
              averageDurationSeconds: 0,
              totalMeasuredEnergyWh: null,
              hasMeasuredEnergyData: false,
              mostRecentDevice: null,
              onlineDevices: 0,
              offlineDevices: 0,
            },
            series: [],
            deviceComparison: [],
            deviceComparisonRows: [],
          },
        }),
      }))
    );

    render(
      <ThemeProvider>
        <AuthProvider>
          <DashboardProvider>
            <MemoryRouter initialEntries={['/app/analytics']}>
              <AnalyticsDashboardPage />
            </MemoryRouter>
          </DashboardProvider>
        </AuthProvider>
      </ThemeProvider>
    );

    expect(screen.getByRole('heading', { name: /Charging Analytics/i })).toBeInTheDocument();
  });

  it('protects /admin routes via RequireAdmin and renders Help Center & Admin Login cleanly', () => {
    cleanup();
    renderAt('/admin/dashboard');
    expect(screen.getByText(/SMART SWITCH Admin Portal/i)).toBeInTheDocument();

    cleanup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          data: {
            query: '',
            categories: [
              { categoryKey: 'bluetooth', categoryLabel: 'Bluetooth Connection', articleCount: 1 },
            ],
            articles: [],
            faqs: [],
          },
        }),
      }))
    );
    renderAt('/help');
    expect(screen.getByRole('heading', { name: /SMART SWITCH Help Center/i })).toBeInTheDocument();
  });

  it('protects /admin/firmware & /app/devices/:deviceId/firmware and displays honest bootloader safety blocks', async () => {
    cleanup();
    renderAt('/admin/firmware');
    expect(screen.getByText(/SMART SWITCH Admin Portal/i)).toBeInTheDocument();

    cleanup();
    renderAt('/app/devices/dev-1/firmware');
    expect(screen.getByText(/Welcome Back/i)).toBeInTheDocument();

    cleanup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/firmware/check')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                deviceId: 'dev-1',
                deviceName: 'Bench Switch',
                hardwareModel: 'SS-ESP32-V1',
                hardwareRevision: 'rev-a',
                currentFirmwareVersion: '1.0.0',
                bootloaderVersion: null,
                otaSupported: false,
                otaTransport: 'none',
                rollbackSupported: false,
                updateAvailable: false,
                safetyReady: false,
                safetyBlockReasons: [
                  'This controller has not reported a verified dual-partition OTA bootloader (ota_supported=false).',
                ],
                compatibleRelease: null,
                architectureNote: 'No embedded firmware binary source is bundled in this repository.',
              },
            }),
          };
        }
        return { ok: true, status: 200, json: async () => ({ success: true, data: [] }) };
      })
    );

    render(
      <ThemeProvider>
        <AuthProvider>
          <DashboardProvider>
            <MemoryRouter initialEntries={['/app/devices/dev-1/firmware']}>
              <Routes>
                <Route path="/app/devices/:deviceId/firmware" element={<DeviceFirmwarePage />} />
              </Routes>
            </MemoryRouter>
          </DashboardProvider>
        </AuthProvider>
      </ThemeProvider>
    );

    expect(await screen.findByText(/Update Blocked \/ Preconditions Unmet/i)).toBeInTheDocument();
    expect(screen.getByText(/ota_supported=false/i)).toBeInTheDocument();
  });

  it('renders honest Privacy & Data Protection disclosures and links personal data export', () => {
    cleanup();
    renderAt('/privacy');
    expect(screen.getByRole('heading', { name: /Privacy & Data Protection Policy/i })).toBeInTheDocument();
    expect(screen.getByText(/Home Wi-Fi Credentials/i)).toBeInTheDocument();
    expect(screen.getByText(/GET \/api\/me\/export/i)).toBeInTheDocument();
  });

  it('protects /admin/simulator and renders SIMULATED DEVICE environment badges', async () => {
    cleanup();
    renderAt('/admin/simulator');
    expect(screen.getByText(/SMART SWITCH Admin Portal/i)).toBeInTheDocument();

    cleanup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/api/admin/simulator/devices')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: [
                {
                  id: 'sim-1',
                  virtualDeviceCode: 'sim_bench_01',
                  deviceName: 'Bench Sim 01',
                  hardwareModel: 'SS-SIM-ESP32-V1',
                  hardwareRevision: 'rev-sim-a',
                  simulatedFirmwareVersion: '1.0.0',
                  bootloaderVersion: '1.1.0',
                  otaSupported: true,
                  rollbackSupported: true,
                  isSimulated: true,
                  simulationStatus: 'stopped',
                  connectionStatus: 'online',
                  bleConnected: true,
                  wifiConnected: true,
                  cloudConnected: true,
                  internetAvailable: true,
                  backendAvailable: true,
                  websocketConnected: true,
                  chargingState: 'OFF',
                  automationMode: 'AUTO_SOC',
                  startPercentage: 20,
                  stopPercentage: 80,
                  simulatedBatteryPct: 45,
                  batteryMinPct: 0,
                  batteryMaxPct: 100,
                  batteryIncreaseRatePerMin: 2,
                  batteryDecreaseRatePerMin: 0.5,
                  telemetryIntervalSec: 30,
                  telemetryScenario: 'normal',
                  usbVoltageV: 5.05,
                  usbCurrentA: 0,
                  powerW: 0,
                  energyWh: 0,
                  temperatureC: 30,
                  deviceHealth: 'healthy',
                  activeFaultCode: null,
                  safetyLocked: false,
                  automationConfig: {},
                  connectivityConfig: {},
                  simulatedClockMs: 1796315000000,
                  clockPaused: false,
                  simulationRuntimeSec: 0,
                  lastTelemetryAt: null,
                  lastCommunicationAt: null,
                  createdAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                },
              ],
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: {
              device: {
                id: 'sim-1',
                virtualDeviceCode: 'sim_bench_01',
                deviceName: 'Bench Sim 01',
                hardwareModel: 'SS-SIM-ESP32-V1',
                hardwareRevision: 'rev-sim-a',
                simulatedFirmwareVersion: '1.0.0',
                bootloaderVersion: '1.1.0',
                otaSupported: true,
                rollbackSupported: true,
                isSimulated: true,
                simulationStatus: 'stopped',
                connectionStatus: 'online',
                bleConnected: true,
                wifiConnected: true,
                cloudConnected: true,
                internetAvailable: true,
                backendAvailable: true,
                websocketConnected: true,
                chargingState: 'OFF',
                automationMode: 'AUTO_SOC',
                startPercentage: 20,
                stopPercentage: 80,
                simulatedBatteryPct: 45,
                batteryMinPct: 0,
                batteryMaxPct: 100,
                batteryIncreaseRatePerMin: 2,
                batteryDecreaseRatePerMin: 0.5,
                telemetryIntervalSec: 30,
                telemetryScenario: 'normal',
                usbVoltageV: 5.05,
                usbCurrentA: 0,
                powerW: 0,
                energyWh: 0,
                temperatureC: 30,
                deviceHealth: 'healthy',
                activeFaultCode: null,
                safetyLocked: false,
                automationConfig: {},
                connectivityConfig: {},
                simulatedClockMs: 1796315000000,
                clockPaused: false,
                simulationRuntimeSec: 0,
                lastTelemetryAt: null,
                lastCommunicationAt: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
              telemetryLogs: [],
              sessions: [],
              events: [],
              scenarioRuns: [],
              analyticsSummary: { totalSessions: 0, totalDurationSeconds: 0, totalSimulatedEnergyWh: 0, isSimulated: true },
            },
          }),
        };
      })
    );

    render(
      <ThemeProvider>
        <MemoryRouter initialEntries={['/admin/simulator']}>
          <AdminSimulatorPage />
        </MemoryRouter>
      </ThemeProvider>
    );

    expect(await screen.findByText(/SIMULATED DEVICE ENVIRONMENT ONLY/i)).toBeInTheDocument();
    expect(screen.getAllByText(/SIMULATED DEVICE/i).length).toBeGreaterThanOrEqual(2);
  });

  it('protects Admin Portal routes and renders AdminLoginPage, AdminUsersPage, AdminChargingPage & AdminSettingsPage', async () => {
    renderAt('/admin/users');
    expect(screen.getByRole('heading', { name: /SMART SWITCH Admin Portal/i })).toBeInTheDocument();
    cleanup();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/admin/users')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                items: [
                  {
                    id: 'u-1',
                    fullName: 'Customer One',
                    email: 'customer@example.com',
                    accountStatus: 'active',
                    deviceCount: 1,
                    openSupportTickets: 0,
                    lastLoginAt: null,
                    createdAt: '2026-12-01T00:00:00Z',
                  },
                ],
                page: 1,
                limit: 50,
                total: 1,
              },
            }),
          };
        }
        if (url.includes('/api/admin/charging')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                sessions: [],
                faults: [],
              },
            }),
          };
        }
        if (url.includes('/api/admin/roles')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: [
                {
                  userId: 'a-1',
                  email: 'super@example.com',
                  fullName: 'Super Admin',
                  role: 'super_admin',
                  roleLabel: 'Super Admin',
                  permissions: ['users:read', 'users:delete', 'roles:manage'],
                  isActive: true,
                  grantedBy: null,
                  grantReason: null,
                  source: 'database',
                  createdAt: '2026-12-01T00:00:00Z',
                  updatedAt: '2026-12-01T00:00:00Z',
                },
              ],
            }),
          };
        }
        if (url.includes('/api/admin/settings')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: [
                {
                  key: 'emergency_off_enabled',
                  value: true,
                  description: 'Enable emergency OFF',
                  updatedBy: null,
                  updatedAt: '2026-12-01T00:00:00Z',
                },
              ],
            }),
          };
        }
        return { ok: false, status: 401, json: async () => ({}) };
      })
    );

    render(
      <ThemeProvider>
        <AuthProvider>
          <AdminProvider>
            <MemoryRouter initialEntries={['/admin/users']}>
              <AdminLoginPage />
              <AdminUsersPage />
              <AdminChargingPage />
              <AdminSettingsPage />
            </MemoryRouter>
          </AdminProvider>
        </AuthProvider>
      </ThemeProvider>
    );

    expect(await screen.findByText('Customer One')).toBeInTheDocument();
    expect(await screen.findByText('Platform Charging Activity')).toBeInTheDocument();
    expect(await screen.findByText('emergency_off_enabled')).toBeInTheDocument();
  });

  it('shows strong password requirements while typing with 6-char minimum, shows wrong email errors, verifies registration OTP, and redirects directly to SMART SWITCH Home', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/api/auth/register')) {
          return {
            ok: true,
            status: 201,
            json: async () => ({
              success: true,
              data: {
                accepted: true,
                requiresEmailVerification: true,
                requiresOtp: true,
                challengeToken: 'ch-token-12345678901234567890123456',
                maskedEmail: 'se***@example.com',
                expiresInSeconds: 300,
                resendCooldownSeconds: 30,
                message: 'A 6-digit verification code was sent to se***@example.com.',
              },
            }),
          };
        }
        if (url.endsWith('/api/auth/register/verify-otp')) {
          return {
            ok: true,
            status: 201,
            json: async () => ({
              success: true,
              data: {
                verified: true,
                registrationCompleted: true,
                otpVerified: true,
                accessToken: 'reg-auto-jwt-1',
                refreshToken: 'reg-auto-ref-1',
                expiresAt: 2000000000,
                message: 'Email verified and account activated.',
                user: {
                  id: 'u-new-1',
                  email: 'seshu@example.com',
                  fullName: 'Seshu Kumar',
                  timezone: 'UTC',
                  emailVerified: true,
                  createdAt: '2026-12-04T00:00:00Z',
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
                disconnectedDevices: 0,
                activeChargingDevices: 0,
                unreadNotifications: 0,
                recentActivity: [],
                devices: [],
              },
            }),
          };
        }
        if (url.includes('/api/notifications/critical-alerts')) {
          return { ok: true, status: 200, json: async () => ({ success: true, data: [] }) };
        }
        if (url.includes('/api/admin/session')) {
          return { ok: false, status: 403, json: async () => ({ code: 'FORBIDDEN', message: 'Not an admin' }) };
        }
        if (url.includes('/api/notifications/critical-alerts')) {
          return { ok: true, status: 200, json: async () => ({ success: true, data: [] }) };
        }
        if (url.includes('/api/notifications')) {
          return { ok: true, status: 200, json: async () => ({ success: true, data: { items: [], unreadCount: 0 } }) };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      })
    );

    renderAt('/register');
    expect(screen.getByText(/Take control of your charging\./i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Full Name'), { target: { value: 'Seshu Kumar' } });
    fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'wrong-email' } });
    fireEvent.blur(screen.getByLabelText('Email Address'));
    expect(screen.getByText(/Entered email address is wrong or invalid/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'seshu@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'abc12' } });
    expect(screen.getByText(/Minimum 6 characters/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: 'abc12' } });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Create Account/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Minimum 6 characters/i);

    // Accept 6-character password directly
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'abc123' } });
    fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: 'abc123' } });
    fireEvent.click(screen.getByRole('button', { name: /Create Account/i }));

    expect(await screen.findByRole('heading', { name: /Enter 6-Digit OTP/i })).toBeInTheDocument();
    const digit0 = screen.getByLabelText('Verification digit 1 of 6');
    fireEvent.paste(digit0, {
      clipboardData: { getData: () => '048291' },
    });
    expect((screen.getByLabelText('Verification digit 1 of 6') as HTMLInputElement).value).toBe('0');
    expect((screen.getByLabelText('Verification digit 6 of 6') as HTMLInputElement).value).toBe('1');

    fireEvent.click(screen.getByRole('button', { name: /Verify OTP & Complete Registration/i }));
    // Immediately enters authenticated Smart Charging Home with unified Wi-Fi & Bluetooth pairing
    expect(await screen.findByRole('heading', { level: 1, name: /^Connect Your Smart Switch$/i })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Connect Your SMART SWITCH Device/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Connect using Wi-Fi/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Connect using Bluetooth/i })).toBeInTheDocument();
    expect(screen.getByText(/Device: Not connected/i)).toBeInTheDocument();
    cleanup();
    window.localStorage.clear();
  });

  it('normalizes WebSocket URLs, completes mandatory Login OTP, restores session on reopen, and displays SMART SWITCH Home control cleanly', async () => {
    expect(buildClientWsUrl('wss://smart-charger.onrender.com')).toBe('wss://smart-charger.onrender.com/ws/client');
    expect(buildClientWsUrl('wss://smart-charger.onrender.com/')).toBe('wss://smart-charger.onrender.com/ws/client');
    expect(buildClientWsUrl('wss://smart-charger.onrender.com/ws/client')).toBe('wss://smart-charger.onrender.com/ws/client');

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
                requiresOtp: true,
                otpVerified: false,
                challengeToken: 'login-ch-12345678901234567890123456',
                email: 'operator@example.com',
                maskedEmail: 'op***@example.com',
                loginMethod: 'password',
                expiresInSeconds: 300,
                resendCooldownSeconds: 30,
                message: 'A 6-digit verification code was sent to op***@example.com.',
              },
            }),
          };
        }
        if (url.endsWith('/api/auth/login/verify-otp')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                accessToken: 'verified-jwt-123',
                refreshToken: 'verified-ref-123',
                expiresAt: 2000000000,
                otpVerified: true,
                user: {
                  id: 'u-op-1',
                  email: 'operator@example.com',
                  fullName: 'Operator One',
                  timezone: 'UTC',
                  emailVerified: true,
                  createdAt: '2026-12-01T00:00:00Z',
                },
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
                accessToken: 'restored-jwt-456',
                refreshToken: 'restored-ref-456',
                expiresAt: 2000000000,
                otpVerified: true,
                user: {
                  id: 'u-op-1',
                  email: 'operator@example.com',
                  fullName: 'Operator One',
                  timezone: 'UTC',
                  emailVerified: true,
                  createdAt: '2026-12-01T00:00:00Z',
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
                connectedDevices: 0,
                disconnectedDevices: 1,
                activeChargingDevices: 0,
                unreadNotifications: 0,
                recentActivity: [],
                devices: [
                  {
                    id: 'dev-op-1',
                    publicDeviceId: 'SW-OP-001',
                    name: 'Office Switch',
                    model: 'SMART-SWITCH-GEN1',
                    firmwareVersion: '1.2.0',
                    relayState: 'OFF',
                    activeMode: 'AUTO_SOC',
                    isOnline: false,
                    transport: 'DISCONNECTED',
                    lastSeenAt: null,
                    lastSynchronizedAt: null,
                    lastStateSeq: 1,
                    pairedAt: '2026-12-01T00:00:00Z',
                    remainingDurationSec: null,
                  },
                ],
              },
            }),
          };
        }
        if (url.includes('/api/devices/dev-op-1/automation/status')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                deviceId: 'dev-op-1',
                mode: 'AUTO_SOC',
                machineState: 'IDLE',
                safetyLocked: false,
                safetyLockReason: null,
                remainingDurationSec: null,
                telemetry: { percentage: null, freshness: 'UNAVAILABLE', reportedAt: null },
              },
            }),
          };
        }
        if (url.includes('/api/devices/dev-op-1/automation')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                deviceId: 'dev-op-1',
                mode: 'AUTO_SOC',
                startPercent: 20,
                stopPercent: 80,
                durationMinutes: 60,
                autoRevertToAuto: true,
                maxContinuousOnSec: 14400,
                staleTelemetryTimeoutSec: 900,
                ruleVersion: 1,
                updatedAt: '2026-12-01T00:00:00Z',
              },
            }),
          };
        }
        if (url.includes('/api/devices/dev-op-1/schedules')) {
          return { ok: true, status: 200, json: async () => ({ success: true, data: [] }) };
        }
        if (url.includes('/api/analytics/')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                overview: { totalChargingSessions: 0, totalDurationSeconds: 0, averageDurationSeconds: 0 },
                series: [],
              },
            }),
          };
        }
        if (url.includes('/api/notifications/critical-alerts')) {
          return { ok: true, status: 200, json: async () => ({ success: true, data: [] }) };
        }
        if (url.includes('/api/admin/session')) {
          return { ok: false, status: 403, json: async () => ({ code: 'FORBIDDEN', message: 'Not an admin' }) };
        }
        if (url.includes('/api/admin/session')) {
          return { ok: false, status: 403, json: async () => ({ code: 'FORBIDDEN', message: 'Not an admin' }) };
        }
        if (url.includes('/api/notifications/critical-alerts')) {
          return { ok: true, status: 200, json: async () => ({ success: true, data: [] }) };
        }
        if (url.includes('/api/notifications')) {
          return { ok: true, status: 200, json: async () => ({ success: true, data: { items: [], unreadCount: 0 } }) };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      })
    );

    renderAt('/login');
    fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'operator@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Smart@Switch2026' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign In/i }));

    expect(await screen.findByRole('heading', { name: /Verify Your Sign-In/i })).toBeInTheDocument();
    const digit0 = screen.getByLabelText('Verification digit 1 of 6');
    fireEvent.paste(digit0, {
      clipboardData: { getData: () => '554433' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Verify OTP & Open Dashboard/i }));

    expect(await screen.findByRole('heading', { level: 1, name: /^Connect Your Smart Switch$/i })).toBeInTheDocument();
    expect(screen.getByText(/Office Switch \(SW-OP-001\)/i)).toBeInTheDocument();
    expect(screen.getByText(/NOT CONNECTED \(Offline\)/i)).toBeInTheDocument();
    expect(window.localStorage.getItem('smart_switch_refresh_token')).toBe('verified-ref-123');

    // Simulating reopening the app restores directly to /app (Smart Charging Home) in 1 refresh request
    cleanup();
    renderAt('/');
    expect(await screen.findByText(/Office Switch \(SW-OP-001\)/i)).toBeInTheDocument();

    // Navigating to Dashboard shows separate Saved Devices card for Office Switch
    fireEvent.click(screen.getByRole('link', { name: /^Dashboard$/i }));
    expect(await screen.findByRole('heading', { level: 3, name: /Office Switch/i })).toBeInTheDocument();

    cleanup();
    window.localStorage.clear();
  });

  it('renders Delete Selected Personal Data separately from Delete Account on AccountSecurityPage', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: {
            emailVerified: true,
            lastPasswordChangeAt: null,
            lastSuccessfulLoginAt: null,
            activeSessionCount: 1,
            authProviders: ['email'],
            requiresPasswordForSensitiveActions: true,
            sessions: [],
            passwordResetHistory: [],
            recentActivity: [],
          },
        }),
      }))
    );

    render(
      <ThemeProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={['/app/security']}>
            <AccountSecurityPage />
          </MemoryRouter>
        </AuthProvider>
      </ThemeProvider>
    );

    expect(await screen.findByRole('heading', { name: /Delete Selected Personal Data/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Delete Account/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Delete Selected Data/i })).toBeInTheDocument();
  });

  it('reveals password requirements progressively one step at a time as previous requirements complete', () => {
    renderAt('/register');
    const pwField = screen.getByLabelText('Password');

    // Step 1 active before minimum length is met: future recommendations hidden
    fireEvent.change(pwField, { target: { value: 'abc12' } });
    expect(screen.getByText(/Minimum 6 characters/i)).toBeInTheDocument();
    expect(screen.queryByText(/Uppercase letter A–Z/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Special character/i)).not.toBeInTheDocument();

    // Completing step 1 reveals step 2 (Uppercase), still hiding later unmet steps
    fireEvent.change(pwField, { target: { value: 'abcdef' } });
    expect(screen.getByText(/Minimum 6 characters/i)).toBeInTheDocument();
    expect(screen.getByText(/Uppercase letter A–Z/i)).toBeInTheDocument();
    expect(screen.queryByText(/Special character/i)).not.toBeInTheDocument();

    // Completing all steps reveals the full completed set
    fireEvent.change(pwField, { target: { value: 'Abc123!' } });
    expect(screen.getByText(/Special character/i)).toBeInTheDocument();
    cleanup();
  });

  it('highlights only a single active sidebar button across nested routes', () => {
    const targets = ['/app', '/app/devices', '/app/devices/add', '/app/notifications'];
    expect(resolveActiveNavTarget(targets, '/app', '/app')).toBe('/app');
    expect(resolveActiveNavTarget(targets, '/app/devices', '/app')).toBe('/app/devices');
    expect(resolveActiveNavTarget(targets, '/app/devices/add', '/app')).toBe('/app/devices/add');
    expect(resolveActiveNavTarget(targets, '/app/devices/dev-123', '/app')).toBe('/app/devices');
    expect(resolveActiveNavTarget(targets, '/app/notifications/settings', '/app')).toBe('/app/notifications');
  });

  it('signs user/admin directly into dashboard after completing forgot-password OTP reset', async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/api/auth/password-reset/request-otp')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                accepted: true,
                challengeToken: 'reset-ch-1',
                maskedEmail: 'ad***@example.com',
                expiresInSeconds: 300,
                resendCooldownSeconds: 30,
                message: 'Code dispatched',
              },
            }),
          };
        }
        if (url.endsWith('/api/auth/password-reset/verify-otp')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                verified: true,
                resetToken: 'reset-tok-1',
                expiresAt: '2099-01-01T00:00:00Z',
                message: 'Verified',
              },
            }),
          };
        }
        if (url.endsWith('/api/auth/password-reset/complete')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                passwordUpdated: true,
                sessionsRevoked: true,
                message: 'Your password has been updated and you are now signed in.',
                session: {
                  accessToken: 'direct-reset-jwt',
                  refreshToken: 'direct-reset-ref',
                  expiresAt: 2000000000,
                  otpVerified: true,
                  user: {
                    id: 'u-reset-1',
                    email: 'admin@example.com',
                    fullName: 'Admin User',
                    timezone: 'UTC',
                    emailVerified: true,
                    createdAt: '2026-12-01T00:00:00Z',
                  },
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
                disconnectedDevices: 0,
                activeChargingDevices: 0,
                unreadNotifications: 0,
                recentActivity: [],
                devices: [],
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
        return { ok: false, status: 404, json: async () => ({}) };
      })
    );

    renderAt('/forgot-password');
    fireEvent.change(screen.getByLabelText(/Registered Email Address/i), {
      target: { value: 'admin@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send OTP/i }));

    expect(await screen.findByRole('heading', { name: /Verify Your Email/i })).toBeInTheDocument();
    const digit0 = screen.getByLabelText('Verification digit 1 of 6');
    fireEvent.paste(digit0, { clipboardData: { getData: () => '123456' } });
    fireEvent.click(screen.getByRole('button', { name: /Verify OTP/i }));

    expect(await screen.findByRole('heading', { name: /Create New Password/i })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('New Password'), { target: { value: 'NewAdmin#2026' } });
    fireEvent.change(screen.getByLabelText('Confirm New Password'), { target: { value: 'NewAdmin#2026' } });
    fireEvent.click(screen.getByRole('button', { name: /Save New Password/i }));

    expect(await screen.findByRole('heading', { level: 1, name: /^Connect Your Smart Switch$/i })).toBeInTheDocument();
    expect(window.localStorage.getItem('smart_switch_refresh_token')).toBe('direct-reset-ref');

    // Top-right user name opens account dropdown with Log out option
    fireEvent.click(screen.getByRole('button', { name: /Account menu/i }));
    expect(screen.getByRole('menuitem', { name: /Log out/i })).toBeInTheDocument();

    cleanup();
    window.localStorage.clear();
  });

  it('defaults to dark theme on open and switches cleanly to light theme as secondary option', () => {
    window.localStorage.clear();
    renderAt('/');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    const toggleBtn = screen.getByRole('button', { name: /Switch to light theme/i });
    fireEvent.click(toggleBtn);
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(window.localStorage.getItem('smart_switch_theme_pref')).toBe('light');
    cleanup();
    window.localStorage.clear();
  });

  it('applies public-shell 3D effects and directional scroll reveals without leaving content hidden', async () => {
    const { container } = renderAt('/');
    expect(container.querySelector('.public-shell')).toBeTruthy();

    const reveals = Array.from(container.querySelectorAll('.ss-reveal'));
    expect(reveals.length).toBeGreaterThan(6);
    expect(container.querySelector('.ss-reveal[data-reveal="left"]')).toBeTruthy();
    expect(container.querySelector('.ss-reveal[data-reveal="right"]')).toBeTruthy();
    expect(container.querySelector('.ss-reveal[data-reveal="top"]')).toBeTruthy();
    expect(container.querySelector('.ss-reveal[data-reveal="bottom"]')).toBeTruthy();
    for (const el of reveals) {
      expect(el.classList.contains('is-visible')).toBe(true);
    }

    cleanup();

    for (const path of ['/product', '/how-it-works', '/features', '/compatibility', '/security', '/faq', '/support', '/privacy', '/terms']) {
      const sub = renderAt(path);
      await waitFor(() => {
        expect(sub.container.querySelector('.public-shell')).toBeTruthy();
        const subReveals = Array.from(sub.container.querySelectorAll('.ss-reveal'));
        expect(subReveals.length).toBeGreaterThan(0);
        for (const el of subReveals) {
          expect(el.classList.contains('is-visible')).toBe(true);
        }
      });
      cleanup();
    }
  });

  it('shows mobile top-right Login button, scrolls to top on Sign in navigation, and renders Google symbol on Continue with Google', async () => {
    const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    const home = renderAt('/');
    const mobileActions = home.container.querySelector('.mobile-only-actions');
    expect(mobileActions).toBeTruthy();
    expect(mobileActions?.querySelector('a[href="/login"]')?.textContent).toBe('Login');
    home.unmount();

    const reg = renderAt('/register');
    const regGoogleBtn = reg.getByRole('button', { name: /Continue with Google/i });
    expect(regGoogleBtn).toBeInTheDocument();
    expect(regGoogleBtn.classList.contains('auth-google-btn')).toBe(true);
    expect(regGoogleBtn.querySelector('svg')).toBeTruthy();

    scrollSpy.mockClear();
    fireEvent.click(reg.getByRole('link', { name: /^Sign in$/i }));
    await waitFor(() => {
      expect(reg.getByRole('heading', { name: /Welcome Back/i })).toBeInTheDocument();
    });
    expect(scrollSpy).toHaveBeenCalledWith(expect.objectContaining({ top: 0, left: 0 }));

    const loginGoogleBtn = reg.getByRole('button', { name: /Continue with Google/i });
    expect(loginGoogleBtn).toBeInTheDocument();
    expect(loginGoogleBtn.classList.contains('auth-google-btn')).toBe(true);
    expect(loginGoogleBtn.querySelector('svg')).toBeTruthy();

    scrollSpy.mockRestore();
    reg.unmount();
  });

  it('uses compact responsive mobile dashboard topbar & notification popover and navigates to website home when clicking SMART SWITCH logo', async () => {
    window.localStorage.setItem('smart_switch_refresh_token', 'verified-ref-logo');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/api/auth/refresh')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                accessToken: 'jwt-logo',
                refreshToken: 'verified-ref-logo',
                otpVerified: true,
                user: { id: 'usr-logo', email: 'logo@example.com', fullName: 'Naga Kumar', timezone: 'UTC' },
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
                unreadNotifications: 3,
                devices: [],
                recentActivity: [],
              },
            }),
          };
        }
        if (url.includes('/api/notifications/critical-alerts')) {
          return { ok: true, status: 200, json: async () => ({ success: true, data: [] }) };
        }
        if (url.includes('/api/notifications')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                items: [
                  {
                    id: 'n-1',
                    title: 'Charging threshold reached',
                    body: 'Charger stopped safely at 80%.',
                    isRead: false,
                    severity: 'info',
                    category: 'CHARGING',
                    createdAt: new Date().toISOString(),
                  },
                ],
                unreadCount: 3,
                criticalUnreadCount: 0,
              },
            }),
          };
        }
        return { ok: true, status: 200, json: async () => ({ success: true, data: {} }) };
      })
    );

    const view = renderAt('/app');
    expect(await screen.findByRole('heading', { level: 1, name: /^Connect Your Smart Switch$/i })).toBeInTheDocument();

    expect(view.container.querySelector('.dash-topbar-left')).toBeTruthy();
    expect(view.container.querySelector('.dash-mobile-brand')).toBeTruthy();

    // Notifications bell uses dedicated pill + opens responsive .topbar-notif-popover
    const bellBtn = screen.getByRole('button', { name: /Notification Center Menu/i });
    expect(bellBtn.classList.contains('topbar-notif-btn')).toBe(true);
    fireEvent.click(bellBtn);
    const popover = view.container.querySelector('.topbar-notif-popover');
    expect(popover).toBeTruthy();
    expect(popover?.textContent).toContain('Charging threshold reached');

    // Dashboard route renders separate Dashboard Overview with responsive header + actions
    fireEvent.click(screen.getByRole('link', { name: /^Dashboard$/i }));
    expect(await screen.findByRole('heading', { level: 1, name: /Dashboard Overview/i })).toBeInTheDocument();
    expect(view.container.querySelector('.dash-page-header')).toBeTruthy();
    expect(view.container.querySelector('.dash-page-actions')).toBeTruthy();

    // Clicking SMART SWITCH logo returns logged-in user immediately to Smart Charging Home (not Dashboard, not Public Home)
    const logoLinks = screen.getAllByRole('link', { name: /SMART SWITCH Home/i });
    fireEvent.click(logoLinks[0]);
    expect(await screen.findByRole('heading', { level: 1, name: /^Connect Your Smart Switch$/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Home$/i })).toHaveAttribute('aria-current', 'page');

    view.unmount();
    window.localStorage.clear();
  });
});
