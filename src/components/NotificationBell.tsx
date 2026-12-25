import React from 'react';
import { Bell } from 'lucide-react';
import { useNotifications } from '../context/NotificationContext.tsx';

export const NotificationBell: React.FC = () => {
  const { unreadCount, hasCriticalUnread, isDrawerOpen, setDrawerOpen, dict } = useNotifications();
  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <button
      type="button"
      onClick={() => setDrawerOpen(!isDrawerOpen)}
      aria-label={`${dict.bellLabel}${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
      aria-expanded={isDrawerOpen}
      aria-haspopup="dialog"
      className="relative inline-flex items-center justify-center p-2 rounded-xl border border-[#E2E8F0] bg-slate-50 hover:bg-slate-100 text-[#0F172A] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
    >
      {hasCriticalUnread && (
        <span
          aria-hidden="true"
          className="absolute inset-0 rounded-xl ring-2 ring-red-400/70 animate-pulse pointer-events-none"
        />
      )}
      <Bell className={`w-4 h-4 ${hasCriticalUnread ? 'text-red-600' : 'text-[#1B4332]'}`} />
      {unreadCount > 0 && (
        <span
          aria-hidden="true"
          className={`absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 inline-flex items-center justify-center rounded-full text-[10px] font-bold leading-none tabular-nums text-white shadow-sm ${
            hasCriticalUnread ? 'bg-red-600 animate-pulse' : 'bg-[#D97706]'
          }`}
        >
          {badgeText}
        </span>
      )}
    </button>
  );
};
