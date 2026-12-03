import type { ApiResult, SmartSwitchDevice } from '@smart-switch/shared-types';
import { mobileServices } from '../../../services/mobileServices';
import type { DeviceOwnershipHistoryItem } from '../types/deviceOnboarding';

export const deviceApi = {
  searchDevices(filters: {
    q?: string;
    connectionStatus?: string;
    provisioningStatus?: string;
  }): Promise<ApiResult<SmartSwitchDevice[]>> {
    const qs = new URLSearchParams();
    if (filters.q) qs.set('q', filters.q);
    if (filters.connectionStatus) qs.set('connection_status', filters.connectionStatus);
    if (filters.provisioningStatus) qs.set('provisioning_status', filters.provisioningStatus);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return mobileServices.http.request<SmartSwitchDevice[]>(`/api/devices${suffix}`);
  },

  getPairingHistory(deviceId: string): Promise<
    ApiResult<{
      pairingSessions: Array<{
        id: string;
        pairing_method: string;
        pairing_status: string;
        created_at: string;
        completed_at: string | null;
      }>;
      ownershipEvents: DeviceOwnershipHistoryItem[];
    }>
  > {
    return mobileServices.http.request(`/api/devices/${encodeURIComponent(deviceId)}/pairing-history`);
  },

  transferOwnership(
    deviceId: string,
    payload: { target_owner_email: string; device_proof: string }
  ): Promise<ApiResult<{ transferred: boolean; credentialsRotated: boolean }>> {
    return mobileServices.http.request(
      `/api/devices/${encodeURIComponent(deviceId)}/transfer-ownership`,
      { method: 'POST', body: payload }
    );
  },

  revokeAccess(deviceId: string): Promise<ApiResult<{ revoked: boolean; provisioningStatus: string }>> {
    return mobileServices.http.request(`/api/devices/${encodeURIComponent(deviceId)}/revoke`, {
      method: 'POST',
    });
  },
};
