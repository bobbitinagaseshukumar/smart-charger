-- 020_automation_engine_state.sql
-- Additive migration extending existing charging_configurations, charging_schedules,
-- and charging_sessions to support versioned controller synchronization, persisted
-- manual overrides, restart-safe duration deadlines, and one-time/idempotent schedules.

ALTER TABLE public.charging_configurations
  ADD COLUMN IF NOT EXISTS applied_version INTEGER NOT NULL DEFAULT 0 CHECK (applied_version >= 0),
  ADD COLUMN IF NOT EXISTS sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC'
    CHECK (sync_status IN ('PENDING_SYNC', 'SYNCHRONIZED', 'CONFLICT', 'FAILED')),
  ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS override_state TEXT
    CHECK (override_state IS NULL OR override_state IN ('ON', 'OFF')),
  ADD COLUMN IF NOT EXISTS override_policy TEXT
    CHECK (override_policy IS NULL OR override_policy IN ('UNTIL_CANCELLED', 'DURATION', 'NEXT_SCHEDULE_TRANSITION')),
  ADD COLUMN IF NOT EXISTS override_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS override_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS override_reason TEXT,
  ADD COLUMN IF NOT EXISTS duration_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS duration_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS duration_status TEXT NOT NULL DEFAULT 'IDLE'
    CHECK (duration_status IN ('IDLE', 'ACTIVE', 'EXPIRED', 'CANCELLED')),
  ADD COLUMN IF NOT EXISTS duration_off_dispatched_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS safety_locked BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS safety_lock_reason TEXT,
  ADD COLUMN IF NOT EXISTS desired_charging_state TEXT NOT NULL DEFAULT 'OFF'
    CHECK (desired_charging_state IN ('ON', 'OFF')),
  ADD COLUMN IF NOT EXISTS automation_state TEXT NOT NULL DEFAULT 'OFF'
    CHECK (automation_state IN (
      'OFF',
      'ON',
      'WAITING_FOR_BATTERY_DATA',
      'WAITING_FOR_SCHEDULE',
      'DURATION_ACTIVE',
      'MANUAL_OVERRIDE',
      'SAFETY_LOCKED',
      'DEVICE_OFFLINE',
      'FAULT'
    )),
  ADD COLUMN IF NOT EXISTS last_winning_rule TEXT,
  ADD COLUMN IF NOT EXISTS last_decision_reason TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_charging_config_idempotency
  ON public.charging_configurations (device_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_charging_config_active_duration
  ON public.charging_configurations (duration_expires_at)
  WHERE duration_status = 'ACTIVE';

ALTER TABLE public.charging_schedules
  ADD COLUMN IF NOT EXISTS is_one_time BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS scheduled_date DATE,
  ADD COLUMN IF NOT EXISTS last_triggered_window_key TEXT;

ALTER TABLE public.charging_sessions
  ADD COLUMN IF NOT EXISTS winning_rule TEXT,
  ADD COLUMN IF NOT EXISTS desired_state TEXT CHECK (desired_state IS NULL OR desired_state IN ('ON', 'OFF')),
  ADD COLUMN IF NOT EXISTS confirmed_state TEXT CHECK (confirmed_state IS NULL OR confirmed_state IN ('ON', 'OFF', 'FAULT', 'UNKNOWN'));
