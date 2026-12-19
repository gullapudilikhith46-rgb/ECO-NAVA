import React from 'react';
import { Check, Circle } from 'lucide-react';

interface PasswordStrengthMeterProps {
  password: string;
}

export function evaluatePasswordStrength(password: string) {
  const hasMinLen = password.length >= 8;
  const hasLetter = /[A-Za-z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasMixedOrSymbol = /[A-Z]/.test(password) && /[^A-Za-z0-9]/.test(password);

  let score = 0;
  if (hasMinLen) score += 1;
  if (hasLetter) score += 1;
  if (hasNumber) score += 1;
  if (hasMixedOrSymbol || password.length >= 12) score += 1;

  const label =
    score <= 1 ? 'Weak' : score === 2 ? 'Fair' : score === 3 ? 'Good' : 'Strong';
  const colorClass =
    score <= 1
      ? 'bg-red-500'
      : score === 2
      ? 'bg-[#D97706]'
      : score === 3
      ? 'bg-[#2D6A4F]'
      : 'bg-[#1B4332]';

  return {
    score,
    label,
    colorClass,
    hasMinLen,
    hasLetter,
    hasNumber,
    hasMixedOrSymbol,
    isAcceptable: hasMinLen && hasLetter && hasNumber,
  };
}

export const PasswordStrengthMeter: React.FC<PasswordStrengthMeterProps> = ({ password }) => {
  if (!password) return null;
  const strength = evaluatePasswordStrength(password);

  const checks = [
    { ok: strength.hasMinLen, text: 'At least 8 characters' },
    { ok: strength.hasLetter, text: 'Contains a letter (A–Z)' },
    { ok: strength.hasNumber, text: 'Contains a number (0–9)' },
    { ok: strength.hasMixedOrSymbol, text: 'Uppercase & symbol (recommended)' },
  ];

  return (
    <div className="mt-2 space-y-2 rounded-xl bg-slate-50 border border-[#E2E8F0] p-3">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-[#475569]">Password strength</span>
        <span
          className={`font-semibold ${
            strength.score <= 1
              ? 'text-red-700'
              : strength.score === 2
              ? 'text-[#B45309]'
              : 'text-[#1B4332]'
          }`}
        >
          {strength.label}
        </span>
      </div>
      <div className="grid grid-cols-4 gap-1.5 h-1.5">
        {[1, 2, 3, 4].map((step) => (
          <div
            key={step}
            className={`rounded-full transition-colors ${
              strength.score >= step ? strength.colorClass : 'bg-slate-200'
            }`}
          />
        ))}
      </div>
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1 pt-0.5">
        {checks.map((c) => (
          <li
            key={c.text}
            className={`inline-flex items-center gap-1.5 text-[11px] ${
              c.ok ? 'text-[#1B4332] font-medium' : 'text-slate-500'
            }`}
          >
            {c.ok ? (
              <Check className="w-3 h-3 text-[#1B4332] shrink-0" />
            ) : (
              <Circle className="w-2.5 h-2.5 text-slate-300 shrink-0" />
            )}
            <span>{c.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};
