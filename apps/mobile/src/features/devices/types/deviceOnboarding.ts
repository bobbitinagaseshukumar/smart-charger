export type DeviceRegistrationLifecycle =
  | 'UNREGISTERED'
  | 'PROVISIONING'
  | 'PAIRING'
  | 'REGISTERED'
  | 'OWNERSHIP_REVOKED'
  | 'DECOMMISSIONED';

export type DeviceConnectionLifecycle =
  | 'ONLINE'
  | 'OFFLINE'
  | 'CONNECTING'
  | 'DISCONNECTED'
  | 'ERROR';

/**
 * Proposed GATT v1 communication contract for future SMART SWITCH hardware firmware.
 * These UUIDs are versioned protocol proposals (not claims of pre-existing hardware).
 */
export const PROPOSED_GATT_V1 = {
  SERVICE_UUID: '7b4c0001-8f2a-4c11-9d10-5a2e3f010000',
  CHARACTERISTICS: {
    DEVICE_IDENTIFICATION: '7b4c0002-8f2a-4c11-9d10-5a2e3f010000',
    PAIRING_CHALLENGE: '7b4c0003-8f2a-4c11-9d10-5a2e3f010000',
    PAIRING_RESPONSE: '7b4c0004-8f2a-4c11-9d10-5a2e3f010000',
    PROVISIONING_STATUS: '7b4c0005-8f2a-4c11-9d10-5a2e3f010000',
    WIFI_CONFIG_TRANSFER: '7b4c0006-8f2a-4c11-9d10-5a2e3f010000',
    DEVICE_STATUS: '7b4c0007-8f2a-4c11-9d10-5a2e3f010000',
    COMMAND_COMMUNICATION: '7b4c0008-8f2a-4c11-9d10-5a2e3f010000',
  },
} as const;

export interface PairingProgressState {
  sessionId: string | null;
  publicDeviceId: string | null;
  bleChallengeToken: string | null;
  step:
    | 'IDLE'
    | 'QR_VALIDATED'
    | 'SESSION_CREATED'
    | 'BLE_CONNECTING'
    | 'BLE_VERIFIED'
    | 'WIFI_PROVISIONING'
    | 'COMPLETED'
    | 'FAILED'
    | 'CANCELLED';
  message: string | null;
  error: string | null;
  expiresAt: string | null;
}

export interface DeviceOwnershipHistoryItem {
  id: string;
  event_type: string;
  previous_owner_id: string | null;
  new_owner_id: string | null;
  created_at: string;
}
