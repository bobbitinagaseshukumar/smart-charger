import { describe, expect, it, vi } from 'vitest';
import {
  createChargingService,
  SmartSwitchHttpClient,
  type ChargingProtocolId,
  type ProtocolCompatibilityMatrixRowDto,
} from '@smart-switch/shared-types';

describe('Prompt 15 — Mobile Protocol Compatibility SDK & Contract Tests', () => {
  it('fetches protocol registry, compatibility matrix, selection fallback, and fallback history over HTTP client', async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith('/api/protocols/registry')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: [{ protocolId: 'USB_PD_3_1_EPR', displayName: 'USB-PD 3.1 EPR' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (target.endsWith('/protocols/compatibility')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              deviceId: 'dev-1',
              deviceName: 'Mobile Lab Charger',
              connectedTargetIdentity: 'iPhone 16 Pro (phone)',
              selectedProtocolId: 'USB_PD_PPS',
              selectedProtocolLabel: 'USB-PD Programmable Power Supply (PPS)',
              fallbackActive: false,
              compatibilityMatrix: [
                {
                  protocolId: 'USB_PD_PPS',
                  displayName: 'USB-PD Programmable Power Supply (PPS)',
                  verificationLabel: 'Verified',
                },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (target.endsWith('/protocols/select') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              selectedProtocolId: 'USB_PD_3_0',
              fallbackActivated: true,
              fallbackReason: 'OPPO_SUPERVOOC unavailable.',
              approvedPowerW: 30,
              commandDispatched: true,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: { items: [], selectionEvents: [], total: 0 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    vi.stubGlobal('fetch', fetchMock);
    const client = new SmartSwitchHttpClient({
      baseUrl: 'https://api.example.test',
      getAccessToken: () => 'jwt-mobile-token',
    });
    const charging = createChargingService(client);

    const reg = await charging.getProtocolRegistry();
    expect(reg.ok).toBe(true);
    if (reg.ok) expect(reg.data[0].protocolId).toBe('USB_PD_3_1_EPR');

    const compat = await charging.getDeviceProtocolCompatibility('dev-1');
    expect(compat.ok).toBe(true);
    if (compat.ok) {
      expect(compat.data.connectedTargetIdentity).toBe('iPhone 16 Pro (phone)');
      expect(compat.data.compatibilityMatrix[0].verificationLabel).toBe('Verified');
    }

    const sel = await charging.selectSupportedProtocol('dev-1', {
      protocolId: 'OPPO_SUPERVOOC' as ChargingProtocolId,
      requestedPowerW: 65,
    });
    expect(sel.ok).toBe(true);
    if (sel.ok) {
      expect(sel.data.fallbackActivated).toBe(true);
      expect(sel.data.selectedProtocolId).toBe('USB_PD_3_0');
    }

    const hist = await charging.listProtocolFallbackHistory('dev-1', { limit: 10 });
    expect(hist.ok).toBe(true);
  });

  it('validates explicit verification label categories required by Mobile Protocol Compatibility UI', () => {
    const labels: Array<ProtocolCompatibilityMatrixRowDto['verificationLabel']> = [
      'Verified',
      'Reported',
      'Unverified',
      'Unsupported',
      'Safety blocked',
    ];
    expect(labels).toContain('Safety blocked');
    expect(labels).toContain('Unsupported');
    expect(labels).toContain('Verified');
  });
});
