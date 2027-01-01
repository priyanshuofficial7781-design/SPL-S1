-- =============================================================================
-- SHRIHATI PREMIER LEAGUE (SPL) SEASON 1
-- Migration 001: Core PostgreSQL Tables, Constraints, Triggers & Public Lookup
-- Compatible with Supabase Free Tier (PostgreSQL 15+)
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Sequence for human-friendly unique registration IDs (SPL-S1-0001, etc.)
CREATE SEQUENCE IF NOT EXISTS public.spl_registration_seq START 1 INCREMENT 1;

-- Enum types for strict state integrity
DO $$ BEGIN
  CREATE TYPE public.playing_role_enum AS ENUM (
    'Batsman',
    'Bowler',
    'All-Rounder',
    'Wicket-Keeper'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.payment_status_enum AS ENUM (
    'pending',
    'verified',
    'rejected'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.registration_status_enum AS ENUM (
    'pending',
    'approved',
    'rejected'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- -----------------------------------------------------------------------------
-- 1. Admin Users Table (linked to Supabase Auth users)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('super_admin', 'admin', 'verifier')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_login_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_admin_users_email ON public.admin_users (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_admin_users_auth_uid ON public.admin_users (auth_user_id);

-- -----------------------------------------------------------------------------
-- 2. Player Registrations Table
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.registrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL CHECK (char_length(TRIM(full_name)) BETWEEN 2 AND 100),
  mobile_number TEXT NOT NULL CHECK (mobile_number ~ '^[6-9][0-9]{9}$'),
  playing_role public.playing_role_enum NOT NULL,
  full_address TEXT NOT NULL CHECK (char_length(TRIM(full_address)) BETWEEN 8 AND 400),
  photo_path TEXT NOT NULL,
  payment_proof_path TEXT NOT NULL,
  payment_reference TEXT CHECK (payment_reference IS NULL OR char_length(payment_reference) <= 64),
  fee_amount_inr INTEGER NOT NULL DEFAULT 50 CHECK (fee_amount_inr = 50),
  payment_status public.payment_status_enum NOT NULL DEFAULT 'pending',
  registration_status public.registration_status_enum NOT NULL DEFAULT 'pending',
  admin_notes TEXT NOT NULL DEFAULT '',
  verified_by UUID REFERENCES public.admin_users(id) ON DELETE SET NULL,
  verified_at TIMESTAMPTZ,
  ip_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_registrations_reg_id ON public.registrations (registration_id);
CREATE INDEX IF NOT EXISTS idx_registrations_mobile ON public.registrations (mobile_number);
CREATE INDEX IF NOT EXISTS idx_registrations_statuses ON public.registrations (registration_status, payment_status, created_at DESC);

-- Prevent duplicate active mobile registrations (rejected registrations can re-apply)
CREATE UNIQUE INDEX IF NOT EXISTS idx_registrations_unique_active_mobile
  ON public.registrations (mobile_number)
  WHERE registration_status <> 'rejected';

-- Trigger: Auto-generate registration_id if not supplied
CREATE OR REPLACE FUNCTION public.assign_spl_registration_id()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.registration_id IS NULL OR NEW.registration_id = '' THEN
    NEW.registration_id := 'SPL-S1-' || LPAD(nextval('public.spl_registration_seq')::TEXT, 4, '0');
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_assign_spl_registration_id ON public.registrations;
CREATE TRIGGER trg_assign_spl_registration_id
  BEFORE INSERT ON public.registrations
  FOR EACH ROW EXECUTE FUNCTION public.assign_spl_registration_id();

-- Trigger: Keep updated_at current
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_registrations_updated_at ON public.registrations;
CREATE TRIGGER trg_registrations_updated_at
  BEFORE UPDATE ON public.registrations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. Immutable Admin Activity Logs
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.admin_users(id) ON DELETE SET NULL,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL CHECK (char_length(action) BETWEEN 2 AND 80),
  target_registration_id TEXT,
  details JSONB NOT NULL DEFAULT '{}'::JSONB,
  ip_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at ON public.activity_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_logs_target ON public.activity_logs (target_registration_id);

-- -----------------------------------------------------------------------------
-- 4. Safe Public Status Lookup Function (masks PII, never leaks phone/address)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_registration_status(
  p_registration_id TEXT,
  p_mobile_last4 TEXT
)
RETURNS TABLE (
  registration_id TEXT,
  player_name_masked TEXT,
  playing_role public.playing_role_enum,
  payment_status public.payment_status_enum,
  registration_status public.registration_status_enum,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT
    r.registration_id,
    CONCAT(
      LEFT(r.full_name, 1),
      REPEAT('*', GREATEST(char_length(SPLIT_PART(r.full_name, ' ', 1)) - 1, 2)),
      CASE
        WHEN POSITION(' ' IN r.full_name) > 0
          THEN ' ' || LEFT(SPLIT_PART(r.full_name, ' ', 2), 1) || '***'
        ELSE ''
      END
    ) AS player_name_masked,
    r.playing_role,
    r.payment_status,
    r.registration_status,
    r.created_at,
    r.updated_at
  FROM public.registrations r
  WHERE UPPER(r.registration_id) = UPPER(TRIM(p_registration_id))
    AND RIGHT(r.mobile_number, 4) = TRIM(p_mobile_last4)
  LIMIT 1;
END;
$$;
