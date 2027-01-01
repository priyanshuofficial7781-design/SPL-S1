import { isValidHttpUrl, jsonResponse } from '../_lib/security.ts';
import type { PagesContext } from '../_lib/types.ts';

export const onRequestGet = async ({ env }: PagesContext): Promise<Response> => {
  return jsonResponse({
    upiId: (env.SPL_UPI_ID || 'mandeepbaishyalive@okaxis').trim(),
    upiName: (env.SPL_UPI_NAME || 'Mandeep Baishya').trim(),
    feeAmountInr: 50,
    turnstileSiteKey: env.VITE_TURNSTILE_SITE_KEY || null,
    supabaseEnabled: Boolean(
      isValidHttpUrl(env.VITE_SUPABASE_URL) && (env.SUPABASE_SERVICE_ROLE_KEY || '').trim()
    ),
  });
};
