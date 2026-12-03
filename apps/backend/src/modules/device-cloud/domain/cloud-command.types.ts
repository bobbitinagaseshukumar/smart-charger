export type OfflineCommandPolicy = 'EXPIRE_IF_OFFLINE' | 'QUEUE_WITH_TTL';

export interface CloudCommandDeliveryOptions {
  deviceId: string;
  ownerId: string;
  commandType:
    | 'POWER_ON'
    | 'POWER_OFF'
    | 'SET_AUTO_MODE'
    | 'SET_CHARGING_RULE'
    | 'SET_SCHEDULE'
    | 'REQUEST_STATUS'
    | 'UPDATE_CONFIGURATION';
  payload: Record<string, unknown>;
  commandIdentifier?: string;
  ttlSeconds?: number;
}

/**
 * Enforces explicit safety policy:
 * - POWER_ON never remains queued for unexpected execution after offline reconnection.
 * - POWER_OFF and configuration/status commands may queue within explicit TTL.
 */
export function getOfflinePolicyForCommand(
  commandType: CloudCommandDeliveryOptions['commandType']
): OfflineCommandPolicy {
  if (commandType === 'POWER_ON') {
    return 'EXPIRE_IF_OFFLINE';
  }
  return 'QUEUE_WITH_TTL';
}
