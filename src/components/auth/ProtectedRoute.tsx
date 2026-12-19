import React, { useEffect } from 'react';
import { Loader2, ShieldAlert } from 'lucide-react';
import { ROLE_DISPLAY_NAMES, useAuth } from '../../contexts/AuthContext.tsx';
import type { NavTab, UserRole } from '../../types/econova.ts';

interface ProtectedRouteProps {
  tab: NavTab;
  allowedRoles?: UserRole[];
  onGoHome: () => void;
  children: React.ReactNode;
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  tab,
  allowedRoles,
  onGoHome,
  children,
}) => {
  const { user, isAuthenticated, isLoadingAuth, openAuthView } = useAuth();

  useEffect(() => {
    if (!isLoadingAuth && !isAuthenticated) {
      openAuthView('login', tab);
    }
  }, [isLoadingAuth, isAuthenticated, openAuthView, tab]);

  if (isLoadingAuth) {
    return (
      <div className="min-h-[320px] flex flex-col items-center justify-center gap-3 text-sm text-[#475569]">
        <Loader2 className="w-6 h-6 animate-spin text-[#1B4332]" />
        <span>Verifying session credentials...</span>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return null;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return (
      <div className="max-w-lg mx-auto my-10 bg-white border border-[#E2E8F0] rounded-2xl p-8 text-center space-y-4 shadow-xs">
        <div className="w-12 h-12 rounded-2xl bg-[#FEF3C7] text-[#B45309] flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <h2 className="font-display text-lg font-bold text-[#0F172A]">
            Role Access Restricted
          </h2>
          <p className="text-sm text-[#475569]">
            You are signed in as{' '}
            <strong className="text-[#0F172A]">{ROLE_DISPLAY_NAMES[user.role]}</strong>. Access to
            this module requires one of:{' '}
            <span className="font-medium text-[#0F172A]">
              {allowedRoles.map((r) => ROLE_DISPLAY_NAMES[r]).join(', ')}
            </span>
            .
          </p>
        </div>
        <button
          type="button"
          onClick={onGoHome}
          className="px-5 py-2.5 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] text-white text-sm font-semibold cursor-pointer"
        >
          Return to Overview
        </button>
      </div>
    );
  }

  return <>{children}</>;
};
