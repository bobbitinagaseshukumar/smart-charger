import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { computeHmacSignature } from '../src/utils/commandId.js';
import { firmwareSigningService } from '../src/modules/firmware/services/firmware-signing.service.js';
import {
  compareSemVer,
  evaluateOtaSafetyAndPowerGates,
  isBootloaderCompatible,
  isDeviceInRollout,
  isRevisionCompatible,
} from '../src/modules/firmware/services/firmware-policy.service.js';

const SUPER_ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const READONLY_ID = '22222222-2222-4222-8222-222222222222';
const OWNER_ID = '33333333-3333-4333-8333-333333333333';
const DEVICE_ID = '44444444-4444-4444-8444-444444444444';
const RELEASE_UUID_SEED = '55555555-5555-4555-8555-5555555555';

const DEVICE_IDENT = 'SS-HW-OTA-001';
const DEVICE_AUTH_HASH = 'device-secret-hash-for-ota-tests';

const state = vi.hoisted(() => ({
  currentUserId: '11111111-1111-4111-8111-111111111111',
  currentEmail: 'admin@smartswitch.test',
  adminRoles: [] as Array<Record<string, unknown>>,
  profiles: [] as Array<Record<string, unknown>>,
  devices: [] as Array<Record<string, unknown>>,
  deviceCredentials: [] as Array<Record<string, unknown>>,
  deviceFaults: [] as Array<Record<string, unknown>>,
  deviceTelemetry: [] as Array<Record<string, unknown>>,
  firmwareReleases: [] as Array<Record<string, unknown>>,
  firmwareJobs: [] as Array<Record<string, unknown>>,
  firmwareEvents: [] as Array<Record<string, unknown>>,
  auditLogs: [] as Array<Record<string, unknown>>,
  storageUploads: [] as Array<{ bucket: string; path: string; bytes: number }>,
  dispatchedCommands: [] as Array<Record<string, unknown>>,
  dispatchedNotifications: [] as Array<Record<string, unknown>>,
  seq: 10,
}));

