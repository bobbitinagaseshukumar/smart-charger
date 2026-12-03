-- 038_help_center_diagnostics_attachments.sql
-- Extends Support Ticketing (attachments, status history, diagnostics, feedback),
-- Adds Help Center Articles, FAQs & Article Feedback across all 16 categories,
-- And extends notification_type constraint for support lifecycle emails/alerts.

-- 1. Extend support_tickets status & category constraints + diagnostic/feedback columns
ALTER TABLE public.support_tickets
  DROP CONSTRAINT IF EXISTS support_tickets_status_check;

ALTER TABLE public.support_tickets
  ADD CONSTRAINT support_tickets_status_check
  CHECK (status IN ('submitted', 'open', 'in_progress', 'waiting_user', 'escalated', 'resolved', 'closed'));

ALTER TABLE public.support_tickets
  DROP CONSTRAINT IF EXISTS support_tickets_category_check;

ALTER TABLE public.support_tickets
  ADD CONSTRAINT support_tickets_category_check
  CHECK (
    category IN (
      'general',
      'account',
      'login_otp',
      'pairing',
      'bluetooth',
      'wifi',
      'charging',
      'automation',
      'hardware',
      'safety_fault',
      'bug_report',
      'feature_request',
      'connectivity',
      'firmware',
      'billing'
    )
  );

ALTER TABLE public.support_tickets
  ADD COLUMN IF NOT EXISTS session_id UUID REFERENCES public.charging_sessions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS diagnostic_report JSONB,
  ADD COLUMN IF NOT EXISTS satisfaction_rating INTEGER CHECK (satisfaction_rating IS NULL OR satisfaction_rating BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS satisfaction_comment TEXT CHECK (satisfaction_comment IS NULL OR char_length(satisfaction_comment) <= 2000),
  ADD COLUMN IF NOT EXISTS resolution_confirmed BOOLEAN,
  ADD COLUMN IF NOT EXISTS feedback_submitted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS unread_by_user BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS unread_by_admin BOOLEAN NOT NULL DEFAULT true;

-- 2. Ticket status / assignment / priority audit trail
CREATE TABLE IF NOT EXISTS public.support_ticket_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  changed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  previous_status TEXT,
  new_status TEXT,
  previous_priority TEXT,
  new_priority TEXT,
  previous_assigned_admin_id UUID,
  new_assigned_admin_id UUID,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_support_history_ticket_created
  ON public.support_ticket_status_history (ticket_id, created_at DESC);

ALTER TABLE public.support_ticket_status_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS support_history_select_own ON public.support_ticket_status_history;
CREATE POLICY support_history_select_own ON public.support_ticket_status_history
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.support_tickets t
      WHERE t.id = ticket_id AND t.user_id = auth.uid()
    )
  );

GRANT SELECT ON TABLE public.support_ticket_status_history TO authenticated;
GRANT ALL ON TABLE public.support_ticket_status_history TO service_role;

-- 3. Private Support Attachments metadata (files live strictly in private `support-attachments` bucket)
CREATE TABLE IF NOT EXISTS public.support_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  message_id UUID REFERENCES public.support_ticket_messages(id) ON DELETE SET NULL,
  uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  file_name TEXT NOT NULL CHECK (char_length(trim(file_name)) BETWEEN 1 AND 180),
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/png', 'image/jpeg', 'application/pdf', 'application/json', 'text/plain')),
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
  storage_path TEXT NOT NULL,
  sha256_hex TEXT NOT NULL,
  scan_status TEXT NOT NULL DEFAULT 'validated' CHECK (scan_status IN ('validated', 'clean', 'quarantined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_support_attachments_ticket
  ON public.support_attachments (ticket_id, created_at DESC);

ALTER TABLE public.support_attachments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS support_attachments_select_own ON public.support_attachments;
CREATE POLICY support_attachments_select_own ON public.support_attachments
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.support_tickets t
      WHERE t.id = ticket_id AND t.user_id = auth.uid()
    )
  );

