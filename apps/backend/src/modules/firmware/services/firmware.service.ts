import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { ApiError } from '../../../utils/ApiError.js';
import { deviceCommandDeliveryService } from '../../device-cloud/services/device-command-delivery.service.js';
import { deviceCloudRepository } from '../../device-cloud/repositories/device-cloud.repository.js';
import { notificationDispatcherService } from '../../notifications/services/notification-dispatcher.service.js';
import { recordAdminAudit } from '../../admin/services/admin-auth.service.js';
import type { AdminAuthContext, AuthenticatedUserContext } from '../../../types/express.js';
import {
  compareSemVer,
  evaluateOtaSafetyAndPowerGates,
  isBootloaderCompatible,
  isDeviceInRollout,
  isRevisionCompatible,
  parseSemVer,
} from './firmware-policy.service.js';
import { firmwareSigningService } from './firmware-signing.service.js';

const MAX_FIRMWARE_BYTES = 16 * 1024 * 1024;
const ACTIVE_JOB_STATUSES = [
  'pending',
  'downloading',
  'verifying',
  'transferring',
  'installing',
  'rebooting',
  'verifying_installation',
];

function mapRelease(row: Record<string, unknown>) {
  const rollout = (row.rollout_policy as Record<string, unknown> | null) ?? {};
  return {
    id: String(row.id),
    version: String(row.version),
    buildIdentifier: String(row.build_identifier),
    hardwareModel: String(row.hardware_model),
    compatibleRevisions: Array.isArray(row.compatible_revisions)
      ? row.compatible_revisions.map(String)
      : ['*'],
    minBootloaderVersion: (row.min_bootloader_version as string | null) ?? null,
    releaseChannel: row.release_channel as 'development' | 'beta' | 'stable' | 'emergency',
    releaseStatus: row.release_status as 'draft' | 'published' | 'paused' | 'stopped' | 'withdrawn',
    releaseNotes: String(row.release_notes ?? ''),
    fileSizeBytes: Number(row.file_size_bytes),
    checksumSha256: String(row.checksum_sha256),
    signatureEd25519: String(row.signature_ed25519),
    signingKeyId: String(row.signing_key_id),
    securityEpoch: Number(row.security_epoch ?? 1),
    allowDowngrade: Boolean(row.allow_downgrade),
    supportsWifiOta: Boolean(row.supports_wifi_ota),
    supportsBleOta: Boolean(row.supports_ble_ota),
    rolloutPolicy: {
      stage: (rollout.stage as 'internal' | 'beta' | 'percentage' | 'full') ?? 'internal',
      percentage: Number(rollout.percentage ?? 0),
      betaDeviceIds: Array.isArray(rollout.betaDeviceIds) ? rollout.betaDeviceIds.map(String) : [],
      requireOutputOff: rollout.requireOutputOff !== false,
    },
    publishedAt: (row.published_at as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapJob(
  row: Record<string, unknown>,
  deviceMeta?: { name?: string; publicId?: string }
) {
  return {
    id: String(row.id),
    deviceId: String(row.device_id),
    deviceName: deviceMeta?.name,
    publicDeviceId: deviceMeta?.publicId,
    releaseId: String(row.release_id),
    previousVersion: (row.previous_version as string | null) ?? null,
    targetVersion: String(row.target_version),
    updateMethod: row.update_method as 'wifi' | 'ble',
    status: row.status as
      | 'pending'
      | 'downloading'
      | 'verifying'
      | 'transferring'
      | 'installing'
      | 'rebooting'
      | 'verifying_installation'
      | 'completed'
      | 'failed'
      | 'cancelled'
      | 'recovery_required',
    progressPercent: Number(row.progress_percent ?? 0),
    bytesTransferred: Number(row.bytes_transferred ?? 0),
    retryCount: Number(row.retry_count ?? 0),
    failureReason: (row.failure_reason as string | null) ?? null,
    controllerAcknowledged: Boolean(row.controller_acknowledged),
    rollbackResult: (row.rollback_result as 'none' | 'rolled_back' | 'recovery_mode' | 'failed' | null) ?? null,
    startedAt: String(row.started_at),
    completedAt: (row.completed_at as string | null) ?? null,
    updatedAt: String(row.updated_at),
  };
}

function verifyReleaseAuthenticity(relRow: Record<string, unknown>): boolean {
  return firmwareSigningService.verifyManifestSignature(
    {
      version: String(relRow.version),
      buildIdentifier: String(relRow.build_identifier),
      hardwareModel: String(relRow.hardware_model),
      checksumSha256: String(relRow.checksum_sha256),
      fileSizeBytes: Number(relRow.file_size_bytes),
      minBootloaderVersion: (relRow.min_bootloader_version as string | null) ?? null,
      securityEpoch: Number(relRow.security_epoch ?? 1),
    },
    String(relRow.signature_ed25519)
  );
}

export const firmwareService = {
  getSigningPublicKey() {
    return firmwareSigningService.getPublicKeyInfo();
  },

  async adminListReleases(query: Record<string, unknown>) {
    const admin = createSupabaseAdminClient();
    let q = admin
      .from('firmware_releases')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);

    if (typeof query.hardwareModel === 'string' && query.hardwareModel.trim()) {
      q = q.eq('hardware_model', query.hardwareModel.trim());
    }
    if (typeof query.channel === 'string' && query.channel.trim()) {
      q = q.eq('release_channel', query.channel.trim());
    }
    if (typeof query.status === 'string' && query.status.trim()) {
      q = q.eq('release_status', query.status.trim());
    }

    const { data, error } = await q;
    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to list firmware releases.');
    }
    return (data ?? []).map((r) => mapRelease(r as Record<string, unknown>));
  },

  async adminCreateRelease(
    actor: AdminAuthContext,
    input: {
      version: string;
      buildIdentifier: string;
      hardwareModel: string;
      compatibleRevisions: string[];
      minBootloaderVersion?: string | null;
      releaseChannel: 'development' | 'beta' | 'stable' | 'emergency';
      releaseNotes: string;
      binaryBase64: string;
      allowDowngrade?: boolean;
      supportsWifiOta?: boolean;
      supportsBleOta?: boolean;
      securityEpoch?: number;
      rolloutPolicy?: {
        stage: 'internal' | 'beta' | 'percentage' | 'full';
        percentage: number;
        betaDeviceIds?: string[];
        requireOutputOff?: boolean;
      };
    }
  ) {
    if (!parseSemVer(input.version)) {
      throw new ApiError(400, 'INVALID_VERSION', 'Version must follow Semantic Versioning (e.g. 2.4.0).');
    }
    if (input.minBootloaderVersion && !parseSemVer(input.minBootloaderVersion)) {
      throw new ApiError(400, 'INVALID_BOOTLOADER_VERSION', 'Minimum bootloader version must follow SemVer.');
    }

    const cleanB64 = input.binaryBase64.replace(/^data:[^;]+;base64,/, '');
    const binaryBuf = Buffer.from(cleanB64, 'base64');
    if (binaryBuf.length === 0 || binaryBuf.length > MAX_FIRMWARE_BYTES) {
      throw new ApiError(400, 'INVALID_FIRMWARE_BINARY', 'Firmware binary must be between 1 byte and 16 MB.');
    }

    const checksumSha256 = firmwareSigningService.computeSha256Hex(binaryBuf);
    const securityEpoch = input.securityEpoch ?? 1;
    const { signatureEd25519, signingKeyId } = firmwareSigningService.signManifest({
      version: input.version.trim(),
      buildIdentifier: input.buildIdentifier.trim(),
      hardwareModel: input.hardwareModel.trim(),
      checksumSha256,
      fileSizeBytes: binaryBuf.length,
      minBootloaderVersion: input.minBootloaderVersion ?? null,
      securityEpoch,
    });

    const admin = createSupabaseAdminClient();
    const storagePath = `${input.hardwareModel.trim()}/${input.releaseChannel}/${input.version.trim()}_${checksumSha256.slice(0, 12)}.bin`;
    const { error: uploadErr } = await admin.storage
      .from('firmware-packages')
      .upload(storagePath, binaryBuf, {
        contentType: 'application/octet-stream',
        upsert: true,
      });

    if (uploadErr) {
      throw new ApiError(500, 'STORAGE_ERROR', `Failed uploading firmware binary: ${uploadErr.message}`);
    }

    const nowIso = new Date().toISOString();
    const { data: row, error: dbErr } = await admin
      .from('firmware_releases')
      .insert({
        version: input.version.trim(),
        build_identifier: input.buildIdentifier.trim(),
        hardware_model: input.hardwareModel.trim(),
        compatible_revisions: input.compatibleRevisions.length > 0 ? input.compatibleRevisions : ['*'],
        min_bootloader_version: input.minBootloaderVersion ?? null,
        release_channel: input.releaseChannel,
        release_status: 'draft',
        release_notes: input.releaseNotes.trim(),
        file_size_bytes: binaryBuf.length,
        checksum_sha256: checksumSha256,
        signature_ed25519: signatureEd25519,
        signing_key_id: signingKeyId,
        security_epoch: securityEpoch,
        storage_path: storagePath,
        allow_downgrade: Boolean(input.allowDowngrade),
        supports_wifi_ota: input.supportsWifiOta !== false,
        supports_ble_ota: input.supportsBleOta !== false,
        rollout_policy: input.rolloutPolicy ?? {
          stage: 'internal',
          percentage: 0,
          betaDeviceIds: [],
          requireOutputOff: true,
        },
        created_by: actor.userId,
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select('*')
      .single();

    if (dbErr || !row) {
      throw new ApiError(409, 'RELEASE_CONFLICT', 'Unable to save firmware release (duplicate model/version/channel).');
    }

    await recordAdminAudit({
      actorUserId: actor.userId,
      action: 'ADMIN_FIRMWARE_RELEASE_CREATED',
      resourceType: 'firmware_release',
      resourceId: String(row.id),
      result: 'success',
      metadata: {
        version: input.version,
        hardwareModel: input.hardwareModel,
        channel: input.releaseChannel,
        checksumSha256,
        signingKeyId,
      },
    });

    return mapRelease(row as Record<string, unknown>);
  },

  async adminUpdateRelease(
    actor: AdminAuthContext,
    releaseId: string,
    patch: {
      releaseNotes?: string;
      releaseStatus?: 'draft' | 'published' | 'paused' | 'stopped' | 'withdrawn';
      rolloutPolicy?: {
        stage: 'internal' | 'beta' | 'percentage' | 'full';
        percentage: number;
        betaDeviceIds?: string[];
        requireOutputOff?: boolean;
      };
      reason: string;
    }
  ) {
    const admin = createSupabaseAdminClient();
    const { data: existing } = await admin
      .from('firmware_releases')
      .select('*')
      .eq('id', releaseId)
      .maybeSingle();

    if (!existing) {
      throw new ApiError(404, 'NOT_FOUND', 'Firmware release not found.');
    }

    if (patch.releaseStatus === 'published' && !verifyReleaseAuthenticity(existing as Record<string, unknown>)) {
      throw new ApiError(400, 'SIGNATURE_VERIFICATION_FAILED', 'Cannot publish release: Ed25519 manifest signature failed verification.');
    }

    const nowIso = new Date().toISOString();
    const updates: Record<string, unknown> = { updated_at: nowIso };
    if (patch.releaseNotes !== undefined) updates.release_notes = patch.releaseNotes.trim();
    if (patch.rolloutPolicy !== undefined) updates.rollout_policy = patch.rolloutPolicy;
    if (patch.releaseStatus !== undefined) {
      updates.release_status = patch.releaseStatus;
      if (patch.releaseStatus === 'published' && !existing.published_at) {
        updates.published_at = nowIso;
      }
    }

    const { data: updated, error } = await admin
      .from('firmware_releases')
      .update(updates)
      .eq('id', releaseId)
      .select('*')
      .single();

    if (error || !updated) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to update firmware release.');
    }

    await recordAdminAudit({
      actorUserId: actor.userId,
      action: 'ADMIN_FIRMWARE_RELEASE_UPDATED',
      resourceType: 'firmware_release',
      resourceId: releaseId,
      result: 'success',
      reason: patch.reason.trim(),
      metadata: {
        version: updated.version,
        releaseStatus: updated.release_status,
        rolloutPolicy: updated.rollout_policy,
      },
    });

    return mapRelease(updated as Record<string, unknown>);
  },

  async adminListHistory(query: Record<string, unknown>) {
    const admin = createSupabaseAdminClient();
    const limit = Math.min(200, Math.max(10, Number(query.limit ?? 50)));
    let q = admin
      .from('firmware_update_jobs')
      .select('*')
      .order('started_at', { ascending: false })
      .limit(limit);

    if (typeof query.deviceId === 'string' && query.deviceId.trim()) q = q.eq('device_id', query.deviceId.trim());
    if (typeof query.status === 'string' && query.status.trim()) q = q.eq('status', query.status.trim());

    const { data, error } = await q;
    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to query firmware update history.');
    }
    const rows = (data ?? []) as Array<Record<string, unknown>>;
    const devIds = Array.from(new Set(rows.map((r) => String(r.device_id))));
    const devMap = new Map<string, { name: string; publicId: string }>();
    if (devIds.length > 0) {
      const { data: devs } = await admin.from('devices').select('id, device_name, device_identifier').in('id', devIds);
      for (const d of devs ?? []) {
        devMap.set(String(d.id), { name: String(d.device_name), publicId: String(d.device_identifier) });
      }
    }

    return {
      items: rows.map((r) => mapJob(r, devMap.get(String(r.device_id)))),
      metrics: {
        totalJobs: rows.length,
        completedCount: rows.filter((r) => r.status === 'completed').length,
        failedCount: rows.filter((r) => r.status === 'failed').length,
        inProgressCount: rows.filter((r) => ACTIVE_JOB_STATUSES.includes(String(r.status))).length,
        recoveryRequiredCount: rows.filter((r) => r.status === 'recovery_required').length,
      },
    };
  },

  async checkDeviceUpdate(
    auth: AuthenticatedUserContext,
    deviceId: string,
    requestedChannel?: 'development' | 'beta' | 'stable' | 'emergency'
  ) {
    const { data: dev, error } = await auth.supabase
      .from('devices')
      .select(
        'id, device_name, device_model, hardware_revision, firmware_version, bootloader_version, ota_supported, ota_transport, rollback_supported, device_status, connection_status, relay_state'
      )
      .eq('id', deviceId)
      .eq('owner_id', auth.userId)
      .is('deleted_at', null)
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to inspect device firmware profile.');
    }
    if (!dev) {
      throw new ApiError(404, 'NOT_FOUND', 'Device not found for your account.');
    }

    const admin = createSupabaseAdminClient();
    const [{ data: activeFaults }, { data: latestTel }, { data: cfgRow }, { data: releases }] = await Promise.all([
      admin.from('device_faults').select('id').eq('device_id', deviceId).eq('status', 'ACTIVE'),
      admin
        .from('device_telemetry')
        .select('voltage')
        .eq('device_id', deviceId)
        .eq('source', 'hardware_sensor')
        .order('reported_at', { ascending: false })
        .limit(1),
      admin
        .from('charging_configurations')
        .select('safety_locked')
        .eq('device_id', deviceId)
        .maybeSingle(),
      admin
        .from('firmware_releases')
        .select('*')
        .eq('hardware_model', String(dev.device_model))
        .eq('release_status', 'published')
        .order('created_at', { ascending: false })
        .limit(20),
    ]);

    const currentVer = (dev.firmware_version as string | null) ?? null;
    const otaSupported = Boolean(dev.ota_supported);
    const otaTransport = (dev.ota_transport as 'none' | 'wifi' | 'ble' | 'both') ?? 'none';

    const safetyEval = evaluateOtaSafetyAndPowerGates({
      otaSupported,
      otaTransport,
      supportsWifiOta: true,
      supportsBleOta: true,
      connectionStatus: String(dev.connection_status ?? 'offline'),
      relayState: String(dev.relay_state ?? 'UNKNOWN'),
      safetyLocked: Boolean(cfgRow?.safety_locked) || String(dev.device_status) === 'fault',
      activeFaultCount: (activeFaults ?? []).length,
      requireOutputOff: true,
      latestVoltageV: latestTel?.[0]?.voltage !== undefined ? Number(latestTel[0].voltage) : null,
    });

    const candidateRows = (releases ?? []).filter((r) => {
      if (requestedChannel && r.release_channel !== requestedChannel) return false;
      if (!verifyReleaseAuthenticity(r as Record<string, unknown>)) return false;
      const revs = Array.isArray(r.compatible_revisions) ? r.compatible_revisions.map(String) : [];
      if (!isRevisionCompatible(revs, (dev.hardware_revision as string | null) ?? null)) return false;
      if (!isBootloaderCompatible((r.min_bootloader_version as string | null) ?? null, (dev.bootloader_version as string | null) ?? null)) {
        return false;
      }
      if (!r.allow_downgrade && currentVer && compareSemVer(String(r.version), currentVer) <= 0) {
        return false;
      }
      const rollout = (r.rollout_policy as { stage?: string; percentage?: number; betaDeviceIds?: string[] }) ?? {};
      return isDeviceInRollout(String(r.id), deviceId, String(r.release_channel), rollout);
    });

    candidateRows.sort((a, b) => compareSemVer(String(b.version), String(a.version)));
    const top = candidateRows[0] ? mapRelease(candidateRows[0] as Record<string, unknown>) : null;

    let eligibilityReason = 'Device firmware is up to date on its compatible release channel.';
    if (!otaSupported) {
      eligibilityReason =
        'Controller hardware has not reported a dual-partition OTA bootloader (ota_supported=false). Flash bootloader firmware over USB/SWD before using remote OTA.';
    } else if (top) {
      eligibilityReason = `Verified compatible ${top.releaseChannel} release ${top.version} signed by ${top.signingKeyId}.`;
    }

    return {
      deviceId: String(dev.id),
      deviceName: String(dev.device_name),
      hardwareModel: String(dev.device_model),
      hardwareRevision: (dev.hardware_revision as string | null) ?? null,
      currentFirmwareVersion: currentVer,
      bootloaderVersion: (dev.bootloader_version as string | null) ?? null,
      otaSupported,
      otaTransport,
      rollbackSupported: Boolean(dev.rollback_supported),
      safetyReady: safetyEval.safe,
      safetyBlockReasons: safetyEval.reasons,
      updateAvailable: Boolean(top),
      compatibleRelease: top,
      eligibilityReason,
      architectureNote:
        'Embedded controller bootloader must support dual-partition A/B OTA + Ed25519 signature verification before installing any package.',
    };
  },

  async startDeviceUpdate(
    auth: AuthenticatedUserContext,
    deviceId: string,
    input: { releaseId: string; method: 'wifi' | 'ble' }
  ) {
    const admin = createSupabaseAdminClient();
    const { data: dev } = await auth.supabase
      .from('devices')
      .select(
        'id, owner_id, device_identifier, device_name, device_model, hardware_revision, firmware_version, bootloader_version, ota_supported, ota_transport, rollback_supported, device_status, connection_status, relay_state'
      )
      .eq('id', deviceId)
      .eq('owner_id', auth.userId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!dev) {
      throw new ApiError(404, 'NOT_FOUND', 'Device not found for your account.');
    }

    const { data: rel } = await admin
      .from('firmware_releases')
      .select('*')
      .eq('id', input.releaseId)
      .maybeSingle();

    if (!rel) {
      throw new ApiError(404, 'NOT_FOUND', 'Firmware release not found.');
    }
    if (rel.release_status !== 'published') {
      throw new ApiError(409, 'RELEASE_NOT_PUBLISHED', `Release is ${String(rel.release_status)} and cannot be distributed.`);
    }
    if (!verifyReleaseAuthenticity(rel as Record<string, unknown>)) {
      throw new ApiError(400, 'INVALID_SIGNATURE', 'Firmware manifest Ed25519 signature verification failed.');
    }
    if (String(rel.hardware_model) !== String(dev.device_model)) {
      throw new ApiError(400, 'INCOMPATIBLE_HARDWARE', `Firmware for ${String(rel.hardware_model)} is incompatible with ${String(dev.device_model)}.`);
    }
    const revs = Array.isArray(rel.compatible_revisions) ? rel.compatible_revisions.map(String) : [];
    if (!isRevisionCompatible(revs, (dev.hardware_revision as string | null) ?? null)) {
      throw new ApiError(400, 'INCOMPATIBLE_REVISION', 'Device hardware revision is incompatible with this firmware release.');
    }
    if (!isBootloaderCompatible((rel.min_bootloader_version as string | null) ?? null, (dev.bootloader_version as string | null) ?? null)) {
      throw new ApiError(400, 'INCOMPATIBLE_BOOTLOADER', `Minimum bootloader ${String(rel.min_bootloader_version)} required.`);
    }
    const currentVer = (dev.firmware_version as string | null) ?? null;
    if (!rel.allow_downgrade && currentVer && compareSemVer(String(rel.version), currentVer) <= 0) {
      throw new ApiError(400, 'DOWNGRADE_NOT_ALLOWED', 'Firmware downgrade or redundant reinstall is blocked by release policy.');
    }

    const rollout = (rel.rollout_policy as { stage?: string; percentage?: number; betaDeviceIds?: string[]; requireOutputOff?: boolean }) ?? {};
    if (!isDeviceInRollout(String(rel.id), deviceId, String(rel.release_channel), rollout)) {
      throw new ApiError(403, 'NOT_IN_ROLLOUT', 'This device is not currently included in the staged rollout policy for this release.');
    }

    const [{ data: activeFaults }, { data: latestTel }, { data: cfgRow }, { data: activeJobs }] = await Promise.all([
      admin.from('device_faults').select('id').eq('device_id', deviceId).eq('status', 'ACTIVE'),
      admin
        .from('device_telemetry')
        .select('voltage')
        .eq('device_id', deviceId)
        .eq('source', 'hardware_sensor')
        .order('reported_at', { ascending: false })
        .limit(1),
      admin
        .from('charging_configurations')
        .select('safety_locked')
        .eq('device_id', deviceId)
        .maybeSingle(),
      admin
        .from('firmware_update_jobs')
        .select('id')
        .eq('device_id', deviceId)
        .in('status', ACTIVE_JOB_STATUSES),
    ]);

    if ((activeJobs ?? []).length > 0) {
      throw new ApiError(409, 'OTA_ALREADY_IN_PROGRESS', 'A firmware update job is already active for this device.');
    }

    const safetyEval = evaluateOtaSafetyAndPowerGates({
      otaSupported: Boolean(dev.ota_supported),
      otaTransport: String(dev.ota_transport ?? 'none'),
      supportsWifiOta: Boolean(rel.supports_wifi_ota),
      supportsBleOta: Boolean(rel.supports_ble_ota),
      requestedMethod: input.method,
      connectionStatus: String(dev.connection_status ?? 'offline'),
      relayState: String(dev.relay_state ?? 'UNKNOWN'),
      safetyLocked: Boolean(cfgRow?.safety_locked) || String(dev.device_status) === 'fault',
      activeFaultCount: (activeFaults ?? []).length,
      requireOutputOff: rollout.requireOutputOff !== false,
      latestVoltageV: latestTel?.[0]?.voltage !== undefined ? Number(latestTel[0].voltage) : null,
    });

    if (!safetyEval.safe) {
      throw new ApiError(409, 'OTA_SAFETY_PRECONDITION_FAILED', safetyEval.reasons.join(' '));
    }

    const nowIso = new Date().toISOString();
    const { data: jobRow, error: jobErr } = await admin
      .from('firmware_update_jobs')
      .insert({
        device_id: deviceId,
        owner_id: auth.userId,
        release_id: String(rel.id),
        previous_version: currentVer,
        target_version: String(rel.version),
        update_method: input.method,
        status: 'pending',
        progress_percent: 0,
        bytes_transferred: 0,
        controller_acknowledged: false,
        started_at: nowIso,
        updated_at: nowIso,
      })
      .select('*')
      .single();

    if (jobErr || !jobRow) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to initialize firmware update job.');
    }

    await admin.from('firmware_update_events').insert({
      job_id: String(jobRow.id),
      device_id: deviceId,
      stage: 'pending',
      source: 'backend',
      message: `Authorized signed release ${String(rel.version)} for ${input.method.toUpperCase()} delivery.`,
      metadata: { checksumSha256: rel.checksum_sha256, signingKeyId: rel.signing_key_id },
    });

    let controllerCommandDispatched = false;
    let blePackageSignedUrl: string | null = null;

    if (input.method === 'wifi') {
      const dispatch = await deviceCommandDeliveryService.dispatchRemoteCommand({
        deviceId,
        ownerId: auth.userId,
        commandType: 'UPDATE_CONFIGURATION',
        payload: {
          action: 'START_FIRMWARE_OTA',
          jobId: String(jobRow.id),
          releaseId: String(rel.id),
          version: String(rel.version),
          buildIdentifier: String(rel.build_identifier),
          hardwareModel: String(rel.hardware_model),
          checksumSha256: String(rel.checksum_sha256),
          signatureEd25519: String(rel.signature_ed25519),
          signingKeyId: String(rel.signing_key_id),
          fileSizeBytes: Number(rel.file_size_bytes),
          securityEpoch: Number(rel.security_epoch ?? 1),
        },
      });
      controllerCommandDispatched = dispatch.status === 'SENT';
    } else {
      const { data: signed } = await admin.storage
        .from('firmware-packages')
        .createSignedUrl(String(rel.storage_path), 600);
      blePackageSignedUrl = signed?.signedUrl ?? null;
    }

    await notificationDispatcherService
      .dispatch({
        userId: auth.userId,
        deviceId,
        deviceName: String(dev.device_name),
        deviceIdentifier: String(dev.device_identifier),
        eventType: 'firmware_update_started',
        sourceEventId: `fw_start_${jobRow.id}`,
        metadata: { version: String(rel.version), method: input.method },
      })
      .catch(() => undefined);

    return {
      job: mapJob(jobRow as Record<string, unknown>, {
        name: String(dev.device_name),
        publicId: String(dev.device_identifier),
      }),
      signedManifest: {
        releaseId: String(rel.id),
        version: String(rel.version),
        hardwareModel: String(rel.hardware_model),
        checksumSha256: String(rel.checksum_sha256),
        signatureEd25519: String(rel.signature_ed25519),
        signingKeyId: String(rel.signing_key_id),
        fileSizeBytes: Number(rel.file_size_bytes),
        securityEpoch: Number(rel.security_epoch ?? 1),
      },
      controllerCommandDispatched,
      blePackageSignedUrl,
      note:
        input.method === 'wifi'
          ? 'Signed OTA manifest transmitted to controller. Progress and completion will reflect real hardware acknowledgements.'
          : 'Signed BLE manifest ready. Keep mobile device within 2 meters and maintain AC power during chunk transfer.',
    };
  },

  async cancelUpdateJob(auth: AuthenticatedUserContext, deviceId: string, jobId: string, reason: string) {
    const admin = createSupabaseAdminClient();
    const { data: job } = await admin
      .from('firmware_update_jobs')
      .select('*')
      .eq('id', jobId)
      .eq('device_id', deviceId)
      .eq('owner_id', auth.userId)
      .maybeSingle();

    if (!job) {
      throw new ApiError(404, 'NOT_FOUND', 'Firmware update job not found.');
    }
    if (!ACTIVE_JOB_STATUSES.includes(String(job.status))) {
      throw new ApiError(409, 'JOB_NOT_CANCELLABLE', `Job is already ${String(job.status)}.`);
    }

    const nowIso = new Date().toISOString();
    const { data: updated, error } = await admin
      .from('firmware_update_jobs')
      .update({
        status: 'cancelled',
        failure_reason: reason.trim(),
        completed_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', jobId)
      .select('*')
      .single();

    if (error || !updated) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to cancel firmware update job.');
    }

    await admin.from('firmware_update_events').insert({
      job_id: jobId,
      device_id: deviceId,
      stage: 'cancelled',
      source: 'backend',
      message: `Update cancelled by owner: ${reason.trim()}`,
    });

    return mapJob(updated as Record<string, unknown>);
  },

  async reportBleTransferProgress(
    auth: AuthenticatedUserContext,
    deviceId: string,
    jobId: string,
    input: {
      stage: 'downloading' | 'transferring' | 'verifying' | 'installing' | 'failed';
      progressPercent: number;
      bytesTransferred: number;
      failureReason?: string;
    }
  ) {
    const admin = createSupabaseAdminClient();
    const { data: job } = await admin
      .from('firmware_update_jobs')
      .select('*')
      .eq('id', jobId)
      .eq('device_id', deviceId)
      .eq('owner_id', auth.userId)
      .maybeSingle();

    if (!job) {
      throw new ApiError(404, 'NOT_FOUND', 'Firmware update job not found.');
    }

    // Mobile client BLE progress NEVER marks an update 'completed' — only hardware ack may complete!
    const boundedPct = input.stage === 'failed' ? Number(job.progress_percent) : Math.min(90, Math.max(0, input.progressPercent));
    const nowIso = new Date().toISOString();
    const { data: updated } = await admin
      .from('firmware_update_jobs')
      .update({
        status: input.stage,
        progress_percent: boundedPct,
        bytes_transferred: Math.max(0, input.bytesTransferred),
        failure_reason: input.stage === 'failed' ? (input.failureReason ?? 'BLE chunk transfer interrupted') : null,
        completed_at: input.stage === 'failed' ? nowIso : null,
        updated_at: nowIso,
      })
      .eq('id', jobId)
      .select('*')
      .single();

    await admin.from('firmware_update_events').insert({
      job_id: jobId,
      device_id: deviceId,
      stage: input.stage,
      source: 'ble_client',
      message: input.stage === 'failed' ? (input.failureReason ?? 'BLE transfer failed') : `BLE chunk progress: ${boundedPct}% (${input.bytesTransferred} bytes)`,
    });

    return mapJob((updated ?? job) as Record<string, unknown>);
  },

  async issueHardwarePackageUrl(deviceId: string, jobId: string) {
    const admin = createSupabaseAdminClient();
    const { data: job } = await admin
      .from('firmware_update_jobs')
      .select('*')
      .eq('id', jobId)
      .eq('device_id', deviceId)
      .maybeSingle();

    if (!job || !ACTIVE_JOB_STATUSES.includes(String(job.status))) {
      throw new ApiError(404, 'NOT_FOUND', 'Active firmware update job not found for device.');
    }

    const { data: rel } = await admin
      .from('firmware_releases')
      .select('*')
      .eq('id', job.release_id)
      .maybeSingle();

    if (!rel || !verifyReleaseAuthenticity(rel as Record<string, unknown>)) {
      throw new ApiError(400, 'INVALID_SIGNATURE', 'Release signature check failed before issuing hardware download URL.');
    }

    const { data: signed, error } = await admin.storage
      .from('firmware-packages')
      .createSignedUrl(String(rel.storage_path), 600);

    if (error || !signed?.signedUrl) {
      throw new ApiError(500, 'STORAGE_ERROR', 'Unable to generate short-lived signed firmware URL.');
    }

    await admin
      .from('firmware_update_jobs')
      .update({ status: 'downloading', updated_at: new Date().toISOString() })
      .eq('id', jobId);

    return {
      url: signed.signedUrl,
      expiresInSeconds: 600,
      checksumSha256: String(rel.checksum_sha256),
      signatureEd25519: String(rel.signature_ed25519),
      signingKeyId: String(rel.signing_key_id),
      fileSizeBytes: Number(rel.file_size_bytes),
    };
  },

  /**
   * Processes authenticated hardware controller OTA progress & completion acknowledgements.
   * Never accepts unverified completion without checksum + signature + reported version confirmation.
   */
  async recordControllerProgress(
    deviceId: string,
    jobId: string,
    input: {
      status:
        | 'downloading'
        | 'verifying'
        | 'transferring'
        | 'installing'
        | 'rebooting'
        | 'verifying_installation'
        | 'completed'
        | 'failed'
        | 'recovery_required';
      progressPercent?: number;
      bytesTransferred?: number;
      reportedVersion?: string;
      checksumVerified?: boolean;
      signatureVerified?: boolean;
      activePartition?: string;
      rollbackResult?: 'none' | 'rolled_back' | 'recovery_mode' | 'failed';
      failureReason?: string;
    }
  ) {
    const admin = createSupabaseAdminClient();
    const { data: job } = await admin
      .from('firmware_update_jobs')
      .select('*')
      .eq('id', jobId)
      .eq('device_id', deviceId)
      .maybeSingle();

    if (!job) {
      throw new ApiError(404, 'NOT_FOUND', 'Firmware update job not found for device.');
    }

    const nowIso = new Date().toISOString();
    let finalStatus = input.status;
    let finalFailureReason = input.failureReason ?? null;

    // Anti-spoofing completion gate: require authentic verification flags & matching version!
    if (input.status === 'completed') {
      if (
        input.checksumVerified !== true ||
        input.signatureVerified !== true ||
        input.reportedVersion !== String(job.target_version)
      ) {
        finalStatus = 'failed';
        finalFailureReason =
          'Rejected unverified completion claim: missing checksum/signature confirmation or version mismatch.';
      }
    }

    const isTerminal =
      finalStatus === 'completed' || finalStatus === 'failed' || finalStatus === 'recovery_required';

    const { data: updated, error } = await admin
      .from('firmware_update_jobs')
      .update({
        status: finalStatus,
        progress_percent:
          finalStatus === 'completed'
            ? 100
            : Math.min(99, Math.max(0, input.progressPercent ?? Number(job.progress_percent))),
        bytes_transferred: input.bytesTransferred ?? Number(job.bytes_transferred),
        controller_acknowledged: finalStatus === 'completed',
        controller_ack_payload: input,
        rollback_result: input.rollbackResult ?? null,
        failure_reason: finalFailureReason,
        completed_at: isTerminal ? nowIso : null,
        updated_at: nowIso,
      })
      .eq('id', jobId)
      .select('*')
      .single();

    if (error || !updated) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to record controller OTA acknowledgement.');
    }

    await admin.from('firmware_update_events').insert({
      job_id: jobId,
      device_id: deviceId,
      stage: finalStatus,
      source: 'controller',
      message:
        finalFailureReason ??
        `Controller reported ${finalStatus}${input.reportedVersion ? ` (v${input.reportedVersion})` : ''}.`,
      metadata: input,
    });

    if (finalStatus === 'completed') {
      await admin
        .from('devices')
        .update({
          firmware_version: String(job.target_version),
          ...(input.activePartition ? { active_ota_partition: input.activePartition } : {}),
          updated_at: nowIso,
        })
        .eq('id', deviceId);

      await deviceCloudRepository.recordDeviceEvent({
        deviceId,
        eventType: 'firmware_update_completed',
        eventSource: 'hardware',
        eventPayload: { jobId, version: job.target_version },
        occurredAt: nowIso,
      });

      if (job.owner_id) {
        await notificationDispatcherService
          .dispatch({
            userId: String(job.owner_id),
            deviceId,
            eventType: 'firmware_updated',
            sourceEventId: `fw_done_${jobId}`,
            metadata: { firmwareVersion: String(job.target_version) },
          })
          .catch(() => undefined);
      }
    } else if (finalStatus === 'failed' || finalStatus === 'recovery_required') {
      // Preserve last known confirmed version cleanly
      await deviceCloudRepository.recordDeviceEvent({
        deviceId,
        eventType: 'firmware_update_failed',
        eventSource: 'hardware',
        eventPayload: { jobId, reason: finalFailureReason, rollbackResult: input.rollbackResult },
        occurredAt: nowIso,
      });

      if (job.owner_id) {
        await notificationDispatcherService
          .dispatch({
            userId: String(job.owner_id),
            deviceId,
            eventType:
              finalStatus === 'recovery_required'
                ? 'firmware_recovery_required'
                : 'firmware_update_failed',
            sourceEventId: `fw_fail_${jobId}_${finalStatus}`,
            message: finalFailureReason ?? undefined,
          })
          .catch(() => undefined);
      }
    }

    return mapJob(updated as Record<string, unknown>);
  },

  async listDeviceHistory(auth: AuthenticatedUserContext, deviceId: string) {
    const { data: dev } = await auth.supabase
      .from('devices')
      .select('id, device_name, device_identifier')
      .eq('id', deviceId)
      .eq('owner_id', auth.userId)
      .maybeSingle();

    if (!dev) {
      throw new ApiError(404, 'NOT_FOUND', 'Device not found for your account.');
    }

    const { data, error } = await auth.supabase
      .from('firmware_update_jobs')
      .select('*')
      .eq('device_id', deviceId)
      .eq('owner_id', auth.userId)
      .order('started_at', { ascending: false })
      .limit(50);

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to list device firmware history.');
    }

    return (data ?? []).map((r) =>
      mapJob(r as Record<string, unknown>, {
        name: String(dev.device_name),
        publicId: String(dev.device_identifier),
      })
    );
  },

  async listUserHistory(auth: AuthenticatedUserContext) {
    const { data, error } = await auth.supabase
      .from('firmware_update_jobs')
      .select('*')
      .eq('owner_id', auth.userId)
      .order('started_at', { ascending: false })
      .limit(100);

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to list firmware update history.');
    }

    const rows = (data ?? []) as Array<Record<string, unknown>>;
    const devIds = Array.from(new Set(rows.map((r) => String(r.device_id))));
    const devMap = new Map<string, { name: string; publicId: string }>();
    if (devIds.length > 0) {
      const { data: devs } = await auth.supabase
        .from('devices')
        .select('id, device_name, device_identifier')
        .in('id', devIds);
      for (const d of devs ?? []) {
        devMap.set(String(d.id), { name: String(d.device_name), publicId: String(d.device_identifier) });
      }
    }

    return rows.map((r) => mapJob(r, devMap.get(String(r.device_id))));
  },
};
