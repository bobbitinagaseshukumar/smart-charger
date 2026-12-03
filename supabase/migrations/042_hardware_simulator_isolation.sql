-- 042_hardware_simulator_isolation.sql
-- Completely isolated virtual SMART SWITCH hardware simulator environment.
-- Simulator data is strictly separated from production devices, telemetry, sessions, faults, and notifications.

CREATE TABLE IF NOT EXISTS public.simulator_virtual_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  virtual_device_code TEXT NOT NULL UNIQUE CHECK (virtual_device_code ~ '^sim_[a-zA-Z0-9_-]{3,48}$'),
  device_name TEXT NOT NULL CHECK (char_length(trim(device_name)) BETWEEN 1 AND 80),
  hardware_model TEXT NOT NULL DEFAULT 'SS-SIM-ESP32-V1',
  hardware_revision TEXT NOT NULL DEFAULT 'rev-sim-a',
  simulated_firmware_version TEXT NOT NULL DEFAULT '1.0.0',
  bootloader_version TEXT NOT NULL DEFAULT '1.1.0',
  ota_supported BOOLEAN NOT NULL DEFAULT true,
  rollback_supported BOOLEAN NOT NULL DEFAULT true,
  is_simulated BOOLEAN NOT NULL DEFAULT true CHECK (is_simulated = true),
  simulation_status TEXT NOT NULL DEFAULT 'stopped' CHECK (simulation_status IN ('running', 'paused', 'stopped')),
  connection_status TEXT NOT NULL DEFAULT 'online' CHECK (connection_status IN ('online', 'offline', 'reconnecting')),
  ble_connected BOOLEAN NOT NULL DEFAULT true,
  wifi_connected BOOLEAN NOT NULL DEFAULT true,
  cloud_connected BOOLEAN NOT NULL DEFAULT true,
  internet_available BOOLEAN NOT NULL DEFAULT true,
  backend_available BOOLEAN NOT NULL DEFAULT true,
  websocket_connected BOOLEAN NOT NULL DEFAULT true,
  charging_state TEXT NOT NULL DEFAULT 'OFF' CHECK (charging_state IN ('ON', 'OFF', 'FAULT')),
  automation_mode TEXT NOT NULL DEFAULT 'AUTO_SOC' CHECK (automation_mode IN ('AUTO_SOC', 'MANUAL_ON', 'MANUAL_OFF', 'SCHEDULE', 'DURATION', 'PAUSED')),
  start_percentage INTEGER NOT NULL DEFAULT 20 CHECK (start_percentage BETWEEN 0 AND 99),
  stop_percentage INTEGER NOT NULL DEFAULT 80 CHECK (stop_percentage BETWEEN 1 AND 100),
  simulated_battery_pct NUMERIC(5,2) NOT NULL DEFAULT 50.00,
  battery_min_pct INTEGER NOT NULL DEFAULT 0 CHECK (battery_min_pct BETWEEN 0 AND 100),
  battery_max_pct INTEGER NOT NULL DEFAULT 100 CHECK (battery_max_pct BETWEEN 0 AND 100),
  battery_increase_rate_per_min NUMERIC(5,2) NOT NULL DEFAULT 2.00 CHECK (battery_increase_rate_per_min >= 0),
  battery_decrease_rate_per_min NUMERIC(5,2) NOT NULL DEFAULT 0.50 CHECK (battery_decrease_rate_per_min >= 0),
  telemetry_interval_sec INTEGER NOT NULL DEFAULT 30 CHECK (telemetry_interval_sec BETWEEN 1 AND 3600),
  telemetry_scenario TEXT NOT NULL DEFAULT 'normal'
    CHECK (telemetry_scenario IN ('normal', 'increasing', 'decreasing', 'at_threshold', 'unavailable', 'stale', 'sudden_change', 'invalid', 'interrupted', 'spike', 'high_temp', 'overcurrent', 'missing_electrical')),
  usb_voltage_v NUMERIC(6,2) DEFAULT 5.05,
  usb_current_a NUMERIC(6,2) DEFAULT 0.00,
  power_w NUMERIC(8,2) DEFAULT 0.00,
  energy_wh NUMERIC(10,3) DEFAULT 0.000,
  temperature_c NUMERIC(5,2) DEFAULT 31.50,
  device_health TEXT NOT NULL DEFAULT 'healthy' CHECK (device_health IN ('healthy', 'degraded', 'fault', 'offline')),
  active_fault_code TEXT,
  safety_locked BOOLEAN NOT NULL DEFAULT false,
  automation_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  connectivity_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  simulated_clock_ms BIGINT NOT NULL DEFAULT 1796315000000,
  clock_paused BOOLEAN NOT NULL DEFAULT false,
  simulation_runtime_sec INTEGER NOT NULL DEFAULT 0 CHECK (simulation_runtime_sec >= 0),
  last_telemetry_at TIMESTAMPTZ,
  last_communication_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.simulator_telemetry_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  virtual_device_id UUID NOT NULL REFERENCES public.simulator_virtual_devices(id) ON DELETE CASCADE,
  is_simulated BOOLEAN NOT NULL DEFAULT true CHECK (is_simulated = true),
  source TEXT NOT NULL DEFAULT 'simulator' CHECK (source = 'simulator'),
  scenario TEXT NOT NULL DEFAULT 'normal',
  battery_pct NUMERIC(6,2),
  usb_voltage_v NUMERIC(8,2),
  usb_current_a NUMERIC(8,2),
  power_w NUMERIC(10,2),
  energy_wh NUMERIC(12,3),
  temperature_c NUMERIC(6,2),
  charging_state TEXT NOT NULL,
  telemetry_valid BOOLEAN NOT NULL DEFAULT true,
  simulated_timestamp TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.simulator_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  virtual_device_id UUID NOT NULL REFERENCES public.simulator_virtual_devices(id) ON DELETE CASCADE,
  is_simulated BOOLEAN NOT NULL DEFAULT true CHECK (is_simulated = true),
  source TEXT NOT NULL DEFAULT 'simulator' CHECK (source = 'simulator'),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'interrupted', 'fault_aborted')),
  automation_mode TEXT NOT NULL,
  start_battery_pct NUMERIC(6,2),
  end_battery_pct NUMERIC(6,2),
  duration_seconds INTEGER NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
  simulated_energy_wh NUMERIC(12,3) NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.simulator_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  virtual_device_id UUID NOT NULL REFERENCES public.simulator_virtual_devices(id) ON DELETE CASCADE,
  is_simulated BOOLEAN NOT NULL DEFAULT true CHECK (is_simulated = true),
  category TEXT NOT NULL CHECK (category IN ('lifecycle', 'command', 'telemetry', 'automation', 'connectivity', 'fault', 'firmware', 'notification_test', 'scenario')),
  event_type TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  simulated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.simulator_scenario_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  virtual_device_id UUID REFERENCES public.simulator_virtual_devices(id) ON DELETE CASCADE,
  scenario_key TEXT NOT NULL,
  scenario_name TEXT NOT NULL,
  is_simulated BOOLEAN NOT NULL DEFAULT true CHECK (is_simulated = true),
  passed BOOLEAN NOT NULL,
  steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  summary TEXT NOT NULL,
  executed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sim_telemetry_dev_time ON public.simulator_telemetry_logs(virtual_device_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sim_sessions_dev_start ON public.simulator_sessions(virtual_device_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_sim_events_dev_time ON public.simulator_events(virtual_device_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sim_scenarios_time ON public.simulator_scenario_runs(created_at DESC);

ALTER TABLE public.simulator_virtual_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.simulator_telemetry_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.simulator_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.simulator_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.simulator_scenario_runs ENABLE ROW LEVEL SECURITY;

-- Zero client access; strictly isolated backend Admin Portal access via service_role
REVOKE ALL ON TABLE public.simulator_virtual_devices FROM anon, authenticated;
REVOKE ALL ON TABLE public.simulator_telemetry_logs FROM anon, authenticated;
REVOKE ALL ON TABLE public.simulator_sessions FROM anon, authenticated;
REVOKE ALL ON TABLE public.simulator_events FROM anon, authenticated;
REVOKE ALL ON TABLE public.simulator_scenario_runs FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
