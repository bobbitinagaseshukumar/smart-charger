import { z } from 'zod';

export const deviceIdParamSchema = z.object({
  deviceId: z.string().uuid('Invalid device UUID.'),
});

export const roomIdParamSchema = z.object({
  roomId: z.string().uuid('Invalid room UUID.'),
});

export const groupIdParamSchema = z.object({
  groupId: z.string().uuid('Invalid group UUID.'),
});

export const commandIdParamSchema = z.object({
  deviceId: z.string().uuid('Invalid device UUID.'),
  commandId: z.string().uuid('Invalid command UUID.'),
});

export const profileIdParamSchema = z.object({
  deviceId: z.string().uuid('Invalid device UUID.'),
  profileId: z.string().uuid('Invalid target profile UUID.'),
});

export const registerDeviceSchema = z.object({
  device_identifier: z
    .string()
    .trim()
    .regex(/^sw_[a-zA-Z0-9_-]{4,64}$/, 'Device identifier must match sw_<id>.'),
  device_name: z.string().trim().min(1).max(80),
  device_model: z.string().trim().min(1).max(64).optional(),
  claim_code: z.string().trim().min(8, 'Valid claim code is required.'),
  room_id: z.string().uuid().nullable().optional(),
});

const TARGET_DEVICE_KIND_ENUM = z.enum([
  'unverified',
  'controller_phone',
  'laptop',
  'tablet',
  'earbuds',
  'smartwatch',
  'other',
]);

export const updateDeviceSchema = z
  .object({
    device_name: z.string().trim().min(1).max(80).optional(),
    name: z.string().trim().min(1).max(80).optional(),
    device_status: z.enum(['active', 'disabled']).optional(),
    room_id: z.string().uuid().nullable().optional(),
    roomId: z.string().uuid().nullable().optional(),
    wifi_ssid: z.string().trim().min(1).max(64).nullable().optional(),
    wifiSsid: z.string().trim().min(1).max(64).nullable().optional(),
    target_device_kind: TARGET_DEVICE_KIND_ENUM.optional(),
    targetDeviceKind: TARGET_DEVICE_KIND_ENUM.optional(),
    paired_phone_client_id: z.string().trim().min(8).max(128).nullable().optional(),
    pairedPhoneClientId: z.string().trim().min(8).max(128).nullable().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update.',
  });

export const createRoomSchema = z.object({
  name: z.string().trim().min(1, 'Room name is required.').max(60),
  icon: z.string().trim().min(1).max(32).optional(),
});

export const updateRoomSchema = z
  .object({
    name: z.string().trim().min(1).max(60).optional(),
    icon: z.string().trim().min(1).max(32).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide room name or icon to update.',
  });

export const bulkAssignRoomSchema = z.object({
  deviceIds: z.array(z.string().uuid()).min(1, 'Select at least one device.').max(100),
  roomId: z.string().uuid().nullable(),
});

export const createGroupSchema = z.object({
  name: z.string().trim().min(1, 'Group name is required.').max(60),
  description: z.string().trim().max(200).nullable().optional(),
  deviceIds: z.array(z.string().uuid()).max(100).optional(),
});

export const updateGroupSchema = z
  .object({
    name: z.string().trim().min(1).max(60).optional(),
    description: z.string().trim().max(200).nullable().optional(),
    deviceIds: z.array(z.string().uuid()).max(100).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update.',
  });

export const transferOwnershipSchema = z.object({
  target_owner_email: z.string().trim().email('Valid recipient email address is required.'),
  device_proof: z.string().trim().min(16, 'Hardware authorization proof is required.'),
});

export const pairingClaimIntentSchema = z
  .object({
    qrRawPayload: z.string().trim().min(4).max(1024).optional(),
    publicDeviceId: z
      .string()
      .trim()
      .regex(/^sw_[a-zA-Z0-9_-]{4,64}$/, 'Device identifier must match sw_<id>.')
      .optional(),
    claimCode: z.string().trim().min(8).max(128).optional(),
  })
  .refine((d) => Boolean(d.qrRawPayload || (d.publicDeviceId && d.claimCode)), {
    message: 'Provide either qrRawPayload or both publicDeviceId and claimCode.',
  });

export const pairingConfirmSchema = z
  .object({
    publicDeviceId: z
      .string()
      .trim()
      .regex(/^sw_[a-zA-Z0-9_-]{4,64}$/)
      .optional(),
    device_identifier: z
      .string()
      .trim()
      .regex(/^sw_[a-zA-Z0-9_-]{4,64}$/)
      .optional(),
    deviceName: z.string().trim().min(1).max(80).optional(),
    claimCode: z.string().trim().min(4).max(128).optional(),
    pairingToken: z.string().trim().min(4).max(256).optional(),
  })
  .refine((d) => Boolean((d.publicDeviceId || d.device_identifier) && (d.claimCode || d.pairingToken)), {
    message: 'Device identifier and claim verification token are required.',
  });

export const TARGET_DEVICE_CATEGORY_ENUM = z.enum([
  'smartphone',
  'laptop',
  'tablet',
  'earbuds',
  'smartwatch',
  'other',
]);

const CHARGING_MODE_ENUM = z.enum([
  'MANUAL_ON',
  'MANUAL_OFF',
  'AUTO_SOC',
  'SCHEDULE',
  'DURATION',
  'PAUSED',
]);

export const createTargetProfileSchema = z
  .object({
    category: TARGET_DEVICE_CATEGORY_ENUM,
    displayName: z.string().trim().min(1).max(80).optional(),
    manufacturer: z.string().trim().max(80).nullable().optional(),
    model: z.string().trim().max(80).nullable().optional(),
    isControllerPhone: z.boolean().optional(),
    pairedPhoneClientId: z.string().trim().min(8).max(128).nullable().optional(),
    preferredMode: CHARGING_MODE_ENUM.optional(),
    startPercent: z.number().int().min(0).max(99).optional(),
    stopPercent: z.number().int().min(1).max(100).optional(),
    durationMinutes: z.number().int().min(1).max(720).optional(),
    notificationsEnabled: z.boolean().optional(),
    automationPreferences: z.record(z.unknown()).optional(),
    activateNow: z.boolean().optional(),
  })
  .strict();

export const updateTargetProfileSchema = z
  .object({
    category: TARGET_DEVICE_CATEGORY_ENUM.optional(),
    displayName: z.string().trim().min(1).max(80).optional(),
    manufacturer: z.string().trim().max(80).nullable().optional(),
    model: z.string().trim().max(80).nullable().optional(),
    isControllerPhone: z.boolean().optional(),
    pairedPhoneClientId: z.string().trim().min(8).max(128).nullable().optional(),
    preferredMode: CHARGING_MODE_ENUM.optional(),
    startPercent: z.number().int().min(0).max(99).optional(),
    stopPercent: z.number().int().min(1).max(100).optional(),
    durationMinutes: z.number().int().min(1).max(720).optional(),
    notificationsEnabled: z.boolean().optional(),
    automationPreferences: z.record(z.unknown()).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one profile field to update.',
  });

export const activateTargetProfileSchema = z
  .object({
    stopActiveCharging: z.boolean().optional(),
  })
  .optional();
