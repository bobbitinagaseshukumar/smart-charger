-- 017_rls_policies.sql
-- Mandatory Row Level Security (RLS) policies + Supabase Storage buckets and policies.

-- Enable RLS on ALL application tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_internal_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_pairing_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.charging_configurations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.charging_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_telemetry ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_commands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.charging_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.security_audit_logs ENABLE ROW LEVEL SECURITY;

-- 1. profiles: strictly self-access
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT TO authenticated
  USING (auth.uid() = id);

CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- 2. devices: owner-only access (active/non-deleted); claiming goes through backend service_role
CREATE POLICY devices_select_own ON public.devices
  FOR SELECT TO authenticated
  USING (auth.uid() = owner_id AND deleted_at IS NULL);

CREATE POLICY devices_update_own ON public.devices
  FOR UPDATE TO authenticated
  USING (auth.uid() = owner_id AND deleted_at IS NULL)
  WITH CHECK (auth.uid() = owner_id);

CREATE POLICY devices_delete_own ON public.devices
  FOR DELETE TO authenticated
  USING (auth.uid() = owner_id);

-- 3. device_internal_credentials: ZERO client policies (service_role only)

-- 4. device_pairing_sessions: users can view only their own pairing sessions
CREATE POLICY pairing_select_own ON public.device_pairing_sessions
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- 5. charging_configurations: owner + valid owned device check
CREATE POLICY configs_select_own ON public.charging_configurations
  FOR SELECT TO authenticated
  USING (
    auth.uid() = owner_id
    AND EXISTS (SELECT 1 FROM public.devices d WHERE d.id = device_id AND d.owner_id = auth.uid())
  );

CREATE POLICY configs_insert_own ON public.charging_configurations
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = owner_id
    AND EXISTS (SELECT 1 FROM public.devices d WHERE d.id = device_id AND d.owner_id = auth.uid())
  );

CREATE POLICY configs_update_own ON public.charging_configurations
  FOR UPDATE TO authenticated
  USING (auth.uid() = owner_id)
  WITH CHECK (
    auth.uid() = owner_id
    AND EXISTS (SELECT 1 FROM public.devices d WHERE d.id = device_id AND d.owner_id = auth.uid())
  );

-- 6. automation_rules
CREATE POLICY rules_all_own ON public.automation_rules
  FOR ALL TO authenticated
  USING (
    auth.uid() = owner_id
    AND EXISTS (SELECT 1 FROM public.devices d WHERE d.id = device_id AND d.owner_id = auth.uid())
  )
  WITH CHECK (
    auth.uid() = owner_id
    AND EXISTS (SELECT 1 FROM public.devices d WHERE d.id = device_id AND d.owner_id = auth.uid())
  );

-- 7. charging_schedules
CREATE POLICY schedules_all_own ON public.charging_schedules
  FOR ALL TO authenticated
  USING (
    auth.uid() = owner_id
    AND EXISTS (SELECT 1 FROM public.devices d WHERE d.id = device_id AND d.owner_id = auth.uid())
  )
  WITH CHECK (
    auth.uid() = owner_id
    AND EXISTS (SELECT 1 FROM public.devices d WHERE d.id = device_id AND d.owner_id = auth.uid())
  );

-- 8. device_telemetry: read-only for owning user; writes via backend/device service_role
CREATE POLICY telemetry_select_own ON public.device_telemetry
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.devices d WHERE d.id = device_id AND d.owner_id = auth.uid())
  );

-- 9. device_commands: user can inspect own commands; creation/status updates via backend service_role
CREATE POLICY commands_select_own ON public.device_commands
  FOR SELECT TO authenticated
  USING (
    auth.uid() = owner_id
    AND EXISTS (SELECT 1 FROM public.devices d WHERE d.id = device_id AND d.owner_id = auth.uid())
  );

-- 10. charging_sessions: read-only for device owner
CREATE POLICY sessions_select_own ON public.charging_sessions
  FOR SELECT TO authenticated
  USING (
    auth.uid() = owner_id
    AND EXISTS (SELECT 1 FROM public.devices d WHERE d.id = device_id AND d.owner_id = auth.uid())
  );

-- 11. notifications: user-isolated inbox
CREATE POLICY notifications_select_own ON public.notifications
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY notifications_update_own ON public.notifications
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY notifications_delete_own ON public.notifications
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- 12. device_events: read-only for owning user
CREATE POLICY device_events_select_own ON public.device_events
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.devices d WHERE d.id = device_id AND d.owner_id = auth.uid())
  );

-- 13. security_audit_logs: read-only for own user; immutable from client sessions
CREATE POLICY audit_logs_select_own ON public.security_audit_logs
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- 14. Supabase Storage Buckets & Policies (Private buckets only; zero secrets)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('avatars', 'avatars', false, 2097152, ARRAY['image/png', 'image/jpeg', 'image/webp']),
  ('device-docs', 'device-docs', false, 10485760, ARRAY['application/pdf', 'text/markdown', 'image/png']),
  ('support-attachments', 'support-attachments', false, 5242880, ARRAY['image/png', 'image/jpeg', 'application/pdf'])
ON CONFLICT (id) DO NOTHING;

CREATE POLICY storage_avatars_owner_all ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text)
  WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY storage_device_docs_read ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'device-docs');

CREATE POLICY storage_support_owner_all ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'support-attachments' AND (storage.foldername(name))[1] = auth.uid()::text)
  WITH CHECK (bucket_id = 'support-attachments' AND (storage.foldername(name))[1] = auth.uid()::text);
