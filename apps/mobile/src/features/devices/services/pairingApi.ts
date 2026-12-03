import type { ApiResult, ParsedQrPayload, SmartSwitchDevice } from '@smart-switch/shared-types';
import { mobileServices } from '../../../services/mobileServices';

export const pairingApi = {
  validateQr(rawPayload: string): Promise<ApiResult<ParsedQrPayload>> {
    return mobileServices.http.request('/api/pairing/validate-qr', {
      method: 'POST',
      body: { raw_qr_payload: rawPayload },
    });
  },

  createSession(input: {
    device_identifier: string;
    claim_code: string;
    pairing_method: 'qr' | 'ble' | 'manual' | 'wifi_provisioning';
  }): Promise<
    ApiResult<{
      session: {
        id: string;
        device_id: string;
        pairing_status: string;
        expires_at: string;
      };
      ble_challenge_token: string;
    }>
  > {
    return mobileServices.http.request('/api/pairing/sessions', {
      method: 'POST',
      body: input,
    });
  },

  verifyBle(sessionId: string, deviceProof: string): Promise<ApiResult<{ pairing_status: string }>> {
    return mobileServices.http.request(`/api/pairing/sessions/${encodeURIComponent(sessionId)}/ble-verify`, {
      method: 'POST',
      body: { device_proof: deviceProof },
    });
  },

  reportWifiStatus(
    sessionId: string,
    report: {
      status: 'wifi_provisioning' | 'connected' | 'invalid_credentials' | 'network_timeout' | 'failed';
      wifi_provisioning_ref?: string;
      connection_type?: 'wifi' | 'both';
      error_reason?: string;
    }
  ): Promise<ApiResult<{ pairingStatus: string; userMessage: string }>> {
    return mobileServices.http.request(`/api/pairing/sessions/${encodeURIComponent(sessionId)}/wifi-status`, {
      method: 'POST',
      body: report,
    });
  },

  completeSession(
    sessionId: string,
    payload: { device_proof: string; device_name?: string; wifi_provisioning_ref?: string }
  ): Promise<ApiResult<{ pairingStatus: string; device: SmartSwitchDevice }>> {
    return mobileServices.http.request(`/api/pairing/sessions/${encodeURIComponent(sessionId)}/complete`, {
      method: 'POST',
      body: payload,
    });
  },

  cancelSession(sessionId: string): Promise<ApiResult<{ id: string; pairing_status: string }>> {
    return mobileServices.http.request(`/api/pairing/sessions/${encodeURIComponent(sessionId)}/cancel`, {
      method: 'POST',
    });
  },
};
