import { useState } from 'react';
import { Check, CheckCircle2, Copy, Printer, Search, UserPlus } from 'lucide-react';
import type { PublicRegistrationReceipt } from '../types/spl.ts';

interface RegistrationSuccessProps {
  receipt: PublicRegistrationReceipt;
  onCheckStatus: (registrationId: string) => void;
  onRegisterAnother: () => void;
}

export function RegistrationSuccess({
  receipt,
  onCheckStatus,
  onRegisterAnother,
}: RegistrationSuccessProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(receipt.registrationId);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore if clipboard blocked
    }
  };

  return (
    <section className="border-b border-white/10 bg-[#060913] py-16 lg:py-24">
      <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
        <div className="rounded-xl border border-[#D4AF37]/40 bg-[#090F1E] p-6 sm:p-10 animate-spl-enter">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-[#D4AF37]/15 text-[#FACC15]">
              <CheckCircle2 className="h-7 w-7" />
            </div>
            <div>
              <p className="text-xs font-medium text-[#FACC15]">
                Shrihati Premier League · Season 1
              </p>
              <h2 className="font-display mt-1 text-3xl font-bold text-white sm:text-4xl">
                Registration Submitted Successfully
              </h2>
              <p className="mt-2 text-sm text-slate-300">
                Save your unique Registration ID below. You will need it along with the last 4 digits
                of your mobile number to track approval status.
              </p>
            </div>
          </div>

          {/* Unique Registration ID Showcase */}
          <div className="mt-8 flex flex-col items-start justify-between gap-4 rounded-lg border border-white/10 bg-[#060913] p-5 sm:flex-row sm:items-center">
            <div>
              <p className="text-xs font-medium text-slate-400">Your Unique Registration ID</p>
              <p className="font-mono-tabular mt-1 text-2xl font-bold tracking-wide text-[#FACC15] sm:text-3xl">
                {receipt.registrationId}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-[#0E172A] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:border-[#D4AF37]"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    Copied ID
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy ID
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-[#0E172A] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:border-[#D4AF37]"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Receipt
              </button>
            </div>
          </div>

          {/* Receipt Metadata Grid */}
          <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-b border-white/10 py-5 sm:grid-cols-4">
            <div>
              <dt className="text-xs text-slate-400">Player Name</dt>
              <dd className="mt-1 text-sm font-semibold text-white">{receipt.fullName}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-400">Playing Role</dt>
              <dd className="mt-1 text-sm font-semibold text-white">{receipt.playingRole}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-400">Payment Verification</dt>
              <dd className="mt-1 text-sm font-semibold text-amber-300 capitalize">
                {receipt.paymentStatus} (₹{receipt.feeAmountInr})
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-400">Auction Eligibility</dt>
              <dd className="mt-1 text-sm font-semibold text-amber-300 capitalize">
                {receipt.registrationStatus} Review
              </dd>
            </div>
          </dl>

          {/* Next Steps */}
          <div className="mt-6 space-y-2 text-sm text-slate-300">
            <p className="font-semibold text-white">What happens next?</p>
            <p>
              1. The SPL admin team verifies your ₹50 UPI payment screenshot and player photograph.
            </p>
            <p>
              2. Once approved, your profile enters the official Player Auction on 10 January 2027.
            </p>
            <p>
              3. Matches will be played across 8 teams from 13 to 15 January 2027 at Shrihati.
            </p>
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onCheckStatus(receipt.registrationId)}
              className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#D4AF37] px-5 py-2.5 text-sm font-bold text-[#060913] transition-colors hover:bg-[#FACC15]"
            >
              <Search className="h-4 w-4" />
              Track Status Now
            </button>
            <button
              type="button"
              onClick={onRegisterAnother}
              className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-white/15 px-5 py-2.5 text-sm font-semibold text-slate-200 transition-colors hover:border-white/35 hover:text-white"
            >
              <UserPlus className="h-4 w-4" />
              Register Another Player
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
