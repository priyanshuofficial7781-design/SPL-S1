import { getSupabaseAdmin, jsonResponse, requireSupabaseAdmin } from '../../_lib/security.ts';
import type { PagesContext } from '../../_lib/types.ts';

export const onRequestGet = async ({ request, env }: PagesContext): Promise<Response> => {
  const admin = await requireSupabaseAdmin(request, env);
  if (!admin) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }

  const url = new URL(request.url);
  const search = (url.searchParams.get('search') || '').trim().toLowerCase();
  const roleFilter = (url.searchParams.get('role') || 'all').trim();
  const paymentFilter = (url.searchParams.get('paymentStatus') || 'all').trim();
  const regFilter = (url.searchParams.get('registrationStatus') || 'all').trim();

  const supabase = getSupabaseAdmin(env);
  const { data: rows, error } = await supabase
    .from('registrations')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    return jsonResponse({ error: 'Failed to load registrations.' }, 500);
  }

  const allRows = rows || [];
  const byRole: Record<string, number> = {
    Batsman: 0,
    Bowler: 0,
    'All-Rounder': 0,
    'Wicket-Keeper': 0,
  };
  let pendingPayments = 0;
  let verifiedPayments = 0;
  let rejectedPayments = 0;
  let approvedPlayers = 0;
  let pendingApprovals = 0;
  let rejectedRegistrations = 0;

  for (const r of allRows) {
    byRole[r.playing_role] = (byRole[r.playing_role] || 0) + 1;
    if (r.payment_status === 'pending') pendingPayments += 1;
    if (r.payment_status === 'verified') verifiedPayments += 1;
    if (r.payment_status === 'rejected') rejectedPayments += 1;
    if (r.registration_status === 'approved') approvedPlayers += 1;
    if (r.registration_status === 'pending') pendingApprovals += 1;
    if (r.registration_status === 'rejected') rejectedRegistrations += 1;
  }

  const filtered = allRows.filter((r) => {
    if (roleFilter !== 'all' && r.playing_role !== roleFilter) return false;
    if (paymentFilter !== 'all' && r.payment_status !== paymentFilter) return false;
    if (regFilter !== 'all' && r.registration_status !== regFilter) return false;
    if (search) {
      const hay = `${r.registration_id} ${r.full_name} ${r.mobile_number} ${r.full_address} ${r.payment_reference || ''}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const hydrated = await Promise.all(
    filtered.map(async (r) => {
      const [photoSig, proofSig] = await Promise.all([
        supabase.storage.from('spl-private-media').createSignedUrl(r.photo_path, 300),
        supabase.storage.from('spl-private-media').createSignedUrl(r.payment_proof_path, 300),
      ]);
      return {
        id: r.id,
        registrationId: r.registration_id,
        fullName: r.full_name,
        mobileNumber: r.mobile_number,
        playingRole: r.playing_role,
        fullAddress: r.full_address,
        paymentReference: r.payment_reference || '',
        feeAmountInr: Number(r.fee_amount_inr || 50),
        paymentStatus: r.payment_status,
        registrationStatus: r.registration_status,
        adminNotes: r.admin_notes || '',
        verifiedBy: r.verified_by,
        verifiedAt: r.verified_at,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        photoSignedUrl: photoSig.data?.signedUrl || '',
        paymentProofSignedUrl: proofSig.data?.signedUrl || '',
      };
    })
  );

  return jsonResponse({
    stats: {
      totalRegistrations: allRows.length,
      pendingPayments,
      verifiedPayments,
      rejectedPayments,
      approvedPlayers,
      pendingApprovals,
      rejectedRegistrations,
      collectedRevenueInr: verifiedPayments * 50,
      byRole,
    },
    registrations: hydrated,
  });
};
