-- =============================================================================
-- SHRIHATI PREMIER LEAGUE (SPL) SEASON 1
-- Migration 002: Row Level Security (RLS) & Private Storage Policies
-- =============================================================================

-- Enable RLS on all sensitive tables
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (defense in depth)
ALTER TABLE public.admin_users FORCE ROW LEVEL SECURITY;
ALTER TABLE public.registrations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs FORCE ROW LEVEL SECURITY;

-- Helper: Verify caller is an active authenticated SPL Admin
CREATE OR REPLACE FUNCTION public.is_spl_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users au
    WHERE au.auth_user_id = auth.uid()
      AND au.is_active = TRUE
  );
$$;

-- -----------------------------------------------------------------------------
-- Admin Users RLS
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Admins can read own admin profile" ON public.admin_users;
CREATE POLICY "Admins can read own admin profile"
  ON public.admin_users
  FOR SELECT
  TO authenticated
  USING (auth_user_id = auth.uid() AND is_active = TRUE);

-- -----------------------------------------------------------------------------
-- Registrations RLS
-- Public registrations are written strictly by the server-side Cloudflare Pages
-- Function using SUPABASE_SERVICE_ROLE_KEY after CAPTCHA, rate-limit, and
-- MIME/magic-byte validation. Public clients NEVER read registrations directly.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Admins can view all registrations" ON public.registrations;
CREATE POLICY "Admins can view all registrations"
  ON public.registrations
  FOR SELECT
  TO authenticated
  USING (public.is_spl_admin());

DROP POLICY IF EXISTS "Admins can update registrations" ON public.registrations;
CREATE POLICY "Admins can update registrations"
  ON public.registrations
  FOR UPDATE
  TO authenticated
  USING (public.is_spl_admin())
  WITH CHECK (public.is_spl_admin());

-- -----------------------------------------------------------------------------
-- Activity Logs RLS (Append-only for active admins)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Admins can read activity logs" ON public.activity_logs;
CREATE POLICY "Admins can read activity logs"
  ON public.activity_logs
  FOR SELECT
  TO authenticated
  USING (public.is_spl_admin());

DROP POLICY IF EXISTS "Admins can insert activity logs" ON public.activity_logs;
CREATE POLICY "Admins can insert activity logs"
  ON public.activity_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_spl_admin());

-- Grant execute on masked status lookup to anon/authenticated
REVOKE ALL ON FUNCTION public.get_registration_status(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_registration_status(TEXT, TEXT) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- Private Storage Bucket: spl-private-media
-- Stores player photographs & payment screenshots privately.
-- Only server-side signed URLs issued to verified admins can read objects.
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'spl-private-media',
  'spl-private-media',
  FALSE,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = FALSE,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

DROP POLICY IF EXISTS "SPL admins can read private media" ON storage.objects;
CREATE POLICY "SPL admins can read private media"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'spl-private-media'
    AND public.is_spl_admin()
  );
