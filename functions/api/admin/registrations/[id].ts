import { getSupabaseAdmin, jsonResponse, requireSupabaseAdmin } from '../../../_lib/security.ts';
import type { PagesContext } from '../../../_lib/types.ts';

const VALID_PAY = new Set(['pending', 'verified', 'rejected']);
const VALID_REG = new Set(['pending', 'approved', 'rejected']);

export const onRequestPatch = async ({ request, env, params }: PagesContext): Promise<Response> => {
  const admin = await requireSupabaseAdmin(request, env);
  if (!admin) return jsonResponse({ error: 'Unauthorized' }, 401);

  const id = String(params.id || '').trim();
  const body = (await request.json().catch(() => ({}))) as {
    paymentStatus?: string;
    registrationStatus?: string;
    adminNotes?: string;
  };

  if (body.paymentStatus && !VALID_PAY.has(body.paymentStatus)) {
    return jsonResponse({ error: 'Invalid payment status.' }, 400);
  }
  if (body.registrationStatus && !VALID_REG.has(body.registrationStatus)) {
    return jsonResponse({ error: 'Invalid registration status.' }, 400);
  }

  const supabase = getSupabaseAdmin(env);
  const { data: current } = await supabase
    .from('registrations')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (!current) {
    return jsonResponse({ error: 'Registration record not found.' }, 404);
  }

  const updates: Record<string, unknown> = {
    verified_by: admin.id,
    verified_at: new Date().toISOString(),
  };
  if (body.paymentStatus) updates.payment_status = body.paymentStatus;
  if (body.registrationStatus) updates.registration_status = body.registrationStatus;
  if (typeof body.adminNotes === 'string') updates.admin_notes = body.adminNotes.trim().slice(0, 500);

  const { data: updated, error } = await supabase
    .from('registrations')
    .update(updates)
    .eq('id', id)
    .select('*')
    .single();

  if (error || !updated) {
    return jsonResponse({ error: 'Failed to update registration.' }, 500);
  }

  const actions: string[] = [];
  if (body.paymentStatus && body.paymentStatus !== current.payment_status) {
    actions.push(body.paymentStatus === 'verified' ? 'PAYMENT_VERIFIED' : body.paymentStatus === 'rejected' ? 'PAYMENT_REJECTED' : 'PAYMENT_RESET');
  }
  if (body.registrationStatus && body.registrationStatus !== current.registration_status) {
    actions.push(body.registrationStatus === 'approved' ? 'REGISTRATION_APPROVED' : body.registrationStatus === 'rejected' ? 'REGISTRATION_REJECTED' : 'REGISTRATION_RESET');
  }
  if (actions.length === 0 && typeof body.adminNotes === 'string') {
    actions.push('ADMIN_NOTES_UPDATED');
  }

  await supabase.from('activity_logs').insert({
    actor_id: admin.id,
    actor_email: admin.email,
    action: actions.join(' & ') || 'REGISTRATION_UPDATED',
    target_registration_id: updated.registration_id,
    details: {
      payment_status: updated.payment_status,
      registration_status: updated.registration_status,
      has_notes: Boolean(updated.admin_notes),
    },
  });

  return jsonResponse({ ok: true, registrationId: updated.registration_id });
};
