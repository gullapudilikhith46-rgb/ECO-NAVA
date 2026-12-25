import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellOff,
  BellRing,
  Check,
  CheckCheck,
  Clock,
  ExternalLink,
  Flame,
  Info,
  MapPin,
  Settings2,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { useNotifications } from '../context/NotificationContext.tsx';
import type {
  AppNotification,
  NotificationFilterTab,
  NotificationPriority,
  NotificationType,
} from '../types/notifications.ts';
import { formatRelativeTime } from '../utils/notificationEngine.ts';

const PRIORITY_BAR: Record<NotificationPriority, string> = {
  critical: 'bg-red-600',
  high: 'bg-[#D97706]',
  medium: 'bg-[#1B4332]',
  low: 'bg-slate-400',
};

const TYPE_BADGE_STYLE: Record<NotificationType, string> = {
  urgent_rescue: 'bg-red-50 text-red-700 border-red-200',
  expiry_warning: 'bg-amber-50 text-amber-800 border-amber-200',
  biogas_route: 'bg-emerald-50 text-[#1B4332] border-emerald-200',
  pickup_status: 'bg-sky-50 text-sky-700 border-sky-200',
  system: 'bg-slate-100 text-slate-700 border-slate-200',
};

function renderTypeIcon(type: NotificationType) {
  switch (type) {
    case 'urgent_rescue':
      return <AlertTriangle className="w-4 h-4" />;
    case 'expiry_warning':
      return <Clock className="w-4 h-4" />;
    case 'biogas_route':
      return <Flame className="w-4 h-4" />;
    case 'pickup_status':
      return <Truck className="w-4 h-4" />;
    case 'system':
      return <Info className="w-4 h-4" />;
  }
}

function matchesTab(item: AppNotification, tab: NotificationFilterTab): boolean {
  switch (tab) {
    case 'unread':
      return !item.read;
    case 'urgent':
      return (
        item.priority === 'critical' ||
        item.priority === 'high' ||
        item.type === 'urgent_rescue' ||
        item.type === 'expiry_warning'
      );
    case 'updates':
      return (
        item.type === 'pickup_status' ||
        item.type === 'biogas_route' ||
        item.type === 'system'
      );
    case 'all':
    default:
      return true;
  }
}

