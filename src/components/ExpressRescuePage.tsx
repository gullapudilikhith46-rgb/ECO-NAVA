import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Flame,
  Leaf,
  MapPin,
  Minus,
  Plus,
  ShieldCheck,
  Timer,
  Trash2,
} from 'lucide-react';
import { v42Api } from '../services/v42Api';
import {
  STORAGE_CLASS_RULES,
  type StorageClass,
  type V42Batch,
  type VenueStandee,
} from '../types/v42';

interface ExpressRescuePageProps {
  qrToken: string;
  onExitToHome: () => void;
}

const STORAGE_KEYS: StorageClass[] = ['ambient', 'dry', 'chilled', 'frozen'];

function compressPhotoFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read photo file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const maxDim = 960;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const ExpressRescuePage: React.FC<ExpressRescuePageProps> = ({ qrToken, onExitToHome }) => {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mode, setMode] = useState<'production' | 'sandbox'>('production');
  const [venue, setVenue] = useState<VenueStandee | null>(null);

  const [pathway, setPathway] = useState<'human_rescue' | 'biogas_compost'>('human_rescue');
  const [title, setTitle] = useState('');
  const [storageClass, setStorageClass] = useState<StorageClass>('ambient');
  const [quantityMeals, setQuantityMeals] = useState(40);
  const [weightKg, setWeightKg] = useState(14);
  const [packagingIntact, setPackagingIntact] = useState(true);
  const [hygieneDeclared, setHygieneDeclared] = useState(true);
  const [photoDataUrl, setPhotoDataUrl] = useState<string | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // OTP Step
  const [submissionId, setSubmissionId] = useState<string | null>(null);
  const [smsLabel, setSmsLabel] = useState<string>('');
  const [fallbackOtpCode, setFallbackOtpCode] = useState<string | undefined>(undefined);
  const [otpInput, setOtpInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifiedBatch, setVerifiedBatch] = useState<V42Batch | null>(null);

  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    v42Api
      .getPublicVenue(qrToken)
      .then((res) => {
        if (!active) return;
        setVenue(res.venue);
        setMode(res.mode);
        setStorageClass(res.venue.defaultStorageClass);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Invalid or expired QR venue link.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [qrToken]);

  const handlePhotoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError(null);
    if (!file.type.startsWith('image/')) {
      setFormError('Please select a JPEG, PNG, or WebP photo.');
      return;
    }
    try {
      const compressed = await compressPhotoFile(file);
      setPhotoDataUrl(compressed);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not process photo.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!title.trim()) {
      setFormError('Add a short description (e.g., Dinner rice & dal trays).');
      return;
    }
    if (!packagingIntact || !hygieneDeclared) {
      setFormError('Please confirm both safety checkboxes first.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await v42Api.submitExpressRescue(qrToken, {
        pathway,
        title: title.trim(),
        storageClass,
        quantityMeals: pathway === 'human_rescue' ? quantityMeals : 0,
        weightKg,
        packagingIntact,
        hygieneDeclared,
        photoDataUrl,
      });
      setSubmissionId(res.submission.id);
      setSmsLabel(res.submission.smsDeliveryLabel);
      setFallbackOtpCode(res.fallbackOtpCode);
      setOtpInput('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!submissionId) return;
    setFormError(null);
    setVerifying(true);
    try {
      const res = await v42Api.verifyExpressOtp(qrToken, submissionId, otpInput);
      setVerifiedBatch(res.batch);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'OTP verification failed.');
    } finally {
      setVerifying(false);
    }
  };

  const resetForAnother = () => {
    setSubmissionId(null);
    setVerifiedBatch(null);
    setTitle('');
    setPhotoDataUrl(undefined);
    setOtpInput('');
    setFallbackOtpCode(undefined);
    setFormError(null);
  };

  return (
    <div className="min-h-screen bg-[#F2F8F3] dark:bg-[#0E1713] text-[#202B25] dark:text-[#F2F8F3] px-3 py-5 sm:py-8">
      <div className="max-w-lg mx-auto space-y-4">
        {/* Compact Brand Header */}
        <header className="flex items-center justify-between gap-3 px-1">
          <button
            type="button"
            onClick={onExitToHome}
            className="inline-flex items-center gap-1.5 font-display font-bold text-lg text-[#146B45] dark:text-[#A8D96C] cursor-pointer"
          >
            <Leaf className="w-5 h-5" />
            <span>EcoNova Express</span>
          </button>
          <span className="text-[11px] font-semibold text-[#4B6054] dark:text-[#B6CBC0]">
            No login required · {mode === 'sandbox' ? 'Sandbox Demo' : 'Live'}
          </span>
        </header>

        {loading && (
          <div className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-8 text-center text-sm text-[#4B6054]">
            Loading venue standee details…
          </div>
        )}

        {!loading && loadError && (
          <div className="rounded-2xl bg-white dark:bg-[#15221C] border border-red-300 p-6 space-y-4">
            <div className="flex items-start gap-2.5 text-red-700 dark:text-red-300">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <div>
                <h1 className="font-display font-bold text-base">QR Standee Unavailable</h1>
                <p className="text-xs mt-1">{loadError}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onExitToHome}
              className="w-full py-3 rounded-xl bg-[#146B45] text-white text-sm font-semibold cursor-pointer"
            >
              Return to EcoNova Home
            </button>
          </div>
        )}

        {!loading && venue && (
          <>
            {/* Pre-filled Venue Card */}
            <section className="rounded-2xl bg-[#146B45] text-white p-5 space-y-1.5">
              <p className="text-[11px] font-semibold text-[#A8D96C]">
                {venue.venueType} · Express Rescue Standee
              </p>
              <h1 className="font-display text-xl font-bold leading-tight">{venue.venueName}</h1>
              <p className="text-xs text-emerald-100 flex items-start gap-1.5 pt-0.5">
                <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#A8D96C]" />
                <span>{venue.pickupAddress}</span>
              </p>
              <p className="text-[11px] text-emerald-100/90">
                Manager: <strong>{venue.managerName}</strong> ({venue.managerPhoneMasked})
              </p>
              {!venue.active && (
                <p className="mt-2 rounded-lg bg-amber-500/25 border border-amber-300/60 px-3 py-1.5 text-xs font-semibold text-amber-100">
                  This venue QR is currently paused by Admin.
                </p>
              )}
            </section>

            {/* STEP 3: Verified Confirmation */}
            {verifiedBatch ? (
              <section className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#20A66A] p-6 space-y-4">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-7 h-7 text-[#20A66A] shrink-0" />
                  <div>
                    <h2 className="font-display text-lg font-bold">Pickup Dispatched</h2>
                    <p className="text-xs text-[#4B6054] dark:text-[#B6CBC0] mt-0.5">
                      Verified by venue manager OTP and added to the live EcoNova queue.
                    </p>
                  </div>
                </div>
                <div className="rounded-xl bg-[#F2F8F3] dark:bg-[#1C2D25] p-4 space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-[#4B6054]">Batch ID</span>
                    <span className="font-mono font-bold">{verifiedBatch.id}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#4B6054]">Route</span>
                    <span className="font-semibold">
                      {verifiedBatch.tier === 'biogas_compost' ? 'Biogas / Compost' : 'Human Rescue'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#4B6054]">Status</span>
                    <span className="font-semibold text-[#146B45] dark:text-[#A8D96C]">
                      {verifiedBatch.state}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#4B6054]">Driver Handoff OTP</span>
                    <span className="font-mono text-base font-bold text-[#146B45] dark:text-[#A8D96C]">
                      {verifiedBatch.handoffOtp}
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={resetForAnother}
                    className="py-3 rounded-xl bg-[#146B45] text-white text-xs font-semibold cursor-pointer"
                  >
                    List Another Batch
                  </button>
                  <button
                    type="button"
                    onClick={onExitToHome}
                    className="py-3 rounded-xl border border-[#D4E4D8] dark:border-[#274035] text-xs font-semibold cursor-pointer"
                  >
                    Open EcoNova
                  </button>
                </div>
              </section>
            ) : submissionId ? (
              /* STEP 2: Instant OTP Verification */
              <form
                onSubmit={handleVerifyOtp}
                className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-5 space-y-4"
              >
                <div className="space-y-1">
                  <h2 className="font-display text-lg font-bold inline-flex items-center gap-2">
                    <ShieldCheck className="w-5 h-5 text-[#20A66A]" />
                    <span>Enter Manager OTP</span>
                  </h2>
                  <p className="text-xs text-[#4B6054] dark:text-[#B6CBC0]">{smsLabel}</p>
                </div>

                {fallbackOtpCode && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                    <p className="font-semibold">Requires SMS API Key — Fallback Active</p>
                    <p>
                      No live SMS gateway key is configured. Verification code for testing:{' '}
                      <span className="font-mono font-bold text-sm">{fallbackOtpCode}</span>
                    </p>
                  </div>
                )}

                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="6-digit OTP"
                  aria-label="Enter 6-digit manager OTP"
                  className="w-full text-center font-mono text-2xl tracking-[0.35em] py-3.5 rounded-xl border border-[#D4E4D8] dark:border-[#274035] bg-[#F2F8F3] dark:bg-[#0E1713] focus:outline-none focus:ring-2 focus:ring-[#20A66A]"
                />

                {formError && (
                  <p className="text-xs font-medium text-red-700 dark:text-red-300">{formError}</p>
                )}

                <button
                  type="submit"
                  disabled={verifying || otpInput.length !== 6}
                  className="w-full py-3.5 rounded-xl bg-[#146B45] hover:bg-[#0F5234] disabled:opacity-50 text-white text-sm font-bold cursor-pointer"
                >
                  {verifying ? 'Verifying…' : 'Verify & Dispatch Pickup'}
                </button>
              </form>
            ) : (
              /* STEP 1: Sub-30-Second Express Rescue Form */
              <form
                onSubmit={handleSubmit}
                className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-5 space-y-4"
              >
                {/* Pathway Toggle */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPathway('human_rescue')}
                    className={`py-3 px-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      pathway === 'human_rescue'
                        ? 'bg-[#146B45] text-white border-[#146B45]'
                        : 'bg-[#F2F8F3] dark:bg-[#1C2D25] border-[#D4E4D8] dark:border-[#274035]'
                    }`}
                  >
                    <Leaf className="w-4 h-4" />
                    <span>Surplus Food</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPathway('biogas_compost')}
                    className={`py-3 px-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      pathway === 'biogas_compost'
                        ? 'bg-[#D97706] text-white border-[#D97706]'
                        : 'bg-[#F2F8F3] dark:bg-[#1C2D25] border-[#D4E4D8] dark:border-[#274035]'
                    }`}
                  >
                    <Flame className="w-4 h-4" />
                    <span>Organic Waste</span>
                  </button>
                </div>

                {/* Short Item Title */}
                <div className="space-y-1">
                  <label htmlFor="express-title" className="text-xs font-semibold">
                    What is ready for pickup?
                  </label>
                  <input
                    id="express-title"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={
                      pathway === 'human_rescue'
                        ? 'e.g., Sealed lunch rice & curry trays'
                        : 'e.g., Vegetable peels & kitchen trimmings'
                    }
                    className="w-full px-3.5 py-3 rounded-xl border border-[#D4E4D8] dark:border-[#274035] bg-[#F2F8F3] dark:bg-[#0E1713] text-sm focus:outline-none focus:ring-2 focus:ring-[#20A66A]"
                  />
                </div>

                {/* Fast Quantity Steppers */}
                <div className="grid grid-cols-2 gap-3">
                  {pathway === 'human_rescue' && (
                    <div className="rounded-xl bg-[#F2F8F3] dark:bg-[#1C2D25] p-3 space-y-1.5">
                      <span className="text-[11px] font-semibold text-[#4B6054] dark:text-[#B6CBC0]">
                        Est. Meals
                      </span>
                      <div className="flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() => setQuantityMeals((m) => Math.max(5, m - 5))}
                          className="p-2 rounded-lg bg-white dark:bg-[#0E1713] border border-[#D4E4D8] cursor-pointer"
                          aria-label="Decrease meals"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <span className="font-mono text-lg font-bold tabular-nums">{quantityMeals}</span>
                        <button
                          type="button"
                          onClick={() => setQuantityMeals((m) => m + 5)}
                          className="p-2 rounded-lg bg-white dark:bg-[#0E1713] border border-[#D4E4D8] cursor-pointer"
                          aria-label="Increase meals"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}

                  <div
                    className={`rounded-xl bg-[#F2F8F3] dark:bg-[#1C2D25] p-3 space-y-1.5 ${
                      pathway === 'biogas_compost' ? 'col-span-2' : ''
                    }`}
                  >
                    <span className="text-[11px] font-semibold text-[#4B6054] dark:text-[#B6CBC0]">
                      Est. Weight (kg)
                    </span>
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => setWeightKg((w) => Math.max(1, w - 2))}
                        className="p-2 rounded-lg bg-white dark:bg-[#0E1713] border border-[#D4E4D8] cursor-pointer"
                        aria-label="Decrease weight"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="font-mono text-lg font-bold tabular-nums">{weightKg} kg</span>
                      <button
                        type="button"
                        onClick={() => setWeightKg((w) => w + 2)}
                        className="p-2 rounded-lg bg-white dark:bg-[#0E1713] border border-[#D4E4D8] cursor-pointer"
                        aria-label="Increase weight"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Category Storage-Duration Check (NO thermal fields!) */}
                <div className="space-y-1.5">
                  <p className="inline-flex items-center gap-1.5 text-xs font-semibold">
                    <Timer className="w-3.5 h-3.5 text-[#146B45]" />
                    <span>Storage-Duration Category</span>
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {STORAGE_KEYS.map((sc) => {
                      const rule = STORAGE_CLASS_RULES[sc];
                      return (
                        <button
                          key={sc}
                          type="button"
                          onClick={() => setStorageClass(sc)}
                          className={`p-2.5 rounded-xl border text-left cursor-pointer transition-colors ${
                            storageClass === sc
                              ? 'bg-[#146B45] text-white border-[#146B45]'
                              : 'bg-[#F2F8F3] dark:bg-[#1C2D25] border-[#D4E4D8] dark:border-[#274035]'
                          }`}
                        >
                          <div className="text-xs font-bold">{rule.label}</div>
                          <div
                            className={`text-[10px] ${
                              storageClass === sc ? 'text-[#A8D96C]' : 'text-[#4B6054] dark:text-[#B6CBC0]'
                            }`}
                          >
                            Max {rule.maxDurationHours}h window
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Optional Quick Photo */}
                <div className="space-y-2">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handlePhotoPick}
                    className="hidden"
                  />
                  {photoDataUrl ? (
                    <div className="relative rounded-xl overflow-hidden border border-[#D4E4D8]">
                      <img
                        src={photoDataUrl}
                        alt="Captured batch preview"
                        className="w-full h-36 object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setPhotoDataUrl(undefined)}
                        aria-label="Remove photo"
                        className="absolute top-2 right-2 p-2 rounded-lg bg-black/65 text-white cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => fileRef.current?.click()}
                      className="w-full py-3 rounded-xl border border-dashed border-[#146B45]/50 bg-[#F2F8F3] dark:bg-[#1C2D25] text-xs font-semibold text-[#146B45] dark:text-[#A8D96C] inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
                      <span>Take Quick Photo (Optional)</span>
                    </button>
                  )}
                </div>

                {/* Safety Pledges */}
                <div className="space-y-2 text-xs">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={packagingIntact}
                      onChange={(e) => setPackagingIntact(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-[#146B45]"
                    />
                    <span>Containers are sealed, clean, and protected from contamination.</span>
                  </label>
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hygieneDeclared}
                      onChange={(e) => setHygieneDeclared(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-[#146B45]"
                    />
                    <span>Prepared within category safe duration (FSSAI-style hygiene declaration).</span>
                  </label>
                </div>

                {formError && (
                  <p className="text-xs font-medium text-red-700 dark:text-red-300">{formError}</p>
                )}

                <button
                  type="submit"
                  disabled={submitting || !venue.active}
                  className="w-full py-3.5 rounded-xl bg-[#146B45] hover:bg-[#0F5234] disabled:opacity-50 text-white text-sm font-bold cursor-pointer"
                >
                  {submitting ? 'Sending OTP…' : 'Send Instant OTP & Request Pickup'}
                </button>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
};
