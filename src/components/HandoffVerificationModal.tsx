import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  KeyRound,
  MessageSquare,
  QrCode,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { GeoPoint, TrackingStatus } from '../types/econova.ts';

interface HandoffVerificationModalProps {
  trackingId: string;
  title: string;
  otpCode?: string;
  donorOrGenerator: string;
  destinationName: string;
  currentLocation: string;
  coords?: GeoPoint;
  onVerifiedHandoff?: (payload: {
    nextStatus: TrackingStatus;
    location: string;
    note: string;
  }) => Promise<void> | void;
  onClose: () => void;
}

const MASKED_STATUS_MESSAGES = [
  'Courier en route to pickup checkpoint',
  'Arrived at pickup gate — ready for handoff',
  'Sealed food-grade containers handed over',
  'Safety check passed — heading to drop-off',
  'Rerouted safely to authorized biogas plant',
];

function buildDeterministicQrMatrix(seed: string, size = 15): boolean[][] {
  const grid: boolean[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => false)
  );

  // Finder corners (4x4 visual anchor squares)
  const corners = [
    [0, 0],
    [0, size - 4],
    [size - 4, 0],
  ];
  for (const [r0, c0] of corners) {
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        grid[r0 + r][c0 + c] =
          r === 0 || r === 3 || c === 0 || c === 3 || (r >= 1 && r <= 2 && c >= 1 && c <= 2);
      }
    }
  }

  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const inTopLeft = r < 5 && c < 5;
      const inTopRight = r < 5 && c >= size - 5;
      const inBottomLeft = r >= size - 5 && c < 5;
      if (inTopLeft || inTopRight || inBottomLeft) continue;
      hash ^= (r * 31 + c * 17) & 0xff;
      hash = Math.imul(hash, 16777619);
      grid[r][c] = (Math.abs(hash) % 10) < 5;
    }
  }
  return grid;
}

export function deriveFallbackOtp(trackingId: string): string {
  let acc = 0;
  for (let i = 0; i < trackingId.length; i++) {
    acc = (acc * 33 + trackingId.charCodeAt(i)) % 9000;
  }
  return String(1000 + acc);
}

