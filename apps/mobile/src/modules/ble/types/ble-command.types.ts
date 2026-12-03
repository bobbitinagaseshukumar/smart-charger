export type BleMessageType =
  | 'DEVICE_INFO_REQUEST'
  | 'DEVICE_INFO_RESPONSE'
  | 'AUTH_CHALLENGE'
  | 'AUTH_RESPONSE'
  | 'DEVICE_STATUS_REQUEST'
  | 'DEVICE_STATUS_RESPONSE'
  | 'CHARGING_ON_REQUEST'
  | 'CHARGING_OFF_REQUEST'
  | 'CHARGING_STATE_RESPONSE'
  | 'AUTOMATION_CONFIG_UPDATE'
  | 'AUTOMATION_CONFIG_ACK'
  | 'TELEMETRY_UPDATE'
  | 'SAFETY_STATUS_UPDATE'
  | 'OTA_MANIFEST'
  | 'OTA_CHUNK'
  | 'OTA_FINALIZE'
  | 'OTA_STATUS_RESPONSE'
  | 'ERROR_RESPONSE'
  | 'HEARTBEAT';

export interface BleProtocolMessage<TPayload = Record<string, unknown>> {
  v: number;
  type: BleMessageType;
  cmdId: string;
  deviceId: string;
  cfgVer?: number;
  ts: number;
  nonce: string;
  payload: TPayload;
  crc32: string;
  hmac?: string;
}

export type BleCommandStep =
  | 'USER_REQUEST'
  | 'REQUEST_VALIDATION'
  | 'BLE_AUTHENTICATION'
  | 'COMMAND_TRANSMISSION'
  | 'CONTROLLER_ACKNOWLEDGEMENT'
  | 'CONTROLLER_EXECUTION'
  | 'PHYSICAL_STATE_CONFIRMATION'
  | 'UI_UPDATE'
  | 'FAILED';

export interface BleCommandResult {
  ok: boolean;
  step: BleCommandStep;
  commandId: string;
  confirmedRelayState?: 'ON' | 'OFF' | 'FAULT';
  appliedConfigVersion?: number;
  errorCode?: string;
  message: string;
}
