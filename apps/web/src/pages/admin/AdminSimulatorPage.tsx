import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Cpu,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Square,
  Trash2,
  WifiOff,
  Zap,
} from 'lucide-react';
import type {
  SimulatorDeviceDetailDto,
  SimulatorFaultType,
  SimulatorScenarioRunDto,
  SimulatorTelemetryScenario,
  SimulatorVirtualDeviceDto,
} from '@smart-switch/shared-types';
import { AppButton, AppHeader, AppInput, AppLoader, ConfirmationDialog, ErrorState } from '../../components';
import { webServices } from '../../services/webServices';

const TELEMETRY_SCENARIOS: SimulatorTelemetryScenario[] = [
  'normal',
  'increasing',
  'decreasing',
  'at_threshold',
  'unavailable',
  'stale',
  'sudden_change',
  'invalid',
  'interrupted',
  'spike',
  'high_temp',
  'overcurrent',
  'missing_electrical',
];

const FAULT_TYPES: SimulatorFaultType[] = [
  'OVERCURRENT',
  'OVERTEMPERATURE',
  'OVERVOLTAGE',
  'UNDERVOLTAGE',
  'SENSOR_FAILURE',
  'RELAY_FAILURE',
  'CONTROLLER_RESTART',
  'WATCHDOG_EVENT',
  'FIRMWARE_VERIFICATION_FAILURE',
];

const AUTOMATED_SCENARIOS = [
  { key: 'SCENARIO_A_NORMAL_CHARGING', label: 'Scenario A: Normal Charging & Threshold Stop' },
  { key: 'SCENARIO_B_DEVICE_DISCONNECT', label: 'Scenario B: Device Disconnect & No False ACK' },
  { key: 'SCENARIO_C_STALE_TELEMETRY', label: 'Scenario C: Stale Telemetry & Safe Fallback' },
  { key: 'SCENARIO_D_TEMPERATURE_FAULT', label: 'Scenario D: Temperature Fault & Recovery' },
  { key: 'SCENARIO_E_FIRMWARE_FAILURE', label: 'Scenario E: Interrupted Firmware OTA Recovery' },
  { key: 'SCENARIO_F_OFFLINE_AUTOMATION', label: 'Scenario F: Offline Local Simulation & Reconnect' },
] as const;

