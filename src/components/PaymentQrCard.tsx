import { useState } from 'react';
import { Check, Copy, Smartphone } from 'lucide-react';

interface PaymentQrCardProps {
  upiId: string;
  upiName: string;
  feeAmountInr: number;
}

const OFFICIAL_QR_IMAGE = '/assets/aistudio/IMG-20270101-WA0036_aff24845.jpg';

export function PaymentQrCard({ upiId, upiName, feeAmountInr }: PaymentQrCardProps) {
  const [copied, setCopied] = useState(false);

  const upiUri = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(
    upiName
  )}&am=${feeAmountInr}&cu=INR&tn=${encodeURIComponent('SPL Season 1 Registration')}`;

  const handleCopyUpi = async () => {
    try {
      await navigator.clipboard.writeText(upiId);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard fallback ignored if blocked
    }
  };

  return (
    <div className="flex flex-col items-center rounded-xl border border-white/10 bg-[#060913] p-5 text-center sm:p-6">
      <div className="w-full max-w-[300px] overflow-hidden rounded-xl bg-white p-2 shadow-lg">
        <img
          src={OFFICIAL_QR_IMAGE}
          alt={`Official UPI QR Code for ${upiName} (${upiId})`}
          className="h-auto w-full rounded-lg object-contain"
        />
      </div>

      <div className="mt-5 w-full space-y-2.5">
        <p className="text-sm font-semibold text-white">
          Pay exactly <span className="font-mono-tabular text-[#FACC15]">₹{feeAmountInr}</span> to{' '}
          {upiName}
        </p>

        <div className="flex flex-wrap items-center justify-center gap-2">
          <code className="font-mono-tabular rounded-lg border border-white/10 bg-[#090F1E] px-3 py-1.5 text-sm font-medium text-white">
            {upiId}
          </code>
          <button
            type="button"
            onClick={handleCopyUpi}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-[#0E172A] px-3 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:border-[#D4AF37] hover:text-white whitespace-nowrap shrink-0"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Copy UPI ID
              </>
            )}
          </button>
        </div>

        <a
          href={upiUri}
          className="mt-1 inline-flex items-center justify-center gap-2 rounded-lg border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-4 py-2 text-xs font-semibold text-[#FACC15] transition-colors hover:bg-[#D4AF37]/20"
        >
          <Smartphone className="h-4 w-4" />
          Open UPI App to Pay ₹{feeAmountInr}
        </a>

        <p className="pt-1 text-xs text-slate-400">
          Take a screenshot after payment — you will upload it in the next step.
        </p>
      </div>
    </div>
  );
}
