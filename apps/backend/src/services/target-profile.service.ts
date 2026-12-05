import {
  computeVerifiedMaxPowerW,
  formatTargetDeviceCategoryLabel,
  type ChargingMode,
  type ChargingProtocolType,
  type TargetDeviceCategory,
  type TargetDeviceProfile,
  type UsbConnectorType,
} from '@smart-switch/shared-types';
import { createSupabaseAdminClient } from '../config/supabase.js';
import { ApiError } from '../utils/ApiError.js';
import { chargingService } from './charging.service.js';
import { isSourceAllowedForTargetKind, resolveBatterySourceCategory } from './telemetry.service.js';
import type { AuthenticatedUserContext } from '../types/express.js';

function mapProfileRow(
  row: Record<string, unknown>,
  chargerContext?: {
    chargerDevice?: Record<string, unknown> | null;
    latestVerifiedTelemetry?: Record<string, unknown> | null;
  }
): TargetDeviceProfile {
  const category = String(row.category ?? 'other') as TargetDeviceCategory;
  const isControllerPhone = Boolean(row.is_controller_phone);
  const targetKind = isControllerPhone ? 'controller_phone' : category;

  const tel = chargerContext?.latestVerifiedTelemetry;
  const telSourceRaw = tel?.source ? String(tel.source) : null;
  const telAllowed =
    Boolean(tel) &&
    tel?.device_association_verified !== false &&
    tel?.battery_percentage !== null &&
    tel?.battery_percentage !== undefined &&
    isSourceAllowedForTargetKind(telSourceRaw, targetKind);

  const batterySource = telAllowed
    ? resolveBatterySourceCategory(telSourceRaw)
    : 'UNAVAILABLE';
  const batteryAvailable = batterySource !== 'UNAVAILABLE';

  const chargerRow = chargerContext?.chargerDevice;
  const connectorType = ((row.connector_type ??
    chargerRow?.connector_type ??
    'UNKNOWN') as UsbConnectorType);
  const detectedProtocol = ((row.detected_protocol ??
    chargerRow?.detected_protocol ??
    'UNKNOWN') as ChargingProtocolType);

  const negotiatedVoltageV =
    row.negotiated_voltage_v !== null && row.negotiated_voltage_v !== undefined
      ? Number(row.negotiated_voltage_v)
      : chargerRow?.negotiated_voltage_v !== null && chargerRow?.negotiated_voltage_v !== undefined
      ? Number(chargerRow.negotiated_voltage_v)
      : null;

  const negotiatedCurrentA =
    row.negotiated_current_a !== null && row.negotiated_current_a !== undefined
      ? Number(row.negotiated_current_a)
      : chargerRow?.negotiated_current_a !== null && chargerRow?.negotiated_current_a !== undefined
      ? Number(chargerRow.negotiated_current_a)
      : null;

  const negotiatedPowerW =
    row.negotiated_power_w !== null && row.negotiated_power_w !== undefined
      ? Number(row.negotiated_power_w)
      : chargerRow?.negotiated_power_w !== null && chargerRow?.negotiated_power_w !== undefined
      ? Number(chargerRow.negotiated_power_w)
      : negotiatedVoltageV !== null && negotiatedCurrentA !== null
      ? Number((negotiatedVoltageV * negotiatedCurrentA).toFixed(2))
      : null;

  const chargerMaxPowerW =
    row.charger_max_power_w !== null && row.charger_max_power_w !== undefined
      ? Number(row.charger_max_power_w)
      : chargerRow?.charger_max_power_w !== null && chargerRow?.charger_max_power_w !== undefined
      ? Number(chargerRow.charger_max_power_w)
      : null;

  const cableMaxPowerW =
    row.cable_max_power_w !== null && row.cable_max_power_w !== undefined
      ? Number(row.cable_max_power_w)
      : chargerRow?.cable_max_power_w !== null && chargerRow?.cable_max_power_w !== undefined
      ? Number(chargerRow.cable_max_power_w)
      : null;

  const deviceMaxPowerW =
    row.device_max_power_w !== null && row.device_max_power_w !== undefined
      ? Number(row.device_max_power_w)
      : chargerRow?.device_max_power_w !== null && chargerRow?.device_max_power_w !== undefined
      ? Number(chargerRow.device_max_power_w)
      : null;

  const maxVerifiedPowerW =
    computeVerifiedMaxPowerW({
      chargerMaxPowerW,
      cableMaxPowerW,
      deviceMaxPowerW,
    }) ??
    (row.max_verified_power_w !== null && row.max_verified_power_w !== undefined
      ? Number(row.max_verified_power_w)
      : null);

  return {
    id: String(row.id),
    chargerDeviceId: String(row.charger_device_id),
    ownerId: String(row.owner_id),
    category,
    displayName: String(row.display_name ?? formatTargetDeviceCategoryLabel(category)),
    manufacturer: (row.manufacturer as string | null) ?? null,
    model: (row.model as string | null) ?? null,
    isControllerPhone,
    pairedPhoneClientId: (row.paired_phone_client_id as string | null) ?? null,
    isActive: Boolean(row.is_active),
    connectionStatus: (row.connection_status as 'connected' | 'disconnected' | 'unknown') ?? 'unknown',
    batteryTelemetryAvailable: batteryAvailable,
    batteryTelemetrySource: batterySource,
    chargingCapability: {
      connectorType,
      detectedProtocol,
      supportedProtocols: Array.isArray(row.supported_protocols)
        ? (row.supported_protocols as ChargingProtocolType[])
        : [detectedProtocol],
      negotiatedVoltageV,
      negotiatedCurrentA,
      negotiatedPowerW,
      maxVerifiedPowerW,
      chargerMaxPowerW,
      cableMaxPowerW,
      deviceMaxPowerW,
      lastNegotiatedAt: (row.last_communication_at as string | null) ?? null,
    },
    preferredMode: ((row.preferred_mode as ChargingMode | undefined) ?? 'DURATION'),
    startPercent: Number(row.start_percent ?? 20),
    stopPercent: Number(row.stop_percent ?? 85),
    durationMinutes: Number(row.duration_minutes ?? 60),
    notificationsEnabled: Boolean(row.notifications_enabled ?? true),
    automationPreferences:
      row.automation_preferences && typeof row.automation_preferences === 'object'
        ? (row.automation_preferences as TargetDeviceProfile['automationPreferences'])
        : {},
    lastConnectedAt: (row.last_connected_at as string | null) ?? null,
    lastCommunicationAt: (row.last_communication_at as string | null) ?? null,
    archivedAt: (row.archived_at as string | null) ?? null,
    createdAt: String(row.created_at ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? new Date().toISOString()),
  };
}