export const AdminSimulatorPage: React.FC = () => {
  const [devices, setDevices] = useState<SimulatorVirtualDeviceDto[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SimulatorDeviceDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [newName, setNewName] = useState('Virtual Charger Bench 1');
  const [newModel, setNewModel] = useState('SS-SIM-ESP32-V1');
  const [newBattery, setNewBattery] = useState('45');
  const [telScenario, setTelScenario] = useState<SimulatorTelemetryScenario>('normal');
  const [telBattery, setTelBattery] = useState('50');
  const [faultType, setFaultType] = useState<SimulatorFaultType>('OVERTEMPERATURE');
  const [latestRun, setLatestRun] = useState<SimulatorScenarioRunDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SimulatorVirtualDeviceDto | null>(null);

  const loadList = async (preserveId?: string | null) => {
    setLoading(true);
    setError(null);
    const res = await webServices.admin.listSimulatorDevices();
    setLoading(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    const list = Array.isArray(res.data) ? res.data : [];
    setDevices(list);
    const nextId = preserveId && list.some((d) => d.id === preserveId) ? preserveId : list[0]?.id ?? null;
    setSelectedId(nextId);
    if (nextId) void loadDetail(nextId);
    else setDetail(null);
  };

  const loadDetail = async (id: string) => {
    const res = await webServices.admin.getSimulatorDeviceDetail(id);
    if (res.ok) {
      setDetail(res.data);
      setTelScenario(res.data.device.telemetryScenario);
      setTelBattery(String(Math.round(res.data.device.simulatedBatteryPct)));
    }
  };

  useEffect(() => {
    void loadList();
  }, []);

  const createVirtualDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    const res = await webServices.admin.createSimulatorDevice({
      deviceName: newName.trim() || 'Virtual Charger Bench',
      hardwareModel: newModel.trim() || 'SS-SIM-ESP32-V1',
      initialBatteryPct: Number(newBattery) || 50,
    });
    setBusy(false);
    if (!res.ok) {
      setNotice(res.error.message);
      return;
    }
    setNotice(`Created SIMULATED DEVICE ${res.data.virtualDeviceCode}. Zero production tables affected.`);
    await loadList(res.data.id);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    setBusy(true);
    const res = await webServices.admin.deleteSimulatorDevice(target.id, 'DELETE SIMULATOR');
    setBusy(false);
    setNotice(res.ok ? `Deleted virtual device ${target.virtualDeviceCode}.` : res.error.message);
    await loadList();
  };

  const runAction = async (fn: () => Promise<{ ok: boolean; error?: { message: string } }>, okMsg: string) => {
    if (!selectedId) return;
    setBusy(true);
    const res = await fn();
    setBusy(false);
    setNotice(res.ok ? okMsg : res.error?.message ?? 'Simulator action failed.');
    await loadDetail(selectedId);
    const listRes = await webServices.admin.listSimulatorDevices();
    if (listRes.ok) setDevices(Array.isArray(listRes.data) ? listRes.data : []);
  };

  if (loading && devices.length === 0) return <AppLoader label="Loading isolated hardware simulator..." />;
  if (error) return <ErrorState message={error} onRetry={() => void loadList()} />;

  const dev = detail?.device ?? null;

  return (
    <div>
      <AppHeader
        title="Hardware Simulator & E2E Test Bench"
        subtitle="Strict Sandbox Isolation: Simulated telemetry, sessions, faults, and test notifications never touch real production hardware or customer records."
        actions={
          <span className="badge badge-warning" style={{ fontSize: 12, padding: '6px 10px' }}>
            SIMULATED DEVICE ENVIRONMENT ONLY
          </span>
        }
      />

      {notice && (
        <div className="card" style={{ marginBottom: 16, fontSize: 13 }}>
          {notice}
        </div>
      )}

      <div className="grid-2" style={{ marginBottom: 20 }}>
        {/* Create Virtual Device */}
        <form className="card" onSubmit={createVirtualDevice}>
          <h2 className="card-title">Create Virtual Smart Switch</h2>
          <AppInput label="Virtual Device Name" value={newName} onChange={(e) => setNewName(e.target.value)} required />
          <div className="grid-2">
            <AppInput label="Hardware Model" value={newModel} onChange={(e) => setNewModel(e.target.value)} required />
            <AppInput label="Initial Battery (%)" type="number" min={0} max={100} value={newBattery} onChange={(e) => setNewBattery(e.target.value)} />
          </div>
          <AppButton type="submit" loading={busy}>Create SIMULATED DEVICE</AppButton>
        </form>

        {/* Registered Virtual Devices */}
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <h2 className="card-title" style={{ margin: 0 }}>Registered Virtual Controllers ({devices.length})</h2>
            <AppButton size="sm" variant="outline" onClick={() => void loadList(selectedId)}>
              <RefreshCw size={13} /> Refresh
            </AppButton>
          </div>
          {devices.length === 0 ? (
            <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No virtual devices created yet.</p>
          ) : (
            <div style={{ display: 'grid', gap: 8, maxHeight: 240, overflowY: 'auto' }}>
              {devices.map((d) => (
                <div
                  key={d.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: 10,
                    borderRadius: 8,
                    border: d.id === selectedId ? '2px solid var(--accent)' : '1px solid var(--border)',
                    cursor: 'pointer',
                  }}
                  onClick={() => {
                    setSelectedId(d.id);
                    void loadDetail(d.id);
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <strong>{d.deviceName}</strong>
                      <span className="badge badge-warning">SIMULATED DEVICE</span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {d.virtualDeviceCode} • {d.simulationStatus.toUpperCase()} • {d.chargingState} • {d.simulatedBatteryPct}% SoC
                    </div>
                  </div>
                  <AppButton
                    size="sm"
                    variant="outline"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteTarget(d);
                    }}
                  >
                    <Trash2 size={13} />
                  </AppButton>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {dev && detail && (
        <>
          {/* Live Virtual Controller State & Clock */}
          <div className="card" style={{ marginBottom: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <Cpu size={18} />
                  <h2 className="card-title" style={{ margin: 0 }}>{dev.deviceName} ({dev.virtualDeviceCode})</h2>
                  <span className="badge badge-warning">SIMULATED DEVICE</span>
                  <span className={`badge ${dev.chargingState === 'FAULT' ? 'badge-danger' : dev.chargingState === 'ON' ? 'badge-success' : 'badge-info'}`}>
                    Relay: {dev.chargingState}
                  </span>
                </div>
                <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '4px 0 0' }}>
                  Model: {dev.hardwareModel} • Sim FW: v{dev.simulatedFirmwareVersion} • Mode: {dev.automationMode} ({dev.startPercentage}%–{dev.stopPercentage}%) • Runtime: {dev.simulationRuntimeSec}s • Sim Clock: {new Date(dev.simulatedClockMs).toISOString()}
                </p>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <AppButton size="sm" onClick={() => void runAction(() => webServices.admin.controlSimulatorLifecycle(dev.id, 'start'), 'Simulation started.')}><Play size={13} /> Start</AppButton>
                <AppButton size="sm" variant="outline" onClick={() => void runAction(() => webServices.admin.controlSimulatorLifecycle(dev.id, 'pause'), 'Simulation paused.')}><Pause size={13} /> Pause</AppButton>
                <AppButton size="sm" variant="outline" onClick={() => void runAction(() => webServices.admin.controlSimulatorLifecycle(dev.id, 'stop'), 'Simulation stopped.')}><Square size={13} /> Stop</AppButton>
                <AppButton size="sm" variant="outline" onClick={() => void runAction(() => webServices.admin.controlSimulatorLifecycle(dev.id, 'reset'), 'Simulation reset to clean baseline.')}><RotateCcw size={13} /> Reset</AppButton>
              </div>
            </div>

            <div className="grid-4">
              <div className="stat-card"><div className="stat-label">Sim Battery SoC</div><div className="stat-value">{dev.simulatedBatteryPct}%</div></div>
              <div className="stat-card"><div className="stat-label">Sim USB V / A</div><div className="stat-value">{dev.usbVoltageV ?? 'N/A'}V / {dev.usbCurrentA ?? 'N/A'}A</div></div>
              <div className="stat-card"><div className="stat-label">Sim Power / Energy</div><div className="stat-value">{dev.powerW ?? 'N/A'}W / {dev.energyWh}Wh</div></div>
              <div className="stat-card"><div className="stat-label">Temp / Health</div><div className="stat-value">{dev.temperatureC ?? 'N/A'}°C • {dev.deviceHealth}</div></div>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
              <AppButton size="sm" variant="outline" onClick={() => void runAction(() => webServices.admin.controlSimulatorClock(dev.id, { action: 'advance', advanceSeconds: 300 }), 'Advanced test clock +5 minutes.')}>Clock +5m</AppButton>
              <AppButton size="sm" variant="outline" onClick={() => void runAction(() => webServices.admin.controlSimulatorClock(dev.id, { action: 'advance', advanceSeconds: 1800 }), 'Advanced test clock +30 minutes.')}>Clock +30m</AppButton>
              <AppButton size="sm" variant="outline" onClick={() => void runAction(() => webServices.admin.controlSimulatorClock(dev.id, { action: 'advance', advanceSeconds: 3600 }), 'Advanced test clock +1 hour.')}>Clock +1h</AppButton>
              <AppButton size="sm" variant="outline" onClick={() => void runAction(() => webServices.admin.controlSimulatorClock(dev.id, { action: dev.clockPaused ? 'resume' : 'pause' }), dev.clockPaused ? 'Test clock resumed.' : 'Test clock paused.')}>
                {dev.clockPaused ? 'Resume Clock' : 'Pause Clock'}
              </AppButton>
            </div>
          </div>

          <div className="grid-2" style={{ marginBottom: 20 }}>
            {/* Telemetry & Charging Commands */}
            <div className="card">
              <h3 className="card-title"><Zap size={16} /> Telemetry &amp; Controller Command Simulation</h3>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="sim-tel-scen" className="field-label">Telemetry Scenario</label>
                  <select id="sim-tel-scen" className="select" value={telScenario} onChange={(e) => setTelScenario(e.target.value as SimulatorTelemetryScenario)}>
                    {TELEMETRY_SCENARIOS.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
                <AppInput label="Battery SoC (%)" type="number" min={0} max={100} value={telBattery} onChange={(e) => setTelBattery(e.target.value)} />
              </div>
              <AppButton
                size="sm"
                loading={busy}
                onClick={() =>
                  void runAction(
                    () => webServices.admin.updateSimulatorTelemetry(dev.id, { scenario: telScenario, batteryPct: Number(telBattery) || 0 }),
                    `Applied telemetry scenario '${telScenario}' through real automation engine.`
                  )
                }
              >
                Apply Telemetry &amp; Evaluate Automation
              </AppButton>

              <hr style={{ margin: '14px 0', borderColor: 'var(--border)' }} />
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {(['CHARGING_ON', 'CHARGING_OFF', 'AUTO_SOC', 'DURATION', 'SCHEDULE', 'PAUSE_AUTOMATION', 'EMERGENCY_OFF'] as const).map((cmd) => (
                  <AppButton
                    key={cmd}
                    size="sm"
                    variant={cmd === 'EMERGENCY_OFF' ? 'danger' : 'outline'}
                    onClick={() => void runAction(() => webServices.admin.sendSimulatorCommand(dev.id, { command: cmd }), `Dispatched simulated command ${cmd}.`)}
                  >
                    {cmd}
                  </AppButton>
                ))}
              </div>
            </div>

            {/* Connectivity, Faults & Firmware OTA */}
            <div className="card">
              <h3 className="card-title"><WifiOff size={16} /> Connectivity, Faults &amp; Firmware OTA</h3>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
                <AppButton size="sm" variant="outline" onClick={() => void runAction(() => webServices.admin.controlSimulatorConnectivity(dev.id, { cloudConnected: !dev.cloudConnected }), 'Toggled Cloud connectivity.')}>
                  Cloud: {dev.cloudConnected ? 'ON' : 'OFF'}
                </AppButton>
                <AppButton size="sm" variant="outline" onClick={() => void runAction(() => webServices.admin.controlSimulatorConnectivity(dev.id, { bleConnected: !dev.bleConnected }), 'Toggled BLE link.')}>
                  BLE: {dev.bleConnected ? 'ON' : 'OFF'}
                </AppButton>
                <AppButton size="sm" variant="outline" onClick={() => void runAction(() => webServices.admin.controlSimulatorConnectivity(dev.id, { wifiConnected: !dev.wifiConnected }), 'Toggled Wi-Fi link.')}>
                  Wi-Fi: {dev.wifiConnected ? 'ON' : 'OFF'}
                </AppButton>
                <AppButton size="sm" variant="outline" onClick={() => void runAction(() => webServices.admin.controlSimulatorConnectivity(dev.id, { websocketConnected: !dev.websocketConnected }), 'Toggled WebSocket.')}>
                  WS: {dev.websocketConnected ? 'ON' : 'OFF'}
                </AppButton>
              </div>

              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: 12 }}>
                <div className="field" style={{ flex: 1, minWidth: 160, marginBottom: 0 }}>
                  <label htmlFor="sim-fault-sel" className="field-label">Hardware Fault Scenario</label>
                  <select id="sim-fault-sel" className="select" value={faultType} onChange={(e) => setFaultType(e.target.value as SimulatorFaultType)}>
                    {FAULT_TYPES.map((f) => <option key={f} value={f}>{f}</option>)}
                  </select>
                </div>
                <AppButton size="sm" variant="danger" onClick={() => void runAction(() => webServices.admin.injectSimulatorFault(dev.id, { action: 'inject', faultType }), `Injected simulated fault ${faultType}.`)}>
                  <AlertTriangle size={13} /> Inject Fault
                </AppButton>
                <AppButton size="sm" variant="outline" onClick={() => void runAction(() => webServices.admin.injectSimulatorFault(dev.id, { action: 'recover' }), 'Cleared simulated fault lock.')}>
                  Recover
                </AppButton>
              </div>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <AppButton size="sm" variant="outline" onClick={() => void runAction(() => webServices.admin.simulateFirmwareOta(dev.id, { scenario: 'compatible_success', targetVersion: '1.2.0' }), 'Simulated successful OTA update.')}>Sim OTA Success</AppButton>
                <AppButton size="sm" variant="outline" onClick={() => void runAction(() => webServices.admin.simulateFirmwareOta(dev.id, { scenario: 'invalid_signature' }), 'Simulated Ed25519 signature rejection.')}>Sim Bad Signature</AppButton>
                <AppButton size="sm" variant="outline" onClick={() => void runAction(() => webServices.admin.simulateFirmwareOta(dev.id, { scenario: 'interrupted_transfer' }), 'Simulated interrupted transfer.')}>Sim Interrupted</AppButton>
                <AppButton size="sm" variant="outline" onClick={() => void runAction(() => webServices.admin.simulateFirmwareOta(dev.id, { scenario: 'rollback_recovery' }), 'Simulated dual-partition rollback.')}>Sim Rollback</AppButton>
              </div>
            </div>
          </div>

          {/* Automated E2E Test Scenarios */}
          <div className="card" style={{ marginBottom: 20 }}>
            <h3 className="card-title"><ShieldAlert size={16} /> Automated E2E Test Scenarios</h3>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
              {AUTOMATED_SCENARIOS.map((sc) => (
                <AppButton
                  key={sc.key}
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    setBusy(true);
                    const res = await webServices.admin.runSimulatorScenario(dev.id, sc.key);
                    setBusy(false);
                    if (res.ok) {
                      setLatestRun(res.data);
                      setNotice(`${sc.label}: ${res.data.passed ? 'PASSED' : 'FAILED'}`);
                      await loadDetail(dev.id);
                    }
                  }}
                >
                  {sc.label}
                </AppButton>
              ))}
            </div>
            {latestRun && (
              <div style={{ padding: 12, borderRadius: 8, background: 'var(--surface-muted)', fontSize: 13 }}>
                <strong>{latestRun.scenarioName} — {latestRun.passed ? 'PASSED' : 'FAILED'} [SIMULATED]</strong>
                <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  {latestRun.steps.map((s, idx) => (
                    <li key={idx}>{s.passed ? 'PASS' : 'FAIL'} — {s.step}: {s.detail}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Isolated Simulation Events & Analytics History */}
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <h3 className="card-title" style={{ margin: 0 }}><Activity size={16} /> Simulated Events, Sessions &amp; Notification Previews</h3>
              <span className="badge badge-info">
                Sim Sessions: {detail.analyticsSummary.totalSessions} • Sim Energy: {detail.analyticsSummary.totalSimulatedEnergyWh} Wh
              </span>
            </div>
            {detail.events.length === 0 ? (
              <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No simulator events recorded yet.</p>
            ) : (
              <div style={{ maxHeight: 280, overflowY: 'auto' }}>
                {detail.events.slice(0, 30).map((ev) => (
                  <div key={ev.id} className="activity-row">
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>{ev.title}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{ev.message}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{ev.category} • {ev.simulatedAt}</div>
                    </div>
                    <span className={`badge ${ev.severity === 'critical' ? 'badge-danger' : ev.severity === 'warning' ? 'badge-warning' : 'badge-info'}`}>
                      {ev.severity}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      <ConfirmationDialog
        open={Boolean(deleteTarget)}
        title="Delete Virtual Simulator Device?"
        message={`This permanently removes simulated telemetry, events, and sessions for ${deleteTarget?.deviceName ?? ''}. Production devices are unaffected.`}
        confirmLabel="Delete Virtual Device"
        variant="danger"
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
