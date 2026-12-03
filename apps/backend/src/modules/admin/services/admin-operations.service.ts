import type { AdminPermission, AdminRole } from '@smart-switch/shared-types';
import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { getEnv } from '../../../config/env.js';
import { ApiError } from '../../../utils/ApiError.js';
import { parsePagination } from '../../../utils/pagination.js';
import { deviceCommandDeliveryService } from '../../device-cloud/services/device-command-delivery.service.js';
import type { AdminAuthContext } from '../../../types/express.js';
import {
  ADMIN_ROLE_LABELS,
  recordAdminAudit,
  resolveEffectiveAdminPermissions,
} from './admin-auth.service.js';

function formatDeviceEventRow(e: Record<string, unknown>, fallbackDeviceId?: string) {
  const payload =
    e.event_payload && typeof e.event_payload === 'object'
      ? (e.event_payload as Record<string, unknown>)
      : {};
  const summaryRaw =
    typeof payload.summary === 'string' && payload.summary.trim()
      ? payload.summary
      : typeof payload.message === 'string' && payload.message.trim()
        ? payload.message
        : String(e.event_type);

  return {
    id: String(e.id),
    deviceId: String(e.device_id ?? fallbackDeviceId ?? ''),
    eventType: String(e.event_type),
    eventSource: String(e.event_source ?? 'device_event'),
    occurredAt: String(e.occurred_at),
    summary: summaryRaw,
  };
}

