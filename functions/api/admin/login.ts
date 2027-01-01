import { createClient } from '@supabase/supabase-js';
import {
  getClientIp,
  getSupabaseAdmin,
  hashIpWeb,
  isValidHttpUrl,
  jsonResponse,
} from '../../_lib/security.ts';
import type { PagesContext } from '../../_lib/types.ts';

export const onRequestPost = async ({ request, env }: PagesContext): Promise<Response> => {
  const body = (await request.json().catch(() => ({}))) as { email?: string; password?: string };
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');

  if (!email || !password) {
    return jsonResponse({ error: 'Email and password are required.' }, 400);
  }

  const supabaseUrl = (env.VITE_SUPABASE_URL || '').trim().replace(/^["']|["']$/g, '').trim();
  const supabaseAnonKey = (env.VITE_SUPABASE_ANON_KEY || '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim();
  if (!isValidHttpUrl(supabaseUrl) || !supabaseAnonKey) {
    return jsonResponse({ error: 'Supabase authentication is not configured.' }, 503);
  }

  const anon = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await anon.auth.signInWithPassword({ email, password });
  if (error || !data.session || !data.user) {
    return jsonResponse({ error: 'Invalid admin credentials.' }, 401);
  }

  const supabase = getSupabaseAdmin(env);
  const { data: adminRow } = await supabase
    .from('admin_users')
    .select('id, email, is_active')
    .eq('auth_user_id', data.user.id)
    .eq('is_active', true)
    .maybeSingle();

  if (!adminRow) {
    return jsonResponse({ error: 'Account is not authorized as an SPL Admin.' }, 403);
  }

  const ipHash = await hashIpWeb(
    getClientIp(request),
    env.SPL_SESSION_SECRET || env.SUPABASE_SERVICE_ROLE_KEY
  );
  await supabase
    .from('admin_users')
    .update({ last_login_at: new Date().toISOString() })
    .eq('id', adminRow.id);

  await supabase.from('activity_logs').insert({
    actor_id: adminRow.id,
    actor_email: adminRow.email,
    action: 'ADMIN_LOGIN',
    details: { provider: 'cloudflare_supabase_auth' },
    ip_hash: ipHash,
  });

  return jsonResponse({ token: data.session.access_token, email: adminRow.email });
};
