-- 001_initial_extensions.sql
-- Enables required PostgreSQL extensions and core helper schemas for SMART SWITCH.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "citext";

COMMENT ON EXTENSION pgcrypto IS 'Cryptographic hashing and UUID generation for SMART SWITCH.';
