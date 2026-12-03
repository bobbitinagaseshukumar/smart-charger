import { useState } from 'react';
import { parsePairingQrPayload } from '@smart-switch/shared-types';
import { pairingApi } from '../services/pairingApi';
import { deviceProvisioning } from '../services/deviceProvisioning';
import type { PairingProgressState } from '../types/deviceOnboarding';

const INITIAL_STATE: PairingProgressState = {
  sessionId: null,
  publicDeviceId: null,
  bleChallengeToken: null,
  step: 'IDLE',
  message: null,
  error: null,
  expiresAt: null,
};

export function useDeviceOnboarding() {
  const [state, setState] = useState<PairingProgressState>(INITIAL_STATE);

  const startFromQr = async (rawQr: string) => {
    const parsed = parsePairingQrPayload(rawQr);
    if (!parsed.ok) {
      setState({
        ...INITIAL_STATE,
        step: 'FAILED',
        error: parsed.error,
      });
      return { ok: false as const, error: parsed.error };
    }

    setState({
      ...INITIAL_STATE,
      publicDeviceId: parsed.payload.publicDeviceId,
      step: 'QR_VALIDATED',
      message: `Validated QR code for ${parsed.payload.publicDeviceId}. Creating pairing session...`,
    });

    const res = await pairingApi.createSession({
      device_identifier: parsed.payload.publicDeviceId,
      claim_code: parsed.payload.claimCode,
      pairing_method: 'qr',
    });

    if (!res.ok) {
      const msg =
        res.error.code === 'ALREADY_REGISTERED'
          ? 'This SMART SWITCH is already claimed. Factory reset hardware or ask the current owner to transfer ownership.'
          : res.error.message;
      setState((prev) => ({
        ...prev,
        step: 'FAILED',
        error: msg,
      }));
      return { ok: false as const, error: msg };
    }

    setState({
      sessionId: res.data.session.id,
      publicDeviceId: parsed.payload.publicDeviceId,
      bleChallengeToken: res.data.ble_challenge_token,
      step: 'SESSION_CREATED',
      message: 'Pairing session ready. Connect via Bluetooth to verify device identity.',
      error: null,
      expiresAt: res.data.session.expires_at,
    });

    return { ok: true as const, sessionId: res.data.session.id };
  };

  const cancel = async () => {
    await deviceProvisioning.abortAndCleanup(state.sessionId);
    setState({ ...INITIAL_STATE, step: 'CANCELLED', message: 'Pairing cancelled safely.' });
  };

  const reset = () => setState(INITIAL_STATE);

  return { state, setState, startFromQr, cancel, reset };
}
