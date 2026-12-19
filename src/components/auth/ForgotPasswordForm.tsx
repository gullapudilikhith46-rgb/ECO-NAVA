import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Loader2,
  Mail,
} from 'lucide-react';
import { econovaApi } from '../../services/api.ts';
import type { AuthView } from '../../types/econova.ts';

interface ForgotPasswordFormProps {
  onSwitchView: (view: AuthView) => void;
}

export const ForgotPasswordForm: React.FC<ForgotPasswordFormProps> = ({
  onSwitchView,
}) => {
  const [email, setEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmationMessage, setConfirmationMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmed = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError('Please enter a valid email address.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await econovaApi.auth.forgotPassword(trimmed);
      setConfirmationMessage(res.message);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to submit reset request right now.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {confirmationMessage ? (
        <div className="rounded-xl bg-[#D8F3DC]/60 border border-[#2D6A4F]/30 p-4 space-y-2.5 text-xs text-[#1B4332]">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <p className="font-semibold leading-relaxed">{confirmationMessage}</p>
          </div>
          <p className="text-[#475569] leading-relaxed">
            For security, this confirmation is identical whether an email is registered or not. If
            you received a reset token from your administrator or server console, continue to the
            password reset screen below.
          </p>
          <button
            type="button"
            onClick={() => onSwitchView('reset-password')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] text-white font-semibold cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Enter Reset Token</span>
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-800"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="forgot-email"
              className="block text-xs font-semibold text-[#0F172A] mb-1.5"
            >
              Registered Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="forgot-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@organization.org"
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-[#E2E8F0] bg-white text-sm text-[#0F172A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Preparing reset link...</span>
              </>
            ) : (
              <span>Send Reset Instructions</span>
            )}
          </button>
        </form>
      )}

      <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
        <button
          type="button"
          onClick={() => onSwitchView('login')}
          className="inline-flex items-center gap-1.5 text-[#475569] hover:text-[#0F172A] font-medium cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Sign In</span>
        </button>
        <button
          type="button"
          onClick={() => onSwitchView('reset-password')}
          className="text-[#1B4332] font-semibold hover:underline cursor-pointer"
        >
          Have a reset token?
        </button>
      </div>
    </div>
  );
};
