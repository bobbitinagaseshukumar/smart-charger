-- 027_monitoring_rls_and_indexes.sql
-- Row Level Security policies and performance indexes for Prompt 9 monitoring & analytics tables.

ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_device_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_delivery_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_faults ENABLE ROW LEVEL SECURITY;

-- 1. notification_preferences: strictly user-owned
CREATE POLICY notification_prefs_select_own ON public.notification_preferences
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY notification_prefs_insert_own ON public.notification_preferences
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY notification_prefs_update_own ON public.notification_preferences
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 2. push_device_tokens: user-owned token management
CREATE POLICY push_tokens_all_own ON public.push_device_tokens
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 3. notification_delivery_attempts: read-only audit for notification owner
CREATE POLICY delivery_attempts_select_own ON public.notification_delivery_attempts
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.notifications n
      WHERE n.id = notification_id AND n.user_id = auth.uid()
    )
  );

-- 4. device_faults: read-only for owning device owner
CREATE POLICY device_faults_select_own ON public.device_faults
  FOR SELECT TO authenticated
  USING (
    auth.uid() = owner_id
    AND EXISTS (
      SELECT 1 FROM public.devices d
      WHERE d.id = device_id AND d.owner_id = auth.uid()
    )
  );

-- 5. Performance indexes avoiding full table scans across growing telemetry & analytics queries
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread_created
  ON public.notifications (user_id, is_read, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_category_created
  ON public.notifications (user_id, category, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_delivery_attempts_retry
  ON public.notification_delivery_attempts (status, next_retry_at)
  WHERE status = 'FAILED';

CREATE INDEX IF NOT EXISTS idx_charging_sessions_owner_device_started
  ON public.charging_sessions (owner_id, device_id, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_charging_sessions_status
  ON public.charging_sessions (device_id, session_status, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_device_telemetry_device_reported
  ON public.device_telemetry (device_id, reported_at DESC);

CREATE INDEX IF NOT EXISTS idx_device_faults_device_status_detected
  ON public.device_faults (device_id, status, detected_at DESC);
