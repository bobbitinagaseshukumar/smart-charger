-- Prompt 12: Firmware Update Management, Compatibility & Secure OTA Hardening
-- Safe, idempotent, additive schema migration (never drops existing tables or data).

-- 1. Device flash/feature metadata & last check tracking (strictly hardware-reported; never fabricated)
ALTER TABLE public.devices
  ADD COLUMN IF NOT EXISTS flash_size_kb INT,
  ADD COLUMN IF NOT EXISTS reported_features JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS last_firmware_check_at TIMESTAMPTZ;

-- 2. Firmware release compatibility constraints, mandatory flag, and deprecated lifecycle status
ALTER TABLE public.firmware_releases
  ADD COLUMN IF NOT EXISTS min_current_version TEXT,
  ADD COLUMN IF NOT EXISTS required_flash_kb INT,
  ADD COLUMN IF NOT EXISTS required_features JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS is_mandatory BOOLEAN NOT NULL DEFAULT false;

DO $$
DECLARE
  c_name TEXT;
BEGIN
  SELECT conname INTO c_name
  FROM pg_constraint
  WHERE conrelid = 'public.firmware_releases'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) ILIKE '%release_status%'
  LIMIT 1;

  IF c_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.firmware_releases DROP CONSTRAINT %I', c_name);
  END IF;
END $$;

ALTER TABLE public.firmware_releases
  DROP CONSTRAINT IF EXISTS firmware_releases_release_status_check;

ALTER TABLE public.firmware_releases
  ADD CONSTRAINT firmware_releases_release_status_check
  CHECK (release_status IN ('draft', 'published', 'paused', 'stopped', 'deprecated', 'withdrawn'));

-- Enforce immutability of signed binary metadata & compatibility once a release leaves draft status
CREATE OR REPLACE FUNCTION public.enforce_firmware_release_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.release_status <> 'draft' THEN
    IF NEW.release_status = 'draft' THEN
      RAISE EXCEPTION 'Cannot revert non-draft firmware release (%) back to draft.', OLD.id;
    END IF;

    IF NEW.version IS DISTINCT FROM OLD.version
      OR NEW.build_identifier IS DISTINCT FROM OLD.build_identifier
      OR NEW.hardware_model IS DISTINCT FROM OLD.hardware_model
      OR NEW.compatible_revisions IS DISTINCT FROM OLD.compatible_revisions
      OR NEW.min_bootloader_version IS DISTINCT FROM OLD.min_bootloader_version
      OR NEW.min_current_version IS DISTINCT FROM OLD.min_current_version
      OR NEW.required_flash_kb IS DISTINCT FROM OLD.required_flash_kb
      OR NEW.required_features IS DISTINCT FROM OLD.required_features
      OR NEW.storage_bucket IS DISTINCT FROM OLD.storage_bucket
      OR NEW.storage_path IS DISTINCT FROM OLD.storage_path
      OR NEW.file_size_bytes IS DISTINCT FROM OLD.file_size_bytes
      OR NEW.checksum_sha256 IS DISTINCT FROM OLD.checksum_sha256
      OR NEW.signature_ed25519 IS DISTINCT FROM OLD.signature_ed25519
      OR NEW.signing_key_id IS DISTINCT FROM OLD.signing_key_id
      OR NEW.security_epoch IS DISTINCT FROM OLD.security_epoch
    THEN
      RAISE EXCEPTION 'Signed firmware binary, manifest, and compatibility fields are immutable after release leaves draft (%).', OLD.id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_firmware_releases_immutability ON public.firmware_releases;
CREATE TRIGGER trg_firmware_releases_immutability
  BEFORE UPDATE ON public.firmware_releases
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_firmware_release_immutability();

-- 3. OTA job idempotency, explicit authorization state, and stall timeout tracking
ALTER TABLE public.firmware_update_jobs
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS authorization_status TEXT NOT NULL DEFAULT 'AUTHORIZED',
  ADD COLUMN IF NOT EXISTS last_progress_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE public.firmware_update_jobs
  DROP CONSTRAINT IF EXISTS firmware_update_jobs_authorization_status_check;

ALTER TABLE public.firmware_update_jobs
  ADD CONSTRAINT firmware_update_jobs_authorization_status_check
  CHECK (authorization_status IN ('REQUESTED', 'AUTHORIZED', 'DENIED'));

CREATE UNIQUE INDEX IF NOT EXISTS uq_firmware_jobs_device_idempotency
  ON public.firmware_update_jobs (device_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_firmware_jobs_active_stall
  ON public.firmware_update_jobs (status, last_progress_at)
  WHERE status IN ('downloading', 'verifying', 'transferring', 'installing', 'rebooting', 'verifying_installation');

NOTIFY pgrst, 'reload schema';
