export type BleErrorCode =
  | 'BLUETOOTH_UNAVAILABLE'
  | 'PERMISSION_DENIED'
  | 'SCAN_FAILED'
  | 'DEVICE_NOT_FOUND'
  | 'CONNECTION_TIMEOUT'
  | 'AUTHENTICATION_FAILED'
  | 'UNSUPPORTED_PROTOCOL'
  | 'INVALID_PACKET'
  | 'COMMAND_REJECTED'
  | 'COMMAND_TIMEOUT'
  | 'DEVICE_FAULT'
  | 'DISCONNECTED'
  | 'SYNCHRONIZATION_FAILED';

export class BleModuleError extends Error {
  public readonly code: BleErrorCode;
  public readonly recoverable: boolean;

  constructor(code: BleErrorCode, message: string, recoverable = true) {
    super(message);
    this.code = code;
    this.recoverable = recoverable;
    this.name = 'BleModuleError';
  }
}

export type BleSessionLifecycleState =
  | 'BLUETOOTH_DISABLED'
  | 'PERMISSION_DENIED'
  | 'IDLE'
  | 'SCANNING'
  | 'NO_DEVICES_FOUND'
  | 'DEVICE_DISCOVERED'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'AUTHENTICATION_REQUIRED'
  | 'AUTHENTICATING'
  | 'AUTHENTICATED'
  | 'SYNCHRONIZING'
  | 'READY'
  | 'DISCONNECTING'
  | 'DISCONNECTED'
  | 'CONNECTION_FAILED'
  | 'AUTHENTICATION_FAILED'
  | 'HARDWARE_FAULT';