const createMockSupabase = vi.hoisted(() => {
  const applyFilters = (
    rows: Array<Record<string, unknown>>,
    filters: Array<{ op: string; col: string; val: unknown }>
  ) =>
    rows.filter((row) =>
      filters.every((f) => {
        const rv = row[f.col];
        if (f.op === 'eq') return rv === f.val;
        if (f.op === 'neq') return rv !== f.val;
        if (f.op === 'in' && Array.isArray(f.val)) return f.val.includes(rv);
        if (f.op === 'is' && f.val === null) return rv === null || rv === undefined;
        return true;
      })
    );

  const makeChain = (
    rowsSource: () => Array<Record<string, unknown>>,
    onUpdate?: (
      patch: Record<string, unknown>,
      filters: Array<{ op: string; col: string; val: unknown }>
    ) => void,
    onInsert?: (payload: Record<string, unknown>) => Record<string, unknown>
  ) => {
    const filters: Array<{ op: string; col: string; val: unknown }> = [];
    let limitN: number | null = null;
    let rangeSlice: [number, number] | null = null;

    const resolveRows = () => {
      let out = applyFilters(rowsSource(), filters);
      const count = out.length;
      if (rangeSlice) out = out.slice(rangeSlice[0], rangeSlice[1] + 1);
      else if (limitN !== null) out = out.slice(0, limitN);
      return { data: out, count, error: null };
    };

    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: (col: string, val: unknown) => {
        filters.push({ op: 'eq', col, val });
        return chain;
      },
      neq: (col: string, val: unknown) => {
        filters.push({ op: 'neq', col, val });
        return chain;
      },
      in: (col: string, val: unknown[]) => {
        filters.push({ op: 'in', col, val });
        return chain;
      },
      is: (col: string, val: unknown) => {
        filters.push({ op: 'is', col, val });
        return chain;
      },
      order: () => chain,
      limit: (n: number) => {
        limitN = n;
        return chain;
      },
      range: (f: number, t: number) => {
        rangeSlice = [f, t];
        return chain;
      },
      maybeSingle: async () => ({
        data: applyFilters(rowsSource(), filters)[0] ?? null,
        error: null,
      }),
      single: async () => ({
        data: applyFilters(rowsSource(), filters)[0] ?? null,
        error: null,
      }),
      insert: (payload: Record<string, unknown> | Array<Record<string, unknown>>) => {
        const items = Array.isArray(payload) ? payload : [payload];
        const inserted = items.map((item) => (onInsert ? onInsert(item) : item));
        return {
          select: () => ({
            single: async () => ({ data: inserted[0], error: null }),
            maybeSingle: async () => ({ data: inserted[0] ?? null, error: null }),
          }),
          then: (resolve: (v: { data: unknown; error: null }) => void) =>
            Promise.resolve({ data: inserted, error: null }).then(resolve),
        };
      },
      update: (patch: Record<string, unknown>) => {
        const uFilters = [...filters];
        const updChain: Record<string, unknown> = {
          eq: (col: string, val: unknown) => {
            uFilters.push({ op: 'eq', col, val });
            return updChain;
          },
          select: () => ({
            single: async () => {
              onUpdate?.(patch, uFilters);
              return { data: applyFilters(rowsSource(), uFilters)[0] ?? null, error: null };
            },
            maybeSingle: async () => {
              onUpdate?.(patch, uFilters);
              return { data: applyFilters(rowsSource(), uFilters)[0] ?? null, error: null };
            },
          }),
          then: (resolve: (v: { error: null }) => void) => {
            onUpdate?.(patch, uFilters);
            return Promise.resolve({ error: null }).then(resolve);
          },
        };
        return updChain;
      },
      then: (resolve: (v: { data: unknown[]; count: number; error: null }) => void) =>
        Promise.resolve(resolveRows()).then(resolve),
    };
    return chain;
  };

  return (s: typeof state) => ({
    auth: {
      getUser: async () => ({
        data: { user: { id: s.currentUserId, email: s.currentEmail } },
        error: null,
      }),
    },
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, buf: Buffer) => {
          s.storageUploads.push({ bucket, path, bytes: buf.length });
          return { data: { path }, error: null };
        },
        remove: async () => ({ data: [], error: null }),
        createSignedUrl: async (path: string, expiresIn: number) => ({
          data: {
            signedUrl: `https://storage.local/${bucket}/${path}?token=signed&exp=${expiresIn}`,
          },
          error: null,
        }),
      }),
    },
    from: (table: string) => {
      if (table === 'admin_roles') return makeChain(() => s.adminRoles);
      if (table === 'profiles') return makeChain(() => s.profiles);
      if (table === 'devices') {
        return makeChain(
          () => s.devices,
          (patch, f) => {
            for (const row of applyFilters(s.devices, f)) Object.assign(row, patch);
          }
        );
      }
      if (table === 'device_internal_credentials') {
        return makeChain(() => s.deviceCredentials);
      }
      if (table === 'device_faults') return makeChain(() => s.deviceFaults);
      if (table === 'device_telemetry') return makeChain(() => s.deviceTelemetry);
      if (table === 'firmware_releases') {
        return makeChain(
          () => s.firmwareReleases,
          (patch, f) => {
            for (const row of applyFilters(s.firmwareReleases, f)) Object.assign(row, patch);
          },
          (item) => {
            s.seq += 1;
            const id = `${RELEASE_UUID_SEED}${String(s.seq).padStart(2, '0')}`;
            const now = new Date().toISOString();
            const full = { id, created_at: now, updated_at: now, ...item };
            s.firmwareReleases.push(full);
            return full;
          }
        );
      }
      if (table === 'firmware_update_jobs') {
        return makeChain(
          () => s.firmwareJobs,
          (patch, f) => {
            for (const row of applyFilters(s.firmwareJobs, f)) Object.assign(row, patch);
          },
          (item) => {
            s.seq += 1;
            const id = `66666666-6666-4666-8666-6666666666${String(s.seq).padStart(2, '0')}`;
            const now = new Date().toISOString();
            const full = { id, created_at: now, updated_at: now, retry_count: 0, ...item };
            s.firmwareJobs.push(full);
            return full;
          }
        );
      }
      if (table === 'firmware_update_events') {
        return makeChain(
          () => s.firmwareEvents,
          undefined,
          (item) => {
            const full = {
              id: `evt-${s.firmwareEvents.length + 1}`,
              created_at: new Date().toISOString(),
              ...item,
            };
            s.firmwareEvents.push(full);
            return full;
          }
        );
      }
      if (table === 'security_audit_logs') {
        return makeChain(
          () => s.auditLogs,
          undefined,
          (item) => {
            const full = { id: `audit-${s.auditLogs.length + 1}`, created_at: new Date().toISOString(), ...item };
            s.auditLogs.push(full);
            return full;
          }
        );
      }
      return makeChain(() => []);
    },
  });
});