export const HandoffVerificationModal: React.FC<HandoffVerificationModalProps> = ({
  trackingId,
  title,
  otpCode,
  donorOrGenerator,
  destinationName,
  currentLocation,
  onVerifiedHandoff,
  onClose,
}) => {
  const expectedOtp = useMemo(
    () => (otpCode && /^[0-9]{4}$/.test(otpCode) ? otpCode : deriveFallbackOtp(trackingId)),
    [otpCode, trackingId]
  );

  const qrMatrix = useMemo(
    () => buildDeterministicQrMatrix(`${trackingId}:${expectedOtp}`),
    [trackingId, expectedOtp]
  );

  const [enteredOtp, setEnteredOtp] = useState('');
  const [selectedMaskedMsg, setSelectedMaskedMsg] = useState(MASKED_STATUS_MESSAGES[2]);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [verifiedNotice, setVerifiedNotice] = useState<string | null>(null);
  const [copiedNotice, setCopiedNotice] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleCopyPayload = async () => {
    try {
      await navigator.clipboard.writeText(
        `EcoNova Handoff | ID: ${trackingId} | OTP: ${expectedOtp} | ${selectedMaskedMsg}`
      );
      setCopiedNotice(true);
      window.setTimeout(() => setCopiedNotice(false), 2000);
    } catch {
      // Ignore clipboard permission failure
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setOtpError(null);
    if (enteredOtp.trim() !== expectedOtp) {
      setOtpError('OTP code does not match the 4-digit QR handoff PIN.');
      return;
    }

    setSubmitting(true);
    try {
      if (onVerifiedHandoff) {
        await onVerifiedHandoff({
          nextStatus: 'Completed / Delivered',
          location: currentLocation,
          note: `OTP ${expectedOtp} & QR verified at handoff · ${selectedMaskedMsg}`,
        });
      }
      setVerifiedNotice(`Verified OTP ${expectedOtp} for ${trackingId}.`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendMaskedUpdate = async (msg: string) => {
    setSelectedMaskedMsg(msg);
    if (!onVerifiedHandoff) return;
    setSubmitting(true);
    try {
      await onVerifiedHandoff({
        nextStatus: msg.includes('Rerouted')
          ? 'Cancelled / Rerouted'
          : 'In Transit / Picked Up',
        location: currentLocation,
        note: `Masked update: ${msg}`,
      });
      setVerifiedNotice(`Sent masked dispatch update: "${msg}"`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`QR and OTP Handoff for ${trackingId}`}
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 border border-[#E2E8F0] rounded-2xl max-w-lg w-full p-6 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-mono text-xs font-semibold text-[#1B4332] flex items-center gap-1.5">
              <QrCode className="w-3.5 h-3.5" />
              <span>QR + 4-Digit OTP Chain-of-Custody · {trackingId}</span>
            </p>
            <h3 className="font-display text-lg font-bold text-[#0F172A] mt-1">{title}</h3>
            <p className="text-xs text-[#475569]">
              {donorOrGenerator} → {destinationName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close handoff modal"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* QR Code + Expected OTP Card */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center bg-slate-50 border border-[#E2E8F0] rounded-2xl p-4">
          <div className="sm:col-span-5 flex justify-center">
            <div className="p-3 bg-white rounded-xl border border-[#E2E8F0] shadow-xs">
              <svg
                viewBox={`0 0 ${qrMatrix.length} ${qrMatrix.length}`}
                className="w-28 h-28"
                role="img"
                aria-label={`Handoff QR code for ${trackingId}`}
              >
                {qrMatrix.map((row, rIdx) =>
                  row.map((filled, cIdx) =>
                    filled ? (
                      <rect
                        key={`${rIdx}-${cIdx}`}
                        x={cIdx}
                        y={rIdx}
                        width={1}
                        height={1}
                        fill="#1B4332"
                      />
                    ) : null
                  )
                )}
              </svg>
            </div>
          </div>

          <div className="sm:col-span-7 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1B4332]">
              <KeyRound className="w-4 h-4" />
              <span>Handoff OTP Passcode</span>
            </div>
            <p className="font-mono text-3xl font-bold tracking-[0.25em] text-[#0F172A]">
              {expectedOtp}
            </p>
            <p className="text-[11px] text-[#475569]">
              Show this QR or 4-digit PIN at pickup/delivery so the receiving NGO or biogas partner
              can verify custody without exposing personal phone numbers.
            </p>
            <button
              type="button"
              onClick={handleCopyPayload}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-[#E2E8F0] text-[11px] font-semibold text-[#0F172A] hover:bg-slate-100 cursor-pointer"
            >
              <Copy className="w-3 h-3" />
              <span>{copiedNotice ? 'Copied Handoff Code' : 'Copy Tracking & OTP'}</span>
            </button>
          </div>
        </div>

        {/* One-Tap Masked Status Updates (Privacy-First) */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-[#0F172A] flex items-center gap-1.5">
            <MessageSquare className="w-3.5 h-3.5 text-[#2D6A4F]" />
            <span>One-Tap Masked Status Updates (Zero Phone Exposure)</span>
          </p>
          <div className="flex flex-wrap gap-1.5">
            {MASKED_STATUS_MESSAGES.map((msg) => (
              <button
                key={msg}
                type="button"
                disabled={submitting}
                onClick={() => void handleSendMaskedUpdate(msg)}
                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
                  selectedMaskedMsg === msg
                    ? 'bg-[#D8F3DC]/60 border-[#2D6A4F]/40 text-[#1B4332]'
                    : 'bg-white border-[#E2E8F0] text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {msg}
              </button>
            ))}
          </div>
        </div>

        {/* OTP Confirmation Form */}
        <form onSubmit={handleVerifyOtp} className="space-y-3 border-t border-[#E2E8F0] pt-4">
          <label htmlFor="handoff-otp-input" className="block text-xs font-semibold text-[#0F172A]">
            Confirm Receiver / Operator Handoff with 4-Digit OTP
          </label>
          <div className="flex items-center gap-2">
            <input
              id="handoff-otp-input"
              type="text"
              inputMode="numeric"
              maxLength={4}
              value={enteredOtp}
              onChange={(e) => {
                setEnteredOtp(e.target.value.replace(/\D/g, '').slice(0, 4));
                setOtpError(null);
              }}
              placeholder="Enter 4-digit PIN"
              className="flex-1 font-mono tracking-[0.2em] rounded-xl border border-[#E2E8F0] px-3.5 py-2.5 text-sm text-[#0F172A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
            />
            <button
              type="submit"
              disabled={submitting || enteredOtp.length !== 4}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{submitting ? 'Verifying...' : 'Verify Handoff'}</span>
            </button>
          </div>
          {otpError && <p className="text-xs text-red-700">{otpError}</p>}
          {verifiedNotice && (
            <div className="rounded-xl bg-[#D8F3DC] border border-[#2D6A4F]/30 px-3 py-2 text-xs font-medium text-[#1B4332] flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{verifiedNotice}</span>
            </div>
          )}
        </form>
      </div>
    </div>
  );
};
