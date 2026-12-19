import React from 'react';
import { ArrowLeft, Leaf, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext.tsx';
import type { AuthView, NavTab } from '../../types/econova.ts';
import { ForgotPasswordForm } from './ForgotPasswordForm.tsx';
import { LoginForm } from './LoginForm.tsx';
import { RegisterForm } from './RegisterForm.tsx';
import { ResetPasswordForm } from './ResetPasswordForm.tsx';

interface AuthPortalPageProps {
  view: AuthView;
  onSwitchView: (view: AuthView) => void;
  onAuthComplete: (destinationTab: NavTab) => void;
  onBackToOverview: () => void;
}

const VIEW_HEADERS: Record<AuthView, { title: string; subtitle: string }> = {
  login: {
    title: 'Sign in to EcoNova',
    subtitle: 'Access food rescue dispatch, tracking logs, and biogas coordination.',
  },
  register: {
    title: 'Create your EcoNova account',
    subtitle: 'Join as a Food Donor, NGO Receiver, Biogas Operator, or Admin.',
  },
  'forgot-password': {
    title: 'Reset your password',
    subtitle: 'Enter your registered email to prepare a single-use reset token.',
  },
  'reset-password': {
    title: 'Choose a new password',
    subtitle: 'Enter your reset token and set a fresh, strong password.',
  },
};

export const AuthPortalPage: React.FC<AuthPortalPageProps> = ({
  view,
  onSwitchView,
  onAuthComplete,
  onBackToOverview,
}) => {
  const { intendedTab, setIntendedTab } = useAuth();
  const header = VIEW_HEADERS[view];

  const handleSuccessRedirect = () => {
    const dest = intendedTab ?? 'overview';
    setIntendedTab(null);
    onAuthComplete(dest);
  };

  return (
    <div className="max-w-lg mx-auto py-4 sm:py-8 space-y-5">
      <button
        type="button"
        onClick={onBackToOverview}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] hover:text-[#0F172A] cursor-pointer"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>Back to Public Overview</span>
      </button>

      <div className="bg-white border border-[#E2E8F0] rounded-2xl shadow-sm overflow-hidden">
        {/* Branded Top Bar */}
        <div className="px-6 py-5 bg-[#1B4332] text-white space-y-2">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-display text-lg font-bold">
              <Leaf className="w-4 h-4 text-[#D8F3DC]" />
              <span>EcoNova</span>
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-white/10 text-[11px] font-medium text-[#D8F3DC]">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Protected Workspace</span>
            </span>
          </div>
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight">{header.title}</h1>
            <p className="text-xs text-[#D8F3DC]/90 mt-0.5">{header.subtitle}</p>
          </div>
        </div>

        {/* Mode Switcher Tabs for Login / Register */}
        {(view === 'login' || view === 'register') && (
          <div className="px-6 pt-5">
            <div className="grid grid-cols-2 gap-1 bg-slate-100 p-1 rounded-xl text-xs font-semibold">
              <button
                type="button"
                onClick={() => onSwitchView('login')}
                className={`py-2 rounded-lg transition-colors cursor-pointer ${
                  view === 'login'
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => onSwitchView('register')}
                className={`py-2 rounded-lg transition-colors cursor-pointer ${
                  view === 'register'
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                Create Account
              </button>
            </div>
          </div>
        )}

        <div className="p-6">
          {view === 'login' && (
            <LoginForm
              onSwitchView={onSwitchView}
              onSuccessRedirect={handleSuccessRedirect}
            />
          )}
          {view === 'register' && (
            <RegisterForm
              onSwitchView={onSwitchView}
              onSuccessRedirect={handleSuccessRedirect}
            />
          )}
          {view === 'forgot-password' && <ForgotPasswordForm onSwitchView={onSwitchView} />}
          {view === 'reset-password' && <ResetPasswordForm onSwitchView={onSwitchView} />}
        </div>
      </div>
    </div>
  );
};
