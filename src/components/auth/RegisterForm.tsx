import React, { useState } from 'react';
import {
  AlertCircle,
  Building2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  User,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext.tsx';
import type { AuthView, UserRole, VoiceLanguage } from '../../types/econova.ts';
import {
  evaluatePasswordStrength,
  PasswordStrengthMeter,
} from './PasswordStrengthMeter.tsx';

interface RegisterFormProps {
  onSwitchView: (view: AuthView) => void;
  onSuccessRedirect: () => void;
}

const ROLE_OPTIONS: { value: UserRole; label: string; desc: string }[] = [
  {
    value: 'donor',
    label: 'Donor (Food Business)',
    desc: 'Post surplus food listings & schedule biogas pickups',
  },
  {
    value: 'receiver',
    label: 'NGO / Volunteer Receiver',
    desc: 'Claim verified surplus meals & update delivery milestones',
  },
  {
    value: 'biogas-operator',
    label: 'Biogas Operator',
    desc: 'Manage waste intake, tracking & verified energy yields',
  },
  {
    value: 'admin',
    label: 'Admin',
    desc: 'Full platform governance, tracking overrides & user control',
  },
];

export const RegisterForm: React.FC<RegisterFormProps> = ({
  onSwitchView,
  onSuccessRedirect,
}) => {
  const { register, signInWithGoogle, hasRegisteredUsers, clearAuthNotice } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [organization, setOrganization] = useState('');
  const [role, setRole] = useState<UserRole>('donor');
  const [preferredLanguage, setPreferredLanguage] = useState<VoiceLanguage>('te');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const availableRoles = hasRegisteredUsers
    ? ROLE_OPTIONS.filter((opt) => opt.value !== 'admin')
    : ROLE_OPTIONS;

  const passwordsMismatch =
    confirmPassword.length > 0 && password !== confirmPassword;

  const handleGoogleSignUp = async () => {
    setError(null);
    clearAuthNotice();
    setIsGoogleLoading(true);
    try {
      await signInWithGoogle(role === 'admin' ? 'donor' : role);
      onSuccessRedirect();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Google Sign-Up failed. Please try again.'
      );
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    clearAuthNotice();

    if (fullName.trim().length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid email address.');
      return;
    }
    const strength = evaluatePasswordStrength(password);
    if (!strength.isAcceptable) {
      setError('Password must be at least 8 characters and include a letter and a number.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      await register({
        fullName: fullName.trim(),
        email: email.trim(),
        organization: organization.trim() || undefined,
        role,
        preferredLanguage,
        password,
        confirmPassword,
      });
      onSuccessRedirect();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Registration failed. Please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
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

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div>
          <label htmlFor="reg-name" className="block text-xs font-semibold text-[#0F172A] mb-1.5">
            Full Name
          </label>
          <div className="relative">
            <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              id="reg-name"
              type="text"
              autoComplete="name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Aarav Sharma"
              className="w-full pl-10 pr-3 py-2.5 rounded-xl border border-[#E2E8F0] bg-white text-sm text-[#0F172A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
            />
          </div>
        </div>

        <div>
          <label htmlFor="reg-org" className="block text-xs font-semibold text-[#0F172A] mb-1.5">
            Organization <span className="font-normal text-[#475569]">(Optional)</span>
          </label>
          <div className="relative">
            <Building2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              id="reg-org"
              type="text"
              value={organization}
              onChange={(e) => setOrganization(e.target.value)}
              placeholder="Saffron Bistro / Hope NGO"
              className="w-full pl-10 pr-3 py-2.5 rounded-xl border border-[#E2E8F0] bg-white text-sm text-[#0F172A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
            />
          </div>
        </div>
      </div>

      <div>
        <label htmlFor="reg-email" className="block text-xs font-semibold text-[#0F172A] mb-1.5">
          Email Address
        </label>
        <div className="relative">
          <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            id="reg-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@organization.org"
            className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-[#E2E8F0] bg-white text-sm text-[#0F172A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
          />
        </div>
      </div>

      <div>
        <label htmlFor="reg-role" className="block text-xs font-semibold text-[#0F172A] mb-1.5">
          Workspace Role
        </label>
        <select
          id="reg-role"
          value={role}
          onChange={(e) => setRole(e.target.value as UserRole)}
          className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-[#0F172A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
        >
          {availableRoles.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <p className="text-[11px] text-[#475569] mt-1">
          {ROLE_OPTIONS.find((r) => r.value === role)?.desc}
        </p>
      </div>

      <div>
        <label htmlFor="reg-lang" className="block text-xs font-semibold text-[#0F172A] mb-1.5">
          Preferred Calling Language (AI Voice Assistant)
        </label>
        <select
          id="reg-lang"
          value={preferredLanguage}
          onChange={(e) => setPreferredLanguage(e.target.value as VoiceLanguage)}
          className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-[#0F172A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
        >
          <option value="te">Telugu (తెలుగు)</option>
          <option value="hi">Hindi (हिन्दी)</option>
          <option value="ta">Tamil (தமிழ்)</option>
          <option value="kn">Kannada (ಕನ್ನಡ)</option>
          <option value="en">English</option>
        </select>
        <p className="text-[11px] text-[#475569] mt-1">
          EcoNova will automatically call you in this language. You can switch anytime during a call or in your profile.
        </p>
      </div>

      <div>
        <label htmlFor="reg-password" className="block text-xs font-semibold text-[#0F172A] mb-1.5">
          Password
        </label>
        <div className="relative">
          <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            id="reg-password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Create a strong password"
            className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-[#E2E8F0] bg-white text-sm text-[#0F172A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#0F172A] cursor-pointer"
          >
            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
        <PasswordStrengthMeter password={password} />
      </div>

      <div>
        <label htmlFor="reg-confirm" className="block text-xs font-semibold text-[#0F172A] mb-1.5">
          Confirm Password
        </label>
        <div className="relative">
          <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            id="reg-confirm"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter your password"
            className={`w-full pl-10 pr-3.5 py-2.5 rounded-xl border bg-white text-sm text-[#0F172A] focus:outline-none focus-visible:ring-2 ${
              passwordsMismatch
                ? 'border-red-300 focus-visible:ring-red-500'
                : 'border-[#E2E8F0] focus-visible:ring-[#1B4332]'
            }`}
          />
        </div>
        {passwordsMismatch && (
          <p className="text-[11px] text-red-700 mt-1">Passwords do not match.</p>
        )}
      </div>

      <button
        type="submit"
        disabled={isSubmitting || isGoogleLoading}
        className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
      >
        {isSubmitting ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Creating account...</span>
          </>
        ) : (
          <>
            <UserPlus className="w-4 h-4" />
            <span>Create EcoNova Account</span>
          </>
        )}
      </button>

      <div className="relative py-1">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-[#E2E8F0]" />
        </div>
        <div className="relative flex justify-center text-[11px] uppercase tracking-wider">
          <span className="bg-white px-2.5 text-[#475569] font-medium">or sign up with</span>
        </div>
      </div>

      <button
        type="button"
        onClick={handleGoogleSignUp}
        disabled={isSubmitting || isGoogleLoading}
        className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 disabled:opacity-60 text-sm font-semibold text-[#0F172A] transition-colors cursor-pointer"
      >
        {isGoogleLoading ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin text-[#1B4332]" />
            <span>Connecting Google Account...</span>
          </>
        ) : (
          <>
            <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
              />
            </svg>
            <span>Continue with Google ({ROLE_OPTIONS.find((r) => r.value === role)?.label.split(' ')[0]})</span>
          </>
        )}
      </button>

      <p className="text-center text-xs text-[#475569] pt-1">
        Already have an account?{' '}
        <button
          type="button"
          onClick={() => onSwitchView('login')}
          className="font-semibold text-[#1B4332] hover:underline cursor-pointer"
        >
          Sign in
        </button>
      </p>
    </form>
  );
};