vi.mock('../src/config/supabase.js', () => ({
  isSupabaseConfigured: () => true,
  createSupabaseAdminClient: () => createMockSupabase(state),
  createUserScopedSupabaseClient: () => createMockSupabase(state),
  checkDatabaseConnectivity: async () => 'connected',
}));

vi.mock('../src/config/postgres.js', () => ({
  checkPostgresConnectivity: async () => 'connected',
}));

vi.mock('../src/modules/device-cloud/services/device-command-delivery.service.js', () => ({
  deviceCommandDeliveryService: {
    dispatchRemoteCommand: async (opts: Record<string, unknown>) => {
      state.dispatchedCommands.push(opts);
      return {
        commandId: 'cmd-ota-1',
        commandIdentifier: 'cmd-ota-ident-1',
        status: 'SENT',
        offlinePolicy: 'FAIL_IF_OFFLINE',
      };
    },
  },
}));

vi.mock('../src/modules/notifications/services/notification-dispatcher.service.js', () => ({
  notificationDispatcherService: {
    dispatch: async (opts: Record<string, unknown>) => {
      state.dispatchedNotifications.push(opts);
      return { notificationId: 'notif-1', suppressed: false, channelsDelivered: [] };
    },
  },
}));

import { createApp } from '../src/app.js';

const app = createApp();

