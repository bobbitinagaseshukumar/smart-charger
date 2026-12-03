-- 035_fix_delivery_attempts_fk.sql
-- Ensure the existing ON DELETE CASCADE foreign key on notification_delivery_attempts(notification_id)
-- is dropped cleanly using confrelid (not schema-prefixed text matching) and replaced with ON DELETE SET NULL.

DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.notification_delivery_attempts'::regclass
      AND c.confrelid = 'public.notifications'::regclass
      AND c.contype = 'f'
  LOOP
    EXECUTE format('ALTER TABLE public.notification_delivery_attempts DROP CONSTRAINT %I', rec.conname);
  END LOOP;
END $$;

ALTER TABLE public.notification_delivery_attempts
  ADD CONSTRAINT fk_delivery_attempts_notification_id
  FOREIGN KEY (notification_id)
  REFERENCES public.notifications(id)
  ON DELETE SET NULL;

NOTIFY pgrst, 'reload schema';
