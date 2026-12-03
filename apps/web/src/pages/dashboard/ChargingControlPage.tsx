import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import type { CommandLifecycleStatus } from '@smart-switch/shared-types';
import {
  AppHeader,
  BatteryPercentageCard,
  ChargingStatusCard,
  EmptyState,
} from '../../components';
import { useDashboard } from '../../context/DashboardContext';
import { webServices } from '../../services/webServices';

export const ChargingControlPage: React.FC = () => {
  const { devices, selectedDevice, selectDevice, refreshOverview } = useDashboard();
  const [commandStatus, setCommandStatus] = useState<CommandLifecycleStatus>('IDLE');
  const [commandMessage, setCommandMessage] = useState<string | null>(null);

  const sendCommand = async (commandType: 'POWER_ON' | 'POWER_OFF' | 'SET_MODE') => {
    if (!selectedDevice) return;
    setCommandStatus('SENDING');
    setCommandMessage('Dispatching command to backend gateway — awaiting device confirmation...');

    const res = await webServices.charging.issueCommand({
      deviceId: selectedDevice.id,
      commandType,
      mode: commandType === 'SET_MODE' ? 'AUTO_SOC' : undefined,
    });

    if (res.ok) {
      setCommandStatus(res.data.status);
      setCommandMessage(res.data.message);
      await refreshOverview();
    } else {
      setCommandStatus('FAILED');
      setCommandMessage(res.error.message);
    }
  };

  return (
    <div>
      <AppHeader
        title="Charging Control"
        subtitle="Issue authenticated ON, OFF, and AUTO commands. States update only after hardware confirmation."
      />

      {devices.length === 0 ? (
        <EmptyState
          title="No device selected"
          description="Register a SMART SWITCH controller before issuing charging commands."
          action={
            <Link to="/app/devices/add" className="btn btn-primary btn-sm">
              Add Device
            </Link>
          }
        />
      ) : (
        <div style={{ display: 'grid', gap: 20 }}>
          <div className="card" style={{ maxWidth: 420 }}>
            <label htmlFor="control-device-select" className="field-label">
              Target Device
            </label>
            <select
              id="control-device-select"
              className="select"
              value={selectedDevice?.id ?? ''}
              onChange={(e) => selectDevice(e.target.value)}
            >
              {devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.publicDeviceId})
                </option>
              ))}
            </select>
          </div>

          <div className="grid-2">
            <ChargingStatusCard
              device={selectedDevice}
              commandStatus={commandStatus}
              commandMessage={commandMessage}
              onPowerOn={() => void sendCommand('POWER_ON')}
              onPowerOff={() => void sendCommand('POWER_OFF')}
              onSetAuto={() => void sendCommand('SET_MODE')}
            />
            <BatteryPercentageCard
              telemetry={null}
              hardwareRelayState={selectedDevice?.relayState ?? 'UNKNOWN'}
            />
          </div>
        </div>
      )}
    </div>
  );
};
