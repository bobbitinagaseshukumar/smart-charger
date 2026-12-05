import { z } from 'zod';

export const pairingSessionParamSchema = z.object({
  sessionId: z.string().uuid('Invalid pairing session UUID.'),
});

export const createPairingSessionSchema = z.object({
  device_identifier: z
    .string()
    .trim()
    .regex(/^sw_[a-zA-Z0-9_-]{4,64}$/, 'Device identifier must match sw_<id>.'),
  claim_code: z.string().trim().min(8, 'Claim code is required.'),
  pairing_method: z.enum(['qr', 'ble', 'manual', 'wifi_provisioning']).default('qr'),
  ttl_seconds: z.coerce.number().int().min(60).max(900).default(300),
  provisioning_reference: z.string().trim().min(6).max(128).optional(),
});

export const completePairingSchema = z.object({
  device_proof: z
    .string()
    .trim()
    .min(16, 'Cryptographic hardware authorization proof is required.'),
  device_name: z.string().trim().min(1).max(80).optional(),
  wifi_provisioning_ref: z.string().trim().max(120).optional(),
});

export const qrValidateSchema = z.object({
  raw_qr_payload: z.string().trim().min(1, 'QR payload is required.'),
});

export const bleVerifySchema = z.object({
  device_proof: z
    .string()
    .trim()
    .min(16, 'Cryptographic BLE challenge response is required.'),
});

export { wifiStatusReportSchema } from '../integrations/provisioning/wifiProvisioning.js';
