import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, Clock, Search, XCircle } from 'lucide-react';
import { lookupRegistrationStatus } from '../lib/api.ts';
import { useLiveSync } from '../lib/liveSync.ts';
import type { MaskedRegistrationStatus } from '../types/spl.ts';

interface StatusTrackerSectionProps {
  prefillRegistrationId?: string;
}

function renderStatusSummary(status: string, labelPrefix: string) {
  if (status === 'verified' || status === 'approved') {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-400">
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        <span className="capitalize">
          {labelPrefix}: {status}
        </span>
      </span>
    );
  }
  if (status === 'rejected') {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-red-400">
        <XCircle className="h-4 w-4 shrink-0" />
        <span className="capitalize">
          {labelPrefix}: {status}
        </span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-amber-300">
      <Clock className="h-4 w-4 shrink-0" />
      <span className="capitalize">
        {labelPrefix}: {status}
      </span>
    </span>
  );
}

export function StatusTrackerSection({ prefillRegistrationId }: StatusTrackerSectionProps) {
  const [registrationId, setRegistrationId] = useState(prefillRegistrationId || '');
  const [mobileLast4, setMobileLast4] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [result, setResult] = useState<MaskedRegistrationStatus | null>(null);

  useEffect(() => {
    if (prefillRegistrationId) {
      setRegistrationId(prefillRegistrationId);
    }
  }, [prefillRegistrationId]);

  const refreshStatus = useCallback(() => {
    if (!result) return;
    const cleanId = registrationId.trim().toUpperCase();
    const cleanLast4 = mobileLast4.trim();
    if (!/^SPL-S1-\d{4,}$/.test(cleanId) || !/^\d{4}$/.test(cleanLast4)) return;
    lookupRegistrationStatus(cleanId, cleanLast4)
      .then((data) => setResult(data))
      .catch(() => {
        // Ignore silent refresh error
      });
  }, [mobileLast4, registrationId, result]);

  useLiveSync(['registrations', 'all'], refreshStatus, Boolean(result));

  const handleLookup = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setResult(null);

    const cleanId = registrationId.trim().toUpperCase();
    const cleanLast4 = mobileLast4.trim();

    if (!/^SPL-S1-\d{4,}$/.test(cleanId)) {
      setErrorMsg('Enter a valid Registration ID (example: SPL-S1-0001).');
      return;
    }
    if (!/^\d{4}$/.test(cleanLast4)) {
      setErrorMsg('Enter the last 4 digits of your registered mobile number.');
      return;
    }

    setLoading(true);
    try {
      const data = await lookupRegistrationStatus(cleanId, cleanLast4);
      setResult(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to find registration.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section id="status" className="min-h-[calc(100vh-140px)] bg-[#060913] py-14 lg:py-20">
      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
        <div className="text-center">
          <p className="text-sm font-medium text-[#FACC15]">Verification Tracker</p>
          <h2
            className="font-display mt-2 text-3xl font-bold tracking-tight text-white sm:text-4xl"
            style={{ textWrap: 'balance' }}
          >
            Check Your Registration Status
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-slate-300">
            Enter your SPL Registration ID and the last 4 digits of your mobile number. Personal
            contact details and uploaded images remain masked for privacy.
          </p>
        </div>

        <form
          onSubmit={handleLookup}
          className="mt-8 grid gap-4 rounded-xl border border-white/10 bg-[#060913] p-6 sm:grid-cols-12 sm:items-end"
          noValidate
        >
          <div className="sm:col-span-5">
            <label htmlFor="status-reg-id" className="block text-xs font-medium text-slate-300">
              Registration ID
            </label>
            <input
              id="status-reg-id"
              type="text"
              value={registrationId}
              onChange={(e) => setRegistrationId(e.target.value.toUpperCase())}
              placeholder="SPL-S1-0001"
              className="font-mono-tabular mt-1.5 w-full rounded-lg border border-white/15 bg-[#090F1E] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-[#D4AF37] focus:outline-none"
            />
          </div>

          <div className="sm:col-span-4">
            <label htmlFor="status-last4" className="block text-xs font-medium text-slate-300">
              Last 4 Digits of Mobile
            </label>
            <input
              id="status-last4"
              type="text"
              inputMode="numeric"
              maxLength={4}
              value={mobileLast4}
              onChange={(e) => setMobileLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="3210"
              className="font-mono-tabular mt-1.5 w-full rounded-lg border border-white/15 bg-[#090F1E] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-[#D4AF37] focus:outline-none"
            />
          </div>

          <div className="sm:col-span-3">
            <button
              type="submit"
              disabled={loading}
              className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#D4AF37] px-4 py-2.5 text-sm font-bold text-[#060913] transition-colors hover:bg-[#FACC15] disabled:opacity-60 whitespace-nowrap"
            >
              <Search className="h-4 w-4" />
              {loading ? 'Checking...' : 'Check Status'}
            </button>
          </div>
        </form>

        {errorMsg && (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2.5 rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-3 text-sm text-red-200"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
            <span>{errorMsg}</span>
          </div>
        )}

        {result && (
          <div className="mt-6 rounded-xl border border-white/10 bg-[#060913] p-6 animate-spl-enter">
            <div className="flex flex-col justify-between gap-4 border-b border-white/10 pb-5 sm:flex-row sm:items-center">
              <div>
                <p className="font-mono-tabular text-xs font-medium text-[#FACC15]">
                  {result.registrationId}
                </p>
                <h3 className="mt-1 text-xl font-bold text-white">
                  {result.playerNameMasked} · {result.playingRole}
                </h3>
              </div>
              <p className="font-mono-tabular text-xs text-slate-400">
                Registered {new Date(result.createdAt).toLocaleDateString('en-IN')}
              </p>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div className="rounded-lg border border-white/10 bg-[#090F1E] p-4">
                <p className="text-xs text-slate-400">₹50 Payment Proof Status</p>
                <div className="mt-2">{renderStatusSummary(result.paymentStatus, 'Payment')}</div>
              </div>
              <div className="rounded-lg border border-white/10 bg-[#090F1E] p-4">
                <p className="text-xs text-slate-400">SPL Season 1 Auction Status</p>
                <div className="mt-2">
                  {renderStatusSummary(result.registrationStatus, 'Registration')}
                </div>
              </div>
            </div>

            <p className="mt-4 text-xs text-slate-400">
              {result.registrationStatus === 'approved'
                ? 'Your entry is confirmed for the 10 January 2027 SPL Season 1 Player Auction in Shrihati.'
                : result.registrationStatus === 'rejected'
                ? 'This application was not approved. You may submit a corrected registration or contact the SPL organizing desk.'
                : 'Your payment proof and photograph are queued for review by tournament officials.'}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
