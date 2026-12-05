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
  reported_power_w: z.number().min(0).max(500).nullable().optional(),
  energy_wh: z.number().min(0).max(1_000_000).nullable().optional(),
  temperature_c: z.number().min(-40).max(150).nullable(),
  connector_temperature_c: z.number().min(-40).max(150).nullable().optional(),
  sensor_id: z.string().trim().max(64).nullable().optional(),
  calibration_status: z
    .enum(['calibrated', 'uncalibrated', 'factory_default', 'fault', 'unknown'])
    .optional(),
  measurement_valid: z.boolean().optional(),
  sensor_fault: z.boolean().optional(),
  telemetry_seq: z.number().int().min(0).optional(),
  actual_switch_state: z.enum(['ON', 'OFF', 'FAULT']),
  fault_state: z.string().trim().max(80).nullable().optional(),
  safety_locked: z.boolean().default(false),
  wifi_rssi_dbm: z.number().int().min(-120).max(0).nullable().optional(),
  firmware_version: z.string().trim().max(64).optional(),
  applied_configuration_version: z.number().int().min(0).optional(),
  uptime_seconds: z.number().int().min(0).nullable().optional(),
  connector_type: z.enum(['USB_C', 'USB_A', 'UNKNOWN']).optional(),
  charging_protocol: z
    .enum([
      'UNKNOWN',
      'USB_DEFAULT_5V',
      'USB_PD',
      'USB_PD_3_0',
      'USB_PD_3_1_EPR',
      'UNSUPPORTED',
    ])
    .optional(),
  negotiated_voltage_v: z.number().min(0).max(55).nullable().optional(),
  negotiated_current_a: z.number().min(0).max(10).nullable().optional(),
  negotiated_power_w: z.number().min(0).max(240).nullable().optional(),
  charger_max_power_w: z.number().min(0).max(240).nullable().optional(),
  cable_max_power_w: z.number().min(0).max(240).nullable().optional(),
  device_max_power_w: z.number().min(0).max(240).nullable().optional(),
  reported_at: z.string().datetime({ offset: true }),
});
