import { getSupabaseAdmin, jsonResponse } from '../_lib/security.ts';
import type { PagesContext } from '../_lib/types.ts';

export const onRequestGet = async ({ request, env }: PagesContext): Promise<Response> => {
  const url = new URL(request.url);
  const registrationId = (url.searchParams.get('registrationId') || '').trim().toUpperCase();
  const mobileLast4 = (url.searchParams.get('mobileLast4') || '').trim();

  if (!/^SPL-S1-\d{4,}$/.test(registrationId)) {
    return jsonResponse({ error: 'Enter a valid Registration ID (e.g. SPL-S1-0001).' }, 400);
  }
  if (!/^\d{4}$/.test(mobileLast4)) {
    return jsonResponse({ error: 'Enter the last 4 digits of your registered mobile number.' }, 400);
  }

  const supabase = getSupabaseAdmin(env);
  const { data, error } = await supabase.rpc('get_registration_status', {
    p_registration_id: registrationId,
    p_mobile_last4: mobileLast4,
  });

  if (error) {
    return jsonResponse({ error: 'Unable to query registration status.' }, 500);
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    return jsonResponse({ error: 'No matching registration found.' }, 404);
  }

  return jsonResponse({
    registrationId: row.registration_id,
    playerNameMasked: row.player_name_masked,
    playingRole: row.playing_role,
    paymentStatus: row.payment_status,
    registrationStatus: row.registration_status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
};
