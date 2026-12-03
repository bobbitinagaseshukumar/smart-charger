export interface BleDiscoveredPeripheral {
  id: string;
  name: string;
  localName: string | null;
  rssi: number | null;
  serviceUuids: string[];
  manufacturerDataHex: string | null;
  publicDeviceIdHint: string | null;
  discoveredAtMs: number;
}

export interface BleDeviceInfoPayload {
  deviceIdentifier: string;
  model: string;
  hardwareRevision: string;
  firmwareVersion: string;
  protocolVersion: number;
  maxMtuBytes: number;
}