GRANT SELECT ON TABLE public.support_attachments TO authenticated;
GRANT ALL ON TABLE public.support_attachments TO service_role;

-- Allow text/plain & application/json diagnostic attachments in private `support-attachments` bucket cleanly
UPDATE storage.buckets
SET allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'application/pdf', 'application/json', 'text/plain']
WHERE id = 'support-attachments';

-- 4. Help Center Articles, FAQs & Article Feedback
CREATE TABLE IF NOT EXISTS public.help_articles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  category_key TEXT NOT NULL,
  category_label TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  related_slugs JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_popular BOOLEAN NOT NULL DEFAULT false,
  view_count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.help_faqs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  category_key TEXT NOT NULL,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  related_article_slug TEXT,
  sort_order INTEGER NOT NULL DEFAULT 100,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.help_article_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  article_id UUID NOT NULL REFERENCES public.help_articles(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  helpful BOOLEAN NOT NULL,
  comment TEXT CHECK (comment IS NULL OR char_length(comment) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.help_articles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.help_faqs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.help_article_feedback ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS help_articles_public_read ON public.help_articles;
CREATE POLICY help_articles_public_read ON public.help_articles
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS help_faqs_public_read ON public.help_faqs;
CREATE POLICY help_faqs_public_read ON public.help_faqs
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS help_feedback_insert_any ON public.help_article_feedback;
CREATE POLICY help_feedback_insert_any ON public.help_article_feedback
  FOR INSERT TO anon, authenticated
  WITH CHECK (user_id IS NULL OR auth.uid() = user_id);

GRANT SELECT ON TABLE public.help_articles, public.help_faqs TO anon, authenticated;
GRANT INSERT ON TABLE public.help_article_feedback TO anon, authenticated;
GRANT ALL ON TABLE public.help_articles, public.help_faqs, public.help_article_feedback TO service_role;

-- 5. Extend public.notifications constraint to allow support lifecycle events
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
      'automation_paused',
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
      'device_communication_interrupted',
      'bluetooth_disconnected',
      'wifi_disconnected',
      'internet_unavailable',
      'cloud_sync_failed',
      'charging_automation_paused',
      'charging_schedule_missed',
      'charging_command_unacknowledged',
      'charging_state_unverified',
      'device_config_sync_failed',
      'device_time_sync_failed',
      'device_resource_warning',
      'overtemperature_detected',
      'overcurrent_detected',
      'overvoltage_detected',
      'undervoltage_detected',
      'short_circuit_protection_activated',
      'hardware_protection_activated',
      'relay_fault_detected',
      'abnormal_electrical_measurement',
      'controller_safety_shutdown',
      'critical_hardware_fault',
      'device_recovery_reconnected',
      'communication_restored',
      'automation_resumed',
      'warning_resolved',
      'safety_fault_cleared',
      'firmware_update_completed',
      'scheduled_maintenance_reminder',
      'device_health_report',
      'monthly_charging_report',
      'test_email',
      'support_ticket_submitted',
      'support_ticket_assigned',
      'support_ticket_replied',
      'support_ticket_escalated',
      'support_ticket_resolved',
      'support_ticket_closed'
    )
  );

