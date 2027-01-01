import {
  detectSafeImageFormatWeb,
  getClientIp,
  getSupabaseAdmin,
  hashIpWeb,
  jsonResponse,
  verifySignedPayloadWeb,
} from '../_lib/security.ts';
import type { PagesContext } from '../_lib/types.ts';

const VALID_ROLES = new Set(['Batsman', 'Bowler', 'All-Rounder', 'Wicket-Keeper']);
const MAX_FILE_BYTES = 5 * 1024 * 1024;

export const onRequestPost = async ({ request, env }: PagesContext): Promise<Response> => {
  try {
    const ip = getClientIp(request);
    const secret = env.SPL_SESSION_SECRET || env.SUPABASE_SERVICE_ROLE_KEY;
    const ipHash = await hashIpWeb(ip, secret);
    const supabase = getSupabaseAdmin(env);

    // Rate limit via recent registrations from same IP hash (max 6 in 15 mins)
    const fifteenMinsAgo = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const { count: recentCount } = await supabase
      .from('registrations')
      .select('id', { count: 'exact', head: true })
      .eq('ip_hash', ipHash)
      .gte('created_at', fifteenMinsAgo);

    if ((recentCount || 0) >= 6) {
      return jsonResponse(
        { error: 'Rate limit exceeded. Maximum 6 registrations per 15 minutes.' },
        429
      );
    }

    const formData = await request.formData();
    const fullName = String(formData.get('fullName') || '').trim();
    const mobileNumber = String(formData.get('mobileNumber') || '').replace(/\s+/g, '');
    const playingRole = String(formData.get('playingRole') || '').trim();
    const fullAddress = String(formData.get('fullAddress') || '').trim();
    const paymentReference = String(formData.get('paymentReference') || '').trim().slice(0, 64);
    const captchaAnswer = String(formData.get('captchaAnswer') || '').trim();
    const captchaToken = String(formData.get('captchaToken') || '').trim();
    const turnstileToken = String(formData.get('turnstileToken') || '').trim();

    if (env.TURNSTILE_SECRET_KEY) {
      if (!turnstileToken) {
        return jsonResponse({ error: 'Please complete the Turnstile verification.' }, 400);
      }
      const tsResp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          secret: env.TURNSTILE_SECRET_KEY,
          response: turnstileToken,
          remoteip: ip,
        }),
      });
      const tsJson = (await tsResp.json()) as { success?: boolean };
      if (!tsJson.success) {
        return jsonResponse({ error: 'Turnstile verification failed.' }, 400);
      }
    }

    const verifiedCaptcha = await verifySignedPayloadWeb<{ ans: number }>(captchaToken, secret);
    if (!verifiedCaptcha || Number(captchaAnswer) !== verifiedCaptcha.ans) {
      return jsonResponse({ error: 'Security answer is incorrect or expired.' }, 400);
    }

    if (fullName.length < 2 || fullName.length > 100) {
      return jsonResponse({ error: 'Full name must be between 2 and 100 characters.' }, 400);
    }
    if (!/^[6-9][0-9]{9}$/.test(mobileNumber)) {
      return jsonResponse({ error: 'Enter a valid 10-digit Indian mobile number.' }, 400);
    }
    if (!VALID_ROLES.has(playingRole)) {
      return jsonResponse({ error: 'Select a valid playing role.' }, 400);
    }
    if (fullAddress.length < 8 || fullAddress.length > 400) {
      return jsonResponse({ error: 'Full address must be between 8 and 400 characters.' }, 400);
    }

    const photoEntry = formData.get('playerPhoto');
    const proofEntry = formData.get('paymentProof');
    if (!(photoEntry instanceof File) || !(proofEntry instanceof File)) {
      return jsonResponse({ error: 'Player photograph and payment screenshot are required.' }, 400);
    }
    if (photoEntry.size > MAX_FILE_BYTES || proofEntry.size > MAX_FILE_BYTES) {
      return jsonResponse({ error: 'Each image must be 5MB or smaller.' }, 400);
    }

    const photoBytes = new Uint8Array(await photoEntry.arrayBuffer());
    const proofBytes = new Uint8Array(await proofEntry.arrayBuffer());
    const photoFmt = detectSafeImageFormatWeb(photoBytes);
    const proofFmt = detectSafeImageFormatWeb(proofBytes);

    if (!photoFmt || !proofFmt) {
      return jsonResponse({ error: 'Images must be valid JPG, PNG, or WebP files.' }, 400);
    }

    const { data: existing } = await supabase
      .from('registrations')
      .select('registration_id')
      .eq('mobile_number', mobileNumber)
      .neq('registration_status', 'rejected')
      .maybeSingle();

    if (existing) {
      return jsonResponse(
        { error: `Mobile number already registered (${existing.registration_id}).` },
        409
      );
    }

    const uid = crypto.randomUUID();
    const photoPath = `players/${uid}-photo.${photoFmt.ext}`;
    const proofPath = `payments/${uid}-proof.${proofFmt.ext}`;

    const [p1, p2] = await Promise.all([
      supabase.storage
        .from('spl-private-media')
        .upload(photoPath, photoBytes, { contentType: photoFmt.mime, upsert: false }),
      supabase.storage
        .from('spl-private-media')
        .upload(proofPath, proofBytes, { contentType: proofFmt.mime, upsert: false }),
    ]);

    if (p1.error || p2.error) {
      return jsonResponse({ error: 'Failed to store uploaded verification images.' }, 500);
    }

    const { data: inserted, error: insertErr } = await supabase
      .from('registrations')
      .insert({
        registration_id: '',
        full_name: fullName,
        mobile_number: mobileNumber,
        playing_role: playingRole,
        full_address: fullAddress,
        photo_path: photoPath,
        payment_proof_path: proofPath,
        payment_reference: paymentReference || null,
        fee_amount_inr: 50,
        payment_status: 'pending',
        registration_status: 'pending',
        ip_hash: ipHash,
      })
      .select('registration_id, full_name, playing_role, payment_status, registration_status, fee_amount_inr, created_at')
      .single();

    if (insertErr || !inserted) {
      return jsonResponse({ error: 'Database error while saving registration.' }, 500);
    }

    await supabase.from('activity_logs').insert({
      actor_email: 'public-portal',
      action: 'PLAYER_REGISTERED',
      target_registration_id: inserted.registration_id,
      details: { playing_role: playingRole, fee_inr: 50 },
      ip_hash: ipHash,
    });

    return jsonResponse(
      {
        registrationId: inserted.registration_id,
        fullName: inserted.full_name,
        playingRole: inserted.playing_role,
        paymentStatus: inserted.payment_status,
        registrationStatus: inserted.registration_status,
        feeAmountInr: inserted.fee_amount_inr,
        createdAt: inserted.created_at,
      },
      201
    );
  } catch (err) {
    console.error('CF Register error:', err);
    return jsonResponse({ error: 'Unexpected server error during registration.' }, 500);
  }
};
