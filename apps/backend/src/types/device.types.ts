export interface DeviceRecord {
  id: string;
  owner_id: string | null;
  device_identifier: string;
  device_name: string;
  device_model: string;
  hardware_revision: string | null;
  firmware_version: string | null;
  device_status: string;
  connection_type: string;
  connection_status: string;
  relay_state: string;
  last_state_seq: number;
  last_seen_at: string | null;
  registered_at: string;
  updated_at: string;
}
