import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import type {
  FirmwareUpdateCheckDto,
  FirmwareUpdateEventDto,
  FirmwareUpdateJobDto,
} from '@smart-switch/shared-types';
import { AppButton, AppHeader, AppLoader, ConfirmationDialog, EmptyState, ErrorState } from '../../components';
import { webServices } from '../../services/webServices';

export const DeviceFirmwarePage: React.FC = () => {
  const { deviceId } = useParams<{ deviceId: string }>();
  const [check, setCheck] = useState<FirmwareUpdateCheckDto | null>(null);
  const [history, setHistory] = useState<FirmwareUpdateJobDto[]>([]);
  const [activeJobEvents, setActiveJobEvents] = useState<FirmwareUpdateEventDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmStartOpen, setConfirmStartOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    if (!deviceId) return;
    setLoading(true);
    setError(null);
    const [chkRes, histRes] = await Promise.all([
      webServices.firmware.checkDeviceUpdate(deviceId),
      webServices.firmware.getDeviceFirmwareHistory(deviceId),
    ]);
    setLoading(false);
    if (!chkRes.ok) {
      setError(chkRes.error.message);
      return;
    }
    setCheck(chkRes.data);
    const jobs = histRes.ok && Array.isArray(histRes.data) ? histRes.data : [];
    if (histRes.ok) setHistory(jobs);
    const active = jobs.find((j) =>
      ['pending', 'downloading', 'verifying', 'transferring', 'installing', 'rebooting', 'verifying_installation'].includes(j.status)
    );
    if (active) {
      const detail = await webServices.firmware.getUpdateJobDetail(deviceId, active.id);
      if (detail.ok) setActiveJobEvents(detail.data.events);
    } else {
      setActiveJobEvents([]);
    }
  };

  useEffect(() => {
    void load();
  }, [deviceId]);

  const startWifiOta = async () => {
    if (!deviceId || !check?.compatibleRelease) return;
    setConfirmStartOpen(false);
    setStarting(true);
    const res = await webServices.firmware.startDeviceUpdate(deviceId, {
      releaseId: check.compatibleRelease.id,
      method: 'wifi',
      idempotencyKey: `web-${deviceId.slice(0, 8)}-${check.compatibleRelease.id.slice(0, 8)}-${Date.now()}`,
    });
    setStarting(false);
    setNotice(res.ok ? res.data.note : res.error.message);
    await load();
  };

  if (loading && !check) return <AppLoader label="Evaluating hardware compatibility & signed releases..." />;
  if (error || !check) return <ErrorState message={error ?? 'Unable to check device firmware.'} onRetry={() => void load()} />;

  const activeJob = history.find((j) =>
    ['pending', 'downloading', 'verifying', 'transferring', 'installing', 'rebooting', 'verifying_installation'].includes(j.status)
  );
  const latestRecoveryJob = history.find(
    (j) => j.status === 'failed' || j.status === 'recovery_required'
  );

  return (
    <div>
      <Link to={`/app/devices/${deviceId}`} className="btn btn-outline btn-sm" style={{ marginBottom: 14 }}>
        <ArrowLeft size={14} /> Back to Device
      </Link>

      <AppHeader
        title={`Firmware Management — ${check.deviceName}`}
        subtitle={`Model: ${check.hardwareModel} • Current Firmware: ${check.currentFirmwareVersion ?? 'Unknown'} • Bootloader: ${check.bootloaderVersion ?? 'Unreported'}`}
        actions={
          <AppButton size="sm" variant="outline" onClick={() => void load()} loading={loading}>
            <RefreshCw size={14} /> Check for Updates
          </AppButton>
        }
      />

      {notice && <div className="card" style={{ marginBottom: 16, fontSize: 13 }}>{notice}</div>}

      <div className="grid-2" style={{ marginBottom: 20 }}>
        <div className="card">
          <h2 className="card-title">Controller Bootloader &amp; Compatibility</h2>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            Hardware Revision: <strong>{check.hardwareRevision ?? 'Unreported'}</strong> • OTA Transport: <strong>{check.otaTransport.toUpperCase()}</strong> • Rollback: <strong>{check.rollbackSupported ? 'Dual A/B Supported' : 'Not Supported'}</strong>
          </p>
          <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Flash Capacity: <strong>{check.flashSizeKb ? `${check.flashSizeKb} KB` : 'Unreported'}</strong>
            {check.lastFirmwareCheckAt ? ` • Last Checked: ${new Date(check.lastFirmwareCheckAt).toLocaleString()}` : ''}
          </p>
          <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>{check.architectureNote}</p>

          {check.compatibilityReasons && check.compatibilityReasons.length > 0 && !check.updateAvailable && (
            <div style={{ padding: 10, borderRadius: 8, background: 'var(--bg-subtle)', fontSize: 12, marginBottom: 10 }}>
              <strong>Compatibility Evaluation:</strong>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                {check.compatibilityReasons.map((r, i) => <li key={i}>{r}</li>)}
              </ul>
            </div>
          )}

          {latestRecoveryJob && !activeJob && (
            <div style={{ padding: 10, borderRadius: 8, background: 'var(--warning-soft, rgba(245,158,11,0.12))', fontSize: 12, marginBottom: 10 }}>
              <strong>Recovery Status ({latestRecoveryJob.status.toUpperCase()}):</strong>{' '}
              {check.rollbackSupported
                ? 'Dual A/B rollback is supported by controller hardware when an image fails verification.'
                : 'Controller does not report automatic dual-partition rollback support; verify mains power and reflash over USB/SWD if recovery mode is active.'}
            </div>
          )}

          {check.safetyBlockReasons.length > 0 && (
            <div style={{ padding: 10, borderRadius: 8, background: 'var(--danger-soft)', color: 'var(--danger)', fontSize: 12 }}>
              <ShieldAlert size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
              <strong>Update Blocked / Preconditions Unmet:</strong>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                {check.safetyBlockReasons.map((r, i) => <li key={i}>{r}</li>)}
              </ul>
            </div>
          )}
        </div>

        <div className="card">
          <h2 className="card-title">Available Compatible Release</h2>
          {check.updateAvailable && check.compatibleRelease ? (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <strong style={{ fontSize: 20 }}>
                  v{check.compatibleRelease.version}
                  {check.compatibleRelease.isMandatory ? ' (Mandatory)' : ''}
                </strong>
                <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--success)' }}>
                  <ShieldCheck size={14} style={{ verticalAlign: 'middle' }} /> Signed ({check.compatibleRelease.releaseChannel.toUpperCase()})
                </span>
              </div>
              <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{check.compatibleRelease.releaseNotes}</p>
              <div style={{ fontSize: 11, fontFamily: 'monospace', color: 'var(--text-muted)', marginBottom: 12 }}>
                Size: {check.compatibleRelease.fileSizeBytes} bytes • SHA-256: {check.compatibleRelease.checksumSha256.slice(0, 16)}...
                {check.compatibleRelease.minBootloaderVersion ? ` • Min Bootloader: ${check.compatibleRelease.minBootloaderVersion}` : ''}
                {check.compatibleRelease.minCurrentVersion ? ` • Min FW: ${check.compatibleRelease.minCurrentVersion}` : ''}
              </div>
              <AppButton
                disabled={!check.safetyReady || Boolean(activeJob)}
                loading={starting}
                onClick={() => setConfirmStartOpen(true)}
              >
                Start Safe Wi-Fi OTA Update
              </AppButton>
            </>
          ) : (
            <EmptyState title="No Eligible Update" description={check.eligibilityReason} />
          )}
        </div>
      </div>

      {activeJob && (
        <div className="card" style={{ marginBottom: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 className="card-title" style={{ margin: 0 }}>
              Active Update Job ({activeJob.previousVersion ?? '—'} → {activeJob.targetVersion})
            </h2>
            <AppButton
              size="sm"
              variant="danger"
              onClick={async () => {
                await webServices.firmware.cancelUpdateJob(deviceId!, activeJob.id, 'Cancelled from dashboard');
                await load();
              }}
            >
              Cancel Update
            </AppButton>
          </div>
          <p style={{ fontSize: 13, marginTop: 8 }}>
            Phase: <strong>{activeJob.currentPhaseLabel ?? activeJob.status.toUpperCase()}</strong>
            {activeJob.progressPercent > 0 ? ` • Controller Progress: ${activeJob.progressPercent}%` : ' • Awaiting controller progress telemetry'}
          </p>
          {activeJobEvents.length > 0 && (
            <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 12, color: 'var(--text-secondary)' }}>
              {activeJobEvents.slice(-5).map((ev) => (
                <li key={ev.id}>
                  <strong>{ev.stage.toUpperCase()}</strong> ({ev.source}): {ev.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="card table-wrap">
        <h2 className="card-title">Firmware Update History ({history.length})</h2>
        {history.length === 0 ? (
          <EmptyState title="No firmware updates recorded" description="Past OTA installations and failure/rollback records appear here." />
        ) : (
          <table className="table">
            <thead>
              <tr><th>Previous → Target</th><th>Method</th><th>Status</th><th>Controller Ack</th><th>Rollback</th><th>Started</th></tr>
            </thead>
            <tbody>
              {history.map((j) => (
                <tr key={j.id}>
                  <td>{j.previousVersion ?? '—'} → <strong>{j.targetVersion}</strong></td>
                  <td>{j.updateMethod.toUpperCase()}</td>
                  <td>{j.status}</td>
                  <td>{j.controllerAcknowledged ? 'Confirmed' : 'Pending / Unconfirmed'}</td>
                  <td>{j.failureReason ?? j.rollbackResult ?? '—'}</td>
                  <td style={{ fontSize: 12 }}>{new Date(j.startedAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <ConfirmationDialog
        open={confirmStartOpen}
        title="Initiate Verified Firmware Update?"
        message="Keep wall mains power stable until installation and controller reboot finish. Hardware safety protection circuits stay active throughout the update."
        confirmLabel="Confirm & Start Update"
        variant="primary"
        onCancel={() => setConfirmStartOpen(false)}
        onConfirm={() => void startWifiOta()}
      />
    </div>
  );
};

export const FirmwareHistoryPage: React.FC = () => {
  const [items, setItems] = useState<FirmwareUpdateJobDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void webServices.firmware.listAllFirmwareHistory().then((res) => {
      setLoading(false);
      if (res.ok) setItems(res.data);
      else setError(res.error.message);
    });
  }, []);

  return (
    <div>
      <AppHeader
        title="Firmware Update History"
        subtitle="Audit log of firmware updates, bootloader acknowledgements, and recovery states across your devices."
      />
      {loading ? (
        <AppLoader label="Loading firmware history..." />
      ) : error ? (
        <ErrorState message={error} />
      ) : items.length === 0 ? (
        <EmptyState title="No firmware update jobs recorded" description="Start an update from any compatible device page to track progress here." />
      ) : (
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr><th>Device</th><th>Version Change</th><th>Method</th><th>Status</th><th>Controller Ack</th><th>Failure / Recovery</th><th>Started</th></tr>
            </thead>
            <tbody>
              {items.map((j) => (
                <tr key={j.id}>
                  <td><Link to={`/app/devices/${j.deviceId}/firmware`}><strong>{j.deviceName ?? j.deviceId.slice(0, 8)}</strong></Link></td>
                  <td>{j.previousVersion ?? '—'} → {j.targetVersion}</td>
                  <td>{j.updateMethod.toUpperCase()}</td>
                  <td>{j.status}</td>
                  <td>{j.controllerAcknowledged ? 'Confirmed' : 'Unconfirmed'}</td>
                  <td>{j.failureReason ?? j.rollbackResult ?? '—'}</td>
                  <td style={{ fontSize: 12 }}>{new Date(j.startedAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
