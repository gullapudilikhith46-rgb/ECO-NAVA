import React, { useEffect, useState } from 'react';
import {
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  Languages,
  MapPin,
  Send,
  Settings2,
  Smartphone,
  Volume2,
  X,
} from 'lucide-react';
import { useNotifications } from '../context/NotificationContext.tsx';
import type { AlertRadiusOptionKm, NotificationLocale } from '../types/notifications.ts';

const RADIUS_OPTIONS: AlertRadiusOptionKm[] = [2, 5, 10, 25];

export const NotificationSettingsModal: React.FC = () => {
  const {
    isSettingsOpen,
    setSettingsOpen,
    preferences,
    updatePreferences,
    browserPermission,
    requestBrowserPermission,
    userLocation,
    locationSource,
    requestUserLocation,
    sendTestNotification,
    simulateNotification,
    dict,
  } = useNotifications();

  const [testNotice, setTestNotice] = useState<string | null>(null);
  const [locStatus, setLocStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!isSettingsOpen) return;
    setTestNotice(null);
    setLocStatus(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSettingsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSettingsOpen, setSettingsOpen]);

  if (!isSettingsOpen) return null;

  const handleUseGps = async () => {
    const ok = await requestUserLocation();
    setLocStatus(
      ok
        ? 'GPS location updated for Haversine radius alerts.'
        : 'Could not read GPS location. Using default Bhimavaram center.'
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={dict.settingsTitle}
    >
      <button
        type="button"
        aria-label={dict.close}
        onClick={() => setSettingsOpen(false)}
        className="fixed inset-0 bg-slate-900/45 backdrop-blur-[1px] cursor-default"
      />

      <div className="relative z-10 w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-[#E2E8F0] bg-white px-5 py-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-[#0F172A]">
              <Settings2 className="w-4 h-4 text-[#1B4332]" />
              {dict.settingsTitle}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">{dict.settingsSubtitle}</p>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            aria-label={dict.close}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-5 p-5">
          {/* Browser Push Permission Status */}
          <section className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2">
                {browserPermission === 'granted' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#1B4332]" />
                ) : browserPermission === 'denied' ? (
                  <BellOff className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
                ) : (
                  <BellRing className="w-4 h-4 shrink-0 mt-0.5 text-[#1B4332]" />
                )}
                <div>
                  <p className="font-semibold text-[#0F172A]">
                    Browser Push Status:{' '}
                    <span className="capitalize">
                      {browserPermission === 'denied' ? 'Blocked' : browserPermission}
                    </span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    {browserPermission === 'granted'
                      ? dict.permissionGranted
                      : browserPermission === 'denied'
                      ? dict.permissionBlockedBody
                      : browserPermission === 'unsupported'
                      ? dict.permissionUnsupported
                      : dict.permissionDefaultBody}
                  </p>
                </div>
              </div>
              {browserPermission === 'default' && (
                <button
                  type="button"
                  onClick={() => void requestBrowserPermission()}
                  className="shrink-0 rounded-lg bg-[#1B4332] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#143326] cursor-pointer"
                >
                  {dict.permissionEnableBtn}
                </button>
              )}
            </div>
          </section>

          {/* Channel Toggles */}
          <section className="space-y-2.5 text-xs">
            {[
              {
                key: 'inAppToasts' as const,
                label: dict.toggleToasts,
                icon: Bell,
                checked: preferences.inAppToasts,
              },
              {
                key: 'browserPush' as const,
                label: dict.togglePush,
                icon: BellRing,
                checked: preferences.browserPush,
              },
              {
                key: 'soundEnabled' as const,
                label: dict.toggleSound,
                icon: Volume2,
                checked: preferences.soundEnabled,
              },
              {
                key: 'vibrationEnabled' as const,
                label: dict.toggleVibration,
                icon: Smartphone,
                checked: preferences.vibrationEnabled,
              },
              {
                key: 'expiryWarnings' as const,
                label: dict.toggleExpiry,
                icon: CheckCircle2,
                checked: preferences.expiryWarnings,
              },
              {
                key: 'radiusAlerts' as const,
                label: dict.toggleRadius,
                icon: MapPin,
                checked: preferences.radiusAlerts,
              },
            ].map((row) => {
              const Icon = row.icon;
              return (
                <label
                  key={row.key}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5 hover:bg-slate-50 cursor-pointer"
                >
                  <span className="flex items-center gap-2 font-medium text-slate-800">
                    <Icon className="w-4 h-4 text-[#1B4332]" />
                    {row.label}
                  </span>
                  <input
                    type="checkbox"
                    checked={row.checked}
                    onChange={(e) => updatePreferences({ [row.key]: e.target.checked })}
                    className="h-4 w-4 accent-[#1B4332]"
                  />
                </label>
              );
            })}
          </section>

          {/* Radius & Location */}
          <section className="space-y-2.5 text-xs">
            <label className="block font-semibold text-slate-800">{dict.radiusLabel}</label>
            <div className="grid grid-cols-4 gap-2">
              {RADIUS_OPTIONS.map((r) => {
                const selected = preferences.radiusKm === r;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => updatePreferences({ radiusKm: r })}
                    className={`rounded-lg border px-2 py-2 text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                      selected
                        ? 'border-[#1B4332] bg-[#1B4332] text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {r} km
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
              <span>
                <strong>{dict.locationLabel}:</strong>{' '}
                {locationSource === 'gps' ? 'Device GPS' : 'Bhimavaram (default)'} (
                {userLocation.lat.toFixed(4)}, {userLocation.lng.toFixed(4)})
              </span>
              <button
                type="button"
                onClick={() => void handleUseGps()}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <MapPin className="w-3 h-3 text-[#1B4332]" />
                {dict.useMyLocation}
              </button>
            </div>
            {locStatus && <p className="text-[11px] text-[#1B4332]">{locStatus}</p>}
          </section>

          {/* Language Toggle */}
          <section className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs">
            <span className="flex items-center gap-2 font-semibold text-slate-800">
              <Languages className="w-4 h-4 text-[#1B4332]" />
              {dict.languageLabel}
            </span>
            <div className="flex gap-1.5">
              {(['en', 'te'] as NotificationLocale[]).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => updatePreferences({ language: lang })}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                    preferences.language === lang
                      ? 'bg-[#1B4332] text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {lang === 'en' ? 'English' : 'తెలుగు'}
                </button>
              ))}
            </div>
          </section>

          {/* Test & Demo Triggers */}
          <section className="space-y-2 border-t border-slate-200 pt-4">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  sendTestNotification();
                  setTestNotice(dict.testSentNotice);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#D97706] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#B45309] cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                {dict.sendTestBtn}
              </button>
              <button
                type="button"
                onClick={() => simulateNotification('urgent_rescue')}
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
              >
                {dict.simUrgent}
              </button>
              <button
                type="button"
                onClick={() => simulateNotification('expiry_warning')}
                className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
              >
                {dict.simExpiry}
              </button>
              <button
                type="button"
                onClick={() => simulateNotification('biogas_route')}
                className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-[#1B4332] hover:bg-emerald-100 cursor-pointer"
              >
                {dict.simBiogas}
              </button>
            </div>
            {testNotice && <p className="text-[11px] font-medium text-[#1B4332]">{testNotice}</p>}
          </section>
        </div>

        {/* Footer */}
        <div className="flex justify-end border-t border-[#E2E8F0] bg-slate-50 px-5 py-3">
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-semibold text-white hover:bg-[#143326] cursor-pointer"
          >
            {dict.save}
          </button>
        </div>
      </div>
    </div>
  );
};