describe('Prompt 21: Firmware Signing, Policy Gates & Secure OTA Pipeline', () => {
  beforeEach(() => {
    state.currentUserId = SUPER_ADMIN_ID;
    state.currentEmail = 'admin@smartswitch.test';
    state.adminRoles = [
      { user_id: SUPER_ADMIN_ID, role: 'super_admin', is_active: true, permissions: ['*'] },
      { user_id: READONLY_ID, role: 'read_only_admin', is_active: true, permissions: [] },
    ];
    state.profiles = [
      { id: SUPER_ADMIN_ID, email: 'admin@smartswitch.test', full_name: 'Super Admin', account_status: 'active' },
      { id: OWNER_ID, email: 'owner@smartswitch.test', full_name: 'Device Owner', account_status: 'active' },
    ];
    state.devices = [
      {
        id: DEVICE_ID,
        owner_id: OWNER_ID,
        device_identifier: DEVICE_IDENT,
        device_name: 'Desk Charger Pro',
        device_model: 'SS-ESP32-V1',
        hardware_revision: 'rev-b',
        firmware_version: '1.0.0',
        bootloader_version: '1.1.0',
        ota_supported: true,
        ota_transport: 'both',
        rollback_supported: true,
        connection_status: 'online',
        relay_state: 'OFF',
        safety_lock_active: false,
        deleted_at: null,
      },
    ];
    state.deviceCredentials = [{ device_id: DEVICE_ID, device_auth_hash: DEVICE_AUTH_HASH }];
    state.deviceFaults = [];
    state.deviceTelemetry = [{ device_id: DEVICE_ID, voltage: 5.05, source: 'hardware_sensor', reported_at: new Date().toISOString() }];
    state.firmwareReleases = [];
    state.firmwareJobs = [];
    state.firmwareEvents = [];
    state.auditLogs = [];
    state.storageUploads = [];
    state.dispatchedCommands = [];
    state.dispatchedNotifications = [];
  });

  it('computes SHA-256 and signs/verifies Ed25519 manifests while rejecting tampered manifests', () => {
    const payload = Buffer.from('SMARTSWITCH_BINARY_IMAGE_BYTES_V1', 'utf8');
    const sha = firmwareSigningService.computeSha256Hex(payload);
    expect(sha).toHaveLength(64);

    const fields = {
      version: '1.2.0',
      buildIdentifier: 'build-102',
      hardwareModel: 'SS-ESP32-V1',
      checksumSha256: sha,
      fileSizeBytes: payload.length,
      minBootloaderVersion: '1.0.0',
      securityEpoch: 2,
    };

    const { signatureEd25519 } = firmwareSigningService.signManifest(fields);
    expect(firmwareSigningService.verifyManifestSignature(fields, signatureEd25519)).toBe(true);

    // Tampered checksum or tampered version must fail verification
    expect(
      firmwareSigningService.verifyManifestSignature({ ...fields, version: '1.2.1' }, signatureEd25519)
    ).toBe(false);
    expect(
      firmwareSigningService.verifyManifestSignature({ ...fields, checksumSha256: '0'.repeat(64) }, signatureEd25519)
    ).toBe(false);
  });

  it('enforces SemVer ordering, bootloader/revision compatibility, deterministic rollout buckets & safety preconditions', () => {
    expect(compareSemVer('1.2.0', '1.2.0-rc.1')).toBeGreaterThan(0);
    expect(compareSemVer('2.0.0', '1.99.99')).toBeGreaterThan(0);
    expect(isRevisionCompatible(['rev-a', 'rev-b'], 'REV-B')).toBe(true);
    expect(isRevisionCompatible(['rev-a'], 'rev-c')).toBe(false);
    expect(isBootloaderCompatible('1.1.0', '1.0.9')).toBe(false);
    expect(isBootloaderCompatible('1.1.0', '1.1.0')).toBe(true);

    const bucketA = isDeviceInRollout('rel-1', DEVICE_ID, 'stable', { stage: 'percentage', percentage: 50 });
    const bucketB = isDeviceInRollout('rel-1', DEVICE_ID, 'stable', { stage: 'percentage', percentage: 50 });
    expect(bucketA).toBe(bucketB);

    const unsafe = evaluateOtaSafetyAndPowerGates({
      otaSupported: false,
      otaTransport: 'none',
      supportsWifiOta: true,
      supportsBleOta: false,
      requestedMethod: 'wifi',
      connectionStatus: 'offline',
      relayState: 'ON',
      safetyLocked: true,
      activeFaultCount: 1,
      requireOutputOff: true,
      latestVoltageV: 4.1,
    });
    expect(unsafe.safe).toBe(false);
    expect(unsafe.reasons.length).toBeGreaterThanOrEqual(5);
  });

  it('restricts admin firmware endpoints by RBAC and supports full release -> sign -> publish -> Wi-Fi OTA -> hardware verification lifecycle', async () => {
    // 1. Read-only admin blocked with 403
    state.currentUserId = READONLY_ID;
    const forbidden = await request(app)
      .post('/api/admin/firmware/releases')
      .set('Authorization', 'Bearer mock-readonly')
      .send({ version: '1.2.0' });
    expect(forbidden.status).toBe(403);

    // 2. Super admin creates & signs binary release
    state.currentUserId = SUPER_ADMIN_ID;
    const fwBin = Buffer.from('ESP32_SIGNED_FIRMWARE_BIN_DATA_1_2_0', 'utf8');
    const createRes = await request(app)
      .post('/api/admin/firmware/releases')
      .set('Authorization', 'Bearer mock-super')
      .send({
        version: '1.2.0',
        buildIdentifier: 'esp32-rel-20261203',
        hardwareModel: 'SS-ESP32-V1',
        compatibleRevisions: ['rev-b'],
        minBootloaderVersion: '1.1.0',
        releaseChannel: 'stable',
        releaseNotes: 'Improves relay telemetry debounce and watchdog stability.',
        binaryBase64: fwBin.toString('base64'),
        supportsWifiOta: true,
        supportsBleOta: true,
        rolloutPolicy: { stage: 'full', percentage: 100, requireOutputOff: true },
      });

    expect(createRes.status).toBe(201);
    const releaseId = createRes.body.data.id as string;
    expect(createRes.body.data.releaseStatus).toBe('draft');
    expect(createRes.body.data.checksumSha256).toHaveLength(64);
    expect(state.storageUploads).toHaveLength(1);
    expect(state.storageUploads[0].bucket).toBe('firmware-packages');
    expect(state.auditLogs.some((l) => l.action === 'ADMIN_FIRMWARE_RELEASE_CREATED')).toBe(true);

    // 3. Super admin publishes release
    const pubRes = await request(app)
      .patch(`/api/admin/firmware/releases/${releaseId}`)
      .set('Authorization', 'Bearer mock-super')
      .send({
        releaseStatus: 'published',
        reason: 'Verified QA stability signoff',
      });
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.data.releaseStatus).toBe('published');
    expect(state.auditLogs.some((l) => l.action === 'ADMIN_FIRMWARE_RELEASE_UPDATED')).toBe(true);

    // 4. Device owner checks compatibility & safety gates (first while relay ON -> blocked, then OFF -> ready)
    state.currentUserId = OWNER_ID;
    state.devices[0].relay_state = 'ON';
    const checkWhileOn = await request(app)
      .get(`/api/devices/${DEVICE_ID}/firmware/check`)
      .set('Authorization', 'Bearer mock-owner');
    expect(checkWhileOn.status).toBe(200);
    expect(checkWhileOn.body.data.updateAvailable).toBe(true);
    expect(checkWhileOn.body.data.safetyReady).toBe(false);

    const startBlocked = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/update`)
      .set('Authorization', 'Bearer mock-owner')
      .send({ releaseId, method: 'wifi' });
    expect(startBlocked.status).toBe(409);

    // Turn output OFF -> start Wi-Fi OTA cleanly
    state.devices[0].relay_state = 'OFF';
    const startRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/update`)
      .set('Authorization', 'Bearer mock-owner')
      .send({ releaseId, method: 'wifi' });
    expect(startRes.status).toBe(201);
    const jobId = startRes.body.data.job.id as string;
    expect(startRes.body.data.controllerCommandDispatched).toBe(true);
    expect(state.dispatchedCommands[0].commandType).toBe('UPDATE_CONFIGURATION');

    // 5. BLE progress client endpoint caps at 90% and cannot mark completed
    const bleRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/jobs/${jobId}/ble-progress`)
      .set('Authorization', 'Bearer mock-owner')
      .send({ stage: 'verifying', progressPercent: 100, bytesTransferred: fwBin.length });
    expect(bleRes.status).toBe(200);
    expect(bleRes.body.data.progressPercent).toBe(90);
    expect(bleRes.body.data.status).not.toBe('completed');

    // 6. Hardware-authenticated endpoint fetches short-lived signed URL
    const ts1 = String(Date.now());
    const pkgSig = computeHmacSignature(DEVICE_AUTH_HASH, `${DEVICE_IDENT}:${ts1}:${JSON.stringify({})}`);
    const urlRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/jobs/${jobId}/package-url`)
      .set('x-device-id', DEVICE_IDENT)
      .set('x-device-timestamp', ts1)
      .set('x-device-signature', pkgSig)
      .send({});
    expect(urlRes.status).toBe(200);
    expect(urlRes.body.data.url).toContain('https://storage.local/firmware-packages/');
    expect(urlRes.body.data.expiresInSeconds).toBe(600);

    // 7. Reject unverified hardware completion (signatureVerified: false) -> marks failed, keeps previous version!
    const spoofBody = {
      status: 'completed',
      reportedVersion: '1.2.0',
      checksumVerified: true,
      signatureVerified: false,
    };
    const ts2 = String(Date.now());
    const spoofSig = computeHmacSignature(DEVICE_AUTH_HASH, `${DEVICE_IDENT}:${ts2}:${JSON.stringify(spoofBody)}`);
    const spoofRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/jobs/${jobId}/progress`)
      .set('x-device-id', DEVICE_IDENT)
      .set('x-device-timestamp', ts2)
      .set('x-device-signature', spoofSig)
      .send(spoofBody);
    expect(spoofRes.status).toBe(200);
    expect(spoofRes.body.data.status).toBe('failed');
    expect(state.devices[0].firmware_version).toBe('1.0.0');

    // 8. Authentic hardware verification completion updates job to 100% & devices.firmware_version to 1.2.0
    const ackBody = {
      status: 'completed',
      progressPercent: 100,
      bytesTransferred: fwBin.length,
      reportedVersion: '1.2.0',
      checksumVerified: true,
      signatureVerified: true,
      activePartition: 'ota_1',
    };
    const ts3 = String(Date.now());
    const ackSig = computeHmacSignature(DEVICE_AUTH_HASH, `${DEVICE_IDENT}:${ts3}:${JSON.stringify(ackBody)}`);
    const ackRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/jobs/${jobId}/progress`)
      .set('x-device-id', DEVICE_IDENT)
      .set('x-device-timestamp', ts3)
      .set('x-device-signature', ackSig)
      .send(ackBody);
    expect(ackRes.status).toBe(200);
    expect(ackRes.body.data.status).toBe('completed');
    expect(ackRes.body.data.controllerAcknowledged).toBe(true);
    expect(state.devices[0].firmware_version).toBe('1.2.0');
    expect(state.devices[0].active_ota_partition).toBe('ota_1');
  });

  it('blocks OTA when ota_supported=false and blocks paused/withdrawn releases', async () => {
    state.devices[0].ota_supported = false;
    state.devices[0].ota_transport = 'none';

    const fwBin = Buffer.from('BIN_BLOCK_TEST', 'utf8');
    const createRes = await request(app)
      .post('/api/admin/firmware/releases')
      .set('Authorization', 'Bearer mock-super')
      .send({
        version: '1.3.0',
        buildIdentifier: 'esp32-rel-130',
        hardwareModel: 'SS-ESP32-V1',
        compatibleRevisions: ['*'],
        releaseChannel: 'stable',
        releaseNotes: 'Firmware release for OTA capability check.',
        binaryBase64: fwBin.toString('base64'),
        rolloutPolicy: { stage: 'full', percentage: 100 },
      });
    const releaseId = createRes.body.data.id as string;

    await request(app)
      .patch(`/api/admin/firmware/releases/${releaseId}`)
      .set('Authorization', 'Bearer mock-super')
      .send({ releaseStatus: 'published', reason: 'Publish release' });

    state.currentUserId = OWNER_ID;
    const blockedRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/update`)
      .set('Authorization', 'Bearer mock-owner')
      .send({ releaseId, method: 'wifi' });
    expect(blockedRes.status).toBe(409);
    expect(blockedRes.body.message).toMatch(/dual-partition OTA bootloader/i);

    // Pause release and verify check reports no update
    state.devices[0].ota_supported = true;
    state.devices[0].ota_transport = 'both';
    state.currentUserId = SUPER_ADMIN_ID;
    await request(app)
      .patch(`/api/admin/firmware/releases/${releaseId}`)
      .set('Authorization', 'Bearer mock-super')
      .send({ releaseStatus: 'paused', reason: 'Emergency rollout pause' });

    state.currentUserId = OWNER_ID;
    const afterPause = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/update`)
      .set('Authorization', 'Bearer mock-owner')
      .send({ releaseId, method: 'wifi' });
    expect(afterPause.status).toBe(409);
    expect(afterPause.body.code).toBe('RELEASE_NOT_PUBLISHED');
  });
});
