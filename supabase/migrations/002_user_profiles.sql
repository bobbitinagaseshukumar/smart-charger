-- 002_user_profiles.sql
-- User profiles linked 1:1 with Supabase Auth (auth.users).
-- Passwords and auth credentials remain exclusively in auth.users.

CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) BETWEEN 1 AND 120),
  email CITEXT,
  phone_number TEXT CHECK (phone_number IS NULL OR char_length(trim(phone_number)) BETWEEN 7 AND 20),
  avatar_url TEXT,
  timezone TEXT NOT NULL DEFAULT 'UTC' CHECK (char_length(trim(timezone)) BETWEEN 1 AND 64),
  account_status TEXT NOT NULL DEFAULT 'active'
    CHECK (account_status IN ('active', 'suspended', 'pending_verification', 'deleted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.profiles IS 'Application profile records linked 1:1 to Supabase Auth users.';
