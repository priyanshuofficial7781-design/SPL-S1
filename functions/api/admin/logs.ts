import { getSupabaseAdmin, jsonResponse, requireSupabaseAdmin } from '../../_lib/security.ts';
import type { PagesContext } from '../../_lib/types.ts';

export const onRequestGet = async ({ request, env }: PagesContext): Promise<Response> => {
  const admin = await requireSupabaseAdmin(request, env);
  if (!admin) return jsonResponse({ error: 'Unauthorized' }, 401);

  const supabase = getSupabaseAdmin(env);
  const { data, error } = await supabase
    .from('activity_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(150);

  if (error) return jsonResponse({ error: 'Failed to load logs.' }, 500);

  const logs = (data || []).map((row) => ({
    id: String(row.id),
    actorEmail: String(row.actor_email),
    action: String(row.action),
    targetRegistrationId: row.target_registration_id ? String(row.target_registration_id) : null,
    details: row.details || {},
    createdAt: String(row.created_at),
  }));

  return jsonResponse({ logs });
};