async function getOwnedChargerDevice(auth: AuthenticatedUserContext, deviceId: string) {
  const { data: charger, error } = await auth.supabase
    .from('devices')
    .select(
      'id, owner_id, device_identifier, device_name, relay_state, connection_status, target_device_kind, paired_phone_client_id, connector_type, detected_protocol, negotiated_voltage_v, negotiated_current_a, negotiated_power_w, charger_max_power_w, cable_max_power_w, device_max_power_w, max_verified_power_w'
    )
    .eq('id', deviceId)
    .eq('owner_id', auth.userId)
    .is('deleted_at', null)
    .maybeSingle();

  if (error) {
    throw new ApiError(500, 'DATABASE_ERROR', 'Unable to verify Smart Switch controller ownership.');
  }
  if (!charger) {
    throw new ApiError(404, 'DEVICE_NOT_FOUND', 'Smart Switch controller not found.');
  }
  return charger as Record<string, unknown>;
}

async function getLatestVerifiedTelemetryForDevice(
  auth: AuthenticatedUserContext,
  deviceId: string
): Promise<Record<string, unknown> | null> {
  try {
    const { data } = await auth.supabase
      .from('device_telemetry')
      .select('battery_percentage, source, device_association_verified, reported_at')
      .eq('device_id', deviceId)
      .order('reported_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    return (data as Record<string, unknown> | null) ?? null;
  } catch {
    return null;
  }
}

export const targetProfileService = {
  async listProfiles(
    auth: AuthenticatedUserContext,
    deviceId: string,
    includeArchived = false
  ): Promise<TargetDeviceProfile[]> {
    const charger = await getOwnedChargerDevice(auth, deviceId);
    const latestTel = await getLatestVerifiedTelemetryForDevice(auth, deviceId);

    const { data, error } = await auth.supabase
      .from('target_device_profiles')
      .select('*')
      .eq('charger_device_id', deviceId)
      .eq('owner_id', auth.userId)
      .order('created_at', { ascending: false });

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to load connected target device profiles.');
    }

    const rows = (data as Array<Record<string, unknown>> | null) ?? [];
    const filtered = includeArchived ? rows : rows.filter((r) => !r.archived_at);
    return filtered.map((r) =>
      mapProfileRow(r, {
        chargerDevice: charger,
        latestVerifiedTelemetry: latestTel,
      })
    );
  },

  async createProfile(
    auth: AuthenticatedUserContext,
    deviceId: string,
    input: {
      category: TargetDeviceCategory;
      displayName?: string;
      manufacturer?: string | null;
      model?: string | null;
      isControllerPhone?: boolean;
      pairedPhoneClientId?: string | null;
      preferredMode?: ChargingMode;
      startPercent?: number;
      stopPercent?: number;
      durationMinutes?: number;
      notificationsEnabled?: boolean;
      automationPreferences?: Record<string, unknown>;
      activateNow?: boolean;
    }
  ): Promise<TargetDeviceProfile> {
    const charger = await getOwnedChargerDevice(auth, deviceId);
    const latestTel = await getLatestVerifiedTelemetryForDevice(auth, deviceId);

    const startPercent = input.startPercent ?? 20;
    const stopPercent = input.stopPercent ?? 85;
    if (startPercent >= stopPercent) {
      throw new ApiError(400, 'INVALID_THRESHOLDS', 'Start percentage must be strictly less than stop percentage.');
    }

    const isControllerPhone = Boolean(
      input.category === 'smartphone' && input.isControllerPhone
    );
    const targetKind = isControllerPhone ? 'controller_phone' : input.category;
    const hasTelemetry =
      isControllerPhone && Boolean(input.pairedPhoneClientId)
        ? true
        : Boolean(
            latestTel &&
              latestTel.device_association_verified !== false &&
              latestTel.battery_percentage !== null &&
              isSourceAllowedForTargetKind(
                latestTel.source ? String(latestTel.source) : null,
                targetKind
              )
          );

    const resolvedPreferredMode: ChargingMode = input.preferredMode ?? 'DURATION';
    if (resolvedPreferredMode === 'AUTO_SOC' && !hasTelemetry) {
      throw new ApiError(
        422,
        'BATTERY_TELEMETRY_UNAVAILABLE',
        'Battery threshold automation (AUTO_SOC) requires verified target-device battery telemetry. Use Timed Duration or Manual controls instead.'
      );
    }

    const displayName =
      input.displayName?.trim() || formatTargetDeviceCategoryLabel(input.category);

    // Check existing active profiles to enforce one-device-at-a-time cleanly
    const { data: activeRows } = await auth.supabase
      .from('target_device_profiles')
      .select('id, is_active, archived_at')
      .eq('charger_device_id', deviceId)
      .eq('owner_id', auth.userId);

    const existingActive = ((activeRows as Array<Record<string, unknown>> | null) ?? []).find(
      (r) => Boolean(r.is_active) && !r.archived_at
    );

    let shouldActivate = false;
    if (input.activateNow === true) {
      if (charger.relay_state === 'ON') {
        throw new ApiError(
          409,
          'ACTIVE_CHARGING_SESSION_MUST_STOP',
          'Cannot activate a new target device while power output is ON. Stop charging and wait for OFF confirmation first.'
        );
      }
      if (existingActive) {
        await auth.supabase
          .from('target_device_profiles')
          .update({ is_active: false, connection_status: 'disconnected' })
          .eq('id', existingActive.id)
          .eq('owner_id', auth.userId);
      }
      shouldActivate = true;
    }

    const nowIso = new Date().toISOString();
    const { data: created, error } = await auth.supabase
      .from('target_device_profiles')
      .insert({
        owner_id: auth.userId,
        charger_device_id: deviceId,
        category: input.category,
        display_name: displayName,
        manufacturer: input.manufacturer?.trim() || null,
        model: input.model?.trim() || null,
        is_controller_phone: isControllerPhone,
        paired_phone_client_id: isControllerPhone ? input.pairedPhoneClientId?.trim() || null : null,
        is_active: shouldActivate,
        connection_status: shouldActivate ? 'connected' : 'disconnected',
        preferred_mode: resolvedPreferredMode,
        start_percent: startPercent,
        stop_percent: stopPercent,
        duration_minutes: input.durationMinutes ?? 60,
        notifications_enabled: input.notificationsEnabled ?? true,
        automation_preferences: input.automationPreferences ?? {},
        last_connected_at: shouldActivate ? nowIso : null,
      })
      .select('*')
      .single();

    if (error || !created) {
      throw new ApiError(500, 'PROFILE_CREATE_FAILED', error?.message ?? 'Unable to create target device profile.');
    }

    if (shouldActivate) {
      await createSupabaseAdminClient()
        .from('devices')
        .update({
          target_device_kind: targetKind,
          paired_phone_client_id: isControllerPhone ? input.pairedPhoneClientId?.trim() || null : null,
        })
        .eq('id', deviceId)
        .eq('owner_id', auth.userId);
    }

    return mapProfileRow(created as Record<string, unknown>, {
      chargerDevice: charger,
      latestVerifiedTelemetry: latestTel,
    });
  },

  async updateProfile(
    auth: AuthenticatedUserContext,
    deviceId: string,
    profileId: string,
    patch: {
      category?: TargetDeviceCategory;
      displayName?: string;
      manufacturer?: string | null;
      model?: string | null;
      isControllerPhone?: boolean;
      pairedPhoneClientId?: string | null;
      preferredMode?: ChargingMode;
      startPercent?: number;
      stopPercent?: number;
      durationMinutes?: number;
      notificationsEnabled?: boolean;
      automationPreferences?: Record<string, unknown>;
    }
  ): Promise<TargetDeviceProfile> {
    const charger = await getOwnedChargerDevice(auth, deviceId);
    const latestTel = await getLatestVerifiedTelemetryForDevice(auth, deviceId);

    const { data: existing, error: fetchErr } = await auth.supabase
      .from('target_device_profiles')
      .select('*')
      .eq('id', profileId)
      .eq('charger_device_id', deviceId)
      .eq('owner_id', auth.userId)
      .maybeSingle();

    if (fetchErr) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to load target device profile.');
    }
    if (!existing) {
      throw new ApiError(404, 'TARGET_PROFILE_NOT_FOUND', 'Target device profile not found.');
    }

    const row = existing as Record<string, unknown>;
    const nextCategory = (patch.category ?? row.category) as TargetDeviceCategory;
    const nextIsControllerPhone =
      patch.isControllerPhone !== undefined
        ? Boolean(nextCategory === 'smartphone' && patch.isControllerPhone)
        : Boolean(nextCategory === 'smartphone' && row.is_controller_phone);
    const nextPairedPhone =
      patch.pairedPhoneClientId !== undefined
        ? nextIsControllerPhone
          ? patch.pairedPhoneClientId?.trim() || null
          : null
        : nextIsControllerPhone
        ? (row.paired_phone_client_id as string | null)
        : null;

    const nextStart = patch.startPercent ?? Number(row.start_percent ?? 20);
    const nextStop = patch.stopPercent ?? Number(row.stop_percent ?? 85);
    if (nextStart >= nextStop) {
      throw new ApiError(400, 'INVALID_THRESHOLDS', 'Start percentage must be less than stop percentage.');
    }

    const nextMode = (patch.preferredMode ?? row.preferred_mode) as ChargingMode;
    const targetKind = nextIsControllerPhone ? 'controller_phone' : nextCategory;
    const hasTelemetry =
      nextIsControllerPhone && Boolean(nextPairedPhone)
        ? true
        : Boolean(
            latestTel &&
              latestTel.device_association_verified !== false &&
              latestTel.battery_percentage !== null &&
              isSourceAllowedForTargetKind(
                latestTel.source ? String(latestTel.source) : null,
                targetKind
              )
          );

    if (nextMode === 'AUTO_SOC' && !hasTelemetry) {
      throw new ApiError(
        422,
        'BATTERY_TELEMETRY_UNAVAILABLE',
        'Battery threshold automation (AUTO_SOC) requires verified target-device battery telemetry. Use Timed Duration or Manual mode instead.'
      );
    }

    const dbPatch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (patch.category !== undefined) dbPatch.category = patch.category;
    if (patch.displayName !== undefined) dbPatch.display_name = patch.displayName.trim();
    if (patch.manufacturer !== undefined) dbPatch.manufacturer = patch.manufacturer?.trim() || null;
    if (patch.model !== undefined) dbPatch.model = patch.model?.trim() || null;
    if (patch.isControllerPhone !== undefined || patch.category !== undefined) {
      dbPatch.is_controller_phone = nextIsControllerPhone;
      dbPatch.paired_phone_client_id = nextPairedPhone;
    } else if (patch.pairedPhoneClientId !== undefined) {
      dbPatch.paired_phone_client_id = nextPairedPhone;
    }
    if (patch.preferredMode !== undefined) dbPatch.preferred_mode = patch.preferredMode;
    if (patch.startPercent !== undefined) dbPatch.start_percent = nextStart;
    if (patch.stopPercent !== undefined) dbPatch.stop_percent = nextStop;
    if (patch.durationMinutes !== undefined) dbPatch.duration_minutes = patch.durationMinutes;
    if (patch.notificationsEnabled !== undefined) dbPatch.notifications_enabled = patch.notificationsEnabled;
    if (patch.automationPreferences !== undefined) {
      dbPatch.automation_preferences = patch.automationPreferences;
    }

    const { data: updated, error: updErr } = await auth.supabase
      .from('target_device_profiles')
      .update(dbPatch)
      .eq('id', profileId)
      .eq('charger_device_id', deviceId)
      .eq('owner_id', auth.userId)
      .select('*')
      .single();

    if (updErr || !updated) {
      throw new ApiError(500, 'PROFILE_UPDATE_FAILED', 'Unable to update target device profile.');
    }

    if (row.is_active) {
      await createSupabaseAdminClient()
        .from('devices')
        .update({
          target_device_kind: targetKind,
          paired_phone_client_id: nextPairedPhone,
        })
        .eq('id', deviceId)
        .eq('owner_id', auth.userId);
    }

    return mapProfileRow(updated as Record<string, unknown>, {
      chargerDevice: charger,
      latestVerifiedTelemetry: latestTel,
    });
  },

  async activateProfile(
    auth: AuthenticatedUserContext,
    deviceId: string,
    profileId: string,
    options?: { stopActiveCharging?: boolean }
  ) {
    const charger = await getOwnedChargerDevice(auth, deviceId);
    const latestTel = await getLatestVerifiedTelemetryForDevice(auth, deviceId);

    const { data: targetRow, error: targetErr } = await auth.supabase
      .from('target_device_profiles')
      .select('*')
      .eq('id', profileId)
      .eq('charger_device_id', deviceId)
      .eq('owner_id', auth.userId)
      .maybeSingle();

    if (targetErr) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to load target profile.');
    }
    if (!targetRow || targetRow.archived_at) {
      throw new ApiError(404, 'TARGET_PROFILE_NOT_FOUND', 'Target device profile not found or archived.');
    }

    const mappedTarget = mapProfileRow(targetRow as Record<string, unknown>, {
      chargerDevice: charger,
      latestVerifiedTelemetry: latestTel,
    });

    if (targetRow.is_active) {
      return {
        activated: true,
        status: 'ACTIVATED' as const,
        profile: mappedTarget,
        commandIdentifier: null,
        message: `${mappedTarget.displayName} is already the active target device.`,
      };
    }

    // Check active charging state or open session before permitting target switch
    const { data: openSession } = await auth.supabase
      .from('charging_sessions')
      .select('id, session_status')
      .eq('device_id', deviceId)
      .eq('owner_id', auth.userId)
      .eq('session_status', 'active')
      .limit(1)
      .maybeSingle();

    const isChargingActive = charger.relay_state === 'ON' || Boolean(openSession);
    if (isChargingActive) {
      if (options?.stopActiveCharging && charger.connection_status === 'online') {
        const stopCmd = await chargingService.dispatchCommand(auth, deviceId, {
          commandType: 'POWER_OFF',
          commandPayload: {
            reason: 'target_device_switch',
            pendingTargetProfileId: profileId,
          },
        });
        return {
          activated: false,
          status: 'AWAITING_STOP_CONFIRMATION' as const,
          profile: mappedTarget,
          commandIdentifier: stopCmd.commandIdentifier,
          message:
            'Safety stop (POWER_OFF) requested for the previous charging session. Retry activation once hardware confirms output OFF.',
        };
      }

      throw new ApiError(
        409,
        'ACTIVE_CHARGING_SESSION_MUST_STOP',
        'Cannot switch charging targets while output power is ON or a session is active. Safely stop charging and wait for OFF confirmation first.'
      );
    }

    const nowIso = new Date().toISOString();
    // Deactivate all other active target profiles on this charger (one-device-at-a-time)
    await auth.supabase
      .from('target_device_profiles')
      .update({
        is_active: false,
        connection_status: 'disconnected',
        updated_at: nowIso,
      })
      .eq('charger_device_id', deviceId)
      .eq('owner_id', auth.userId)
      .eq('is_active', true);

    const { data: activatedRow, error: actErr } = await auth.supabase
      .from('target_device_profiles')
      .update({
        is_active: true,
        connection_status: 'connected',
        last_connected_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', profileId)
      .eq('charger_device_id', deviceId)
      .eq('owner_id', auth.userId)
      .select('*')
      .single();

    if (actErr || !activatedRow) {
      throw new ApiError(500, 'TARGET_ACTIVATE_FAILED', 'Unable to activate target device profile.');
    }

    const targetKind = activatedRow.is_controller_phone
      ? 'controller_phone'
      : String(activatedRow.category);

    await createSupabaseAdminClient()
      .from('devices')
      .update({
        target_device_kind: targetKind,
        paired_phone_client_id: activatedRow.is_controller_phone
          ? (activatedRow.paired_phone_client_id as string | null)
          : null,
      })
      .eq('id', deviceId)
      .eq('owner_id', auth.userId);

    try {
      await createSupabaseAdminClient()
        .from('device_events')
        .insert({
          device_id: deviceId,
          event_type: 'TARGET_DEVICE_SWITCHED',
          event_source: 'user_action',
          event_payload: {
            profileId,
            category: activatedRow.category,
            displayName: activatedRow.display_name,
          },
          occurred_at: nowIso,
        });
    } catch {
      // Best-effort event logging
    }

    const finalProfile = mapProfileRow(activatedRow as Record<string, unknown>, {
      chargerDevice: charger,
      latestVerifiedTelemetry: latestTel,
    });

    return {
      activated: true,
      status: 'ACTIVATED' as const,
      profile: finalProfile,
      commandIdentifier: null,
      message: `${finalProfile.displayName} is now the active connected target device.`,
    };
  },

  async archiveProfile(
    auth: AuthenticatedUserContext,
    deviceId: string,
    profileId: string
  ): Promise<{ archived: boolean; profileId: string }> {
    const charger = await getOwnedChargerDevice(auth, deviceId);
    const { data: targetRow } = await auth.supabase
      .from('target_device_profiles')
      .select('id, is_active')
      .eq('id', profileId)
      .eq('charger_device_id', deviceId)
      .eq('owner_id', auth.userId)
      .maybeSingle();

    if (!targetRow) {
      throw new ApiError(404, 'TARGET_PROFILE_NOT_FOUND', 'Target device profile not found.');
    }

    if (targetRow.is_active && charger.relay_state === 'ON') {
      throw new ApiError(
        409,
        'ACTIVE_CHARGING_SESSION_MUST_STOP',
        'Stop active charging and confirm output OFF before archiving the currently connected target device.'
      );
    }

    const nowIso = new Date().toISOString();
    const { error } = await auth.supabase
      .from('target_device_profiles')
      .update({
        is_active: false,
        connection_status: 'disconnected',
        archived_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', profileId)
      .eq('charger_device_id', deviceId)
      .eq('owner_id', auth.userId);

    if (error) {
      throw new ApiError(500, 'PROFILE_ARCHIVE_FAILED', 'Unable to archive target device profile.');
    }

    if (targetRow.is_active) {
      await createSupabaseAdminClient()
        .from('devices')
        .update({
          target_device_kind: 'unverified',
          paired_phone_client_id: null,
        })
        .eq('id', deviceId)
        .eq('owner_id', auth.userId);
    }

    return { archived: true, profileId };
  },

  mapProfileRow,
};