export const adminOperationsService = {
  async listDevices(query: Record<string, unknown>) {
    const admin = createSupabaseAdminClient();
    const { page, limit, from, to } = parsePagination(query);
    const search = typeof query.q === 'string' ? query.q.trim().toLowerCase() : '';

    let q = admin
      .from('devices')
      .select(
        'id, device_identifier, device_name, device_model, firmware_version, owner_id, connection_status, relay_state, device_status, last_seen_at, registered_at',
        { count: 'exact' }
      )
      .is('deleted_at', null)
      .order('registered_at', { ascending: false });

    if (typeof query.connectionStatus === 'string' && query.connectionStatus.trim()) {
      q = q.eq('connection_status', query.connectionStatus.trim());
    }

    const { data, count, error } = await q.range(from, to);
    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to query registered devices.');
    }

    const rows = (data ?? []) as Array<Record<string, unknown>>;
    const ownerIds = Array.from(
      new Set(rows.map((r) => r.owner_id).filter((v): v is string => typeof v === 'string'))
    );
    const devIds = rows.map((r) => String(r.id));

    const ownerMap = new Map<string, { email: string | null; name: string | null }>();
    const activeFaultMap = new Map<string, number>();
    const safetyLockedSet = new Set<string>();

    if (ownerIds.length > 0) {
      const { data: owners } = await admin.from('profiles').select('id, email, full_name').in('id', ownerIds);
      for (const o of owners ?? []) {
        ownerMap.set(String(o.id), {
          email: (o.email as string | null) ?? null,
          name: (o.full_name as string | null) ?? null,
        });
      }
    }

    if (devIds.length > 0) {
      const [faultsRes, cfgRes] = await Promise.all([
        admin
          .from('device_faults')
          .select('device_id')
          .in('device_id', devIds)
          .eq('status', 'ACTIVE'),
        admin
          .from('charging_configurations')
          .select('device_id, safety_locked')
          .in('device_id', devIds),
      ]);
      for (const f of faultsRes.data ?? []) {
        const did = String(f.device_id);
        activeFaultMap.set(did, (activeFaultMap.get(did) ?? 0) + 1);
      }
      for (const c of cfgRes.data ?? []) {
        if (c.safety_locked) {
          safetyLockedSet.add(String(c.device_id));
        }
      }
    }

    let items = rows.map((d) => {
      const owner = d.owner_id ? ownerMap.get(String(d.owner_id)) : undefined;
      return {
        id: String(d.id),
        publicDeviceId: String(d.device_identifier),
        name: String(d.device_name),
        model: String(d.device_model ?? 'SMART_SWITCH_V1'),
        firmwareVersion: (d.firmware_version as string | null) ?? null,
        ownerId: (d.owner_id as string | null) ?? null,
        ownerEmail: owner?.email ?? null,
        ownerName: owner?.name ?? null,
        connectionStatus: String(d.connection_status ?? 'offline'),
        relayState: String(d.relay_state ?? 'UNKNOWN'),
        safetyLocked: safetyLockedSet.has(String(d.id)) || String(d.device_status ?? '') === 'fault',
        activeFaultCount: activeFaultMap.get(String(d.id)) ?? 0,
        lastSeenAt: (d.last_seen_at as string | null) ?? null,
        registeredAt: String(d.registered_at),
      };
    });

    if (search) {
      items = items.filter(
        (d) =>
          d.name.toLowerCase().includes(search) ||
          d.publicDeviceId.toLowerCase().includes(search) ||
          d.id.toLowerCase().includes(search) ||
          (d.ownerEmail ?? '').toLowerCase().includes(search)
      );
    }

    return { items, page, limit, total: count ?? null };
  },

  async getDeviceDetail(deviceId: string) {
    const admin = createSupabaseAdminClient();
    const { data: d, error } = await admin
      .from('devices')
      .select(
        'id, device_identifier, device_name, device_model, firmware_version, owner_id, connection_status, relay_state, device_status, last_seen_at, registered_at'
      )
      .eq('id', deviceId)
      .is('deleted_at', null)
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to inspect device record.');
    }
    if (!d) {
      throw new ApiError(404, 'NOT_FOUND', 'Device not found.');
    }

    const [ownerRes, telRes, cmdRes, faultRes, evtRes, cfgRes] = await Promise.all([
      d.owner_id
        ? admin.from('profiles').select('id, email, full_name').eq('id', d.owner_id).maybeSingle()
        : Promise.resolve({ data: null }),
      admin
        .from('device_telemetry')
        .select('id, voltage, current, temperature, battery_percentage, source, reported_at')
        .eq('device_id', deviceId)
        .order('reported_at', { ascending: false })
        .limit(30),
      admin
        .from('device_commands')
        .select('id, command_type, command_status, created_at, sent_at, acknowledged_at, error_message')
        .eq('device_id', deviceId)
        .order('created_at', { ascending: false })
        .limit(25),
      admin
        .from('device_faults')
        .select('*')
        .eq('device_id', deviceId)
        .order('detected_at', { ascending: false })
        .limit(20),
      admin
        .from('device_events')
        .select('id, device_id, event_type, event_payload, event_source, occurred_at')
        .eq('device_id', deviceId)
        .order('occurred_at', { ascending: false })
        .limit(25),
      admin
        .from('charging_configurations')
        .select('safety_locked')
        .eq('device_id', deviceId)
        .maybeSingle(),
    ]);

    const faults = (faultRes.data ?? []) as Array<Record<string, unknown>>;

    return {
      device: {
        id: String(d.id),
        publicDeviceId: String(d.device_identifier),
        name: String(d.device_name),
        model: String(d.device_model ?? 'SMART_SWITCH_V1'),
        firmwareVersion: (d.firmware_version as string | null) ?? null,
        ownerId: (d.owner_id as string | null) ?? null,
        ownerEmail: (ownerRes.data?.email as string | null) ?? null,
        ownerName: (ownerRes.data?.full_name as string | null) ?? null,
        connectionStatus: String(d.connection_status ?? 'offline'),
        relayState: String(d.relay_state ?? 'UNKNOWN'),
        safetyLocked: Boolean(cfgRes.data?.safety_locked) || String(d.device_status ?? '') === 'fault',
        activeFaultCount: faults.filter((f) => f.status === 'ACTIVE').length,
        lastSeenAt: (d.last_seen_at as string | null) ?? null,
        registeredAt: String(d.registered_at),
      },
      telemetryHistory: (telRes.data ?? []).map((t) => ({
        id: String(t.id),
        voltage: t.voltage !== null && t.voltage !== undefined ? Number(t.voltage) : null,
        current: t.current !== null && t.current !== undefined ? Number(t.current) : null,
        temperature: t.temperature !== null && t.temperature !== undefined ? Number(t.temperature) : null,
        batteryPercentage:
          t.battery_percentage !== null && t.battery_percentage !== undefined
            ? Number(t.battery_percentage)
            : null,
        source: String(t.source ?? 'unknown'),
        reportedAt: String(t.reported_at),
      })),
      commandHistory: (cmdRes.data ?? []).map((c) => ({
        id: String(c.id),
        commandType: String(c.command_type),
        status: String(c.command_status),
        issuedAt: String(c.sent_at ?? c.created_at),
        ackedAt: (c.acknowledged_at as string | null) ?? null,
        failureReason: (c.error_message as string | null) ?? null,
      })),
      faults,
      activity: (evtRes.data ?? []).map((e) => formatDeviceEventRow(e as Record<string, unknown>, deviceId)),
    };
  },

  async updateDeviceMetadata(
    adminCtx: AdminAuthContext,
    deviceId: string,
    input: { firmwareVersion?: string; reason: string }
  ) {
    const admin = createSupabaseAdminClient();
    const { data: d } = await admin
      .from('devices')
      .select('id, owner_id, firmware_version')
      .eq('id', deviceId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!d) {
      throw new ApiError(404, 'NOT_FOUND', 'Device not found.');
    }

    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (input.firmwareVersion !== undefined) {
      updates.firmware_version = input.firmwareVersion.trim();
    }

    const { error } = await admin.from('devices').update(updates).eq('id', deviceId);
    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to update device firmware metadata.');
    }

    await recordAdminAudit({
      actorUserId: adminCtx.userId,
      deviceId,
      action: 'ADMIN_FIRMWARE_METADATA_UPDATED',
      resourceType: 'device',
      resourceId: deviceId,
      result: 'success',
      reason: input.reason.trim(),
      metadata: {
        previousFirmwareVersion: d.firmware_version ?? null,
        firmwareVersion: input.firmwareVersion ?? null,
      },
    });

    return { updated: true };
  },

  /**
   * Emergency-only safe POWER_OFF dispatch.
   * Verifies: registered account owner exists, system setting permits emergency OFF,
   * command is safe POWER_OFF (never clears safety locks or turns ON power),
   * dispatches via signed command delivery pipeline, audits result, and never claims OFF without controller ack.
   */
  async issueEmergencyOff(
    adminCtx: AdminAuthContext,
    deviceId: string,
    input: { reason: string }
  ) {
    const admin = createSupabaseAdminClient();
    try {
      const { data: setting } = await admin
        .from('system_settings')
        .select('value')
        .eq('key', 'emergency_off_enabled')
        .maybeSingle();
      if (setting && setting.value === false) {
        throw new ApiError(
          403,
          'EMERGENCY_OFF_DISABLED',
          'Administrative emergency power-off is disabled in platform settings.'
        );
      }
    } catch (err) {
      if (err instanceof ApiError) throw err;
    }

    const { data: device } = await admin
      .from('devices')
      .select('id, owner_id, device_identifier, connection_status')
      .eq('id', deviceId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!device) {
      throw new ApiError(404, 'NOT_FOUND', 'Target device not found.');
    }
    if (!device.owner_id) {
      throw new ApiError(400, 'UNOWNED_DEVICE', 'Emergency commands cannot target an unregistered device.');
    }

    const outcome = await deviceCommandDeliveryService.dispatchRemoteCommand({
      deviceId: String(device.id),
      ownerId: String(device.owner_id),
      commandType: 'POWER_OFF',
      payload: {
        reason: 'admin_emergency_off',
        adminReason: input.reason.trim(),
        initiatedByAdminId: adminCtx.userId,
      },
    });

    await recordAdminAudit({
      actorUserId: adminCtx.userId,
      deviceId: String(device.id),
      action: 'ADMIN_EMERGENCY_POWER_OFF_DISPATCHED',
      resourceType: 'device_command',
      resourceId: outcome.commandId,
      result: outcome.status === 'EXPIRED' ? 'failure' : 'success',
      reason: input.reason.trim(),
      metadata: {
        commandIdentifier: outcome.commandIdentifier,
        dispatchStatus: outcome.status,
        transportUsed: outcome.transportUsed,
      },
    });

    return {
      commandId: outcome.commandId,
      commandIdentifier: outcome.commandIdentifier,
      status: outcome.status,
      controllerAcknowledged: false,
      message:
        outcome.status === 'SENT'
          ? 'Emergency POWER_OFF transmitted to device. Waiting for hardware controller acknowledgement.'
          : 'Device is offline; emergency POWER_OFF queued with TTL for execution upon reconnect. Controller has NOT confirmed OFF yet.',
    };
  },

  async listChargingActivity(query: Record<string, unknown>) {
    const admin = createSupabaseAdminClient();
    const { page, limit, from, to } = parsePagination(query);

    let q = admin
      .from('charging_sessions')
      .select(
        'id, device_id, owner_id, started_at, stopped_at, duration_seconds, starting_battery_percentage, ending_battery_percentage, trigger_mode, automation_mode, start_trigger, stop_reason, actual_controller_state, session_status, telemetry_source, measured_energy_wh, estimated_energy_wh',
        { count: 'exact' }
      )
      .order('started_at', { ascending: false });

    if (typeof query.userId === 'string' && query.userId.trim()) q = q.eq('owner_id', query.userId.trim());
    if (typeof query.deviceId === 'string' && query.deviceId.trim()) q = q.eq('device_id', query.deviceId.trim());
    if (typeof query.status === 'string' && query.status.trim()) q = q.eq('session_status', query.status.trim());
    if (typeof query.mode === 'string' && query.mode.trim()) q = q.eq('automation_mode', query.mode.trim());
    if (typeof query.from === 'string' && query.from.trim()) q = q.gte('started_at', query.from.trim());
    if (typeof query.to === 'string' && query.to.trim()) q = q.lte('started_at', query.to.trim());

    const [{ data: sessions, count, error }, { data: faults }] = await Promise.all([
      q.range(from, to),
      admin
        .from('device_faults')
        .select('*')
        .order('detected_at', { ascending: false })
        .limit(30),
    ]);

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to query platform charging activity.');
    }

    const sRows = (sessions ?? []) as Array<Record<string, unknown>>;
    const devIds = Array.from(
      new Set([
        ...sRows.map((s) => String(s.device_id)),
        ...(faults ?? []).map((f) => String(f.device_id)),
      ])
    );
    const ownerIds = Array.from(
      new Set(sRows.map((s) => s.owner_id).filter((v): v is string => typeof v === 'string'))
    );

    const devMap = new Map<string, { name: string; publicId: string }>();
    const ownerMap = new Map<string, { email: string | null; name: string | null }>();

    if (devIds.length > 0) {
      const { data: devs } = await admin.from('devices').select('id, device_name, device_identifier').in('id', devIds);
      for (const d of devs ?? []) {
        devMap.set(String(d.id), { name: String(d.device_name), publicId: String(d.device_identifier) });
      }
    }
    if (ownerIds.length > 0) {
      const { data: owners } = await admin.from('profiles').select('id, email, full_name').in('id', ownerIds);
      for (const o of owners ?? []) {
        ownerMap.set(String(o.id), {
          email: (o.email as string | null) ?? null,
          name: (o.full_name as string | null) ?? null,
        });
      }
    }

    return {
      sessions: sRows.map((s) => {
        const d = devMap.get(String(s.device_id));
        const o = s.owner_id ? ownerMap.get(String(s.owner_id)) : undefined;
        return {
          id: String(s.id),
          deviceId: String(s.device_id),
          deviceName: d?.name ?? 'SMART SWITCH',
          publicDeviceId: d?.publicId ?? null,
          startedAt: String(s.started_at),
          stoppedAt: (s.stopped_at as string | null) ?? null,
          durationSeconds: s.duration_seconds !== null && s.duration_seconds !== undefined ? Number(s.duration_seconds) : null,
          startPercent:
            s.starting_battery_percentage !== null && s.starting_battery_percentage !== undefined
              ? Number(s.starting_battery_percentage)
              : null,
          endPercent:
            s.ending_battery_percentage !== null && s.ending_battery_percentage !== undefined
              ? Number(s.ending_battery_percentage)
              : null,
          triggerMode: String(s.trigger_mode ?? 'unknown'),
          automationMode: (s.automation_mode as string | null) ?? null,
          startReason: (s.start_trigger as string | null) ?? null,
          stopReason: (s.stop_reason as string | null) ?? null,
          actualControllerState: (s.actual_controller_state as string | null) ?? null,
          sessionStatus: (s.session_status as 'completed' | 'interrupted' | 'failed' | 'active' | 'unknown') ?? 'unknown',
          telemetrySource: (s.telemetry_source as string | null) ?? null,
          measuredEnergyWh: s.measured_energy_wh !== null && s.measured_energy_wh !== undefined ? Number(s.measured_energy_wh) : null,
          estimatedEnergyWh: s.estimated_energy_wh !== null && s.estimated_energy_wh !== undefined ? Number(s.estimated_energy_wh) : null,
          ownerEmail: o?.email ?? null,
          ownerName: o?.name ?? null,
          latestCommandAck: (s.actual_controller_state as string | null) ?? null,
        };
      }),
      faults: (faults ?? []).map((f) => {
        const d = devMap.get(String(f.device_id));
        return {
          ...f,
          deviceName: d?.name ?? 'SMART SWITCH',
          publicDeviceId: d?.publicId ?? null,
        };
      }),
      page,
      limit,
      total: count ?? null,
    };
  },

  async listActivityFeed(limitRaw?: unknown) {
    const admin = createSupabaseAdminClient();
    const limit = Math.min(100, Math.max(10, Number(limitRaw ?? 40)));
    const [evtRes, faultRes] = await Promise.all([
      admin
        .from('device_events')
        .select('id, device_id, event_type, event_payload, event_source, occurred_at')
        .order('occurred_at', { ascending: false })
        .limit(limit),
      admin
        .from('device_faults')
        .select('*')
        .order('detected_at', { ascending: false })
        .limit(limit),
    ]);

    return {
      events: (evtRes.data ?? []).map((e) => formatDeviceEventRow(e as Record<string, unknown>)),
      faults: faultRes.data ?? [],
    };
  },

  async listAuditLogs(query: Record<string, unknown>) {
    const admin = createSupabaseAdminClient();
    const { page, limit, from, to } = parsePagination(query);
    const search = typeof query.q === 'string' ? query.q.trim().toLowerCase() : '';

    let q = admin
      .from('security_audit_logs')
      .select('id, user_id, device_id, action, resource_type, resource_id, result, metadata, created_at', {
        count: 'exact',
      })
      .order('created_at', { ascending: false });

    if (typeof query.action === 'string' && query.action.trim()) q = q.eq('action', query.action.trim());
    if (typeof query.result === 'string' && query.result.trim()) q = q.eq('result', query.result.trim());

    const { data, count, error } = await q.range(from, to);
    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to query administrative audit logs.');
    }

    let rows = (data ?? []) as Array<Record<string, unknown>>;
    if (search) {
      rows = rows.filter(
        (r) =>
          String(r.action).toLowerCase().includes(search) ||
          String(r.resource_type).toLowerCase().includes(search) ||
          String(r.resource_id ?? '').toLowerCase().includes(search)
      );
    }

    const userIds = Array.from(
      new Set(rows.map((r) => r.user_id).filter((v): v is string => typeof v === 'string'))
    );
    const emailMap = new Map<string, string>();
    if (userIds.length > 0) {
      const { data: profs } = await admin.from('profiles').select('id, email').in('id', userIds);
      for (const p of profs ?? []) {
        if (p.email) emailMap.set(String(p.id), String(p.email));
      }
    }

    return {
      items: rows.map((r) => ({
        id: String(r.id),
        actorUserId: (r.user_id as string | null) ?? null,
        actorEmail: r.user_id ? emailMap.get(String(r.user_id)) ?? null : null,
        deviceId: (r.device_id as string | null) ?? null,
        action: String(r.action),
        resourceType: String(r.resource_type),
        resourceId: (r.resource_id as string | null) ?? null,
        result: r.result as 'success' | 'failure' | 'denied',
        metadata: (r.metadata as Record<string, unknown>) ?? {},
        createdAt: String(r.created_at),
      })),
      page,
      limit,
      total: count ?? null,
    };
  },

  async listAdminRoles() {
    const admin = createSupabaseAdminClient();
    const { data: dbRoles, error } = await admin
      .from('admin_roles')
      .select('user_id, role, permissions, is_active, granted_by, grant_reason, created_at, updated_at')
      .order('created_at', { ascending: false });

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to list admin role assignments.');
    }

    const rows = (dbRoles ?? []) as Array<Record<string, unknown>>;
    const userIds = rows.map((r) => String(r.user_id));
    const profMap = new Map<string, { email: string | null; fullName: string | null }>();
    if (userIds.length > 0) {
      const { data: profs } = await admin.from('profiles').select('id, email, full_name').in('id', userIds);
      for (const p of profs ?? []) {
        profMap.set(String(p.id), {
          email: (p.email as string | null) ?? null,
          fullName: (p.full_name as string | null) ?? null,
        });
      }
    }

    const list = rows.map((r) => {
      const role = r.role as AdminRole;
      const prof = profMap.get(String(r.user_id));
      const extra = Array.isArray(r.permissions) ? (r.permissions as AdminPermission[]) : [];
      return {
        userId: String(r.user_id),
        email: prof?.email ?? null,
        fullName: prof?.fullName ?? null,
        role,
        roleLabel: ADMIN_ROLE_LABELS[role],
        permissions: resolveEffectiveAdminPermissions(role, extra),
        isActive: Boolean(r.is_active),
        grantedBy: (r.granted_by as string | null) ?? null,
        grantReason: (r.grant_reason as string | null) ?? null,
        source: 'database' as const,
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      };
    });

    const configuredBootstrap = (getEnv().ADMIN_USER_EMAILS ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);

    for (const email of configuredBootstrap) {
      if (!list.some((item) => item.email?.toLowerCase() === email)) {
        list.push({
          userId: `bootstrap:${email}`,
          email,
          fullName: 'Bootstrap Super Admin',
          role: 'super_admin',
          roleLabel: ADMIN_ROLE_LABELS.super_admin,
          permissions: resolveEffectiveAdminPermissions('super_admin'),
          isActive: true,
          grantedBy: null,
          grantReason: 'Configured via server ADMIN_USER_EMAILS',
          source: 'database',
          createdAt: new Date(0).toISOString(),
          updatedAt: new Date(0).toISOString(),
        });
      }
    }

    return list;
  },

  async upsertAdminRole(
    actor: AdminAuthContext,
    targetUserId: string,
    input: { role: AdminRole; permissions?: AdminPermission[]; isActive?: boolean; reason: string }
  ) {
    const admin = createSupabaseAdminClient();
    const { data: prof } = await admin
      .from('profiles')
      .select('id, email, full_name')
      .eq('id', targetUserId)
      .maybeSingle();

    if (!prof) {
      throw new ApiError(404, 'NOT_FOUND', 'Target user profile does not exist.');
    }

    if (targetUserId === actor.userId && (input.role !== 'super_admin' || input.isActive === false)) {
      throw new ApiError(400, 'INVALID_OPERATION', 'Super Admins cannot demote or deactivate themselves.');
    }

    const nowIso = new Date().toISOString();
    const { data: saved, error } = await admin
      .from('admin_roles')
      .upsert(
        {
          user_id: targetUserId,
          role: input.role,
          permissions: input.permissions ?? [],
          is_active: input.isActive ?? true,
          granted_by: actor.userId,
          grant_reason: input.reason.trim(),
          updated_at: nowIso,
        },
        { onConflict: 'user_id' }
      )
      .select('*')
      .single();

    if (error || !saved) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to update administrative role.');
    }

    await recordAdminAudit({
      actorUserId: actor.userId,
      action: 'ADMIN_ROLE_UPDATED',
      resourceType: 'admin_role',
      resourceId: targetUserId,
      result: 'success',
      reason: input.reason.trim(),
      metadata: { targetEmail: prof.email, role: input.role, isActive: input.isActive ?? true },
    });

    return {
      userId: targetUserId,
      email: (prof.email as string | null) ?? null,
      fullName: (prof.full_name as string | null) ?? null,
      role: input.role,
      roleLabel: ADMIN_ROLE_LABELS[input.role],
      permissions: resolveEffectiveAdminPermissions(input.role, input.permissions ?? []),
      isActive: Boolean(saved.is_active),
      grantedBy: actor.userId,
      grantReason: input.reason.trim(),
      source: 'database' as const,
      createdAt: String(saved.created_at),
      updatedAt: String(saved.updated_at),
    };
  },

  async revokeAdminRole(actor: AdminAuthContext, targetUserId: string, reason: string) {
    if (targetUserId === actor.userId) {
      throw new ApiError(400, 'INVALID_OPERATION', 'Super Admins cannot revoke their own role.');
    }
    const admin = createSupabaseAdminClient();
    const { error } = await admin
      .from('admin_roles')
      .update({
        is_active: false,
        granted_by: actor.userId,
        grant_reason: reason.trim(),
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', targetUserId);

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to revoke administrative role.');
    }

    await recordAdminAudit({
      actorUserId: actor.userId,
      action: 'ADMIN_ROLE_REVOKED',
      resourceType: 'admin_role',
      resourceId: targetUserId,
      result: 'success',
      reason: reason.trim(),
    });

    return { revoked: true };
  },

  async listSystemSettings() {
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin.from('system_settings').select('*').order('key', { ascending: true });
    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to load system settings.');
    }

    return (data ?? []).map((row) => ({
      key: String(row.key),
      value: row.value,
      description: (row.description as string | null) ?? null,
      updatedBy: (row.updated_by as string | null) ?? null,
      updatedAt: String(row.updated_at),
    }));
  },

  async updateSystemSetting(
    actor: AdminAuthContext,
    key: string,
    input: { value: unknown; reason: string }
  ) {
    const admin = createSupabaseAdminClient();
    const nowIso = new Date().toISOString();
    const { data: saved, error } = await admin
      .from('system_settings')
      .upsert(
        {
          key,
          value: input.value,
          updated_by: actor.userId,
          updated_at: nowIso,
        },
        { onConflict: 'key' }
      )
      .select('*')
      .single();

    if (error || !saved) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to save system setting.');
    }

    await recordAdminAudit({
      actorUserId: actor.userId,
      action: 'ADMIN_SYSTEM_SETTING_UPDATED',
      resourceType: 'system_setting',
      resourceId: key,
      result: 'success',
      reason: input.reason.trim(),
      metadata: { key, newValue: input.value },
    });

    return {
      key: String(saved.key),
      value: saved.value,
      description: (saved.description as string | null) ?? null,
      updatedBy: (saved.updated_by as string | null) ?? null,
      updatedAt: String(saved.updated_at),
    };
  },
};
