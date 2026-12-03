import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { PlusCircle, QrCode, Smartphone, Trash2 } from 'lucide-react';
import { parsePairingQrPayload } from '@smart-switch/shared-types';
import type {
  DeviceDetailBundle,
  DeviceFaultDto,
  DeviceHealthSnapshotDto,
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

export const DevicesPage: React.FC = () => {
  const { devices, isLoading, error, refreshOverview, selectDevice } = useDashboard();
  const navigate = useNavigate();

  return (
    <div>
      <AppHeader
        title="My Devices"
        subtitle="Manage all SMART SWITCH units linked to your account."
        actions={
          <Link to="/app/devices/add" className="btn btn-primary btn-sm">
            <PlusCircle size={14} /> Add Device
          </Link>
        }
      />
      {isLoading && devices.length === 0 ? (
        <AppLoader label="Loading devices..." />
      ) : error ? (
        <ErrorState message={error.message} code={error.code} onRetry={() => void refreshOverview()} />
      ) : devices.length === 0 ? (
        <EmptyState
          title="No registered devices"
          description="Add a SMART SWITCH controller to begin managing power automation."
          action={
            <Link to="/app/devices/add" className="btn btn-primary btn-sm">
              Add Device
            </Link>
          }
        />
      ) : (
        <div className="grid-3">
          {devices.map((dev) => (
            <DeviceCard
              key={dev.id}
              device={dev}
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

    setStatusMsg(
      `Pairing session ${intent.data.pairingSessionId} created. Complete physical BLE handshake and Wi-Fi provisioning in the SMART SWITCH Mobile App.`
    );
    await refreshOverview();
  };

  return (
    <div>
      <AppHeader
        title="Add Device"
        subtitle="Pair a new SMART SWITCH controller to your account."
      />
      <div className="grid-2">
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
            <Smartphone size={20} color="var(--accent)" />
            <h2 className="card-title">Recommended: Mobile App QR &amp; Bluetooth Onboarding</h2>
          </div>
          <p style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
            Web browsers cannot reliably provision home Wi-Fi over Bluetooth Low Energy on all
            devices. Open the SMART SWITCH iOS or Android app to scan your device QR code, complete
            the authenticated BLE handshake, and send Wi-Fi credentials directly to the hardware.
          </p>
          <div
            style={{
              padding: 12,
              borderRadius: 10,
              background: 'var(--surface-muted)',
              fontSize: 13,
              color: 'var(--text-muted)',
            }}
          >
            Security note: QR codes never contain permanent secrets or Wi-Fi passwords.
          </div>
        </div>

        <form className="card" onSubmit={handleClaimIntent}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <QrCode size={20} color="var(--accent)" />
            <h2 className="card-title">Manual Device Claim Intent</h2>
          </div>

          <AppInput
            label="Paste QR Payload (Optional)"
            placeholder='smartswitch://pair?v=1&pid=sw_...&claim=...'
            value={rawCode}
            onChange={(e) => setRawCode(e.target.value)}
          />
          <div style={{ marginBottom: 16 }}>
            <AppButton variant="outline" size="sm" onClick={handleParseQr}>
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
            label="Friendly Device Name"
            placeholder="e.g., Bedroom Phone Charger"
            value={friendlyName}
            onChange={(e) => setFriendlyName(e.target.value)}
          />

          {errorMsg && (
            <p role="alert" className="field-error" style={{ marginBottom: 12 }}>
              {errorMsg}
            </p>
          )}
          {statusMsg && (
            <p style={{ fontSize: 13, color: 'var(--success)', marginBottom: 12 }}>{statusMsg}</p>
          )}
          <AppButton type="submit" loading={loading}>
            Initiate Claim
          </AppButton>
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
  const [health, setHealth] = useState<DeviceHealthSnapshotDto | null>(null);
  const [faults, setFaults] = useState<DeviceFaultDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadDetail = async () => {
    if (!deviceId) return;
    setLoading(true);
    setError(null);
    const res = await webServices.device.getDeviceDetail(deviceId);
    setLoading(false);
    if (res.ok) {
      setBundle(res.data);
      setRenameValue(res.data.device.name);
      void webServices.monitoring?.getDeviceHealth?.(deviceId).then((h) => {
        if (h.ok) setHealth(h.data);
      });
      void webServices.monitoring?.listDeviceFaults?.(deviceId).then((f) => {
        if (f.ok) setFaults(f.data.items);
      });
    } else {
      setError({ message: res.error.message, code: res.error.code });
    }
  };

  useEffect(() => {
    void loadDetail();
  }, [deviceId]);

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deviceId || !renameValue.trim()) return;
    setSavingName(true);
    const res = await webServices.device.renameDevice(deviceId, renameValue.trim());
    setSavingName(false);
    if (res.ok) {
      setBundle((prev) => (prev ? { ...prev, device: res.data } : prev));
      setFeedback('Device name updated.');
      await refreshOverview();
    } else {
      setFeedback(res.error.message);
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
      setFeedback(res.error.message);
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

  const { device, rule } = bundle;

  return (
    <div>
      <AppHeader
        title={device.name}
        subtitle={`Public ID: ${device.publicDeviceId}`}
        actions={
          <AppButton
            variant="danger"
            size="sm"
            icon={<Trash2 size={14} />}
            onClick={() => setDeleteConfirmOpen(true)}
          >
            Remove Device
          </AppButton>
        }
      />

      <div className="grid-2" style={{ marginBottom: 20 }}>
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Hardware &amp; Connection Info</h2>
            <DeviceStatusBadge relayState={device.relayState} isOnline={device.isOnline} />
          </div>
          <div style={{ display: 'grid', gap: 10, fontSize: 14 }}>
            <div>
              Transport: <ConnectionIndicator transport={device.transport} />
            </div>
            <div>Model: {device.model}</div>
            <div>Firmware Version: {device.firmwareVersion ?? 'Not reported by hardware'}</div>
            <div>
              Last Seen:{' '}
              {device.lastSeenAt ? new Date(device.lastSeenAt).toLocaleString() : 'Unavailable'}
            </div>
            <div>State Sequence: #{device.lastStateSeq}</div>
          </div>
        </div>

        <AutomationCard rule={rule} onEdit={() => navigate('/app/automation')} />
      </div>

      {health && (
        <div className="card" style={{ marginBottom: 20 }}>
          <div className="card-header">
            <h2 className="card-title">Electrical Health &amp; Fault Monitor</h2>
            {health.connectivity.isStale && (
              <span className="badge badge-warning">Stale Readings</span>
            )}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, fontSize: 14 }}>
            <span>
              Voltage:{' '}
              <strong>
                {health.metrics.outputVoltage.available
                  ? `${health.metrics.outputVoltage.value} ${health.metrics.outputVoltage.unit}`
                  : 'Unavailable'}
              </strong>
            </span>
            <span>
              Current:{' '}
              <strong>
                {health.metrics.outputCurrent.available
                  ? `${health.metrics.outputCurrent.value} ${health.metrics.outputCurrent.unit}`
                  : 'Unavailable'}
              </strong>
            </span>
            <span>
              Output Power (Calculated):{' '}
              <strong>
                {health.metrics.computedOutputPower.available
                  ? `${health.metrics.computedOutputPower.value} ${health.metrics.computedOutputPower.unit}`
                  : 'Unavailable'}
              </strong>
            </span>
            <span>
              Temperature:{' '}
              <strong>
                {health.metrics.controllerTemperature.available
                  ? `${health.metrics.controllerTemperature.value} ${health.metrics.controllerTemperature.unit}`
                  : 'Unavailable'}
              </strong>
            </span>
          </div>
          {faults.filter((f) => f.status === 'ACTIVE').length > 0 && (
            <div style={{ marginTop: 12, color: 'var(--danger)', fontSize: 13 }}>
              Active Faults:{' '}
              {faults
                .filter((f) => f.status === 'ACTIVE')
                .map((f) => `${f.fault_code} (${f.description})`)
                .join('; ')}
            </div>
          )}
        </div>
      )}

      <form className="card" onSubmit={handleRename} style={{ maxWidth: 520 }}>
        <h2 className="card-title" style={{ marginBottom: 12 }}>Rename Device</h2>
        <AppInput
          label="Device Name"
          value={renameValue}
          onChange={(e) => setRenameValue(e.target.value)}
          required
        />
        {feedback && <p style={{ fontSize: 13, color: 'var(--info)' }}>{feedback}</p>}
        <AppButton type="submit" loading={savingName}>
          Save Name
        </AppButton>
      </form>

      <ConfirmationDialog
        open={deleteConfirmOpen}
        title="Remove device from your account?"
        message="This will unbind the SMART SWITCH from your account, revoke cloud access tokens, and clear saved automation rules."
        confirmLabel="Remove Device"
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteConfirmOpen(false)}
      />
    </div>
  );
};