-- 6. Seed all 16 Help Center Categories & 16 FAQs cleanly (idempotent ON CONFLICT DO UPDATE)
INSERT INTO public.help_articles (slug, category_key, category_label, title, summary, steps, warnings, related_slugs, is_popular)
VALUES
  ('getting-started-smart-switch', 'getting_started', 'Getting Started', 'Getting Started with SMART SWITCH', 'Unbox, power on, and link your SMART SWITCH controller in minutes.', '["Plug your SMART SWITCH into a grounded wall outlet and confirm the status LED illuminates.","Create or sign in to your SMART SWITCH account on Web or Mobile.","Use the SMART SWITCH Mobile App over Bluetooth Low Energy (BLE) to pair and provision Wi-Fi.","Verify online status and configure your preferred charging mode."]'::jsonb, '["Never open the Smart Switch enclosure or expose internal electronics to moisture."]'::jsonb, '["device-pairing-qr-ble","bluetooth-connection-guide","wifi-connection-setup"]'::jsonb, true),
  ('account-and-login-guide', 'account_login', 'Account and Login', 'Managing Your Account, Sessions, and Sign-In', 'Sign in with email/password or Google, review active sessions, and manage your profile.', '["Open Login and enter your registered email address and password, or click Continue with Google.","Use Profile -> Security Settings to inspect active sessions across browsers and devices.","Revoke any unfamiliar session immediately or change your password."]'::jsonb, '["Never share session tokens or account credentials with anyone, including support staff."]'::jsonb, '["password-otp-recovery","privacy-and-security-guarantees"]'::jsonb, false),
  ('password-otp-recovery', 'password_otp', 'Password and OTP Problems', 'Resetting Your Password & Fixing OTP Verification Issues', 'Resolve missing 6-digit OTP verification emails and complete secure password resets.', '["Click Forgot Password on the Login page and submit your registered email address.","Check your Inbox and Spam/Promotions folders for an email from SMART SWITCH.","Enter the 6-digit one-time code before expiration and choose a strong password.","Wait 60 seconds before requesting another OTP if rate-limited."]'::jsonb, '["Support agents will NEVER ask for your password or OTP verification code."]'::jsonb, '["account-and-login-guide"]'::jsonb, true),
  ('device-setup-physical', 'device_setup', 'Device Setup', 'Physical Setup & First Power-On Checklist', 'Prepare your Smart Switch outlet, phone charger adapter, and cable safely before pairing.', '["Insert Smart Switch firmly into a properly rated mains wall outlet.","Wait 5 seconds for the controller firmware self-check LED.","Connect only compatible chargers within the unit rating."]'::jsonb, '["Unplug immediately if you notice heat, sparking, unusual odor, or housing damage."]'::jsonb, '["hardware-safety-protections","getting-started-smart-switch"]'::jsonb, false),
  ('bluetooth-connection-guide', 'bluetooth', 'Bluetooth Connection', 'Pairing & Communicating via Bluetooth Low Energy (BLE)', 'Understand BLE permissions required for initial onboarding and local provisioning.', '["Enable Bluetooth and Nearby Devices / Location permission on Android or Bluetooth permission on iOS.","Keep your phone within 2 meters of the SMART SWITCH hardware.","Scan for nearby devices or scan the QR label to bind BLE session challenge."]'::jsonb, '["BLE works locally only for setup/local provisioning; cloud remote control uses Wi-Fi."]'::jsonb, '["device-pairing-qr-ble","wifi-connection-setup"]'::jsonb, true),
  ('wifi-connection-setup', 'wifi', 'Wi-Fi Connection', 'Connecting SMART SWITCH to 2.4 GHz Wi-Fi', 'Provision Wi-Fi credentials directly to your Smart Switch over encrypted BLE.', '["Open Device Setup -> Wi-Fi Provisioning in the Mobile App while connected via BLE.","Select your 2.4 GHz home Wi-Fi network (5 GHz-only SSIDs are unsupported on most embedded controllers).","Confirm the controller connects to the cloud and shows Online status in the dashboard."]'::jsonb, '["Home Wi-Fi passwords are sent over BLE directly to hardware and are NOT stored in SMART SWITCH cloud databases."]'::jsonb, '["bluetooth-connection-guide","device-troubleshooting-offline"]'::jsonb, true),
  ('device-pairing-qr-ble', 'pairing', 'Device Pairing', 'How QR & BLE Ownership Pairing Works', 'Bind a physical SMART SWITCH unit exclusively to your authenticated account.', '["In Web or Mobile click Add Device and scan the unit QR sticker (or enter the public Device ID and claim code).","Confirm possession over BLE challenge verification when prompted.","Only one user account may own a device at a time unless explicitly removed or transferred."]'::jsonb, '["Do not share printed claim codes or QR labels publicly."]'::jsonb, '["getting-started-smart-switch","bluetooth-connection-guide"]'::jsonb, true),
  ('smart-charging-automation-guide', 'automation', 'Smart Charging Automation', 'Configuring Manual, Auto SoC, Timer, and Paused Modes', 'Automate charger cut-off using battery thresholds, timers, or schedules.', '["Open Charging Control or Smart Charging Automation for your target device.","Select AUTO_SOC (start <= low%, stop >= high%), SCHEDULED, TIMER, MANUAL, or PAUSED.","Click Save Configuration and wait for controller synchronization confirmation."]'::jsonb, '["Always leave hardware safety protections active; automation never bypasses controller thermal or overcurrent trip limits."]'::jsonb, '["charging-schedules-guide","battery-monitoring-guide"]'::jsonb, true),
  ('charging-schedules-guide', 'schedules', 'Charging Schedules', 'Creating & Managing Weekly Charging Schedules', 'Schedule automatic start or hold-off windows using your local timezone.', '["Open Charging Schedules, choose start/end local times (HH:MM), days of week, and timezone.","Select CHARGE_WINDOW, START_ONLY, or STOP_ONLY action and optional priority.","Controller synchronizes active schedules locally so cut-off timers continue working even during internet outages."]'::jsonb, '["Overlapping windows resolve deterministically using schedule priority."]'::jsonb, '["smart-charging-automation-guide","device-troubleshooting-offline"]'::jsonb, false),
  ('battery-monitoring-guide', 'battery_monitoring', 'Battery Monitoring', 'Phone Battery Telemetry & Stale-Data Safety', 'Learn how the Mobile App reports battery SoC% and why stale telemetry pauses automation.', '["Keep background battery monitoring enabled on Android or configure iOS Shortcuts automation.","Check Battery Percentage Card provenance & freshness indicator (FRESH vs STALE).","Configure fallback behavior (PAUSE_AUTOMATION recommended) if your phone stops reporting battery percentage."]'::jsonb, '["If battery percentage cannot be read by the OS, SMART SWITCH displays Unavailable rather than guessing."]'::jsonb, '["smart-charging-automation-guide"]'::jsonb, true),
  ('notifications-and-alerts-guide', 'notifications', 'Notifications and Alerts', 'Notification Center, Critical Safety Alerts & Brevo Emails', 'Track charging events, offline alerts, and safety trips in real time and email.', '["Review all categorized alerts in Notification Center and filter by priority or device.","Visit Notification Preferences to toggle informational, warning, summary, and per-device emails.","Critical hardware safety alerts stay highlighted until hardware recovers."]'::jsonb, '["Safety lockouts cannot be cleared from notification screens; physical inspection and controller recovery are required."]'::jsonb, '["hardware-safety-protections"]'::jsonb, false),
  ('charging-history-analytics-guide', 'charging_history', 'Charging History', 'Reviewing Sessions, Measured Energy (Wh), and PDF/CSV Reports', 'Inspect past charging sessions, voltage/current curves, and export verifiable reports.', '["Open Charging History or Charging Analytics and select your timezone & date preset.","Click Inspect on any session to view start/end reasons, controller state, and measured Wh.","Use Reports & Cost to export RFC 4180 CSV or PDF summaries and optionally configure your electricity rate."]'::jsonb, '["Energy (Wh) is integrated strictly from hardware voltage and current telemetry (P=V*I); electricity cost is clearly marked as an estimate."]'::jsonb, '["battery-monitoring-guide"]'::jsonb, false),
  ('device-troubleshooting-offline', 'troubleshooting', 'Device Troubleshooting', 'Troubleshooting Offline or Unreachable Devices', 'Diagnose why your Smart Switch shows Offline or Command Timeout.', '["Confirm the wall outlet has power and the switch LED is lit.","Verify your Wi-Fi router has 2.4 GHz active and internet access.","Wait 30-60 seconds for MQTT/WebSocket heartbeat recovery or re-provision Wi-Fi via BLE."]'::jsonb, '["Local hardware safety protections and synced schedules continue executing on-device even when cloud connectivity drops."]'::jsonb, '["wifi-connection-setup","hardware-safety-protections"]'::jsonb, true),
  ('hardware-safety-protections', 'hardware_safety', 'Hardware Safety', 'Safety Protections: Overcurrent, Overtemperature & Emergency Lockout', 'How Smart Switch firmware protects devices against electrical and thermal hazards.', '["Upon detecting overcurrent, short-circuit, voltage instability, or overtemperature, hardware cuts power locally.","Device reports CRITICAL safety fault and sets safetyLockActive = true.","Unplug attached loads, allow hardware to cool, inspect cables/adapters, and submit a safety ticket if damage occurred."]'::jsonb, '["DANGER: Never bypass fuses, protection circuits, thermal cutoffs, or open energized SMART SWITCH hardware."]'::jsonb, '["device-setup-physical","notifications-and-alerts-guide"]'::jsonb, true),
  ('firmware-updates-guide', 'firmware_updates', 'Firmware Updates', 'Checking Firmware Versions & Recommended Releases', 'Verify controller firmware version and understand update announcements.', '["Open My Devices -> Device Details to view your reported firmware version.","Check notifications or Help advisories for recommended firmware versions.","Wait for verified over-the-air or guided update instructions; do not interrupt power during updates."]'::jsonb, '["Firmware releases are managed and validated before rollout; unauthorized firmware flashing voids safety guarantees."]'::jsonb, '["hardware-safety-protections"]'::jsonb, false),
  ('privacy-and-security-guarantees', 'privacy_security', 'Privacy and Security', 'Account Security, Row Level Security & Credential Hygiene', 'Understand how SMART SWITCH isolates your telemetry, sessions, and private attachments.', '["Every database table enforces PostgreSQL Row Level Security (RLS) scoped to your authenticated account.","Passwords live strictly in Supabase Auth; home Wi-Fi secrets are never stored in cloud logs.","Diagnostic reports submitted to Support automatically omit tokens, passwords, and API keys."]'::jsonb, '["Never upload screenshots containing OTPs, passwords, or private keys to support tickets."]'::jsonb, '["account-and-login-guide"]'::jsonb, false)
