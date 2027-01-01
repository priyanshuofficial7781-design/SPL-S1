-- =============================================================================
-- SHRIHATI PREMIER LEAGUE (SPL) SEASON 1
-- Admin Bootstrap SQL (Run AFTER creating your Admin user in Supabase Auth)
-- =============================================================================
-- 1. Create an admin user in Supabase Dashboard -> Authentication -> Users
-- 2. Replace the email and full_name below and execute in Supabase SQL Editor:

INSERT INTO public.admin_users (auth_user_id, email, full_name, role, is_active)
SELECT
  id,
  email,
  'SPL Tournament Director',
  'super_admin',
  TRUE
FROM auth.users
WHERE LOWER(email) = LOWER('admin@splshrihati.in')
ON CONFLICT (email) DO UPDATE SET
  auth_user_id = EXCLUDED.auth_user_id,
  is_active = TRUE;
