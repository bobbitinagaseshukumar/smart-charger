import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  Bluetooth,
  FolderKanban,
  PlusCircle,
  RefreshCw,
  Search,
  Send,
  Terminal,
  Trash2,
  Wifi,
} from 'lucide-react';
import {
  formatBatterySourceLabel,
  formatChargingProtocolLabel,
  formatTargetDeviceCategoryLabel,
  TARGET_DEVICE_CATEGORY_OPTIONS,
  type ChargingMode,
  type DeviceDetailBundle,
  type DeviceGroup,
  type DeviceRoom,
  type SmartSwitchDevice,
  type TargetDeviceCategory,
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
  DeviceConnectionWizard,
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
  const { devices, refreshOverview } = useDashboard();
  const navigate = useNavigate();

  return (
    <div>
      <AppHeader
        title="Connect & Pair Device"
        subtitle="Connect a new SMART SWITCH controller via Wi-Fi or Bluetooth to your authenticated account."
        actions={
          <Link to="/app/devices" className="btn btn-outline btn-sm">
            Saved Devices ({devices.length})
          </Link>
        }
      />

      <DeviceConnectionWizard onPairedRefresh={refreshOverview} />

      {devices.length > 0 && (
        <div>
          <h2 style={{ fontSize: 18, margin: '8px 0 12px' }}>Your Saved Devices</h2>
          <div className="grid-3">
            {devices.map((dev) => (
              <DeviceCard
                key={dev.id}
                device={dev}
                onSelect={(d) => navigate(`/app/devices/${d.id}`)}
              />
            ))}
          </div>
        </div>
      )}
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

  const [newCategory, setNewCategory] = useState<TargetDeviceCategory>('smartphone');
  const [newTargetName, setNewTargetName] = useState('');
  const [newManufacturer, setNewManufacturer] = useState('');
  const [newModel, setNewModel] = useState('');
  const [newPreferredMode, setNewPreferredMode] = useState<ChargingMode>('DURATION');
  const [newDurationMin, setNewDurationMin] = useState(60);
  const [savingTarget, setSavingTarget] = useState(false);
  const [switchingTargetId, setSwitchingTargetId] = useState<string | null>(null);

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

  const {
    device,
    rule,
    health,
    faults = [],
    commands = [],
    activity = [],
    targetProfiles = [],
    activeTargetProfile = null,
    latestTelemetry,
  } = bundle;
  const capability = device.chargingCapability;

  const handleAddTargetProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deviceId || savingTarget) return;
    setSavingTarget(true);
    setFeedback(null);
    const res = await webServices.device.createTargetProfile(deviceId, {
      category: newCategory,
      displayName: newTargetName.trim() || undefined,
      manufacturer: newManufacturer.trim() || null,
      model: newModel.trim() || null,
      preferredMode: newPreferredMode,
      durationMinutes: Math.min(720, Math.max(1, Number(newDurationMin) || 60)),
      activateNow: false,
    });
    setSavingTarget(false);
    if (res.ok) {
      setNewTargetName('');
      setNewManufacturer('');
      setNewModel('');
      setFeedback({
        text: `Saved profile "${res.data.displayName}" (${formatTargetDeviceCategoryLabel(
          res.data.category
        )}). No charging command was triggered.`,
      });
      await loadDetail();
    } else {
      setFeedback({ error: true, text: res.error.message });
    }
  };

  const handleActivateTarget = async (profileId: string) => {
    if (!deviceId || switchingTargetId) return;
    setSwitchingTargetId(profileId);
    setFeedback(null);
    const res = await webServices.device.activateTargetProfile(deviceId, profileId, {
      stopActiveCharging: device.relayState === 'ON',
    });
    setSwitchingTargetId(null);
    if (res.ok) {
      setFeedback({ text: res.data.message });
      await Promise.all([loadDetail(), refreshOverview()]);
    } else {
      setFeedback({ error: true, text: res.error.message });
    }
  };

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
              onClick={() => navigate(`/app/devices/${device.id}/safety`)}
            >
              Safety &amp; Recovery
            </AppButton>
            <AppButton
              variant="outline"
              size="sm"
              onClick={() => navigate(`/app/devices/${device.id}/usb-pd`)}
            >
              USB-C PD &amp; Limits
            </AppButton>
            <AppButton
              variant="outline"
              size="sm"
              onClick={() => navigate(`/app/devices/${device.id}/protocols`)}
            >
              Protocols &amp; Compatibility
            </AppButton>
            <AppButton
              variant="outline"
              size="sm"
              onClick={() => navigate(`/app/devices/${device.id}/optimization`)}
            >
              Charging Optimization
            </AppButton>
            <AppButton
              variant="outline"
              size="sm"
              onClick={() => navigate(`/app/devices/${device.id}/tariff-planner`)}
            >
              Tariff Planner
            </AppButton>
            <AppButton
              variant="outline"
              size="sm"
              onClick={() => navigate(`/app/devices/${device.id}/diagnostics`)}
            >
              Diagnostics &amp; Support
            </AppButton>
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
            <DeviceStatusBadge
              relayState={device.relayState}
              isOnline={device.isOnline}
              connectionState={device.connectionState}
            />
          </div>
          <div style={{ display: 'grid', gap: 8, fontSize: 13.5 }}>
            <div>Connection State: <strong>{device.connectionState ?? (device.isOnline ? 'ONLINE' : 'OFFLINE')}</strong></div>
            <div>Transport: <ConnectionIndicator transport={device.transport} /></div>
            <div>Bluetooth State: <strong>{device.bluetoothState ?? 'disconnected'}</strong></div>
            <div>Wi-Fi State: <strong>{device.wifiState ?? (device.isOnline ? 'connected' : 'disconnected')}</strong></div>
            <div>Cloud State: <strong>{device.cloudState ?? (device.isOnline ? 'connected' : 'disconnected')}</strong></div>
            <div>Firmware Version: <strong>{device.firmwareVersion ?? 'Not reported by hardware'}</strong> ({device.firmwareHealthState ?? 'UNKNOWN'})</div>
            <div>Last Heartbeat: {device.lastHeartbeatAt || device.lastSeenAt ? new Date(device.lastHeartbeatAt ?? device.lastSeenAt!).toLocaleString() : 'Unavailable'}</div>
            <div>Last Telemetry: {device.lastTelemetryAt ? new Date(device.lastTelemetryAt).toLocaleString() : 'Unavailable'}</div>
            <div>Last Command ACK: {device.lastCommandAckAt ? new Date(device.lastCommandAckAt).toLocaleString() : 'Unavailable'}</div>
            <div>Last Cloud Sync: {device.lastSynchronizedAt ? new Date(device.lastSynchronizedAt).toLocaleString() : 'Unavailable'}</div>
            {(device.lastDisconnectReason || device.lastErrorMessage) && (
              <div style={{ color: 'var(--danger)' }}>
                Disconnect / Error Notice: {device.lastDisconnectReason ?? device.lastErrorMessage}
              </div>
            )}
            {!device.isOnline && (
              <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                Reconnect Guidance: Verify 2.4 GHz Wi-Fi power on hardware, or use Mobile App BLE provisioning to update credentials.
              </div>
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

      {/* Distinct Target Device Battery vs Hardware Electrical Telemetry */}
      <div className="grid-2" style={{ marginBottom: 20 }}>
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Target Device Battery Telemetry</h2>
            {latestTelemetry?.isStale && <span className="badge badge-warning">Stale</span>}
          </div>
          <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 0 }}>
            Source: {formatBatterySourceLabel(latestTelemetry?.source ?? device.latestBatterySource)} (kept separate from hardware electrical sensors).
          </p>
          <div style={{ display: 'grid', gap: 8, fontSize: 14 }}>
            <div>
              {latestTelemetry?.batteryPercentage !== null && latestTelemetry?.batteryPercentage !== undefined
                ? <>Device battery: <strong>{latestTelemetry.batteryPercentage}%</strong></>
                : <strong>Device battery unavailable</strong>}
            </div>
            <div>Reported State: <strong>{latestTelemetry?.chargingState ?? 'unknown'}</strong></div>
            <div>
              Last updated:{' '}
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

      {/* USB Charging Capabilities & Connected Target Device Profiles (One Active At A Time) */}
      <div className="grid-2" style={{ marginBottom: 20 }}>
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Connected Target Devices (1 Active)</h2>
            <span className="badge badge-neutral">
              {activeTargetProfile
                ? `Active: ${activeTargetProfile.displayName}`
                : 'No Active Target'}
            </span>
          </div>
          <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 0 }}>
            One charging output supports one connected target device at a time. Target device profiles remain independent from the Smart Switch hardware controller.
          </p>

          <div style={{ padding: 10, borderRadius: 8, background: 'var(--surface)', border: '1px solid var(--border)', marginBottom: 12, fontSize: 12.5 }}>
            <div>
              Connector &amp; Protocol:{' '}
              <strong>
                {capability?.connectorType ?? 'UNKNOWN'} •{' '}
                {formatChargingProtocolLabel(capability?.detectedProtocol)}
              </strong>
            </div>
            <div>
              Negotiated Output:{' '}
              <strong>
                {capability?.negotiatedVoltageV !== null && capability?.negotiatedVoltageV !== undefined
                  ? `${capability.negotiatedVoltageV}V`
                  : 'Unknown'}{' '}
                /{' '}
                {capability?.negotiatedCurrentA !== null && capability?.negotiatedCurrentA !== undefined
                  ? `${capability.negotiatedCurrentA}A`
                  : 'Unknown'}{' '}
                /{' '}
                {capability?.negotiatedPowerW !== null && capability?.negotiatedPowerW !== undefined
                  ? `${capability.negotiatedPowerW}W`
                  : 'Unknown'}
              </strong>
            </div>
            <div>
              Max Verified Capability:{' '}
              <strong>
                {capability?.maxVerifiedPowerW !== null && capability?.maxVerifiedPowerW !== undefined
                  ? `${capability.maxVerifiedPowerW} W`
                  : 'Unknown (never assumed 240W)'}
              </strong>
            </div>
          </div>

          {targetProfiles.length === 0 ? (
            <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
              No target devices registered on this charger yet. Add a Smartphone, Laptop, Tablet, Earbuds, Smartwatch, or Other USB device.
            </p>
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              {targetProfiles.map((tp) => (
                <div
                  key={tp.id}
                  style={{
                    padding: 12,
                    borderRadius: 10,
                    border: `1.5px solid ${tp.isActive ? 'var(--accent)' : 'var(--border)'}`,
                    background: tp.isActive ? 'var(--accent-soft)' : 'var(--surface)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div>
                      <strong>{tp.displayName}</strong>{' '}
                      <span className="badge badge-neutral">
                        {formatTargetDeviceCategoryLabel(tp.category)}
                      </span>
                    </div>
                    <span className={`badge ${tp.isActive ? 'badge-success' : 'badge-neutral'}`}>
                      {tp.isActive ? 'Active Target' : 'Standby'}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                    Model: {tp.manufacturer || tp.model ? `${tp.manufacturer ?? ''} ${tp.model ?? ''}`.trim() : 'Unidentified / Unknown'} •{' '}
                    Preferred Mode: <strong>{tp.preferredMode}</strong> ({tp.durationMinutes}m)
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                    Battery Telemetry:{' '}
                    {tp.batteryTelemetryAvailable
                      ? `Available (${formatBatterySourceLabel(tp.batteryTelemetrySource)}) • Thresholds ${tp.startPercent}%–${tp.stopPercent}%`
                      : 'Unavailable (battery thresholds disabled; Timer & Manual active)'}
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                    {!tp.isActive && (
                      <AppButton
                        size="sm"
                        variant="outline"
                        loading={switchingTargetId === tp.id}
                        onClick={() => void handleActivateTarget(tp.id)}
                      >
                        {device.relayState === 'ON' ? 'Stop Charging & Switch Here' : 'Set Active Target'}
                      </AppButton>
                    )}
                    <AppButton
                      size="sm"
                      variant="outline"
                      disabled={tp.isActive && device.relayState === 'ON'}
                      onClick={async () => {
                        if (!deviceId) return;
                        const aRes = await webServices.device.archiveTargetProfile(deviceId, tp.id);
                        if (aRes.ok) {
                          setFeedback({ text: `Archived ${tp.displayName}; historical sessions preserved.` });
                          await loadDetail();
                        } else {
                          setFeedback({ error: true, text: aRes.error.message });
                        }
                      }}
                    >
                      Archive
                    </AppButton>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <form className="card" onSubmit={handleAddTargetProfile}>
          <h2 className="card-title" style={{ marginBottom: 8 }}>Onboard / Add Target Device Profile</h2>
          <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 0 }}>
            Unknown manufacturers/models are allowed safely. Selecting a category never turns on power automatically.
          </p>
          <div className="field">
            <label htmlFor="target-category" className="field-label">Device Category</label>
            <select
              id="target-category"
              className="select"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as TargetDeviceCategory)}
            >
              {TARGET_DEVICE_CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <AppInput
            label="Target Display Name (Optional)"
            value={newTargetName}
            onChange={(e) => setNewTargetName(e.target.value)}
            placeholder="e.g., Work Laptop or Unknown USB Device"
          />
          <div className="grid-2" style={{ gap: 10 }}>
            <AppInput
              label="Manufacturer (Optional)"
              value={newManufacturer}
              onChange={(e) => setNewManufacturer(e.target.value)}
              placeholder="Leave blank if unknown"
            />
            <AppInput
              label="Model (Optional)"
              value={newModel}
              onChange={(e) => setNewModel(e.target.value)}
              placeholder="Leave blank if unknown"
            />
          </div>
          <div className="grid-2" style={{ gap: 10 }}>
            <div className="field">
              <label htmlFor="target-mode" className="field-label">Preferred Charging Mode</label>
              <select
                id="target-mode"
                className="select"
                value={newPreferredMode}
                onChange={(e) => setNewPreferredMode(e.target.value as ChargingMode)}
              >
                <option value="DURATION">Timed Duration (Works for any USB load)</option>
                <option value="MANUAL_OFF">Manual OFF (Safe standby)</option>
                <option value="MANUAL_ON">Manual ON</option>
                <option value="SCHEDULE">Scheduled</option>
              </select>
            </div>
            <AppInput
              label="Default Timer (Minutes)"
              type="number"
              value={String(newDurationMin)}
              onChange={(e) => setNewDurationMin(Number(e.target.value))}
            />
          </div>
          <p style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>
            Battery % threshold automation (`AUTO_SOC`) stays disabled until verified battery telemetry is connected for this specific device.
          </p>
          <AppButton type="submit" loading={savingTarget}>
            Save Target Profile
          </AppButton>
        </form>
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

            <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <AppButton
                variant="outline"
                size="sm"
                onClick={async () => {
                  if (!deviceId) return;
                  const rotRes = await webServices.device.rotateCredentials(deviceId);
                  if (rotRes.ok) {
                    setFeedback({ text: `Device credentials rotated (v${rotRes.data.credentialVersion ?? ''}). Controller must re-authenticate.` });
                    await loadDetail();
                  } else {
                    setFeedback({ error: true, text: rotRes.error.message });
                  }
                }}
              >
                Rotate Device Credentials
              </AppButton>
              <AppButton
                variant="danger"
                size="sm"
                onClick={async () => {
                  if (!deviceId) return;
                  const revRes = await webServices.device.revokeDeviceAccess(deviceId);
                  if (revRes.ok) {
                    await refreshOverview();
                    navigate('/app/devices');
                  } else {
                    setFeedback({ error: true, text: revRes.error.message });
                  }
                }}
              >
                Revoke Access &amp; Credentials
              </AppButton>
            </div>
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
