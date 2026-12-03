import { z } from 'zod';

export const deviceIdParamSchema = z.object({
  deviceId: z.string().uuid('Invalid device UUID.'),
});

export const registerDeviceSchema = z.object({
  device_identifier: z
    .string()
    .trim()
    .regex(/^sw_[a-zA-Z0-9_-]{4,64}$/, 'Device identifier must match sw_<id>.'),
  device_name: z.string().trim().min(1).max(80),
  device_model: z.string().trim().min(1).max(64).optional(),
  claim_code: z.string().trim().min(8, 'Valid claim code is required.'),
});

export const updateDeviceSchema = z
  .object({
    device_name: z.string().trim().min(1).max(80).optional(),
    device_status: z.enum(['active', 'disabled']).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update.',
  });

export const transferOwnershipSchema = z.object({
  target_owner_email: z.string().trim().email('Valid recipient email address is required.'),
  device_proof: z.string().trim().min(16, 'Hardware authorization proof is required.'),
});
