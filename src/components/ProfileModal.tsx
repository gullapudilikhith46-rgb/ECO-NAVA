import React, { useEffect, useState } from 'react';
import { Bell, CheckCircle2, Loader2, PhoneCall, ShieldCheck, User, Volume2, X } from 'lucide-react';
import { econovaApi } from '../services/api.ts';
import type {
  AuthUser,
  NotificationPreferencesServer,
  VoiceConsentPreferences,
  VoiceLanguage,
} from '../types/econova.ts';

interface ProfileModalProps {
  open: boolean;
  onClose: () => void;
  onUserUpdated?: (user: AuthUser) => void;
}

const ROLE_LABELS: Record<AuthUser['role'], string> = {
  donor: 'Customer / Donor',
  receiver: 'NGO Receiver',
  'biogas-operator': 'Driver / Biogas Operator',
  admin: 'Administrator',
};

export const ProfileModal: React.FC<ProfileModalProps> = ({ open, onClose, onUserUpdated }) => {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [user, setUser] = useState<AuthUser | null>(null);
  const [fullName, setFullName] = useState('');
  const [organization, setOrganization] = useState('');
  const [prefs, setPrefs] = useState<NotificationPreferencesServer>({
    inApp: true,
    email: false,
    sms: false,
    announcements: true,
    phone: '',
  });
  const [providers, setProviders] = useState({ emailConfigured: false, smsConfigured: false });
  const [voicePrefs, setVoicePrefs] = useState<VoiceConsentPreferences>({
    userId: '',
    preferredLanguage: 'en',
    phone: '',
    voiceCallConsent: false,
    optedOut: false,
    allowBookingConfirmation: true,
    allowReminders: true,
    allowDriverAlerts: true,
    allowSurveys: true,
    allowCallRecording: false,
  });
  const [previewingVoice, setPreviewingVoice] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [callingTimeline, setCallingTimeline] = useState<{
    enabled: boolean;
    allowedWindowStartIst: string;
    allowedWindowEndIst: string;
    reminderLeadMinutes: number;
    missedPickupGraceMinutes: number;
    surveyDelayMinutes: number;
    currentlyWithinAllowedWindow: boolean;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError(null);
    setSuccess(null);

    Promise.all([
      econovaApi.profile.get(),
      econovaApi.notifications.list(),
      econovaApi.voice.getConsent(),
      econovaApi.voice.getSchedule().catch(() => null),
    ])
      .then(([profileRes, notifRes, voiceRes, schedRes]) => {
        if (!active) return;
        setUser(profileRes.user);
        setFullName(profileRes.user.fullName);
        setOrganization(profileRes.user.organization || '');
        setPrefs(profileRes.notificationPrefs);
        setProviders(notifRes.deliveryProviders);
        setVoicePrefs(voiceRes.preferences);
        if (schedRes) {
          setCallingTimeline({
            enabled: schedRes.scheduleConfig.enabled,
            allowedWindowStartIst: schedRes.scheduleConfig.allowedWindowStartIst,
            allowedWindowEndIst: schedRes.scheduleConfig.allowedWindowEndIst,
            reminderLeadMinutes: schedRes.scheduleConfig.reminderLeadMinutes,
            missedPickupGraceMinutes: schedRes.scheduleConfig.missedPickupGraceMinutes,
            surveyDelayMinutes: schedRes.scheduleConfig.surveyDelayMinutes,
            currentlyWithinAllowedWindow: schedRes.scheduler.currentlyWithinAllowedWindow,
          });
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load profile.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open]);

  if (!open) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const [res, voiceSaved] = await Promise.all([
        econovaApi.profile.update({
          fullName: fullName.trim(),
          organization: organization.trim(),
          notificationPrefs: prefs,
        }),
        econovaApi.voice.updateConsent({
          preferredLanguage: voicePrefs.preferredLanguage,
          phone: prefs.phone.trim(),
          voiceCallConsent: voicePrefs.optedOut ? false : voicePrefs.voiceCallConsent,
          optedOut: voicePrefs.optedOut,
          allowBookingConfirmation: voicePrefs.allowBookingConfirmation,
          allowReminders: voicePrefs.allowReminders,
          allowDriverAlerts: voicePrefs.allowDriverAlerts,
          allowSurveys: voicePrefs.allowSurveys,
          allowCallRecording: voicePrefs.allowCallRecording,
        }),
      ]);
      setUser(res.user);
      setPrefs(res.notificationPrefs);
      setVoicePrefs(voiceSaved.preferences);
      setSuccess('Profile, notification, and AI Voice preferences saved.');
      onUserUpdated?.(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-stone-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <User className="h-5 w-5 text-[#1B4332]" />
            <h2 className="text-base font-semibold text-stone-900">Profile &amp; Preferences</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100"
            aria-label="Close profile dialog"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="max-h-[80vh] overflow-y-auto p-5">
          {loading ? (
            <div className="flex items-center justify-center py-10 text-sm text-stone-500">
              <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#1B4332]" />
              Loading profile...
            </div>
          ) : (
            <form onSubmit={handleSave} className="space-y-4">
              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                  {error}
                </div>
              )}
              {success && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 text-[#1B4332]" />
                  {success}
                </div>
              )}

              {user && (
                <div className="flex items-center justify-between rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs">
                  <div>
                    <p className="font-semibold text-stone-900">{user.email}</p>
                    <p className="mt-0.5 text-stone-500">Role: {ROLE_LABELS[user.role]}</p>
                  </div>
                  <ShieldCheck className="h-5 w-5 text-[#1B4332]" />
                </div>
              )}

              <div>
                <label className="text-xs font-medium text-stone-700">Full Name</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-stone-700">Organization (optional)</label>
                <input
                  type="text"
                  value={organization}
                  onChange={(e) => setOrganization(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-stone-700">Phone Number</label>
                <input
                  type="tel"
                  value={prefs.phone}
                  onChange={(e) => setPrefs((p) => ({ ...p, phone: e.target.value }))}
                  placeholder="+91 98765 43210"
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                />
              </div>

              <div className="space-y-2.5 border-t border-stone-200 pt-4">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-stone-600">
                  <Bell className="h-4 w-4 text-[#D97706]" />
                  Notification Channels
                </h3>

                <label className="flex items-center justify-between text-sm text-stone-700">
                  <span>In-app notifications</span>
                  <input
                    type="checkbox"
                    checked={prefs.inApp}
                    onChange={(e) => setPrefs((p) => ({ ...p, inApp: e.target.checked }))}
                    className="h-4 w-4 accent-[#1B4332]"
                  />
                </label>

                <label className="flex items-center justify-between text-sm text-stone-700">
                  <span>Community announcements</span>
                  <input
                    type="checkbox"
                    checked={prefs.announcements}
                    onChange={(e) => setPrefs((p) => ({ ...p, announcements: e.target.checked }))}
                    className="h-4 w-4 accent-[#1B4332]"
                  />
                </label>

                <label className="flex items-center justify-between text-sm text-stone-700">
                  <span>
                    Email alerts{' '}
                    <span className="ml-1 text-[11px] text-stone-500">
                      ({providers.emailConfigured ? 'SMTP active' : 'provider not configured'})
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={prefs.email}
                    onChange={(e) => setPrefs((p) => ({ ...p, email: e.target.checked }))}
                    className="h-4 w-4 accent-[#1B4332]"
                  />
                </label>

                <label className="flex items-center justify-between text-sm text-stone-700">
                  <span>
                    SMS alerts{' '}
                    <span className="ml-1 text-[11px] text-stone-500">
                      ({providers.smsConfigured ? 'SMS active' : 'provider not configured'})
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={prefs.sms}
                    onChange={(e) => setPrefs((p) => ({ ...p, sms: e.target.checked }))}
                    className="h-4 w-4 accent-[#1B4332]"
                  />
                </label>
              </div>

              <div className="space-y-3 border-t border-stone-200 pt-4">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-stone-600">
                  <PhoneCall className="h-4 w-4 text-[#1B4332]" />
                  EcoNova AI Voice Assistant
                </h3>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={voicePrefs.preferredLanguage}
                    onChange={(e) =>
                      setVoicePrefs((v) => ({
                        ...v,
                        preferredLanguage: e.target.value as VoiceLanguage,
                      }))
                    }
                    className="flex-1 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs"
                  >
                    <option value="te">Preferred Voice: Telugu (తెలుగు)</option>
                    <option value="hi">Preferred Voice: Hindi (हिन्दी)</option>
                    <option value="ta">Preferred Voice: Tamil (தமிழ்)</option>
                    <option value="kn">Preferred Voice: Kannada (ಕನ್ನಡ)</option>
                    <option value="en">Preferred Voice: English</option>
                  </select>
                  <button
                    type="button"
                    disabled={previewingVoice}
                    onClick={async () => {
                      setPreviewingVoice(true);
                      setError(null);
                      try {
                        const r = await econovaApi.voice.synthesizeSpeech({
                          language: voicePrefs.preferredLanguage,
                        });
                        const bin = Uint8Array.from(atob(r.audioBase64), (c) => c.charCodeAt(0));
                        const url = URL.createObjectURL(
                          new Blob([bin], { type: r.mimeType || 'audio/wav' })
                        );
                        if (previewUrl) URL.revokeObjectURL(previewUrl);
                        setPreviewUrl(url);
                      } catch (err) {
                        setError(
                          err instanceof Error ? err.message : 'AI voice preview unavailable.'
                        );
                      } finally {
                        setPreviewingVoice(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
                  >
                    {previewingVoice ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" />
                    )}
                    Preview
                  </button>
                </div>

                {previewUrl && <audio controls src={previewUrl} className="h-8 w-full" />}

                <label className="flex items-start gap-2 text-xs text-stone-700">
                  <input
                    type="checkbox"
                    checked={voicePrefs.voiceCallConsent && !voicePrefs.optedOut}
                    disabled={voicePrefs.optedOut}
                    onChange={(e) =>
                      setVoicePrefs((v) => ({ ...v, voiceCallConsent: e.target.checked }))
                    }
                    className="mt-0.5 h-4 w-4 accent-[#1B4332]"
                  />
                  <span>
                    I consent to receive automated EcoNova AI Voice calls about my waste bookings,
                    reminders, and driver arrival (no OTP/password/card requests ever).
                  </span>
                </label>

                <div className="grid grid-cols-2 gap-2 pl-6 text-xs text-stone-600">
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={voicePrefs.allowBookingConfirmation}
                      onChange={(e) =>
                        setVoicePrefs((v) => ({ ...v, allowBookingConfirmation: e.target.checked }))
                      }
                      className="accent-[#1B4332]"
                    />
                    Confirmations
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={voicePrefs.allowReminders}
                      onChange={(e) =>
                        setVoicePrefs((v) => ({ ...v, allowReminders: e.target.checked }))
                      }
                      className="accent-[#1B4332]"
                    />
                    Reminders
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={voicePrefs.allowDriverAlerts}
                      onChange={(e) =>
                        setVoicePrefs((v) => ({ ...v, allowDriverAlerts: e.target.checked }))
                      }
                      className="accent-[#1B4332]"
                    />
                    Driver alerts
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={voicePrefs.allowSurveys}
                      onChange={(e) =>
                        setVoicePrefs((v) => ({ ...v, allowSurveys: e.target.checked }))
                      }
                      className="accent-[#1B4332]"
                    />
                    Surveys
                  </label>
                </div>

                <label className="flex items-center justify-between text-xs text-stone-700">
                  <span>Allow call recording for quality review</span>
                  <input
                    type="checkbox"
                    checked={voicePrefs.allowCallRecording}
                    onChange={(e) =>
                      setVoicePrefs((v) => ({ ...v, allowCallRecording: e.target.checked }))
                    }
                    className="h-4 w-4 accent-[#1B4332]"
                  />
                </label>

                <label className="flex items-center justify-between rounded-lg border border-red-200 bg-red-50/50 px-3 py-2 text-xs text-red-800">
                  <span>Opt out of all automated AI voice calls (DND)</span>
                  <input
                    type="checkbox"
                    checked={voicePrefs.optedOut}
                    onChange={(e) =>
                      setVoicePrefs((v) => ({
                        ...v,
                        optedOut: e.target.checked,
                        voiceCallConsent: e.target.checked ? false : v.voiceCallConsent,
                      }))
                    }
                    className="h-4 w-4 accent-red-600"
                  />
                </label>

                {callingTimeline && (
                  <div className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-[11px] text-stone-600">
                    <p className="font-semibold text-stone-800">
                      Calling Timeline ({callingTimeline.allowedWindowStartIst}–{callingTimeline.allowedWindowEndIst} IST)
                    </p>
                    <p className="mt-0.5">
                      Automated calls only run inside permitted IST hours (outside-hour calls are queued for the next window):
                      reminder {callingTimeline.reminderLeadMinutes}m before pickup, missed-pickup follow-up{' '}
                      {callingTimeline.missedPickupGraceMinutes}m after slot end, and survey{' '}
                      {callingTimeline.surveyDelayMinutes}m after completion.
                    </p>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#1B4332] px-4 py-2 text-sm font-medium text-white hover:bg-[#143326] disabled:opacity-60"
                >
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                  Save Changes
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
