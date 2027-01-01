import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Receipt,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { fetchCaptchaChallenge, submitRegistration } from '../lib/api.ts';
import type {
  CaptchaChallenge,
  PlayingRole,
  PublicAppConfig,
  PublicRegistrationReceipt,
} from '../types/spl.ts';
import { PaymentQrCard } from './PaymentQrCard.tsx';

interface RegistrationSectionProps {
  config: PublicAppConfig;
  onSuccess: (receipt: PublicRegistrationReceipt) => void;
}

const PLAYING_ROLES: PlayingRole[] = ['Batsman', 'Bowler', 'All-Rounder', 'Wicket-Keeper'];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const DRAFT_STORAGE_KEY = 'spl_registration_draft_v1';

interface RegistrationDraft {
  step: 1 | 2 | 3;
  fullName: string;
  mobileNumber: string;
  playingRole: PlayingRole;
  fullAddress: string;
  paymentReference: string;
}

function loadSavedDraft(): Partial<RegistrationDraft> {
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Partial<RegistrationDraft>;
  } catch {
    return {};
  }
}

export function RegistrationSection({ config, onSuccess }: RegistrationSectionProps) {
  const initialDraft = loadSavedDraft();
  const [step, setStep] = useState<1 | 2 | 3>(
    initialDraft.step === 2 || initialDraft.step === 3 ? initialDraft.step : 1
  );

  const [fullName, setFullName] = useState(initialDraft.fullName || '');
  const [mobileNumber, setMobileNumber] = useState(initialDraft.mobileNumber || '');
  const [playingRole, setPlayingRole] = useState<PlayingRole>(
    initialDraft.playingRole && PLAYING_ROLES.includes(initialDraft.playingRole)
      ? initialDraft.playingRole
      : 'All-Rounder'
  );
  const [fullAddress, setFullAddress] = useState(initialDraft.fullAddress || '');
  const [paymentReference, setPaymentReference] = useState(initialDraft.paymentReference || '');

  const [playerPhoto, setPlayerPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string>('');
  const [paymentProof, setPaymentProof] = useState<File | null>(null);
  const [proofPreview, setProofPreview] = useState<string>('');

  const [captcha, setCaptcha] = useState<CaptchaChallenge | null>(null);
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [captchaLoading, setCaptchaLoading] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    try {
      const payload: RegistrationDraft = {
        step,
        fullName,
        mobileNumber,
        playingRole,
        fullAddress,
        paymentReference,
      };
      window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [step, fullName, mobileNumber, playingRole, fullAddress, paymentReference]);

  const loadCaptcha = async () => {
    setCaptchaLoading(true);
    try {
      const challenge = await fetchCaptchaChallenge();
      setCaptcha(challenge);
      setCaptchaAnswer('');
    } catch {
      setErrorMsg('Unable to load security check. Please refresh.');
    } finally {
      setCaptchaLoading(false);
    }
  };

  useEffect(() => {
    void loadCaptcha();
  }, []);

  useEffect(() => {
    return () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview);
    };
  }, [photoPreview]);

  useEffect(() => {
    return () => {
      if (proofPreview) URL.revokeObjectURL(proofPreview);
    };
  }, [proofPreview]);

  const handleFilePick = (e: ChangeEvent<HTMLInputElement>, kind: 'photo' | 'proof') => {
    setErrorMsg('');
    const file = e.target.files?.[0];
    if (!file) return;

    if (!ALLOWED_TYPES.has(file.type)) {
      setErrorMsg('Please select a JPG, PNG, or WebP image.');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setErrorMsg('Image must be 5 MB or smaller.');
      e.target.value = '';
      return;
    }

    const url = URL.createObjectURL(file);
    if (kind === 'photo') {
      setPlayerPhoto(file);
      setPhotoPreview(url);
    } else {
      setPaymentProof(file);
      setProofPreview(url);
    }
  };

  const handleNextFromStep1 = () => {
    setErrorMsg('');
    const cleanMobile = mobileNumber.replace(/\s+/g, '');
    if (fullName.trim().length < 2) {
      setErrorMsg('Please enter your full name.');
      return;
    }
    if (!/^[6-9][0-9]{9}$/.test(cleanMobile)) {
      setErrorMsg('Enter a valid 10-digit mobile number starting with 6–9.');
      return;
    }
    if (fullAddress.trim().length < 8) {
      setErrorMsg('Please enter your address.');
      return;
    }
    setStep(2);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNextFromStep2 = () => {
    setErrorMsg('');
    setStep(3);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!playerPhoto) {
      setErrorMsg('Please upload your player photo.');
      return;
    }
    if (!paymentProof) {
      setErrorMsg('Please upload your ₹50 payment screenshot.');
      return;
    }
    if (!captcha || !captchaAnswer.trim()) {
      setErrorMsg('Please answer the quick security question.');
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('fullName', fullName.trim());
      formData.append('mobileNumber', mobileNumber.replace(/\s+/g, ''));
      formData.append('playingRole', playingRole);
      formData.append('fullAddress', fullAddress.trim());
      formData.append('paymentReference', paymentReference.trim());
      formData.append('playerPhoto', playerPhoto);
      formData.append('paymentProof', paymentProof);
      formData.append('captchaAnswer', captchaAnswer.trim());
      formData.append('captchaToken', captcha.challengeToken);

      const receipt = await submitRegistration(formData);
      try {
        window.localStorage.removeItem(DRAFT_STORAGE_KEY);
      } catch {
        // Ignore storage error
      }
      onSuccess(receipt);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Registration failed. Please try again.');
      await loadCaptcha();
    } finally {
      setSubmitting(false);
    }
  };

  const steps = [
    { num: 1 as const, label: 'Your Details' },
    { num: 2 as const, label: `Pay ₹${config.feeAmountInr}` },
    { num: 3 as const, label: 'Upload & Finish' },
  ];

  return (
    <section className="min-h-[calc(100vh-140px)] bg-[#060913] py-10 sm:py-14">
      <div className="mx-auto max-w-2xl px-4 sm:px-6">
        <div className="text-center">
          <p className="text-xs font-medium text-[#FACC15]">SPL Season 1 · Entry Fee ₹{config.feeAmountInr}</p>
          <h1 className="font-display mt-1.5 text-3xl font-bold text-white sm:text-4xl">
            Player Registration
          </h1>
          <p className="mt-1.5 text-sm text-slate-400">
            Simple 3-step signup. Takes less than 2 minutes.
          </p>
        </div>

        {/* Step Indicator */}
        <div className="mt-8 grid grid-cols-3 gap-2">
          {steps.map((s) => {
            const isCurrent = step === s.num;
            const isDone = step > s.num;
            return (
              <button
                key={s.num}
                type="button"
                onClick={() => {
                  if (s.num < step) setStep(s.num);
                }}
                className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-xs font-semibold transition-colors ${
                  isCurrent
                    ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#FACC15]'
                    : isDone
                    ? 'cursor-pointer border-emerald-500/40 bg-emerald-950/30 text-emerald-300'
                    : 'border-white/10 bg-[#090F1E] text-slate-500'
                }`}
              >
                {isDone ? (
                  <Check className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <span className="font-mono-tabular">{s.num}.</span>
                )}
                <span className="truncate">{s.label}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-6 rounded-xl border border-white/10 bg-[#090F1E] p-6 sm:p-8">
          {errorMsg && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-3 text-sm text-red-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* STEP 1: Basic Player Details */}
          {step === 1 && (
            <div className="space-y-5 animate-spl-enter">
              <div>
                <label htmlFor="reg-name" className="block text-sm font-medium text-slate-200">
                  Full Name
                </label>
                <input
                  id="reg-name"
                  type="text"
                  maxLength={100}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your full name"
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#060913] px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-[#D4AF37] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="reg-mobile" className="block text-sm font-medium text-slate-200">
                  Mobile Number
                </label>
                <input
                  id="reg-mobile"
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  value={mobileNumber}
                  onChange={(e) => setMobileNumber(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder="10-digit WhatsApp / phone number"
                  className="font-mono-tabular mt-1.5 w-full rounded-lg border border-white/15 bg-[#060913] px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-[#D4AF37] focus:outline-none"
                />
              </div>

              <div>
                <span className="block text-sm font-medium text-slate-200">Playing Role</span>
                <div className="mt-2 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {PLAYING_ROLES.map((role) => (
                    <button
                      key={role}
                      type="button"
                      onClick={() => setPlayingRole(role)}
                      className={`cursor-pointer rounded-lg border px-3 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        playingRole === role
                          ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#FACC15]'
                          : 'border-white/15 bg-[#060913] text-slate-300 hover:border-white/30'
                      }`}
                    >
                      {role}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="reg-address" className="block text-sm font-medium text-slate-200">
                  Full Address
                </label>
                <textarea
                  id="reg-address"
                  rows={2}
                  maxLength={400}
                  value={fullAddress}
                  onChange={(e) => setFullAddress(e.target.value)}
                  placeholder="Village / Ward, Shrihati, District"
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#060913] px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-[#D4AF37] focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={handleNextFromStep1}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#D4AF37] px-6 py-3.5 text-sm font-bold text-[#060913] transition-colors hover:bg-[#FACC15]"
              >
                Next: Pay ₹{config.feeAmountInr} via QR
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* STEP 2: Uploaded Official QR Code Payment */}
          {step === 2 && (
            <div className="space-y-6 animate-spl-enter">
              <div className="text-center">
                <h2 className="font-display text-2xl font-bold text-white">
                  Scan & Pay ₹{config.feeAmountInr}
                </h2>
                <p className="mt-1 text-sm text-slate-400">
                  Use Google Pay, PhonePe, Paytm, or any UPI app.
                </p>
              </div>

              <PaymentQrCard
                upiId={config.upiId}
                upiName={config.upiName}
                feeAmountInr={config.feeAmountInr}
              />

              <div className="flex flex-col gap-3 sm:flex-row">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/15 px-5 py-3 text-sm font-semibold text-slate-200 hover:border-white/35 sm:w-auto"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </button>
                <button
                  type="button"
                  onClick={handleNextFromStep2}
                  className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#D4AF37] px-6 py-3 text-sm font-bold text-[#060913] transition-colors hover:bg-[#FACC15]"
                >
                  I Have Paid ₹{config.feeAmountInr} — Next
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: Upload Photo + Screenshot + Submit */}
          {step === 3 && (
            <form onSubmit={handleSubmit} className="space-y-5 animate-spl-enter" noValidate>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <span className="block text-sm font-medium text-slate-200">
                    1. Your Photo <span className="text-[#FACC15]">*</span>
                  </span>
                  {photoPreview ? (
                    <div className="relative mt-2 overflow-hidden rounded-lg border border-white/15 bg-[#060913]">
                      <img
                        src={photoPreview}
                        alt="Player preview"
                        className="h-44 w-full object-cover"
                      />
                      <button
                        type="button"
                        aria-label="Remove player photo"
                        onClick={() => {
                          setPlayerPhoto(null);
                          setPhotoPreview('');
                        }}
                        className="absolute right-2 top-2 flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-black/75 text-white hover:bg-red-600"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <label className="mt-2 flex h-44 cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-white/25 bg-[#060913] px-4 text-center transition-colors hover:border-[#D4AF37]">
                      <Camera className="h-7 w-7 text-[#D4AF37]" />
                      <span className="mt-2 text-xs font-semibold text-white">
                        Tap to Upload Photo
                      </span>
                      <span className="mt-1 text-xs text-slate-400">JPG / PNG · Max 5MB</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => handleFilePick(e, 'photo')}
                        className="sr-only"
                      />
                    </label>
                  )}
                </div>

                <div>
                  <span className="block text-sm font-medium text-slate-200">
                    2. Payment Screenshot <span className="text-[#FACC15]">*</span>
                  </span>
                  {proofPreview ? (
                    <div className="relative mt-2 overflow-hidden rounded-lg border border-white/15 bg-[#060913]">
                      <img
                        src={proofPreview}
                        alt="Payment screenshot preview"
                        className="h-44 w-full object-cover"
                      />
                      <button
                        type="button"
                        aria-label="Remove payment screenshot"
                        onClick={() => {
                          setPaymentProof(null);
                          setProofPreview('');
                        }}
                        className="absolute right-2 top-2 flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-black/75 text-white hover:bg-red-600"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <label className="mt-2 flex h-44 cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-white/25 bg-[#060913] px-4 text-center transition-colors hover:border-[#D4AF37]">
                      <Receipt className="h-7 w-7 text-[#D4AF37]" />
                      <span className="mt-2 text-xs font-semibold text-white">
                        Tap to Upload Proof
                      </span>
                      <span className="mt-1 text-xs text-slate-400">₹50 UPI screenshot</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => handleFilePick(e, 'proof')}
                        className="sr-only"
                      />
                    </label>
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="reg-utr" className="block text-xs font-medium text-slate-300">
                  UPI Reference / UTR (Optional)
                </label>
                <input
                  id="reg-utr"
                  type="text"
                  maxLength={64}
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                  placeholder="Optional 12-digit transaction ID"
                  className="font-mono-tabular mt-1 w-full rounded-lg border border-white/15 bg-[#060913] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-[#D4AF37] focus:outline-none"
                />
              </div>

              <div className="flex flex-col gap-2.5 rounded-lg border border-white/10 bg-[#060913] p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex-1">
                  <div className="flex items-center gap-3">
                    <label htmlFor="reg-captcha" className="text-sm font-medium text-slate-200">
                      {captcha?.question || 'Security check...'}
                    </label>
                    <button
                      type="button"
                      onClick={() => void loadCaptcha()}
                      disabled={captchaLoading}
                      aria-label="New question"
                      className="cursor-pointer text-[#FACC15] hover:opacity-80 disabled:opacity-40"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${captchaLoading ? 'animate-spin' : ''}`} />
                    </button>
                  </div>
                </div>
                <input
                  id="reg-captcha"
                  type="text"
                  inputMode="numeric"
                  required
                  value={captchaAnswer}
                  onChange={(e) => setCaptchaAnswer(e.target.value)}
                  placeholder="Answer"
                  className="font-mono-tabular w-full rounded-lg border border-white/15 bg-[#090F1E] px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-[#D4AF37] focus:outline-none sm:w-28"
                />
              </div>

              <div className="flex flex-col gap-3 pt-1 sm:flex-row">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/15 px-5 py-3 text-sm font-semibold text-slate-200 hover:border-white/35"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#D4AF37] px-6 py-3 text-sm font-bold text-[#060913] transition-colors hover:bg-[#FACC15] disabled:opacity-60"
                >
                  <Upload className="h-4 w-4" />
                  {submitting ? 'Submitting...' : 'Complete Registration'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