ON CONFLICT (slug) DO UPDATE
SET title = EXCLUDED.title,
    summary = EXCLUDED.summary,
    steps = EXCLUDED.steps,
    warnings = EXCLUDED.warnings,
    related_slugs = EXCLUDED.related_slugs,
    is_popular = EXCLUDED.is_popular,
    updated_at = now();

INSERT INTO public.help_faqs (slug, category_key, question, answer, related_article_slug, sort_order)
VALUES
  ('what-is-smart-switch', 'getting_started', 'What is Smart Switch?', 'SMART SWITCH is a connected AC/USB power control switch that monitors controller health and automatically starts or stops charging based on battery thresholds, timers, schedules, and safety limits.', 'getting-started-smart-switch', 1),
  ('how-automatic-charging-works', 'automation', 'How does automatic charging work?', 'The SMART SWITCH Mobile App monitors your phone battery SoC% (or schedule/timer rules) and sends authenticated start/stop commands to the backend, which delivers signed commands over WebSocket/MQTT to toggle the physical relay.', 'smart-charging-automation-guide', 2),
  ('how-to-pair-device', 'pairing', 'How do I pair my device?', 'Scan the unit QR code in Add Device and complete Bluetooth BLE proximity verification using the SMART SWITCH Mobile App. Once verified, the unit binds exclusively to your account.', 'device-pairing-qr-ble', 3),
  ('why-is-device-offline', 'troubleshooting', 'Why is my device offline?', 'A device shows Offline when it has lost wall power, disconnected from 2.4 GHz Wi-Fi, or missed cloud heartbeats for more than the staleness threshold.', 'device-troubleshooting-offline', 4),
  ('why-bluetooth-pairing-failing', 'bluetooth', 'Why is Bluetooth pairing failing?', 'Verify Bluetooth is turned ON, Android Nearby Devices / Location permission or iOS Bluetooth permission is granted, the switch has power, and your phone is within 2 meters.', 'bluetooth-connection-guide', 5),
  ('how-connect-wifi', 'wifi', 'How do I connect to Wi-Fi?', 'Connect to your SMART SWITCH over BLE in the Mobile App and open Wi-Fi Setup to send your 2.4 GHz network credentials directly to the controller.', 'wifi-connection-setup', 6),
  ('why-battery-unavailable', 'battery_monitoring', 'Why is battery information unavailable?', 'Phone OS permissions, background optimization, or using Web without an active mobile telemetry sender prevent OS battery SoC% reads. SMART SWITCH displays Unavailable cleanly rather than inventing values.', 'battery-monitoring-guide', 7),
  ('what-happens-internet-disconnects', 'troubleshooting', 'What happens when the internet disconnects?', 'Synced safety limits, active duration cut-offs, and local controller schedules continue operating safely on-device while cloud telemetry pauses until reconnection.', 'device-troubleshooting-offline', 8),
  ('does-automation-work-offline', 'automation', 'Does charging automation work offline?', 'Time-bounded safety timers and synced schedules run locally on the switch controller. Live phone battery percentage thresholds require telemetry updates from the Mobile App.', 'smart-charging-automation-guide', 9),
  ('how-configure-thresholds', 'automation', 'How do I configure charging thresholds?', 'Go to Charging Control or Automation Settings, select AUTO_SOC mode, choose start% and stop% with at least a 5% gap, and save your configuration.', 'smart-charging-automation-guide', 10),
  ('how-create-schedule', 'schedules', 'How do I create a charging schedule?', 'Open Charging Schedules, specify start/end local time (HH:MM), days of the week, timezone, and priority, then save.', 'charging-schedules-guide', 11),
  ('how-reset-device', 'device_setup', 'How do I reset my device?', 'Unplug the Smart Switch for 10 seconds to power-cycle, or remove it from My Devices and re-pair via BLE provisioning if changing Wi-Fi networks or accounts.', 'device-setup-physical', 12),
  ('how-update-firmware', 'firmware_updates', 'How do I update firmware?', 'Check My Devices -> Device Details to see your installed firmware version alongside recommended version advisories in Notification Center or Support.', 'firmware-updates-guide', 13),
  ('how-change-password', 'account_login', 'How do I change my password?', 'Sign in and visit Security Settings -> Change Password, or use Forgot Password OTP recovery from the Login page if locked out.', 'password-otp-recovery', 14),
  ('how-remove-device', 'pairing', 'How do I remove a registered device?', 'Open My Devices -> select your device -> Remove Device. Ownership and pairing credentials are revoked cleanly after confirmation.', 'device-pairing-qr-ble', 15),
  ('how-report-hardware-fault', 'hardware_safety', 'How do I report a hardware fault?', 'Unplug energized hardware immediately if overheating, sparking, or damaged, then submit a Support Ticket selecting category Safety Concern / Fault with optional device diagnostics.', 'hardware-safety-protections', 16)
ON CONFLICT (slug) DO UPDATE
SET question = EXCLUDED.question,
    answer = EXCLUDED.answer,
    related_article_slug = EXCLUDED.related_article_slug,
    sort_order = EXCLUDED.sort_order,
    updated_at = now();

NOTIFY pgrst, 'reload schema';
