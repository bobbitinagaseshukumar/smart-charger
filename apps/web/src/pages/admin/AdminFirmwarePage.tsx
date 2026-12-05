import React, { useEffect, useState } from 'react';
import type {
  AdminFirmwareHistoryResponseDto,
  FirmwareReleaseChannel,
  FirmwareReleaseDto,
  FirmwareReleaseStatus,
} from '@smart-switch/shared-types';
import {
  AppButton,
  AppHeader,
  AppInput,
  AppLoader,
  EmptyState,
  ErrorState,
} from '../../components';
import { useAdmin } from '../../context/AdminContext';
import { webServices } from '../../services/webServices';

export const AdminFirmwarePage: React.FC = () => {
  const { hasPermission } = useAdmin();
  const [releases, setReleases] = useState<FirmwareReleaseDto[]>([]);
  const [history, setHistory] = useState<AdminFirmwareHistoryResponseDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // New release form
  const [version, setVersion] = useState('2.4.0');
  const [buildIdentifier, setBuildIdentifier] = useState('bld-2026-12-03');
  const [hardwareModel, setHardwareModel] = useState('SMART-SWITCH-GEN1');
  const [revisionsText, setRevisionsText] = useState('*');
  const [minBootloader, setMinBootloader] = useState('1.0.0');
  const [minCurrentVersion, setMinCurrentVersion] = useState('');
  const [requiredFlashKb, setRequiredFlashKb] = useState('');
  const [isMandatory, setIsMandatory] = useState(false);
  const [channel, setChannel] = useState<FirmwareReleaseChannel>('beta');
  const [rolloutPct, setRolloutPct] = useState(25);
  const [releaseNotes, setReleaseNotes] = useState('');
  const [binaryBase64, setBinaryBase64] = useState('');
  const [fileLabel, setFileLabel] = useState('');
  const [creating, setCreating] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    const [relRes, histRes] = await Promise.all([
      webServices.admin.listFirmwareReleases(),
      webServices.admin.listAdminFirmwareHistory(),
    ]);
    setLoading(false);
    if (!relRes.ok) {
      setError(relRes.error.message);
      return;
    }
    setReleases(relRes.data);
    if (histRes.ok) setHistory(histRes.data);
  };

  useEffect(() => {
    void load();
  }, []);

  const handleFileSelect = (file: File) => {
    if (file.size > 16 * 1024 * 1024) {
      setNotice('Firmware package must be 16 MB or smaller.');
      return;
    }
    setFileLabel(`${file.name} (${file.size} bytes)`);
    const reader = new FileReader();
    reader.onload = () => {
      setBinaryBase64(String(reader.result ?? ''));
    };
    reader.readAsDataURL(file);
  };

  const handleCreateRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (!binaryBase64) {
      setNotice('Select a compiled firmware binary package (.bin) before creating a signed release.');
      return;
    }
    setCreating(true);
    const res = await webServices.admin.createFirmwareRelease({
      version: version.trim(),
      buildIdentifier: buildIdentifier.trim(),
      hardwareModel: hardwareModel.trim(),
      compatibleRevisions: revisionsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      minBootloaderVersion: minBootloader.trim() || null,
      minCurrentVersion: minCurrentVersion.trim() || null,
      requiredFlashKb: requiredFlashKb.trim() ? Number(requiredFlashKb.trim()) : null,
      isMandatory,
      releaseChannel: channel,
      releaseNotes: releaseNotes.trim(),
      binaryBase64,
      rolloutPolicy: {
        stage: rolloutPct >= 100 ? 'full' : channel === 'beta' ? 'beta' : 'percentage',
        percentage: rolloutPct,
        requireOutputOff: true,
      },
    });
    setCreating(false);
    if (res.ok) {
      setNotice(`Signed release ${res.data.version} created (SHA-256 ${res.data.checksumSha256.slice(0, 12)}...).`);
      setReleaseNotes('');
      setBinaryBase64('');
      setFileLabel('');
      await load();
    } else {
      setNotice(res.error.message);
    }
  };

  const transitionRelease = async (id: string, nextStatus: FirmwareReleaseStatus) => {
    const res = await webServices.admin.updateFirmwareRelease(id, {
      releaseStatus: nextStatus,
      reason: `Administrator transitioned release to ${nextStatus}`,
    });
    setNotice(res.ok ? `Release updated to ${res.data.releaseStatus}.` : res.error.message);
    await load();
  };

  if (loading && releases.length === 0) return <AppLoader label="Loading firmware registry..." />;
  if (error) return <ErrorState message={error} onRetry={() => void load()} />;

  return (
    <div>
      <AppHeader
        title="Firmware & OTA Rollout Management"
        subtitle="Sign firmware binaries with Ed25519, control staged rollouts, and monitor controller OTA history."
      />

      {notice && <div className="card" style={{ marginBottom: 16, fontSize: 13 }}>{notice}</div>}

      {history && (
        <div className="grid-4" style={{ marginBottom: 20 }}>
          <div className="card"><div>Total OTA Jobs</div><strong>{history.metrics.totalJobs}</strong></div>
          <div className="card"><div>Completed</div><strong>{history.metrics.completedCount}</strong></div>
          <div className="card"><div>In Progress</div><strong>{history.metrics.inProgressCount}</strong></div>
          <div className="card"><div>Failed / Recovery</div><strong>{history.metrics.failedCount + history.metrics.recoveryRequiredCount}</strong></div>
        </div>
      )}

      {hasPermission('firmware:manage') && (
        <form className="card" style={{ marginBottom: 20 }} onSubmit={handleCreateRelease}>
          <h2 className="card-title">Upload &amp; Sign New Firmware Package</h2>
          <div className="grid-3">
            <AppInput label="SemVer Version" value={version} onChange={(e) => setVersion(e.target.value)} required />
            <AppInput label="Build ID" value={buildIdentifier} onChange={(e) => setBuildIdentifier(e.target.value)} required />
            <AppInput label="Hardware Model" value={hardwareModel} onChange={(e) => setHardwareModel(e.target.value)} required />
            <AppInput label="Compatible Revisions (CSV)" value={revisionsText} onChange={(e) => setRevisionsText(e.target.value)} />
            <AppInput label="Min Bootloader SemVer" value={minBootloader} onChange={(e) => setMinBootloader(e.target.value)} />
            <AppInput label="Min Current FW (optional)" value={minCurrentVersion} onChange={(e) => setMinCurrentVersion(e.target.value)} />
            <AppInput label="Required Flash KB (optional)" type="number" value={requiredFlashKb} onChange={(e) => setRequiredFlashKb(e.target.value)} />
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input type="checkbox" checked={isMandatory} onChange={(e) => setIsMandatory(e.target.checked)} />
              Mandatory Security / Safety Update
            </label>
            <div>
              <label htmlFor="fw-chan" className="field-label">Release Channel</label>
              <select id="fw-chan" className="select" value={channel} onChange={(e) => setChannel(e.target.value as FirmwareReleaseChannel)}>
                <option value="development">Development</option>
                <option value="beta">Beta</option>
                <option value="stable">Stable</option>
                <option value="emergency">Emergency</option>
              </select>
            </div>
          </div>

          <div className="grid-2" style={{ marginTop: 10 }}>
            <AppInput
              label="Rollout Percentage (0-100%)"
              type="number"
              value={String(rolloutPct)}
              onChange={(e) => setRolloutPct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
            />
            <div className="field">
              <label className="field-label">Firmware Binary Package (.bin ≤ 16 MB)</label>
              <input
                type="file"
                accept=".bin,application/octet-stream"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFileSelect(f);
                }}
              />
              {fileLabel && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>{fileLabel}</div>}
            </div>
          </div>

          <div className="field">
            <label htmlFor="fw-notes" className="field-label">Release Notes</label>
            <textarea
              id="fw-notes"
              rows={3}
              className="textarea"
              value={releaseNotes}
              onChange={(e) => setReleaseNotes(e.target.value)}
              placeholder="Document bootloader constraints, safety fixes, and changelog..."
              required
            />
          </div>
          <AppButton type="submit" loading={creating}>Sign &amp; Store Release</AppButton>
        </form>
      )}

      <div className="card table-wrap" style={{ marginBottom: 20 }}>
        <h2 className="card-title">Firmware Releases ({releases.length})</h2>
        {releases.length === 0 ? (
          <EmptyState title="No firmware releases uploaded" description="Upload a signed binary package to initialize OTA distribution." />
        ) : (
          <table className="table">
            <thead>
              <tr><th>Version</th><th>Model &amp; Revisions</th><th>Channel / Rollout</th><th>SHA-256 &amp; Key</th><th>Status</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {releases.map((r) => (
                <tr key={r.id}>
                  <td><strong>{r.version}</strong><div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{r.buildIdentifier}</div></td>
                  <td style={{ fontSize: 12 }}>{r.hardwareModel}<div style={{ color: 'var(--text-muted)' }}>Rev: {r.compatibleRevisions.join(', ')}</div></td>
                  <td style={{ fontSize: 12 }}>{r.releaseChannel} • {r.rolloutPolicy.percentage}%</td>
                  <td style={{ fontFamily: 'monospace', fontSize: 11 }}>{r.checksumSha256.slice(0, 12)}...<div style={{ color: 'var(--text-muted)' }}>{r.signingKeyId}</div></td>
                  <td><strong>{r.releaseStatus.toUpperCase()}</strong></td>
                  <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {hasPermission('firmware:manage') && (
                      <>
                        {r.releaseStatus !== 'published' && r.releaseStatus !== 'withdrawn' && r.releaseStatus !== 'deprecated' && (
                          <AppButton size="sm" onClick={() => void transitionRelease(r.id, 'published')}>Publish</AppButton>
                        )}
                        {r.releaseStatus === 'published' && (
                          <AppButton size="sm" variant="outline" onClick={() => void transitionRelease(r.id, 'paused')}>Pause</AppButton>
                        )}
                        {(r.releaseStatus === 'published' || r.releaseStatus === 'paused') && (
                          <>
                            <AppButton size="sm" variant="outline" onClick={() => void transitionRelease(r.id, 'deprecated')}>Deprecate</AppButton>
                            <AppButton size="sm" variant="danger" onClick={() => void transitionRelease(r.id, 'withdrawn')}>Withdraw</AppButton>
                          </>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {history && history.items.length > 0 && (
        <div className="card table-wrap">
          <h2 className="card-title">Platform-Wide OTA Update History</h2>
          <table className="table">
            <thead>
              <tr><th>Device</th><th>From → Target</th><th>Method</th><th>Status</th><th>Progress</th><th>Ack</th><th>Failure / Rollback</th></tr>
            </thead>
            <tbody>
              {history.items.map((j) => (
                <tr key={j.id}>
                  <td><strong>{j.deviceName ?? j.deviceId.slice(0, 8)}</strong></td>
                  <td>{j.previousVersion ?? '—'} → {j.targetVersion}</td>
                  <td>{j.updateMethod.toUpperCase()}</td>
                  <td>{j.status}</td>
                  <td>{j.progressPercent > 0 ? `${j.progressPercent}%` : j.currentPhaseLabel ?? 'Queued'}</td>
                  <td>{j.controllerAcknowledged ? 'Verified' : 'Pending'}</td>
                  <td style={{ fontSize: 12 }}>{j.failureReason ?? j.rollbackResult ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
