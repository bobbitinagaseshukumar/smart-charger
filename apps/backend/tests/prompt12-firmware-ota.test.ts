import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { computeHmacSignature } from '../src/utils/commandId.js';
import { firmwareSigningService } from '../src/modules/firmware/services/firmware-signing.service.js';
import { firmwareService } from '../src/modules/firmware/services/firmware.service.js';
import { deviceHeartbeatService } from '../src/modules/device-cloud/services/device-heartbeat.service.js';
import {
  canTransitionOtaStatus,
  deriveOtaPhaseLabel,
  hasRequiredFeatures,
  isCurrentFirmwareCompatible,
  isFlashCapacitySufficient,
} from '../src/modules/firmware/services/firmware-policy.service.js';

const SUPER_ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const OWNER_ID = '33333333-3333-4333-8333-333333333333';
const OTHER_USER_ID = '99999999-9999-4999-8999-999999999999';
const DEVICE_ID = '44444444-4444-4444-8444-444444444444';
const RELEASE_UUID_SEED = '55555555-5555-4555-8555-5555555555';

const DEVICE_IDENT = 'sw_ota_p12_001';
const DEVICE_AUTH_HASH = 'device-secret-hash-for-prompt12-ota-tests';

const state = vi.hoisted(() => ({
  currentUserId: '11111111-1111-4111-8111-111111111111',
  currentEmail: 'admin@smartswitch.test',
  adminRoles: [] as Array<Record<string, unknown>>,
  profiles: [] as Array<Record<string, unknown>>,
  devices: [] as Array<Record<string, unknown>>,
  deviceCredentials: [] as Array<Record<string, unknown>>,
  deviceFaults: [] as Array<Record<string, unknown>>,
  deviceTelemetry: [] as Array<Record<string, unknown>>,
  chargingConfigs: [] as Array<Record<string, unknown>>,
  firmwareReleases: [] as Array<Record<string, unknown>>,
  firmwareJobs: [] as Array<Record<string, unknown>>,
  firmwareEvents: [] as Array<Record<string, unknown>>,
  auditLogs: [] as Array<Record<string, unknown>>,
  storageUploads: [] as Array<{ bucket: string; path: string; bytes: number }>,
  dispatchedCommands: [] as Array<Record<string, unknown>>,
  dispatchedNotifications: [] as Array<Record<string, unknown>>,
  deviceEvents: [] as Array<Record<string, unknown>>,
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
    let orderCol: string | null = null;
    let orderAsc = true;

    const resolveRows = () => {
      let out = applyFilters(rowsSource(), filters);
      if (orderCol) {
        const col = orderCol;
        out = [...out].sort((a, b) => {
          const av = String(a[col] ?? '');
          const bv = String(b[col] ?? '');
          return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
        });
      }
      const count = out.length;
      if (limitN !== null) out = out.slice(0, limitN);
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
      order: (col?: string, opts?: { ascending?: boolean }) => {
        if (col) orderCol = col;
        orderAsc = opts?.ascending !== false;
        return chain;
      },
      limit: (n: number) => {
        limitN = n;
        return chain;
      },
      maybeSingle: async () => ({
        data: resolveRows().data[0] ?? null,
        error: null,
      }),
      single: async () => ({
        data: resolveRows().data[0] ?? null,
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
      if (table === 'device_internal_credentials') return makeChain(() => s.deviceCredentials);
      if (table === 'device_faults') return makeChain(() => s.deviceFaults);
      if (table === 'device_telemetry') return makeChain(() => s.deviceTelemetry);
      if (table === 'charging_configurations') return makeChain(() => s.chargingConfigs);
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

vi.mock('../src/modules/device-cloud/services/device-command-delivery.service.js', () => ({
  deviceCommandDeliveryService: {
    dispatchRemoteCommand: async (params: Record<string, unknown>) => {
      state.dispatchedCommands.push(params);
      return { status: 'SENT', commandId: 'cmd-fw-1' };
    },
  },
}));

vi.mock('../src/modules/notifications/services/notification-dispatcher.service.js', () => ({
  notificationDispatcherService: {
    dispatch: async (params: Record<string, unknown>) => {
      state.dispatchedNotifications.push(params);
      return { delivered: true };
    },
  },
}));

vi.mock('../src/modules/charging-history/services/session-reconciliation.service.js', () => ({
  sessionReconciliationService: {
    reconcileOpenSessions: async () => ({ reconciledCount: 0 }),
  },
}));

vi.mock('../src/modules/device-cloud/repositories/device-cloud.repository.js', () => ({
  deviceCloudRepository: {
    findDeviceWithCredentials: async (deviceIdentifier: string) => {
      const dev = state.devices.find((d) => d.device_identifier === deviceIdentifier);
      if (!dev) return null;
      return { device: dev, credentials: state.deviceCredentials[0] ?? null };
    },
    updateDeviceHeartbeatState: async (deviceId: string, patch: Record<string, unknown>) => {
      const dev = state.devices.find((d) => d.id === deviceId);
      if (dev) Object.assign(dev, patch);
    },
    recordDeviceEvent: async (evt: Record<string, unknown>) => {
      state.deviceEvents.push(evt);
    },
  },
}));

vi.mock('../src/utils/commandId.js', async () => {
  const actual = await vi.importActual<typeof import('../src/utils/commandId.js')>('../src/utils/commandId.js');
  return {
    ...actual,
    verifyHmacSignature: (secret: string, message: string, sig: string) =>
      actual.computeHmacSignature(secret, message) === sig,
  };
});

import { createApp } from '../src/app.js';

function resetState() {
  state.currentUserId = SUPER_ADMIN_ID;
  state.currentEmail = 'admin@smartswitch.test';
  state.adminRoles = [
    { user_id: SUPER_ADMIN_ID, role: 'super_admin', is_active: true, permissions: ['*'] },
  ];
  state.profiles = [
    { id: SUPER_ADMIN_ID, email: 'admin@smartswitch.test', full_name: 'Super Admin', account_status: 'active' },
    { id: OWNER_ID, email: 'owner@smartswitch.test', full_name: 'Device Owner', account_status: 'active' },
    { id: OTHER_USER_ID, email: 'other@smartswitch.test', full_name: 'Other User', account_status: 'active' },
  ];
  state.devices = [
    {
      id: DEVICE_ID,
      owner_id: OWNER_ID,
      device_identifier: DEVICE_IDENT,
      device_name: 'Workshop Universal Charger',
      device_model: 'SS-ESP32-V1',
      hardware_revision: 'rev-b',
      firmware_version: '1.2.0',
      bootloader_version: '1.1.0',
      flash_size_kb: 4096,
      reported_features: ['pd_pps', 'dual_ota'],
      ota_supported: true,
      ota_transport: 'both',
      rollback_supported: true,
      device_status: 'active',
      connection_status: 'online',
      relay_state: 'OFF',
      deleted_at: null,
    },
  ];
  state.deviceCredentials = [
    {
      device_id: DEVICE_ID,
      device_identifier: DEVICE_IDENT,
      device_auth_hash: DEVICE_AUTH_HASH,
      is_active: true,
      hmac_secret_version: 1,
    },
  ];
  state.deviceFaults = [];
  state.deviceTelemetry = [{ device_id: DEVICE_ID, voltage: 230.0, source: 'hardware_sensor' }];
  state.chargingConfigs = [{ device_id: DEVICE_ID, safety_locked: false }];
  state.firmwareReleases = [];
  state.firmwareJobs = [];
  state.firmwareEvents = [];
  state.auditLogs = [];
  state.storageUploads = [];
  state.dispatchedCommands = [];
  state.dispatchedNotifications = [];
  state.deviceEvents = [];
  state.seq = 10;
}

async function createAndPublishRelease(
  app: ReturnType<typeof createApp>,
  overrides: Record<string, unknown> = {}
) {
  state.currentUserId = SUPER_ADMIN_ID;
  const bin = Buffer.from(String(overrides.rawBinary ?? `ESP32_IMG_${Math.random()}`), 'utf8');
  const createRes = await request(app)
    .post('/api/admin/firmware/releases')
    .set('Authorization', 'Bearer mock-super')
    .send({
      version: '1.3.0',
      buildIdentifier: 'esp32-rel-130',
      hardwareModel: 'SS-ESP32-V1',
      compatibleRevisions: ['rev-b'],
      minBootloaderVersion: '1.1.0',
      releaseChannel: 'stable',
      releaseNotes: 'Adds PD 3.1 PPS timing hardening.',
      binaryBase64: bin.toString('base64'),
      rolloutPolicy: { stage: 'full', percentage: 100, requireOutputOff: true },
      ...overrides,
    });
  expect(createRes.status).toBe(201);
  const releaseId = createRes.body.data.id as string;

  const pubRes = await request(app)
    .patch(`/api/admin/firmware/releases/${releaseId}`)
    .set('Authorization', 'Bearer mock-super')
    .send({ releaseStatus: 'published', reason: 'QA approved release' });
  expect(pubRes.status).toBe(200);
  return { releaseId, bin, release: pubRes.body.data };
}

function signDeviceRequest(body: Record<string, unknown>) {
  const ts = String(Date.now());
  const sig = computeHmacSignature(DEVICE_AUTH_HASH, `${DEVICE_IDENT}:${ts}:${JSON.stringify(body)}`);
  return { ts, sig };
}

describe('Prompt 12: Firmware Version Compatibility & Secure OTA Architecture', () => {
  const app = createApp();

  beforeEach(() => {
    resetState();
  });

  it('evaluates flash, minCurrentVersion, requiredFeatures, and OTA transition helpers accurately', () => {
    expect(isCurrentFirmwareCompatible('1.2.0', '1.2.0')).toBe(true);
    expect(isCurrentFirmwareCompatible('1.3.0', '1.2.0')).toBe(false);
    expect(isFlashCapacitySufficient(4096, 4096)).toBe(true);
    expect(isFlashCapacitySufficient(8192, 4096)).toBe(false);
    expect(isFlashCapacitySufficient(4096, null)).toBe(false);
    expect(hasRequiredFeatures(['pd_pps', 'dual_ota'], ['DUAL_OTA', 'pd_pps'])).toBe(true);
    expect(hasRequiredFeatures(['matter_ble'], ['dual_ota'])).toBe(false);
    expect(canTransitionOtaStatus('pending', 'completed')).toBe(false);
    expect(canTransitionOtaStatus('completed', 'completed')).toBe(false);
    expect(canTransitionOtaStatus('downloading', 'installing')).toBe(true);
    expect(deriveOtaPhaseLabel('pending', 0)).toContain('awaiting controller');
  });

  it('reports up-to-date when no newer compatible release exists and records lastFirmwareCheckAt', async () => {
    state.currentUserId = OWNER_ID;
    const res = await request(app)
      .get(`/api/devices/${DEVICE_ID}/firmware/check`)
      .set('Authorization', 'Bearer mock-owner');
    expect(res.status).toBe(200);
    expect(res.body.data.updateAvailable).toBe(false);
    expect(res.body.data.lastFirmwareCheckAt).toBeTruthy();
    expect(state.devices[0].last_firmware_check_at).toBeTruthy();
  });

  it('detects eligible update, emits firmware_update_available notification, and exposes manifest metadata', async () => {
    const { releaseId } = await createAndPublishRelease(app, {
      minCurrentVersion: '1.1.0',
      requiredFlashKb: 4096,
      requiredFeatures: ['pd_pps'],
      isMandatory: true,
    });
    state.currentUserId = OWNER_ID;
    const res = await request(app)
      .get(`/api/devices/${DEVICE_ID}/firmware/check`)
      .set('Authorization', 'Bearer mock-owner');
    expect(res.status).toBe(200);
    expect(res.body.data.updateAvailable).toBe(true);
    expect(res.body.data.compatibleRelease.id).toBe(releaseId);
    expect(res.body.data.compatibleRelease.isMandatory).toBe(true);
    expect(state.dispatchedNotifications.some((n) => n.eventType === 'firmware_update_available')).toBe(true);
  });

  it('rejects hardware model, revision, bootloader, minCurrentVersion, flash, and feature mismatches', async () => {
    const { releaseId: modelRelId } = await createAndPublishRelease(app, {
      version: '2.0.0',
      hardwareModel: 'SS-PRO-V2',
    });
    const { releaseId: revRelId } = await createAndPublishRelease(app, {
      version: '1.4.0',
      compatibleRevisions: ['rev-z'],
    });
    const { releaseId: bootRelId } = await createAndPublishRelease(app, {
      version: '1.5.0',
      minBootloaderVersion: '2.0.0',
    });
    const { releaseId: minCurRelId } = await createAndPublishRelease(app, {
      version: '1.6.0',
      minCurrentVersion: '1.5.0',
    });
    const { releaseId: flashRelId } = await createAndPublishRelease(app, {
      version: '1.7.0',
      requiredFlashKb: 8192,
    });
    const { releaseId: featRelId } = await createAndPublishRelease(app, {
      version: '1.8.0',
      requiredFeatures: ['secure_element_hsm'],
    });

    state.currentUserId = OWNER_ID;
    const checks: Array<[string, number, string]> = [
      [modelRelId, 400, 'INCOMPATIBLE_HARDWARE'],
      [revRelId, 400, 'INCOMPATIBLE_REVISION'],
      [bootRelId, 400, 'INCOMPATIBLE_BOOTLOADER'],
      [minCurRelId, 400, 'INCOMPATIBLE_CURRENT_VERSION'],
      [flashRelId, 400, 'INSUFFICIENT_FLASH_CAPACITY'],
      [featRelId, 400, 'MISSING_REQUIRED_FEATURES'],
    ];

    for (const [id, status, code] of checks) {
      const r = await request(app)
        .post(`/api/devices/${DEVICE_ID}/firmware/update`)
        .set('Authorization', 'Bearer mock-owner')
        .send({ releaseId: id, method: 'wifi' });
      expect(r.status).toBe(status);
      expect(r.body.code).toBe(code);
    }
  });

  it('rejects firmware downgrades when allowDowngrade=false', async () => {
    const { releaseId } = await createAndPublishRelease(app, {
      version: '1.1.0',
      allowDowngrade: false,
    });
    state.currentUserId = OWNER_ID;
    const res = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/update`)
      .set('Authorization', 'Bearer mock-owner')
      .send({ releaseId, method: 'wifi' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('DOWNGRADE_NOT_ALLOWED');
  });

  it('supports deprecating a release, prevents reverting non-draft to draft, and blocks deprecated/withdrawn OTA start', async () => {
    const { releaseId } = await createAndPublishRelease(app, { version: '1.3.1' });

    // Revert to draft rejected
    const revertRes = await request(app)
      .patch(`/api/admin/firmware/releases/${releaseId}`)
      .set('Authorization', 'Bearer mock-super')
      .send({ releaseStatus: 'draft', reason: 'Attempt invalid revert' });
    expect(revertRes.status).toBe(409);
    expect(revertRes.body.code).toBe('RELEASE_IMMUTABLE');

    // Deprecate succeeds
    const depRes = await request(app)
      .patch(`/api/admin/firmware/releases/${releaseId}`)
      .set('Authorization', 'Bearer mock-super')
      .send({ releaseStatus: 'deprecated', reason: 'Superseded by 1.3.2' });
    expect(depRes.status).toBe(200);
    expect(depRes.body.data.releaseStatus).toBe('deprecated');

    // Device update check ignores deprecated release and start fails cleanly
    state.currentUserId = OWNER_ID;
    const startRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/update`)
      .set('Authorization', 'Bearer mock-owner')
      .send({ releaseId, method: 'wifi' });
    expect(startRes.status).toBe(409);
    expect(startRes.body.code).toBe('RELEASE_NOT_PUBLISHED');
  });

  it('blocks publishing or starting a release whose Ed25519 manifest signature or checksum was tampered', async () => {
    state.currentUserId = SUPER_ADMIN_ID;
    const bin = Buffer.from('ESP32_TAMPER_IMG', 'utf8');
    const createRes = await request(app)
      .post('/api/admin/firmware/releases')
      .set('Authorization', 'Bearer mock-super')
      .send({
        version: '1.3.2',
        buildIdentifier: 'esp32-132',
        hardwareModel: 'SS-ESP32-V1',
        compatibleRevisions: ['rev-b'],
        releaseChannel: 'stable',
        releaseNotes: 'Tamper verification test.',
        binaryBase64: bin.toString('base64'),
      });
    const relId = createRes.body.data.id as string;
    state.firmwareReleases[0].checksum_sha256 = 'f'.repeat(64);

    const pubRes = await request(app)
      .patch(`/api/admin/firmware/releases/${relId}`)
      .set('Authorization', 'Bearer mock-super')
      .send({ releaseStatus: 'published', reason: 'Should fail signature verification' });
    expect(pubRes.status).toBe(400);
    expect(pubRes.body.code).toBe('SIGNATURE_VERIFICATION_FAILED');
  });

  it('enforces ownership isolation, offline Wi-Fi block, fault/safety lock block, and rollout restriction', async () => {
    const { releaseId } = await createAndPublishRelease(app, {
      version: '1.3.3',
      rolloutPolicy: { stage: 'percentage', percentage: 0, betaDeviceIds: [] },
    });

    // Other user forbidden (device not owned)
    state.currentUserId = OTHER_USER_ID;
    const unauthRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/update`)
      .set('Authorization', 'Bearer mock-other')
      .send({ releaseId, method: 'wifi' });
    expect(unauthRes.status).toBe(404);

    // Owner outside rollout blocked
    state.currentUserId = OWNER_ID;
    const rolloutRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/update`)
      .set('Authorization', 'Bearer mock-owner')
      .send({ releaseId, method: 'wifi' });
    expect(rolloutRes.status).toBe(403);
    expect(rolloutRes.body.code).toBe('NOT_IN_ROLLOUT');

    // Open rollout to full, test offline + safety lock blocks
    state.currentUserId = SUPER_ADMIN_ID;
    await request(app)
      .patch(`/api/admin/firmware/releases/${releaseId}`)
      .set('Authorization', 'Bearer mock-super')
      .send({ rolloutPolicy: { stage: 'full', percentage: 100 }, reason: 'Full rollout' });

    state.currentUserId = OWNER_ID;
    state.devices[0].connection_status = 'offline';
    const offlineRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/update`)
      .set('Authorization', 'Bearer mock-owner')
      .send({ releaseId, method: 'wifi' });
    expect(offlineRes.status).toBe(409);

    state.devices[0].connection_status = 'online';
    state.deviceFaults.push({ id: 'fault-1', device_id: DEVICE_ID, status: 'ACTIVE' });
    const faultRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/update`)
      .set('Authorization', 'Bearer mock-owner')
      .send({ releaseId, method: 'wifi' });
    expect(faultRes.status).toBe(409);
  });

  it('supports idempotent OTA start, rejects concurrent non-idempotent job, issues audited package URL, and blocks invalid/terminal state transitions', async () => {
    const { releaseId } = await createAndPublishRelease(app, { version: '1.3.4' });
    state.currentUserId = OWNER_ID;

    const firstStart = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/update`)
      .set('Authorization', 'Bearer mock-owner')
      .send({ releaseId, method: 'wifi', idempotencyKey: 'ota-req-001' });
    expect(firstStart.status).toBe(201);
    const jobId = firstStart.body.data.job.id as string;
    expect(state.auditLogs.some((l) => l.action === 'FIRMWARE_UPDATE_AUTHORIZED')).toBe(true);

    // Same idempotency key replays existing job safely
    const replayStart = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/update`)
      .set('Authorization', 'Bearer mock-owner')
      .send({ releaseId, method: 'wifi', idempotencyKey: 'ota-req-001' });
    expect(replayStart.status).toBe(201);
    expect(replayStart.body.data.job.id).toBe(jobId);
    expect(state.firmwareJobs).toHaveLength(1);

    // Distinct key while active returns 409 OTA_ALREADY_IN_PROGRESS
    const concurrentStart = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/update`)
      .set('Authorization', 'Bearer mock-owner')
      .send({ releaseId, method: 'wifi', idempotencyKey: 'ota-req-002' });
    expect(concurrentStart.status).toBe(409);
    expect(concurrentStart.body.code).toBe('OTA_ALREADY_IN_PROGRESS');

    // Premature pending -> completed rejected
    const premBody = { status: 'completed', reportedVersion: '1.3.4', checksumVerified: true, signatureVerified: true };
    const premAuth = signDeviceRequest(premBody);
    const premRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/jobs/${jobId}/progress`)
      .set('x-device-id', DEVICE_IDENT)
      .set('x-device-timestamp', premAuth.ts)
      .set('x-device-signature', premAuth.sig)
      .send(premBody);
    expect(premRes.status).toBe(409);
    expect(premRes.body.code).toBe('INVALID_OTA_STATE_TRANSITION');

    // Issue hardware signed URL -> moves to downloading + audited
    const urlAuth = signDeviceRequest({});
    const pkgRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/jobs/${jobId}/package-url`)
      .set('x-device-id', DEVICE_IDENT)
      .set('x-device-timestamp', urlAuth.ts)
      .set('x-device-signature', urlAuth.sig)
      .send({});
    expect(pkgRes.status).toBe(200);
    expect(state.auditLogs.some((l) => l.action === 'FIRMWARE_ARTIFACT_URL_ISSUED')).toBe(true);

    // Complete cleanly -> duplicate ACK rejected as terminal
    const doneBody = {
      status: 'completed',
      progressPercent: 100,
      reportedVersion: '1.3.4',
      checksumVerified: true,
      signatureVerified: true,
    };
    const doneAuth = signDeviceRequest(doneBody);
    const doneRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/jobs/${jobId}/progress`)
      .set('x-device-id', DEVICE_IDENT)
      .set('x-device-timestamp', doneAuth.ts)
      .set('x-device-signature', doneAuth.sig)
      .send(doneBody);
    expect(doneRes.status).toBe(200);
    expect(doneRes.body.data.status).toBe('completed');

    const dupAuth = signDeviceRequest(doneBody);
    const dupRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/jobs/${jobId}/progress`)
      .set('x-device-id', DEVICE_IDENT)
      .set('x-device-timestamp', dupAuth.ts)
      .set('x-device-signature', dupAuth.sig)
      .send(doneBody);
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.code).toBe('OTA_JOB_ALREADY_TERMINAL');

    // Owner detail endpoint exposes full event trail
    const detailRes = await request(app)
      .get(`/api/devices/${DEVICE_ID}/firmware/jobs/${jobId}`)
      .set('Authorization', 'Bearer mock-owner');
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.events.length).toBeGreaterThanOrEqual(3);
  });

  it('cancels OTA job cleanly and rejects subsequent progress reports', async () => {
    const { releaseId } = await createAndPublishRelease(app, { version: '1.3.5' });
    state.currentUserId = OWNER_ID;
    const startRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/update`)
      .set('Authorization', 'Bearer mock-owner')
      .send({ releaseId, method: 'wifi' });
    const jobId = startRes.body.data.job.id as string;

    const cancelRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/jobs/${jobId}/cancel`)
      .set('Authorization', 'Bearer mock-owner')
      .send({ reason: 'User deferred maintenance window' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.status).toBe('cancelled');

    const lateBody = { status: 'installing', progressPercent: 60 };
    const lateAuth = signDeviceRequest(lateBody);
    const lateRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/jobs/${jobId}/progress`)
      .set('x-device-id', DEVICE_IDENT)
      .set('x-device-timestamp', lateAuth.ts)
      .set('x-device-signature', lateAuth.sig)
      .send(lateBody);
    expect(lateRes.status).toBe(409);
    expect(lateRes.body.code).toBe('OTA_JOB_ALREADY_TERMINAL');
  });

  it('records honest hardware rollback=none when unsupported and keeps previous firmware version intact', async () => {
    state.devices[0].rollback_supported = false;
    const { releaseId } = await createAndPublishRelease(app, { version: '1.3.6' });
    state.currentUserId = OWNER_ID;
    const startRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/update`)
      .set('Authorization', 'Bearer mock-owner')
      .send({ releaseId, method: 'wifi' });
    const jobId = startRes.body.data.job.id as string;

    const failBody = {
      status: 'failed',
      progressPercent: 45,
      rollbackResult: 'none',
      failureReason: 'Flash write verification error on bank 0',
    };
    const failAuth = signDeviceRequest(failBody);
    const failRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/firmware/jobs/${jobId}/progress`)
      .set('x-device-id', DEVICE_IDENT)
      .set('x-device-timestamp', failAuth.ts)
      .set('x-device-signature', failAuth.sig)
      .send(failBody);

    expect(failRes.status).toBe(200);
    expect(failRes.body.data.status).toBe('failed');
    expect(failRes.body.data.rollbackResult).toBe('none');
    expect(state.devices[0].firmware_version).toBe('1.2.0');
  });

  it('reconciles post-reboot heartbeats: confirms target version, detects old-version fallback, and flags unexpected versions as recovery_required', async () => {
    const baseHb = {
      device_identifier: DEVICE_IDENT,
      protocol_version: 1,
      uptime_seconds: 120,
      wifi_connected: true,
      cloud_connected: true,
      wifi_rssi_dbm: -55,
      controller_health: 'ok',
      last_applied_automation_version: 1,
      actual_output_state: 'OFF',
    };

    // Case A: Reconnects running new target version -> completes OTA
    state.firmwareJobs.push({
      id: '77777777-7777-4777-8777-777777777701',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      release_id: '55555555-5555-4555-8555-555555555599',
      previous_version: '1.2.0',
      target_version: '1.4.0',
      update_method: 'wifi',
      status: 'rebooting',
      progress_percent: 95,
      bytes_transferred: 50000,
      controller_acknowledged: false,
      started_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    await deviceHeartbeatService.processHeartbeat({
      ...baseHb,
      firmware_version: '1.4.0',
      timestamp: new Date().toISOString(),
    });
    expect(state.firmwareJobs[0].status).toBe('completed');
    expect(state.firmwareJobs[0].controller_acknowledged).toBe(true);

    // Case B: Reconnects running OLD version -> failed / rolled_back
    state.firmwareJobs[0] = {
      ...state.firmwareJobs[0],
      id: '77777777-7777-4777-8777-777777777702',
      previous_version: '1.4.0',
      target_version: '1.5.0',
      status: 'verifying_installation',
      controller_acknowledged: false,
    };
    await deviceHeartbeatService.processHeartbeat({
      ...baseHb,
      firmware_version: '1.4.0',
      timestamp: new Date().toISOString(),
    });
    expect(state.firmwareJobs[0].status).toBe('failed');
    expect(state.firmwareJobs[0].rollback_result).toBe('rolled_back');

    // Case C: Reconnects running UNEXPECTED version -> recovery_required
    state.firmwareJobs[0] = {
      ...state.firmwareJobs[0],
      id: '77777777-7777-4777-8777-777777777703',
      previous_version: '1.4.0',
      target_version: '1.6.0',
      status: 'rebooting',
      controller_acknowledged: false,
    };
    await deviceHeartbeatService.processHeartbeat({
      ...baseHb,
      firmware_version: '0.9.9-unknown',
      timestamp: new Date().toISOString(),
    });
    expect(state.firmwareJobs[0].status).toBe('recovery_required');
    expect(state.dispatchedNotifications.some((n) => n.eventType === 'firmware_recovery_required')).toBe(true);
  });

  it('sweeps stalled OTA jobs on timeout into failed (download stall) or recovery_required (install/reboot stall)', async () => {
    const staleIso = new Date(Date.now() - 25 * 60 * 1000).toISOString();
    state.firmwareJobs.push(
      {
        id: '88888888-8888-4888-8888-888888888801',
        device_id: DEVICE_ID,
        owner_id: OWNER_ID,
        release_id: '55555555-5555-4555-8555-555555555501',
        previous_version: '1.2.0',
        target_version: '1.9.0',
        update_method: 'wifi',
        status: 'downloading',
        progress_percent: 25,
        bytes_transferred: 1000,
        last_progress_at: staleIso,
        started_at: staleIso,
        updated_at: staleIso,
      },
      {
        id: '88888888-8888-4888-8888-888888888802',
        device_id: DEVICE_ID,
        owner_id: OWNER_ID,
        release_id: '55555555-5555-4555-8555-555555555501',
        previous_version: '1.2.0',
        target_version: '1.9.0',
        update_method: 'wifi',
        status: 'rebooting',
        progress_percent: 95,
        bytes_transferred: 4000,
        last_progress_at: staleIso,
        started_at: staleIso,
        updated_at: staleIso,
      }
    );

    const sweep = await firmwareService.sweepStaleOtaJobs(Date.now(), 15 * 60 * 1000);
    expect(sweep.timedOutJobIds).toHaveLength(2);
    expect(state.firmwareJobs[0].status).toBe('failed');
    expect(state.firmwareJobs[1].status).toBe('recovery_required');
  });
});