export const NotificationDrawer: React.FC = () => {
  const {
    notifications,
    unreadCount,
    preferences,
    browserPermission,
    isDrawerOpen,
    dict,
    setDrawerOpen,
    setSettingsOpen,
    markAsRead,
    markAllAsRead,
    dismiss,
    clearAll,
    requestBrowserPermission,
    simulateNotification,
    triggerAction,
  } = useNotifications();

  const [activeTab, setActiveTab] = useState<NotificationFilterTab>('all');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!isDrawerOpen) return;
    setNowMs(Date.now());
    const tick = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(tick);
  }, [isDrawerOpen]);

  useEffect(() => {
    if (!isDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDrawerOpen, setDrawerOpen]);

  const filtered = useMemo(
    () => notifications.filter((item) => matchesTab(item, activeTab)),
    [notifications, activeTab]
  );

  if (!isDrawerOpen) return null;

  const tabs: NotificationFilterTab[] = ['all', 'unread', 'urgent', 'updates'];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={dict.drawerTitle}
    >
      {/* Backdrop */}
      <button
        type="button"
        aria-label={dict.close}
        onClick={() => setDrawerOpen(false)}
        className="fixed inset-0 bg-slate-900/35 backdrop-blur-[1px] cursor-default"
      />

      {/* Panel */}
      <aside className="relative z-10 flex h-full w-full max-w-md flex-col bg-white shadow-2xl border-l border-[#E2E8F0]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#E2E8F0] px-4 py-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-base font-bold text-[#0F172A] truncate">{dict.drawerTitle}</h2>
            {unreadCount > 0 && (
              <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900 tabular-nums">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllAsRead}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] px-2.5 py-1.5 text-[11px] font-medium text-[#1B4332] hover:bg-emerald-50 cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>{dict.markAllRead}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label={dict.close}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Browser Push Permission Banner (only asks on explicit click) */}
        {browserPermission === 'default' && (
          <div className="mx-4 mt-3 flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/75 p-3">
            <div className="flex items-start gap-2 text-xs text-[#1B4332]">
              <BellRing className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">{dict.permissionDefaultTitle}</p>
                <p className="text-[11px] text-emerald-900/80 mt-0.5">{dict.permissionDefaultBody}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void requestBrowserPermission()}
              className="shrink-0 rounded-lg bg-[#1B4332] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#143326] cursor-pointer"
            >
              {dict.permissionEnableBtn}
            </button>
          </div>
        )}

        {browserPermission === 'denied' && (
          <div className="mx-4 mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-950">
            <p className="font-semibold flex items-center gap-1.5">
              <BellOff className="w-3.5 h-3.5 text-[#D97706]" />
              {dict.permissionBlockedTitle}
            </p>
            <p className="mt-0.5 text-amber-900/85">{dict.permissionBlockedBody}</p>
          </div>
        )}

        {/* Filter Tabs */}
        <div
          role="tablist"
          aria-label="Notification filter tabs"
          className="grid grid-cols-4 gap-1 border-b border-[#E2E8F0] px-4 pt-3 pb-2"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab;
            return (
              <button
                key={tab}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveTab(tab)}
                className={`rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#1B4332] text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/75'
                }`}
              >
                {dict.tabs[tab]}
                {tab === 'unread' && unreadCount > 0 ? ` (${unreadCount > 99 ? '99+' : unreadCount})` : ''}
              </button>
            );
          })}
        </div>

        {/* Demo / Simulate Quick Triggers */}
        <div className="border-b border-[#E2E8F0] bg-slate-50/75 px-4 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 mr-1">
              {dict.demoHeading}:
            </span>
            <button
              type="button"
              onClick={() => simulateNotification('urgent_rescue')}
              className="rounded-md border border-red-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
            >
              {dict.simUrgent}
            </button>
            <button
              type="button"
              onClick={() => simulateNotification('expiry_warning')}
              className="rounded-md border border-amber-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-amber-800 hover:bg-amber-50 cursor-pointer"
            >
              {dict.simExpiry}
            </button>
            <button
              type="button"
              onClick={() => simulateNotification('biogas_route')}
              className="rounded-md border border-emerald-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-[#1B4332] hover:bg-emerald-50 cursor-pointer"
            >
              {dict.simBiogas}
            </button>
          </div>
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 py-14 px-6 text-center">
              <div className="w-11 h-11 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mb-3">
                <BellOff className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold text-slate-800">{dict.emptyTitle}</p>
              <p className="mt-1 text-xs text-slate-500 max-w-xs">{dict.emptyBody}</p>
            </div>
          ) : (
            filtered.map((item) => (
              <article
                key={item.id}
                className={`relative overflow-hidden rounded-xl border transition-colors ${
                  item.read
                    ? 'border-slate-200 bg-white'
                    : 'border-slate-300 bg-slate-50/80 shadow-xs'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`absolute inset-y-0 left-0 w-1 ${PRIORITY_BAR[item.priority]}`}
                />
                <div className="pl-3.5 pr-3 py-3">
                  <div className="flex items-start gap-2.5">
                    <span
                      className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${TYPE_BADGE_STYLE[item.type]}`}
                    >
                      {renderTypeIcon(item.type)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className={`text-xs leading-snug ${item.read ? 'font-medium text-slate-800' : 'font-bold text-[#0F172A]'}`}>
                          {item.title}
                        </p>
                        <span className="shrink-0 text-[10px] font-medium text-slate-500 tabular-nums">
                          {formatRelativeTime(item.createdAt, preferences.language, nowMs)}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-600 line-clamp-3">
                        {item.message}
                      </p>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {typeof item.metadata?.distanceKm === 'number' && (
                            <span className="inline-flex items-center gap-1 rounded bg-slate-200/75 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 tabular-nums">
                              <MapPin className="w-2.5 h-2.5" />
                              {item.metadata.distanceKm.toFixed(1)} km
                            </span>
                          )}
                          {!item.read && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                              {item.priority}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1">
                          {!item.read && (
                            <button
                              type="button"
                              onClick={() => markAsRead(item.id)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-emerald-50 hover:text-[#1B4332] cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                              {dict.markRead}
                            </button>
                          )}
                          {item.actionUrl && (
                            <button
                              type="button"
                              onClick={() => triggerAction(item)}
                              className="inline-flex items-center gap-1 rounded-md bg-[#1B4332] px-2 py-1 text-[10px] font-semibold text-white hover:bg-[#143326] cursor-pointer"
                            >
                              <ExternalLink className="w-3 h-3" />
                              {dict.open}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => dismiss(item.id)}
                            aria-label={`${dict.dismiss}: ${item.title}`}
                            className="inline-flex items-center rounded-md border border-slate-200 bg-white p-1 text-slate-500 hover:bg-red-50 hover:text-red-700 hover:border-red-200 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </article>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-[#E2E8F0] bg-slate-50 px-4 py-3">
          <button
            type="button"
            onClick={() => {
              setDrawerOpen(false);
              setSettingsOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-slate-100 cursor-pointer"
          >
            <Settings2 className="w-3.5 h-3.5 text-[#1B4332]" />
            {dict.preferences}
          </button>
          <button
            type="button"
            disabled={notifications.length === 0}
            onClick={clearAll}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-45 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {dict.clearAll}
          </button>
        </div>
      </aside>
    </div>
  );
};
