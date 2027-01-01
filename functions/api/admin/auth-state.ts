import { jsonResponse } from '../../_lib/security.ts';
import type { PagesContext } from '../../_lib/types.ts';

export const onRequestGet = async ({ env }: PagesContext): Promise<Response> => {
  return jsonResponse({
    mode: 'supabase',
    needsSetup: false,
    adminEmailHint: env.SPL_ADMIN_EMAIL || 'admin@splshrihati.in',
  });
};
