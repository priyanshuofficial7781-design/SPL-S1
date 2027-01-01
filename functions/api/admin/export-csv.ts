import {
  getSupabaseAdmin,
  jsonResponse,
  requireSupabaseAdmin,
  sanitizeCsvCell,
} from '../../_lib/security.ts';
import type { PagesContext } from '../../_lib/types.ts';

export const onRequestGet = async ({ request, env }: PagesContext): Promise<Response> => {
  const admin = await requireSupabaseAdmin(request, env);
  if (!admin) return jsonResponse({ error: 'Unauthorized' }, 401);

  const supabase = getSupabaseAdmin(env);
  const { data, error } = await supabase
    .from('registrations')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) return jsonResponse({ error: 'Failed to export CSV.' }, 500);

  const headers = [
    'Registration ID',
    'Full Name',
    'Mobile Number',
    'Playing Role',
    'Full Address',
    'Payment Reference',
    'Fee (INR)',
    'Payment Status',
    'Registration Status',
    'Admin Notes',
    'Verified By',
    'Registered At',
  ];

  const rows = (data || []).map((r) => [
    r.registration_id,
    r.full_name,
    r.mobile_number,
    r.playing_role,
    r.full_address,
    r.payment_reference || '',
    String(r.fee_amount_inr || 50),
    r.payment_status,
    r.registration_status,
    r.admin_notes || '',
    r.verified_by || '',
    r.created_at,
  ]);

  await supabase.from('activity_logs').insert({
    actor_id: admin.id,
    actor_email: admin.email,
    action: 'CSV_EXPORTED',
    details: { row_count: rows.length },
  });

  const csv = [
    headers.map(sanitizeCsvCell).join(','),
    ...rows.map((row) => row.map(sanitizeCsvCell).join(',')),
  ].join('\r\n');

  return new Response('\uFEFF' + csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="spl-season1-registrations.csv"',
      'Cache-Control': 'no-store',
    },
  });
};
