import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  Bluetooth,
  FolderKanban,
  PlusCircle,
  QrCode,
  RefreshCw,
  Search,
  Send,
  Smartphone,
  Terminal,
  Trash2,
  Wifi,
} from 'lucide-react';
import { parsePairingQrPayload } from '@smart-switch/shared-types';
import type {
  DeviceDetailBundle,
  DeviceGroup,
  DeviceRoom,
  SmartSwitchDevice,
} from '@smart-switch/shared-types';
import {
  AppButton,
  AppHeader,
  AppInput,
  AppLoader,
  AutomationCard,
  ConfirmationDialog,
  ConnectionIndicator,
  DeviceCard,
  DeviceStatusBadge,
  EmptyState,
  ErrorState,
} from '../../components';
import { useDashboard } from '../../context/DashboardContext';
import { webServices } from '../../services/webServices';
import { RoomsAndGroupsManager } from './DeviceManagementComponents';

export const DevicesPage: React.FC = () => {
  const { devices: ctxDevices, isLoading, error, refreshOverview, selectDevice } = useDashboard();
  const navigate = useNavigate();

  const [rooms, setRooms] = useState<DeviceRoom[]>([]);
  const [groups, setGroups] = useState<DeviceGroup[]>([]);
  const [showOrgManager, setShowOrgManager] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ONLINE' | 'OFFLINE'>('ALL');
  const [roomFilter, setRoomFilter] = useState<string>('ALL');
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'newest' | 'name_asc' | 'name_desc' | 'last_seen'>('newest');

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkTargetRoomId, setBulkTargetRoomId] = useState<string>('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMsg, setBulkMsg] = useState<string | null>(null);
  const [devicesOverride, setDevicesOverride] = useState<SmartSwitchDevice[] | null>(null);

  const loadOrganization = async () => {
    const [devRes, roomsRes, groupsRes] = await Promise.all([
      webServices.device.listDevices(),
      webServices.device.listRooms(),
      webServices.device.listGroups(),
    ]);
    if (devRes.ok) setDevicesOverride(devRes.data);
    if (roomsRes.ok) setRooms(roomsRes.data);
    if (groupsRes.ok) setGroups(groupsRes.data);
  };

  useEffect(() => {
    void loadOrganization();
  }, [ctxDevices.length]);

  const devices = devicesOverride ?? ctxDevices;

  const filteredDevices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = devices.filter((dev) => {
      if (statusFilter === 'ONLINE' && !dev.isOnline) return false;
      if (statusFilter === 'OFFLINE' && dev.isOnline) return false;
      if (roomFilter === 'UNASSIGNED' && dev.roomId) return false;
      if (roomFilter !== 'ALL' && roomFilter !== 'UNASSIGNED' && dev.roomId !== roomFilter) return false;
      if (groupFilter !== 'ALL' && !(dev.groupIds ?? []).includes(groupFilter)) return false;
      if (!q) return true;
      return (
        dev.name.toLowerCase().includes(q) ||
        dev.publicDeviceId.toLowerCase().includes(q) ||
        dev.model.toLowerCase().includes(q) ||
        (dev.roomName ?? '').toLowerCase().includes(q)
      );
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'name_asc') return a.name.localeCompare(b.name);
      if (sortBy === 'name_desc') return b.name.localeCompare(a.name);
      if (sortBy === 'last_seen') {
        return (b.lastSeenAt ? new Date(b.lastSeenAt).getTime() : 0) -
          (a.lastSeenAt ? new Date(a.lastSeenAt).getTime() : 0);
      }
      return new Date(b.pairedAt).getTime() - new Date(a.pairedAt).getTime();
    });
  }, [devices, searchQuery, statusFilter, roomFilter, groupFilter, sortBy]);

  const toggleSelect = (deviceId: string) => {
    setSelectedIds((prev) =>
      prev.includes(deviceId) ? prev.filter((id) => id !== deviceId) : [...prev, deviceId]
    );
  };

  const handleBulkMoveRoom = async () => {
    if (selectedIds.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    setBulkMsg(null);
    const res = await webServices.device.bulkAssignRoom(
      selectedIds,
      bulkTargetRoomId ? bulkTargetRoomId : null
    );
    setBulkBusy(false);
    if (res.ok) {
      setSelectedIds([]);
      await Promise.all([refreshOverview(), loadOrganization()]);
      setBulkMsg(`Moved ${res.data.updatedCount} device(s) to selected room.`);
    } else {
      setBulkMsg(res.error.message);
    }
  };

  return (
    <div>
      <AppHeader
        title={`My Devices (${devices.length})`}
        subtitle="Manage, monitor, organize by room, and inspect all SMART SWITCH units connected to your account."
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Link to="/app/firmware/history" className="btn btn-outline btn-sm">
              Firmware History
            </Link>
            <AppButton
              variant="outline"
              size="sm"
              onClick={() => setShowOrgManager((v) => !v)}
            >
              <FolderKanban size={14} />
              <span>{showOrgManager ? 'Hide Rooms & Groups' : 'Manage Rooms & Groups'}</span>
            </AppButton>
            <Link to="/app/devices/add" className="btn btn-primary btn-sm">
              <PlusCircle size={14} /> Add Device
            </Link>
          </div>
        }
      />

      {showOrgManager && (
        <RoomsAndGroupsManager
          rooms={rooms}
          groups={groups}
          devices={devices}
          onChanged={async () => {
            await Promise.all([refreshOverview(), loadOrganization()]);
          }}
        />
      )}

      {/* Search, Room, Group, Status, and Sort Filters */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, alignItems: 'end' }}>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="dev-search" className="field-label">Search Devices</label>
            <div style={{ position: 'relative' }}>
              <input
                id="dev-search"
                className="input"
                placeholder="Name, sw_ ID, model, room..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{ paddingLeft: 34 }}
              />
              <Search size={15} style={{ position: 'absolute', left: 10, top: 12, color: 'var(--text-muted)' }} />
            </div>
          </div>

          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="dev-room-filter" className="field-label">Room</label>
            <select
              id="dev-room-filter"
              className="select"
              value={roomFilter}
              onChange={(e) => setRoomFilter(e.target.value)}
            >
              <option value="ALL">All Rooms</option>
              <option value="UNASSIGNED">Unassigned</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.deviceCount ?? 0})
                </option>
              ))}
            </select>
          </div>

          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="dev-group-filter" className="field-label">Custom Group</label>
            <select
              id="dev-group-filter"
              className="select"
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
            >
              <option value="ALL">All Groups</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({g.deviceCount})
                </option>
              ))}
            </select>
          </div>

          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="dev-status-filter" className="field-label">Connection</label>
            <select
              id="dev-status-filter"
              className="select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ONLINE' | 'OFFLINE')}
            >
              <option value="ALL">All Connections</option>
              <option value="ONLINE">Online Only</option>
              <option value="OFFLINE">Offline Only</option>
            </select>
          </div>

          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="dev-sort" className="field-label">Sort Order</label>
            <select
              id="dev-sort"
              className="select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            >
              <option value="newest">Recently Registered</option>
              <option value="name_asc">Name (A-Z)</option>
              <option value="name_desc">Name (Z-A)</option>
              <option value="last_seen">Last Communication</option>
            </select>
          </div>
        </div>

        {/* Bulk selection bar */}
        {selectedIds.length > 0 && (
          <div
            style={{
              marginTop: 14,
              paddingTop: 14,
              borderTop: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <strong style={{ fontSize: 13 }}>{selectedIds.length} device(s) selected</strong>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <select
                aria-label="Target room for selected devices"
                className="select"
                value={bulkTargetRoomId}
                onChange={(e) => setBulkTargetRoomId(e.target.value)}
              >
                <option value="">Unassigned (No Room)</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <AppButton size="sm" loading={bulkBusy} onClick={() => void handleBulkMoveRoom()}>
                Move Selected to Room
              </AppButton>
              <AppButton size="sm" variant="ghost" onClick={() => setSelectedIds([])}>
                Clear Selection
              </AppButton>
            </div>
          </div>
        )}
        {bulkMsg && <p style={{ fontSize: 13, color: 'var(--info)', margin: '10px 0 0' }}>{bulkMsg}</p>}
      </div>

      {isLoading && devices.length === 0 ? (
        <AppLoader label="Loading devices..." />
      ) : error ? (
        <ErrorState message={error.message} code={error.code} onRetry={() => void refreshOverview()} />
      ) : filteredDevices.length === 0 ? (
        <EmptyState
          title={devices.length === 0 ? 'No registered devices' : 'No matching devices'}
          description={
            devices.length === 0
              ? 'Add a SMART SWITCH controller to begin managing power automation.'
              : 'Adjust your room, group, connection filter, or search term.'
          }
          action={
            devices.length === 0 ? (
              <Link to="/app/devices/add" className="btn btn-primary btn-sm">
                Add Device
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="grid-3">
          {filteredDevices.map((dev) => (
            <DeviceCard
              key={dev.id}
              device={dev}
              selectable
              selected={selectedIds.includes(dev.id)}
              onToggleSelect={toggleSelect}
              onSelect={(d) => {
                selectDevice(d.id);
                navigate(`/app/devices/${d.id}`);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export const AddDevicePage: React.FC = () => {
  const { refreshOverview } = useDashboard();
  const [rawCode, setRawCode] = useState('');
  const [friendlyName, setFriendlyName] = useState('');
  const [claimCode, setClaimCode] = useState('');
  const [publicId, setPublicId] = useState('');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleParseQr = () => {
    setErrorMsg(null);
    const parsed = parsePairingQrPayload(rawCode);
    if (!parsed.ok) {
      setErrorMsg(parsed.error);
      return;
    }
    setPublicId(parsed.payload.publicDeviceId);
    setClaimCode(parsed.payload.claimCode);
    setStatusMsg(`Validated QR payload for ${parsed.payload.publicDeviceId}.`);
  };

  const handleClaimIntent = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    if (!publicId.trim() || !claimCode.trim()) {
      setErrorMsg('Enter both the device public ID (sw_...) and pairing claim code.');
      return;
    }
    setLoading(true);
    const intent = await webServices.device.claimPairingIntent({
      publicDeviceId: publicId.trim(),
      claimCode: claimCode.trim(),
    });
    setLoading(false);

    if (!intent.ok) {
      setErrorMsg(intent.error.message);
      return;
    }

    setSessionId(intent.data.pairingSessionId);
    setStatusMsg(
      `Pairing session ${intent.data.pairingSessionId} created. Complete physical BLE challenge verification and Wi-Fi provisioning in the SMART SWITCH Mobile App.`
    );
    await refreshOverview();
  };

  const handleReset = () => {
    setRawCode('');
    setFriendlyName('');
    setClaimCode('');
    setPublicId('');
    setSessionId(null);
    setStatusMsg(null);
    setErrorMsg(null);
  };

  return (
    <div>
      <AppHeader
        title="Add Device"
        subtitle="Pair a new SMART SWITCH controller securely to your authenticated account."
      />
      <div className="grid-2">
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
            <Smartphone size={20} color="var(--accent)" />
            <h2 className="card-title">Guided Hardware Onboarding</h2>
          </div>
          <ol style={{ fontSize: 13.5, color: 'var(--text-secondary)', paddingLeft: 18, lineHeight: 1.7 }}>
            <li>Power on the SMART SWITCH unit and confirm the pairing LED indicator is blinking.</li>
            <li>Open the SMART SWITCH Android or iOS app to scan the QR label and discover over Bluetooth Low Energy.</li>
            <li>Complete the cryptographic BLE challenge handshake to verify physical device control.</li>
            <li>Provision local Wi-Fi credentials over BLE (never uploaded or logged to cloud DB).</li>
          </ol>
          <div
            style={{
              padding: 12,
              borderRadius: 10,
              background: 'var(--surface-muted)',
              fontSize: 13,
              color: 'var(--text-muted)',
            }}
          >
            Security policy: QR codes never contain permanent secrets or Wi-Fi passwords. Already-claimed devices reject duplicate binding.
          </div>
        </div>

        <form className="card" onSubmit={handleClaimIntent} noValidate>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <QrCode size={20} color="var(--accent)" />
            <h2 className="card-title">Claim &amp; Pairing Session</h2>
          </div>

          <AppInput
            label="Paste QR Payload (Optional)"
            placeholder='smartswitch://pair?v=1&pid=sw_...&claim=...'
            value={rawCode}
            onChange={(e) => setRawCode(e.target.value)}
          />
          <div style={{ marginBottom: 16 }}>
            <AppButton type="button" variant="outline" size="sm" onClick={handleParseQr}>
              Validate QR Payload
            </AppButton>
          </div>

          <AppInput
            label="Public Device ID"
            placeholder="sw_01ABC..."
            value={publicId}
            onChange={(e) => setPublicId(e.target.value)}
            required
          />
          <AppInput
            label="Claim Code"
            placeholder="Printed pairing claim code"
            value={claimCode}
            onChange={(e) => setClaimCode(e.target.value)}
            required
          />
          <AppInput
            label="Friendly Device Name (Optional)"
            placeholder="e.g., Study Room Charger"
            value={friendlyName}
            onChange={(e) => setFriendlyName(e.target.value)}
          />

          {errorMsg && (
            <p role="alert" className="field-error" style={{ marginBottom: 12 }}>
              {errorMsg}
            </p>
          )}
          {statusMsg && (
            <p role="status" style={{ fontSize: 13, color: 'var(--success)', marginBottom: 12 }}>{statusMsg}</p>
          )}

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <AppButton type="submit" loading={loading}>
              {sessionId ? 'Retry Pairing Session' : 'Initiate Pairing Intent'}
            </AppButton>
            {(sessionId || publicId || claimCode) && (
              <AppButton type="button" variant="outline" onClick={handleReset}>
                Cancel / Reset
              </AppButton>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};

export const DeviceDetailPage: React.FC = () => {
  const { deviceId } = useParams<{ deviceId: string }>();
  const navigate = useNavigate();
  const { refreshOverview } = useDashboard();

  const [bundle, setBundle] = useState<DeviceDetailBundle | null>(null);
  const [rooms, setRooms] = useState<DeviceRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);

  const [renameValue, setRenameValue] = useState('');
  const [selectedRoomId, setSelectedRoomId] = useState<string>('');
  const [wifiSsidInput, setWifiSsidInput] = useState('');
  const [savingDevice, setSavingDevice] = useState(false);

  const [transferEmail, setTransferEmail] = useState('');
  const [transferProof, setTransferProof] = useState('');
  const [transferring, setTransferring] = useState(false);

  const [refreshingConn, setRefreshingConn] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [feedback, setFeedback] = useState<{ error?: boolean; text: string } | null>(null);

  const loadDetail = async () => {
    if (!deviceId) return;
    setLoading(true);
    setError(null);
    const [res, roomsRes] = await Promise.all([
      webServices.device.getDeviceDetail(deviceId),
      webServices.device.listRooms(),
    ]);
    setLoading(false);
    if (res.ok) {
      setBundle(res.data);
      setRenameValue(res.data.device.name);
      setSelectedRoomId(res.data.device.roomId ?? '');
      setWifiSsidInput(res.data.device.wifiSsid ?? '');
    } else {
      setError({ message: res.error.message, code: res.error.code });
    }
    if (roomsRes.ok) {
      setRooms(roomsRes.data);
    }
  };

  useEffect(() => {
    void loadDetail();
  }, [deviceId]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deviceId || !renameValue.trim() || savingDevice) return;
    setSavingDevice(true);
    setFeedback(null);
    const res = await webServices.device.updateDevice(deviceId, {
      name: renameValue.trim(),
      roomId: selectedRoomId ? selectedRoomId : null,
      wifiSsid: wifiSsidInput.trim() ? wifiSsidInput.trim() : null,
    });
    setSavingDevice(false);
    if (res.ok) {
      await Promise.all([loadDetail(), refreshOverview()]);
      setFeedback({ text: 'Device name, room, and settings saved.' });
    } else {
      setFeedback({ error: true, text: res.error.message });
    }
  };

  const handleRefreshStatus = async () => {
    if (!deviceId || refreshingConn) return;
    setRefreshingConn(true);
    setFeedback(null);
    const res = await webServices.device.refreshDeviceStatus(deviceId);
    setRefreshingConn(false);
    if (res.ok) {
      setFeedback({ error: !res.data.refreshed, text: res.data.message });
      void loadDetail();
    } else {
      setFeedback({ error: true, text: res.error.message });
    }
  };

  const handleReconcileCloud = async () => {
    if (!deviceId || refreshingConn) return;
    setRefreshingConn(true);
    setFeedback(null);
    const res = await webServices.device.reconcileDeviceCloud(deviceId);
    setRefreshingConn(false);
    if (res.ok) {
      setFeedback({ text: 'Cloud reconciliation triggered. Awaiting controller sync.' });
      void loadDetail();
    } else {
      setFeedback({ error: true, text: res.error.message });
    }
  };

  const handleDelete = async () => {
    if (!deviceId) return;
    setDeleting(true);
    const res = await webServices.device.removeDevice(deviceId);
    setDeleting(false);
    setDeleteConfirmOpen(false);
    if (res.ok) {
      await refreshOverview();
      navigate('/app/devices');
    } else {
      setFeedback({ error: true, text: res.error.message });
    }
  };

  if (loading) return <AppLoader label="Loading device details..." />;
  if (error || !bundle) {
    return (
      <ErrorState
        message={error?.message ?? 'Device could not be loaded.'}
        code={error?.code}
        onRetry={() => void loadDetail()}
      />
    );
  }

  const { device, rule, health, faults = [], commands = [], activity = [], latestTelemetry } = bundle;

  return (
    <div>
      <AppHeader
        title={device.name}
        subtitle={`Public ID: ${device.publicDeviceId} • Model: ${device.model}`}
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <AppButton
              variant="outline"
              size="sm"
              onClick={() => navigate(`/app/devices/${device.id}/firmware`)}
            >
              Firmware &amp; OTA
            </AppButton>
            <AppButton
              variant="outline"
              size="sm"
              loading={refreshingConn}
              onClick={() => void handleRefreshStatus()}
            >
              <RefreshCw size={14} /> Refresh Status
            </AppButton>
            <AppButton
              variant="danger"
              size="sm"
              icon={<Trash2 size={14} />}
              onClick={() => setDeleteConfirmOpen(true)}
            >
              Remove Device
            </AppButton>
          </div>
        }
      />

      {feedback && (
        <div
          role={feedback.error ? 'alert' : 'status'}
          className="card"
          style={{
            marginBottom: 16,
            borderColor: feedback.error ? 'var(--danger)' : 'var(--accent)',
            color: feedback.error ? 'var(--danger)' : 'var(--info)',
            fontSize: 13.5,
          }}
        >
          {feedback.text}
        </div>
      )}

      {/* Overview + Connectivity */}
      <div className="grid-2" style={{ marginBottom: 20 }}>
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Overview &amp; Connection</h2>
            <DeviceStatusBadge relayState={device.relayState} isOnline={device.isOnline} />
          </div>
          <div style={{ display: 'grid', gap: 8, fontSize: 13.5 }}>
            <div>Transport: <ConnectionIndicator transport={device.transport} /></div>
            <div>Bluetooth State: <strong>{device.bluetoothState ?? 'disconnected'}</strong></div>
            <div>Wi-Fi State: <strong>{device.wifiState ?? (device.isOnline ? 'connected' : 'disconnected')}</strong></div>
            <div>Cloud State: <strong>{device.cloudState ?? (device.isOnline ? 'connected' : 'disconnected')}</strong></div>
            <div>Current Room: <strong>{device.roomName ?? 'Unassigned'}</strong></div>
            <div>Firmware Version: <strong>{device.firmwareVersion ?? 'Not reported by hardware'}</strong></div>
            <div>Registered: {new Date(device.pairedAt).toLocaleString()}</div>
            <div>Last Communication: {device.lastSeenAt ? new Date(device.lastSeenAt).toLocaleString() : 'Unavailable'}</div>
            <div>Last Cloud Sync: {device.lastSynchronizedAt ? new Date(device.lastSynchronizedAt).toLocaleString() : 'Unavailable'}</div>
            {device.lastErrorMessage && (
              <div style={{ color: 'var(--danger)' }}>Last Connection Error: {device.lastErrorMessage}</div>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
            <AppButton size="sm" variant="outline" loading={refreshingConn} onClick={() => void handleReconcileCloud()}>
              Retry Cloud Sync
            </AppButton>
            <Link to="/app/control" className="btn btn-primary btn-sm">
              Open Charging Control
            </Link>
          </div>
        </div>

        <AutomationCard rule={rule} onEdit={() => navigate('/app/automation')} />
      </div>

      {/* Distinct Phone Battery vs Hardware Electrical Telemetry */}
      <div className="grid-2" style={{ marginBottom: 20 }}>
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Phone-Reported Battery Telemetry</h2>
            {latestTelemetry?.isStale && <span className="badge badge-warning">Stale</span>}
          </div>
          <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 0 }}>
            Source: Paired smartphone OS battery service (kept separate from hardware electrical sensors).
          </p>
          <div style={{ display: 'grid', gap: 8, fontSize: 14 }}>
            <div>
              Latest Phone Battery %:{' '}
              <strong>
                {latestTelemetry?.batteryPercentage !== null && latestTelemetry?.batteryPercentage !== undefined
                  ? `${latestTelemetry.batteryPercentage}%`
                  : 'Unavailable'}
              </strong>
            </div>
            <div>Reported State: <strong>{latestTelemetry?.chargingState ?? 'unknown'}</strong></div>
            <div>
              Telemetry Timestamp:{' '}
              {latestTelemetry?.reportedAt ? new Date(latestTelemetry.reportedAt).toLocaleString() : 'Unavailable'}
            </div>
            {rule && (
              <div>
                Configured Thresholds: Start at <strong>{rule.startPercent}%</strong> / Stop at <strong>{rule.stopPercent}%</strong>
              </div>
            )}
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Controller Electrical Health &amp; Faults</h2>
            {health?.connectivity.isStale && <span className="badge badge-warning">Stale Hardware Telemetry</span>}
          </div>
          {!health ? (
            <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No electrical sensor snapshot recorded yet.</p>
          ) : (
            <div style={{ display: 'grid', gap: 8, fontSize: 14 }}>
              <div>
                USB Voltage:{' '}
                <strong>
                  {health.metrics.outputVoltage.available
                    ? `${health.metrics.outputVoltage.value} ${health.metrics.outputVoltage.unit}`
                    : 'Unavailable'}
                </strong>
              </div>
              <div>
                USB Current:{' '}
                <strong>
                  {health.metrics.outputCurrent.available
                    ? `${health.metrics.outputCurrent.value} ${health.metrics.outputCurrent.unit}`
                    : 'Unavailable'}
                </strong>
              </div>
              <div>
                Output Power (Calculated):{' '}
                <strong>
                  {health.metrics.computedOutputPower.available
                    ? `${health.metrics.computedOutputPower.value} ${health.metrics.computedOutputPower.unit}`
                    : 'Unavailable'}
                </strong>
              </div>
              <div>
                Controller Temperature:{' '}
                <strong>
                  {health.metrics.controllerTemperature.available
                    ? `${health.metrics.controllerTemperature.value} ${health.metrics.controllerTemperature.unit}`
                    : 'Unavailable'}
                </strong>
              </div>
              {faults.filter((f) => f.status === 'ACTIVE').length > 0 && (
                <div style={{ color: 'var(--danger)', fontSize: 13 }}>
                  Active Faults:{' '}
                  {faults
                    .filter((f) => f.status === 'ACTIVE')
                    .map((f) => `${f.fault_code} (${f.description})`)
                    .join('; ')}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Rename, Room Assignment & Safe Network Display */}
      <div className="grid-2" style={{ marginBottom: 20 }}>
        <form className="card" onSubmit={handleSaveSettings}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <Wifi size={18} color="var(--accent)" />
            <h2 className="card-title" style={{ margin: 0 }}>Rename, Room &amp; Network Info</h2>
          </div>
          <AppInput
            label="Device Display Name"
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            required
          />
          <div className="field">
            <label htmlFor="detail-room" className="field-label">Assigned Room</label>
            <select
              id="detail-room"
              className="select"
              value={selectedRoomId}
              onChange={(e) => setSelectedRoomId(e.target.value)}
            >
              <option value="">Unassigned</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <AppInput
            label="Current Wi-Fi Network Label (SSID Only)"
            value={wifiSsidInput}
            onChange={(e) => setWifiSsidInput(e.target.value)}
            placeholder="Reported Wi-Fi network name"
            hint="Wi-Fi passwords are NEVER stored in the cloud. Use Mobile App BLE Provisioning to change router credentials."
          />
          <AppButton type="submit" loading={savingDevice}>
            Save Device Settings
          </AppButton>
        </form>

        {/* Network Setup & Bluetooth Instructions + Ownership Transfer */}
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <Bluetooth size={18} color="var(--accent)" />
            <h2 className="card-title" style={{ margin: 0 }}>Network Reconfiguration &amp; Ownership</h2>
          </div>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 0 }}>
            To update Wi-Fi credentials or recover from router changes, open the SMART SWITCH Mobile App near your controller and choose Wi-Fi Setup over Bluetooth. Cloud disconnects never turn off local hardware protections.
          </p>

          <div style={{ borderTop: '1px solid var(--border)', paddingTop: 14, marginTop: 14 }}>
            <h3 style={{ fontSize: 14, fontWeight: 700, marginBottom: 8 }}>Transfer Device Ownership</h3>
            <AppInput
              label="Recipient Email"
              type="email"
              value={transferEmail}
              onChange={(e) => setTransferEmail(e.target.value)}
              placeholder="recipient@example.com"
            />
            <AppInput
              label="Hardware Control Proof (HMAC)"
              value={transferProof}
              onChange={(e) => setTransferProof(e.target.value)}
              placeholder="Signed hardware transfer proof"
            />
            <AppButton
              variant="outline"
              size="sm"
              loading={transferring}
              onClick={async () => {
                if (!deviceId || !transferEmail.trim() || !transferProof.trim()) return;
                setTransferring(true);
                const res = await webServices.http.request(
                  `/api/devices/${encodeURIComponent(deviceId)}/transfer-ownership`,
                  {
                    method: 'POST',
                    body: {
                      target_owner_email: transferEmail.trim(),
                      device_proof: transferProof.trim(),
                    },
                  }
                );
                setTransferring(false);
                if (res.ok) {
                  await refreshOverview();
                  navigate('/app/devices');
                } else {
                  setFeedback({ error: true, text: res.error.message });
                }
              }}
            >
              <Send size={13} /> Transfer Ownership
            </AppButton>
          </div>
        </div>
      </div>

      {/* Command History & Activity Timeline */}
      <div className="grid-2">
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <Terminal size={18} color="var(--accent)" />
            <h2 className="card-title" style={{ margin: 0 }}>Command History</h2>
          </div>
          {commands.length === 0 ? (
            <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No commands dispatched to this controller yet.</p>
          ) : (
            <div style={{ maxHeight: 340, overflowY: 'auto' }}>
              {commands.map((cmd) => (
                <div key={cmd.id} className="activity-row">
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 600 }}>
                      {cmd.commandType} <code style={{ fontSize: 11 }}>{cmd.commandIdentifier}</code>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      Requested {new Date(cmd.createdAt).toLocaleString()}
                      {cmd.executedAt ? ` • Executed ${new Date(cmd.executedAt).toLocaleString()}` : ''}
                      {cmd.errorMessage ? ` • ${cmd.errorMessage}` : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span
                      className={`badge ${
                        cmd.commandStatus === 'EXECUTED'
                          ? 'badge-success'
                          : cmd.commandStatus === 'FAILED' || cmd.commandStatus === 'EXPIRED'
                          ? 'badge-danger'
                          : cmd.commandStatus === 'CANCELLED'
                          ? 'badge-neutral'
                          : 'badge-info'
                      }`}
                    >
                      {cmd.commandStatus}
                    </span>
                    {(cmd.commandStatus === 'PENDING' || cmd.commandStatus === 'SENT') && (
                      <AppButton
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          if (!deviceId) return;
                          const cRes = await webServices.device.cancelDeviceCommand(deviceId, cmd.id);
                          if (cRes.ok) void loadDetail();
                        }}
                      >
                        Cancel
                      </AppButton>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <Activity size={18} color="var(--accent)" />
            <h2 className="card-title" style={{ margin: 0 }}>Device Activity Timeline</h2>
          </div>
          {activity.length === 0 ? (
            <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No activity events recorded yet.</p>
          ) : (
            <div style={{ maxHeight: 340, overflowY: 'auto' }}>
              {activity.map((ev) => (
                <div key={ev.id} className="activity-row">
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 600 }}>{ev.summary}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      Source: {ev.eventSource} • {new Date(ev.occurredAt).toLocaleString()}
                    </div>
                  </div>
                  <span className="badge badge-neutral">{ev.eventType}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <ConfirmationDialog
        open={deleteConfirmOpen}
        title="Remove device from your account?"
        message="This unbinds the SMART SWITCH controller from your account, disables cloud schedules, and preserves historical audit logs without erasing physical hardware firmware."
        confirmLabel="Remove Device"
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteConfirmOpen(false)}
      />
    </div>
  );
};
