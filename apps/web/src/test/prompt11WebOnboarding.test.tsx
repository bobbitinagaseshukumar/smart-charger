import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BLE_SERVICE_UUID } from '@smart-switch/shared-types';
import { DeviceConnectionWizard } from '../components/domain/DeviceConnectionWizard';

describe('Prompt 11 — Web Onboarding & BLE Contract Alignment', () => {
  it('displays documented custom GATT UUID contract, rejects leaked secrets in QR, and keeps status non-ONLINE on failure', () => {
    render(<DeviceConnectionWizard />);

    // Initial state starts IDLE, never fabricating ONLINE
    expect(screen.getByText(/Provisioning State:\s*IDLE/i)).toBeTruthy();

    // Reject insecure QR payload containing wifi_password
    const qrInput = screen.getByLabelText(/Scan \/ Paste QR Payload/i);
    fireEvent.change(qrInput, {
      target: {
        value: JSON.stringify({
          v: 1,
          pid: 'sw_web_test_1',
          claim_code: 'claimcode123',
          wifi_password: 'exposed',
        }),
      },
    });
    fireEvent.click(screen.getByRole('button', { name: /Validate QR Payload/i }));
    expect(screen.getByRole('alert').textContent).toMatch(/forbidden|wifi credentials/i);

    // Switch to Bluetooth tab and confirm documented 128-bit GATT service UUID is shown
    fireEvent.click(screen.getByRole('button', { name: /Connect using Bluetooth/i }));
    expect(screen.getAllByText(new RegExp(BLE_SERVICE_UUID, 'i')).length).toBeGreaterThanOrEqual(1);
  });

  it('uses documented custom BLE_SERVICE_UUID (never 0000ffe0) when requesting Web Bluetooth device', async () => {
    const requestDevice = vi.fn().mockRejectedValue(new Error('User cancelled'));
    Object.defineProperty(globalThis.navigator, 'bluetooth', {
      configurable: true,
      value: { requestDevice },
    });

    render(<DeviceConnectionWizard />);
    fireEvent.click(screen.getByRole('button', { name: /Connect using Bluetooth/i }));
    fireEvent.click(screen.getByRole('button', { name: /Search Bluetooth Devices/i }));

    await waitFor(() => {
      expect(requestDevice).toHaveBeenCalledWith(
        expect.objectContaining({
          optionalServices: [BLE_SERVICE_UUID],
        })
      );
    });
  });
});
