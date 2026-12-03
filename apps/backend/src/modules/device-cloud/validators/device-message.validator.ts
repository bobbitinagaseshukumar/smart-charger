import { z } from 'zod';

export const cloudEnvelopeSchema = z.object({
  protocol_version: z.literal(1),
  channel: z.enum([
    'DEVICE_STATUS',
    'DEVICE_HEARTBEAT',
    'DEVICE_TELEMETRY',
    'DEVICE_COMMANDS',
    'DEVICE_COMMAND_ACKNOWLEDGEMENTS',
    'AUTOMATION_CONFIGURATION',
    'AUTOMATION_ACKNOWLEDGEMENTS',
    'DEVICE_EVENTS',
    'DEVICE_FAULTS',
  ]),
  message_id: z.string().trim().min(4).max(128),
  device_identifier: z.string().regex(/^sw_[a-zA-Z0-9_-]{4,64}$/),
  timestamp: z.string().datetime({ offset: true }),
  configuration_version: z.number().int().min(0).optional(),
  payload: z.record(z.unknown()),
  signature: z.string().min(32),
});

export const deviceHeartbeatPayloadSchema = z.object({
  device_identifier: z.string().regex(/^sw_[a-zA-Z0-9_-]{4,64}$/),
  firmware_version: z.string().trim().min(1).max(64),
  protocol_version: z.literal(1),
  uptime_seconds: z.number().int().min(0).nullable(),
  wifi_connected: z.boolean(),
  cloud_connected: z.boolean(),
  wifi_rssi_dbm: z.number().int().min(-120).max(0).nullable().optional(),
  controller_health: z.enum(['ok', 'degraded', 'fault']),
  last_applied_automation_version: z.number().int().min(0),
  actual_output_state: z.enum(['ON', 'OFF', 'FAULT']),
  timestamp: z.string().datetime({ offset: true }),
});

export const controllerTelemetryPayloadSchema = z.object({
  output_voltage_v: z.number().min(0).max(100).nullable(),
  output_current_a: z.number().min(0).max(50).nullable(),
  temperature_c: z.number().min(-40).max(150).nullable(),
  actual_switch_state: z.enum(['ON', 'OFF', 'FAULT']),
  fault_state: z.string().trim().max(80).nullable().optional(),
  safety_locked: z.boolean().default(false),
  wifi_rssi_dbm: z.number().int().min(-120).max(0).nullable().optional(),
  firmware_version: z.string().trim().max(64).optional(),
  applied_configuration_version: z.number().int().min(0).optional(),
  uptime_seconds: z.number().int().min(0).nullable().optional(),
  reported_at: z.string().datetime({ offset: true }),
});
