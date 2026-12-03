-- 032_device_management_and_rooms.sql
-- Adds device rooms, custom device groups, device network/connectivity metadata,
-- cancelled command status, and user_action device event source.

-- 1. User-owned Rooms table (one room per device; deleting a room unassigns devices without deleting them)
CREATE TABLE IF NOT EXISTS public.device_rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 60),
  icon TEXT NOT NULL DEFAULT 'home' CHECK (char_length(trim(icon)) BETWEEN 1 AND 32),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_device_rooms_unique_owner_name
  ON public.device_rooms (owner_id, lower(trim(name)));

ALTER TABLE public.device_rooms ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS device_rooms_all_own ON public.device_rooms;
CREATE POLICY device_rooms_all_own ON public.device_rooms
  FOR ALL TO authenticated
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);

DROP TRIGGER IF EXISTS trg_device_rooms_updated_at ON public.device_rooms;
CREATE TRIGGER trg_device_rooms_updated_at
  BEFORE UPDATE ON public.device_rooms
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 2. Custom Device Groups & Memberships (supports flexible user-defined collections)
CREATE TABLE IF NOT EXISTS public.device_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 60),
  description TEXT CHECK (description IS NULL OR char_length(trim(description)) <= 200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_device_groups_unique_owner_name
  ON public.device_groups (owner_id, lower(trim(name)));

ALTER TABLE public.device_groups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS device_groups_all_own ON public.device_groups;
CREATE POLICY device_groups_all_own ON public.device_groups
  FOR ALL TO authenticated
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);

DROP TRIGGER IF EXISTS trg_device_groups_updated_at ON public.device_groups;
CREATE TRIGGER trg_device_groups_updated_at
  BEFORE UPDATE ON public.device_groups
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.device_group_memberships (
  group_id UUID NOT NULL REFERENCES public.device_groups(id) ON DELETE CASCADE,
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, device_id)
);

CREATE INDEX IF NOT EXISTS idx_device_group_memberships_device
  ON public.device_group_memberships (device_id);

ALTER TABLE public.device_group_memberships ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS device_group_memberships_all_own ON public.device_group_memberships;
CREATE POLICY device_group_memberships_all_own ON public.device_group_memberships
  FOR ALL TO authenticated
  USING (
    auth.uid() = owner_id
    AND EXISTS (SELECT 1 FROM public.device_groups g WHERE g.id = group_id AND g.owner_id = auth.uid())
    AND EXISTS (SELECT 1 FROM public.devices d WHERE d.id = device_id AND d.owner_id = auth.uid())
  )
  WITH CHECK (
    auth.uid() = owner_id
    AND EXISTS (SELECT 1 FROM public.device_groups g WHERE g.id = group_id AND g.owner_id = auth.uid())
    AND EXISTS (SELECT 1 FROM public.devices d WHERE d.id = device_id AND d.owner_id = auth.uid())
  );

-- 3. Extend public.devices with room link & non-secret connectivity diagnostics
-- Strictly never stores Wi-Fi passwords.
ALTER TABLE public.devices
  ADD COLUMN IF NOT EXISTS room_id UUID REFERENCES public.device_rooms(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS wifi_ssid TEXT CHECK (wifi_ssid IS NULL OR char_length(trim(wifi_ssid)) BETWEEN 1 AND 64),
  ADD COLUMN IF NOT EXISTS bluetooth_state TEXT NOT NULL DEFAULT 'disconnected'
    CHECK (bluetooth_state IN ('connected', 'disconnected', 'pairing', 'unavailable')),
  ADD COLUMN IF NOT EXISTS wifi_state TEXT NOT NULL DEFAULT 'disconnected'
    CHECK (wifi_state IN ('connected', 'connecting', 'disconnected', 'error')),
  ADD COLUMN IF NOT EXISTS cloud_state TEXT NOT NULL DEFAULT 'disconnected'
    CHECK (cloud_state IN ('connected', 'reconnecting', 'disconnected', 'error')),
  ADD COLUMN IF NOT EXISTS last_error_message TEXT,
  ADD COLUMN IF NOT EXISTS last_error_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_devices_owner_room
  ON public.devices (owner_id, room_id)
  WHERE deleted_at IS NULL;

-- 4. Support CANCELLED command status and user_action device activity events
ALTER TABLE public.device_commands
  DROP CONSTRAINT IF EXISTS device_commands_command_status_check;

ALTER TABLE public.device_commands
  ADD CONSTRAINT device_commands_command_status_check
  CHECK (command_status IN ('PENDING', 'SENT', 'ACKNOWLEDGED', 'EXECUTED', 'EXPIRED', 'FAILED', 'REJECTED', 'CANCELLED'));

ALTER TABLE public.device_events
  DROP CONSTRAINT IF EXISTS device_events_event_source_check;

ALTER TABLE public.device_events
  ADD CONSTRAINT device_events_event_source_check
  CHECK (event_source IN ('hardware', 'ble', 'cloud_gateway', 'backend_rule_engine', 'user_action', 'system'));

-- 5. Grants
GRANT ALL ON TABLE public.device_rooms, public.device_groups, public.device_group_memberships TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.device_rooms, public.device_groups, public.device_group_memberships TO authenticated;

NOTIFY pgrst, 'reload schema';
