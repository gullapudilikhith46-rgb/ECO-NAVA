import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  ExternalLink,
  Flame,
  Info,
  MapPin,
  Truck,
  X,
} from 'lucide-react';
import { useNotifications } from '../context/NotificationContext.tsx';
import type { AppNotification, NotificationPriority, NotificationType } from '../types/notifications.ts';

const AUTO_DISMISS_MS: Record<NotificationPriority, number> = {
  low: 5000,
  medium: 6500,
  high: 8500,
  critical: 12000,
};

const TOAST_ACCENT: Record<NotificationPriority, string> = {
  critical: 'border-red-300 bg-white shadow-red-900/10',
  high: 'border-amber-300 bg-white shadow-amber-900/10',
  medium: 'border-emerald-300 bg-white shadow-emerald-900/10',
  low: 'border-slate-200 bg-white shadow-slate-900/10',
};

const BAR_COLOR: Record<NotificationPriority, string> = {
  critical: 'bg-red-600',
  high: 'bg-[#D97706]',
  medium: 'bg-[#1B4332]',
  low: 'bg-slate-400',
};

function ToastIcon({ type }: { type: NotificationType }) {
  switch (type) {
    case 'urgent_rescue':
      return <AlertTriangle className="w-4 h-4 text-red-600" />;
    case 'expiry_warning':
      return <Clock className="w-4 h-4 text-[#D97706]" />;
    case 'biogas_route':
      return <Flame className="w-4 h-4 text-[#1B4332]" />;
    case 'pickup_status':
      return <Truck className="w-4 h-4 text-sky-600" />;
    case 'system':
      return <Info className="w-4 h-4 text-slate-600" />;
  }
}

const SingleToastItem: React.FC<{
  item: AppNotification;
  openLabel: string;
  dismissLabel: string;
  onDismiss: (id: string) => void;
  onOpen: (item: AppNotification) => void;
}> = ({ item, openLabel, dismissLabel, onDismiss, onOpen }) => {
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(() => onDismiss(item.id), AUTO_DISMISS_MS[item.priority]);
    return () => window.clearTimeout(timer);
  }, [item.id, item.priority, onDismiss, paused]);

  const isCritical = item.priority === 'critical';

  return (
    <div
      role={isCritical ? 'alert' : 'status'}
      aria-live={isCritical ? 'assertive' : 'polite'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={`pointer-events-auto relative overflow-hidden rounded-xl border shadow-lg transition-all ${TOAST_ACCENT[item.priority]}`}
    >
      <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1 ${BAR_COLOR[item.priority]}`} />
      <div className="pl-3.5 pr-3 py-3">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 shrink-0">
            <ToastIcon type={item.type} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-bold text-[#0F172A] leading-snug">{item.title}</p>
              <button
                type="button"
                onClick={() => onDismiss(item.id)}
                aria-label={dismissLabel}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-600 leading-relaxed line-clamp-2">
              {item.message}
            </p>
            <div className="mt-2 flex items-center justify-between gap-2">
              {typeof item.metadata?.distanceKm === 'number' ? (
                <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 tabular-nums">
                  <MapPin className="w-2.5 h-2.5" />
                  {item.metadata.distanceKm.toFixed(1)} km
                </span>
              ) : (
                <span />
              )}
              {item.actionUrl && (
                <button
                  type="button"
                  onClick={() => onOpen(item)}
                  className="inline-flex items-center gap-1 rounded-md bg-[#1B4332] px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-[#143326] cursor-pointer"
                >
                  <ExternalLink className="w-3 h-3" />
                  {openLabel}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const NotificationToast: React.FC = () => {
  const { visibleToasts, queuedToastCount, dict, dismissToast, triggerAction } = useNotifications();

  if (visibleToasts.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2.5 no-print"
      aria-label="Real-time alerts"
    >
      {visibleToasts.map((item) => (
        <SingleToastItem
          key={item.id}
          item={item}
          openLabel={dict.open}
          dismissLabel={dict.dismiss}
          onDismiss={dismissToast}
          onOpen={triggerAction}
        />
      ))}
      {queuedToastCount > 0 && (
        <p className="self-end rounded-md bg-slate-900/80 px-2.5 py-1 text-[10px] font-medium text-white shadow">
          +{queuedToastCount} more alert{queuedToastCount === 1 ? '' : 's'} queued
        </p>
      )}
    </div>
  );
};
