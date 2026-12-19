import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  Check,
  Clock,
  MapPin,
  Maximize2,
  Minimize2,
  Navigation,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  DistanceNotification,
  DistanceRadiusKm,
  NotificationPreferences,
} from '../types/econova.ts';
import { formatDistance } from '../utils/distance.ts';

interface NotificationCenterProps {
  notifications: DistanceNotification[];
  unreadCount: number;
  preferences: NotificationPreferences;
  browserPermission: NotificationPermission | 'unsupported';
  onUpdatePreferences: (patch: Partial<NotificationPreferences>) => void;
  onRequestBrowserPermission: () => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onDismiss: (id: string) => void;
  onSnooze: (id: string, minutes?: number) => void;
  onResetDemoAlerts: () => void;
  onOpenOnMap: (trackingId: string) => void;
  onViewTracking: (trackingId: string) => void;
}

const RADIUS_OPTIONS: { value: DistanceRadiusKm; label: string }[] = [
  { value: 5, label: '5 km radius' },
  { value: 2, label: '2 km radius' },
  { value: 0.5, label: '500 m radius' },
  { value: 0.2, label: '200 m (Arrived)' },
];

export const NotificationCenter: React.FC<NotificationCenterProps> = ({
  notifications,
  unreadCount,
  preferences,
  browserPermission,
  onUpdatePreferences,
  onRequestBrowserPermission,
  onMarkRead,
  onMarkAllRead,
  onDismiss,
  onSnooze,
  onResetDemoAlerts,
  onOpenOnMap,
  onViewTracking,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showPrefs, setShowPrefs] = useState(false);
  const [filterMode, setFilterMode] = useState<'all' | 'unread' | 'urgent' | 'arrived'>('all');

  const closeDrawer = () => {
    setIsOpen(false);
    setIsFullscreen(false);
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeDrawer();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  const urgentCount = notifications.filter((n) => n.severity === 'urgent').length;
  const arrivedCount = notifications.filter((n) => n.severity === 'arrived').length;

  const displayed = notifications.filter((n) => {
    if (filterMode === 'unread') return !n.read;
    if (filterMode === 'urgent') return n.severity === 'urgent';
    if (filterMode === 'arrived') return n.severity === 'arrived';
    return true;
  });

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setIsFullscreen(false);
          setIsOpen((prev) => !prev);
        }}
        aria-expanded={isOpen}
        aria-label={`Open proximity notifications (${unreadCount} unread)`}
        className="relative p-2 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-[#0F172A] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#D97706] text-white font-mono text-[10px] font-bold flex items-center justify-center tabular-nums">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          className={`fixed inset-0 z-50 ${
            isFullscreen ? 'bg-slate-900/45 backdrop-blur-xs flex items-stretch justify-center p-0' : ''
          }`}
          onClick={closeDrawer}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Distance-Based Notifications & Reminders"
            className={
              isFullscreen
                ? 'w-full max-w-none h-full bg-[#F8FAFC] flex flex-col overflow-hidden shadow-2xl rounded-none border-0'
                : 'fixed top-[72px] right-4 sm:right-6 w-[calc(100vw-2rem)] sm:w-[390px] max-h-[75vh] bg-[#F8FAFC] rounded-2xl border border-[#E2E8F0] shadow-2xl flex flex-col overflow-hidden'
            }
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div
              className={`bg-white border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 shrink-0 ${
                isFullscreen ? 'px-6 sm:px-8 py-4' : 'px-4 py-3'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`rounded-xl bg-[#D8F3DC] text-[#1B4332] flex items-center justify-center shrink-0 ${
                    isFullscreen ? 'w-10 h-10' : 'w-8 h-8'
                  }`}
                >
                  <Bell className={isFullscreen ? 'w-5 h-5' : 'w-4 h-4'} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2
                      className={`font-display font-bold text-[#0F172A] truncate ${
                        isFullscreen ? 'text-xl sm:text-2xl' : 'text-sm'
                      }`}
                    >
                      Proximity Alerts
                    </h2>
                    <span className="px-2 py-0.5 rounded-md bg-[#D8F3DC] text-[#1B4332] font-mono text-[10px] font-semibold tabular-nums shrink-0">
                      {formatDistance(preferences.radiusKm)}
                    </span>
                  </div>
                  {isFullscreen && (
                    <p className="text-xs sm:text-sm text-[#475569] mt-0.5">
                      Real-time Haversine geofence alerts, nearby pickup arrivals, and urgent food
                      rescue escalation across Bhimavaram sector.
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={onMarkAllRead}
                    title="Mark all read"
                    className={`inline-flex items-center gap-1 rounded-lg bg-[#1B4332] hover:bg-[#2D6A4F] text-white font-semibold cursor-pointer ${
                      isFullscreen ? 'px-3.5 py-2 text-xs' : 'px-2.5 py-1.5 text-[11px]'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{isFullscreen ? `Mark all read (${unreadCount})` : 'Read all'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onResetDemoAlerts}
                  title="Reset Demo Alerts"
                  className={`inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 font-medium text-[#0F172A] cursor-pointer ${
                    isFullscreen ? 'px-3.5 py-2 text-xs' : 'p-1.5 text-[11px]'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5 text-[#475569]" />
                  {isFullscreen && <span>Reset Demo Alerts</span>}
                </button>
                <button
                  type="button"
                  onClick={() => setShowPrefs((p) => !p)}
                  aria-label="Toggle notification preferences"
                  title="Notification settings"
                  className={`inline-flex items-center gap-1 rounded-lg border font-medium cursor-pointer ${
                    isFullscreen ? 'px-3.5 py-2 text-xs' : 'p-1.5 text-[11px]'
                  } ${
                    showPrefs
                      ? 'bg-[#D8F3DC] border-[#2D6A4F]/40 text-[#1B4332]'
                      : 'border-[#E2E8F0] bg-white text-[#475569] hover:bg-slate-50'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  {isFullscreen && <span className="hidden sm:inline">Settings</span>}
                </button>
                <button
                  type="button"
                  onClick={() => setIsFullscreen((f) => !f)}
                  aria-label={isFullscreen ? 'Compact right window' : 'Expand full screen'}
                  title={isFullscreen ? 'Compact right window' : 'Expand full screen'}
                  className="p-1.5 rounded-lg border border-[#E2E8F0] bg-white text-[#475569] hover:bg-slate-50 cursor-pointer"
                >
                  {isFullscreen ? (
                    <Minimize2 className="w-3.5 h-3.5" />
                  ) : (
                    <Maximize2 className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={closeDrawer}
                  aria-label="Close notification center"
                  className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[#0F172A] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Filter Tabs */}
            <div
              className={`bg-white/90 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 shrink-0 ${
                isFullscreen ? 'px-6 sm:px-8 py-3.5' : 'px-4 py-2'
              }`}
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFilterMode('all')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                    filterMode === 'all'
                      ? 'bg-[#0F172A] text-white'
                      : 'bg-white border border-[#E2E8F0] text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  All ({notifications.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('unread')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                    filterMode === 'unread'
                      ? 'bg-[#D97706] text-white'
                      : 'bg-white border border-[#E2E8F0] text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  Unread ({unreadCount})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('urgent')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                    filterMode === 'urgent'
                      ? 'bg-red-600 text-white'
                      : 'bg-white border border-[#E2E8F0] text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  Urgent ({urgentCount})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('arrived')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                    filterMode === 'arrived'
                      ? 'bg-[#1B4332] text-white'
                      : 'bg-white border border-[#E2E8F0] text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  Close ({arrivedCount})
                </button>
              </div>

              {isFullscreen && (
                <div className="flex flex-wrap items-center gap-4 text-xs text-[#475569]">
                  <span>
                    Active Radius:{' '}
                    <strong className="font-mono text-[#0F172A]">
                      {formatDistance(preferences.radiusKm)}
                    </strong>
                  </span>
                  <span>
                    Browser Alerts:{' '}
                    <strong className="text-[#0F172A] capitalize">{browserPermission}</strong>
                  </span>
                  <span>
                    Sound:{' '}
                    <strong className="text-[#0F172A]">
                      {preferences.soundEnabled ? 'On' : 'Off'}
                    </strong>
                  </span>
                </div>
              )}
            </div>

            {/* Body: Docked Right-Side Layout or Fullscreen Grid */}
            <div
              className={`flex-1 overflow-hidden flex ${
                isFullscreen ? 'flex-col lg:flex-row' : 'flex-col'
              }`}
            >
              {/* Inline Preferences when docked on right side */}
              {!isFullscreen && showPrefs && (
                <div className="bg-white border-b border-[#E2E8F0] p-5 space-y-3 text-xs shrink-0">
                  <div>
                    <label
                      htmlFor="notif-radius-select-docked"
                      className="block font-semibold text-[#0F172A] mb-1"
                    >
                      Geofence Trigger Radius
                    </label>
                    <select
                      id="notif-radius-select-docked"
                      value={preferences.radiusKm}
                      onChange={(e) =>
                        onUpdatePreferences({
                          radiusKm: Number(e.target.value) as DistanceRadiusKm,
                        })
                      }
                      className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-[#0F172A]"
                    >
                      {RADIUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdatePreferences({ soundEnabled: !preferences.soundEnabled })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-slate-50 text-[#0F172A] cursor-pointer"
                    >
                      {preferences.soundEnabled ? (
                        <Volume2 className="w-3.5 h-3.5 text-[#1B4332]" />
                      ) : (
                        <VolumeX className="w-3.5 h-3.5 text-slate-400" />
                      )}
                      <span>Sound: {preferences.soundEnabled ? 'On' : 'Off'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onUpdatePreferences({
                          quietHoursEnabled: !preferences.quietHoursEnabled,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-slate-50 text-[#0F172A] cursor-pointer"
                    >
                      <Clock className="w-3.5 h-3.5 text-[#475569]" />
                      <span>Quiet (22–07): {preferences.quietHoursEnabled ? 'On' : 'Off'}</span>
                    </button>

                    {browserPermission === 'default' && (
                      <button
                        type="button"
                        onClick={onRequestBrowserPermission}
                        className="px-3 py-1.5 rounded-lg bg-[#1B4332] text-white font-medium cursor-pointer"
                      >
                        Enable Browser Alerts
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Alerts Area */}
              <div className={`flex-1 overflow-y-auto ${isFullscreen ? 'p-6 sm:p-8' : 'p-3.5'}`}>
                {displayed.length === 0 ? (
                  <div className="flex flex-col items-center justify-center text-center bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-2.5">
                    <div className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center">
                      <MapPin className="w-5 h-5 text-slate-400" />
                    </div>
                    <p className="font-display text-sm font-bold text-[#0F172A]">
                      No proximity alerts match this view
                    </p>
                    <p className="text-xs text-[#475569] max-w-xs">
                      Increase your geofence radius to 5 km or reset demo alerts to view distance
                      reminders.
                    </p>
                    <div className="pt-1 flex flex-wrap items-center justify-center gap-2">
                      {filterMode !== 'all' && (
                        <button
                          type="button"
                          onClick={() => setFilterMode('all')}
                          className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold text-[#0F172A] cursor-pointer"
                        >
                          Show All
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onResetDemoAlerts}
                        className="px-3 py-1.5 rounded-lg bg-[#1B4332] text-white text-xs font-semibold cursor-pointer"
                      >
                        Reset Demo Alerts
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    className={
                      isFullscreen
                        ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5'
                        : 'space-y-2.5'
                    }
                  >
                    {displayed.map((alert) => {
                      const badgeStyle =
                        alert.severity === 'arrived'
                          ? 'bg-[#D8F3DC] text-[#1B4332]'
                          : alert.severity === 'urgent'
                          ? 'bg-red-50 text-red-700'
                          : alert.severity === 'proximity'
                          ? 'bg-[#FEF3C7] text-[#B45309]'
                          : 'bg-slate-100 text-[#0F172A]';

                      const severityLabel =
                        alert.severity === 'arrived'
                          ? 'Arrived Nearby'
                          : alert.severity === 'urgent'
                          ? 'Urgent Rescue'
                          : alert.severity === 'proximity'
                          ? 'Within Radius'
                          : 'Update';

                      return (
                        <article
                          key={alert.id}
                          className={`border flex flex-col justify-between transition-all ${
                            isFullscreen
                              ? 'rounded-2xl p-5 gap-4'
                              : 'rounded-xl p-3.5 gap-2.5'
                          } ${
                            alert.read
                              ? 'bg-white border-[#E2E8F0]'
                              : 'bg-white border-[#1B4332]/40 ring-1 ring-[#1B4332]/10 shadow-sm'
                          }`}
                        >
                          <div className={isFullscreen ? 'space-y-3' : 'space-y-2'}>
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${badgeStyle}`}
                                >
                                  {alert.severity === 'urgent' ? (
                                    <AlertTriangle className="w-3 h-3" />
                                  ) : (
                                    <Navigation className="w-3 h-3" />
                                  )}
                                  <span>{formatDistance(alert.distanceKm)}</span>
                                </span>
                                <span className="text-[11px] font-medium text-[#475569]">
                                  {severityLabel}
                                </span>
                                {!alert.read && (
                                  <span className="w-2 h-2 rounded-full bg-[#D97706]" title="Unread" />
                                )}
                              </div>

                              <div className="flex items-center gap-1 text-[11px] text-[#475569]">
                                {!alert.read && (
                                  <button
                                    type="button"
                                    onClick={() => onMarkRead(alert.id)}
                                    title="Mark as read"
                                    className="p-1 rounded-md hover:bg-slate-100 text-[#1B4332] cursor-pointer"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onSnooze(alert.id, 15)}
                                  className="px-1.5 py-0.5 rounded-md hover:bg-slate-100 text-[11px] font-medium cursor-pointer"
                                >
                                  Snooze
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDismiss(alert.id)}
                                  aria-label="Dismiss notification"
                                  className="p-1 rounded-md hover:bg-slate-100 cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            <div className="space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-[10px] font-semibold text-[#475569]">
                                  {alert.trackingId}
                                </span>
                                <span
                                  className={`text-[10px] font-semibold ${
                                    alert.pathway === 'Food Donation'
                                      ? 'text-[#1B4332]'
                                      : 'text-[#B45309]'
                                  }`}
                                >
                                  {alert.pathway}
                                </span>
                              </div>
                              <h3
                                className={`font-display font-bold text-[#0F172A] leading-snug ${
                                  isFullscreen ? 'text-base' : 'text-xs sm:text-sm'
                                }`}
                              >
                                {alert.title}
                              </h3>
                              <p
                                className={`text-[#475569] leading-relaxed ${
                                  isFullscreen ? 'text-sm' : 'text-xs'
                                }`}
                              >
                                {alert.message}
                              </p>
                            </div>
                          </div>

                          <div
                            className={`flex flex-wrap items-center gap-2 border-t border-slate-100 ${
                              isFullscreen ? 'pt-3' : 'pt-2'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                onMarkRead(alert.id);
                                onOpenOnMap(alert.trackingId);
                                closeDrawer();
                              }}
                              className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1B4332] hover:bg-[#2D6A4F] text-white text-[11px] font-semibold cursor-pointer"
                            >
                              <MapPin className="w-3 h-3" />
                              <span>Open on Map</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onMarkRead(alert.id);
                                onViewTracking(alert.trackingId);
                                closeDrawer();
                              }}
                              className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] text-[#0F172A] hover:bg-slate-50 text-[11px] font-semibold cursor-pointer"
                            >
                              <span>View {alert.trackingId}</span>
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Side Preferences Panel when Expanded Fullscreen */}
              {isFullscreen && showPrefs && (
                <aside className="w-full lg:w-80 xl:w-96 bg-white border-t lg:border-t-0 lg:border-l border-[#E2E8F0] p-6 space-y-5 overflow-y-auto shrink-0">
                  <div>
                    <h3 className="font-display text-base font-bold text-[#0F172A]">
                      Alert Preferences &amp; Geofencing
                    </h3>
                    <p className="text-xs text-[#475569] mt-0.5">
                      Customize proximity radius thresholds and delivery channels.
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="notif-radius-select"
                      className="block text-xs font-semibold text-[#0F172A] mb-1.5"
                    >
                      Geofence Trigger Radius
                    </label>
                    <select
                      id="notif-radius-select"
                      value={preferences.radiusKm}
                      onChange={(e) =>
                        onUpdatePreferences({
                          radiusKm: Number(e.target.value) as DistanceRadiusKm,
                        })
                      }
                      className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-[#0F172A]"
                    >
                      {RADIUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdatePreferences({ soundEnabled: !preferences.soundEnabled })
                      }
                      className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] bg-slate-50/70 hover:bg-slate-50 text-xs font-medium text-[#0F172A] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        {preferences.soundEnabled ? (
                          <Volume2 className="w-4 h-4 text-[#1B4332]" />
                        ) : (
                          <VolumeX className="w-4 h-4 text-slate-400" />
                        )}
                        <span>Sound Chime</span>
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md font-semibold ${
                          preferences.soundEnabled
                            ? 'bg-[#D8F3DC] text-[#1B4332]'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {preferences.soundEnabled ? 'On' : 'Off'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onUpdatePreferences({
                          quietHoursEnabled: !preferences.quietHoursEnabled,
                        })
                      }
                      className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] bg-slate-50/70 hover:bg-slate-50 text-xs font-medium text-[#0F172A] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Clock className="w-4 h-4 text-[#475569]" />
                        <span>Quiet Hours (22:00–07:00)</span>
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md font-semibold ${
                          preferences.quietHoursEnabled
                            ? 'bg-[#FEF3C7] text-[#B45309]'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {preferences.quietHoursEnabled ? 'On' : 'Off'}
                      </span>
                    </button>
                  </div>

                  <div className="rounded-xl border border-[#E2E8F0] bg-slate-50 p-4 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#0F172A]">Browser Notifications</span>
                      <span className="font-mono text-[11px] text-[#475569]">
                        {browserPermission}
                      </span>
                    </div>
                    {browserPermission === 'granted' ? (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdatePreferences({
                            browserAlertsEnabled: !preferences.browserAlertsEnabled,
                          })
                        }
                        className="w-full px-3 py-2 rounded-xl bg-[#D8F3DC] text-[#1B4332] font-semibold cursor-pointer"
                      >
                        {preferences.browserAlertsEnabled
                          ? 'Desktop Push Alerts Enabled'
                          : 'Desktop Push Alerts Paused'}
                      </button>
                    ) : browserPermission === 'default' ? (
                      <button
                        type="button"
                        onClick={onRequestBrowserPermission}
                        className="w-full px-3 py-2 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] text-white font-semibold cursor-pointer"
                      >
                        Enable Browser Alerts
                      </button>
                    ) : (
                      <p className="inline-flex items-center gap-1.5 text-[11px] text-[#B45309]">
                        <BellOff className="w-3.5 h-3.5 shrink-0" />
                        <span>Browser permission unavailable; in-app alerts remain active.</span>
                      </p>
                    )}
                  </div>
                </aside>
              )}
            </div>
          </section>
        </div>
      )}
    </>
  );
};

