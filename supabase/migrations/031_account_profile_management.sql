-- 031_account_profile_management.sql
-- Extends user profile & preference fields, authentic session metadata ledger,
-- auth email change synchronization, and email notification event constraints.

-- 1. Extend public.profiles with photo storage path, UX preferences, and last login timestamp
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS avatar_storage_path TEXT,
  ADD COLUMN IF NOT EXISTS language TEXT NOT NULL DEFAULT 'en'
    CHECK (language IN ('en', 'es', 'hi', 'fr', 'de')),
  ADD COLUMN IF NOT EXISTS theme_preference TEXT NOT NULL DEFAULT 'system'
    CHECK (theme_preference IN ('light', 'dark', 'system')),
  ADD COLUMN IF NOT EXISTS date_format TEXT NOT NULL DEFAULT 'YYYY-MM-DD'
    CHECK (date_format IN ('YYYY-MM-DD', 'MM/DD/YYYY', 'DD/MM/YYYY')),
  ADD COLUMN IF NOT EXISTS time_format TEXT NOT NULL DEFAULT '24h'
    CHECK (time_format IN ('12h', '24h')),
  ADD COLUMN IF NOT EXISTS default_dashboard_view TEXT NOT NULL DEFAULT 'overview'
    CHECK (default_dashboard_view IN ('overview', 'devices', 'control', 'automation', 'history')),
  ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;

-- 2. Authentic user session ledger linked to Supabase Auth sessions
CREATE TABLE IF NOT EXISTS public.user_auth_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  auth_session_id TEXT,
  device_type TEXT NOT NULL DEFAULT 'Desktop'
    CHECK (device_type IN ('Desktop', 'Mobile', 'Tablet', 'Unknown')),
  browser_or_platform TEXT NOT NULL DEFAULT 'Web Client'
    CHECK (char_length(trim(browser_or_platform)) BETWEEN 1 AND 120),
  login_method TEXT NOT NULL DEFAULT 'password'
    CHECK (login_method IN ('password', 'google', 'refresh', 'api')),
  approximate_location TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_user_auth_sessions_user_active
  ON public.user_auth_sessions (user_id, last_active_at DESC)
  WHERE revoked_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_auth_sessions_unique_jwt_sid
  ON public.user_auth_sessions (user_id, auth_session_id)
  WHERE auth_session_id IS NOT NULL;

ALTER TABLE public.user_auth_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_auth_sessions_select_own ON public.user_auth_sessions;
CREATE POLICY user_auth_sessions_select_own ON public.user_auth_sessions
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS user_auth_sessions_delete_own ON public.user_auth_sessions;
CREATE POLICY user_auth_sessions_delete_own ON public.user_auth_sessions
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

GRANT SELECT, DELETE ON TABLE public.user_auth_sessions TO authenticated;
GRANT ALL ON TABLE public.user_auth_sessions TO service_role;

-- 3. Synchronize verified Supabase Auth email updates into public.profiles automatically
-- Only fires AFTER auth.users.email actually updates (after Supabase confirmation completes).
CREATE OR REPLACE FUNCTION public.sync_auth_user_email_to_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.email IS DISTINCT FROM OLD.email AND NEW.email IS NOT NULL THEN
    UPDATE public.profiles
    SET email = NEW.email,
        updated_at = now()
    WHERE id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_email_updated ON auth.users;
CREATE TRIGGER on_auth_user_email_updated
  AFTER UPDATE OF email ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_auth_user_email_to_profile();

-- 4. Allow email change notification types in public.notifications constraint
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_notification_type_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_notification_type_check
  CHECK (
    notification_type IN (
      'charging_started',
      'charging_stopped',
      'target_reached',
      'duration_expired',
      'charging_interrupted',
      'charging_command_failed',
      'automation_enabled',
      'automation_disabled',
      'threshold_updated',
      'schedule_started',
      'schedule_ended',
      'override_activated',
      'override_expired',
      'automation_sync_failed',
      'device_connected',
      'device_disconnected',
      'device_offline',
      'device_online',
      'device_reconnected',
      'firmware_updated',
      'config_synchronized',
      'pairing_success',
      'pairing_failure',
      'overtemperature_warning',
      'controller_fault',
      'safety_lock_activated',
      'output_protection_disabled',
      'unexpected_switch_state',
      'device_recovery',
      'device_error',
      'security_alert',
      'welcome_email',
      'account_registration_confirmed',
      'email_verification',
      'password_reset_requested',
      'password_reset_otp',
      'password_changed',
      'email_change_requested',
      'email_changed',
      'new_login_detected',
      'unrecognized_device_login',
      'account_security_warning',
      'device_ownership_changed',
      'account_deletion_confirmed',
      'device_paired',
      'pairing_request_received',
      'device_offline_extended',
      'device_registered',
      'device_removed',
      'device_configuration_changed',
      'firmware_update_available',
      'firmware_update_failed',
      'min_threshold_reached',
      'max_threshold_reached',
      'manual_charging_started',
      'manual_charging_stopped',
      'scheduled_charging_started',
      'scheduled_charging_completed',
      'charging_duration_completed',
      'charging_session_summary',
      'battery_telemetry_unavailable',
      'battery_telemetry_stale',
      'battery_telemetry_sync_failed',
      'device_safety_cutoff',
      'overvoltage_warning',
      'undervoltage_warning',
      'high_current_warning',
      'daily_charging_summary',
      'monthly_charging_report'
    )
  );

NOTIFY pgrst, 'reload schema';
