import { BleModuleError } from '../types/ble.types';
import { computeBleHmacHex, createRandomNonceHex } from './secure-message.service';
import { sessionKeyService, type StoredBleSession } from './session-key.service';

export interface BleChallengePayload {
  deviceIdentifier: string;
  challengeNonce: string;
}

export const bleAuthenticationService = {
  buildChallengeResponse(input: {
    deviceIdentifier: string;
    challengeNonce: string;
    pairingSessionSecretHex: string;
  }): { responseHmac: string; clientNonce: string } {
    if (!input.challengeNonce || !input.pairingSessionSecretHex) {
      throw new BleModuleError(
        'AUTHENTICATION_FAILED',
        'Challenge nonce and pairing secret are required for BLE authentication.'
      );
    }
    const clientNonce = createRandomNonceHex(12);
    const responseHmac = computeBleHmacHex(
      input.pairingSessionSecretHex,
      `${input.deviceIdentifier}:${input.challengeNonce}:${clientNonce}`
    );
    return { responseHmac, clientNonce };
  },

  async establishAuthenticatedSession(input: {
    deviceIdentifier: string;
    challengeNonce: string;
    pairingSessionSecretHex: string;
    nowMs?: number;
  }): Promise<StoredBleSession> {
    const derivedKey = computeBleHmacHex(
      input.pairingSessionSecretHex,
      `session:${input.deviceIdentifier}:${input.challengeNonce}`
    );
    const session = sessionKeyService.createSessionRecord(
      input.deviceIdentifier,
      derivedKey,
      input.nowMs
    );
    await sessionKeyService.saveSession(session);
    return session;
  },

  async requireActiveSession(
    deviceIdentifier: string,
    nowMs?: number
  ): Promise<StoredBleSession> {
    const session = await sessionKeyService.getValidSession(deviceIdentifier, nowMs);
    if (!session) {
      throw new BleModuleError(
        'AUTHENTICATION_FAILED',
        'BLE session is missing or expired. Reauthenticate with the device before sending commands.'
      );
    }
    return session;
  },

  async terminateSession(deviceIdentifier: string): Promise<void> {
    await sessionKeyService.clearSession(deviceIdentifier);
  },
};
