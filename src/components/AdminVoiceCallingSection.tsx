import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Loader2,
  PhoneCall,
  PhoneMissed,
  PhoneOff,
  PhoneOutgoing,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { econovaApi } from '../services/api.ts';
import type {
  VoiceCallRecord,
  VoiceCallStats,
  VoiceCallType,
  VoiceLanguage,
  VoiceProviderStatus,
  WasteBooking,
} from '../types/econova.ts';

interface AdminVoiceCallingSectionProps {
  bookings: WasteBooking[];
}

const CALL_STATUS_STYLE: Record<VoiceCallRecord['status'], string> = {
  completed: 'bg-emerald-100 text-emerald-800',
  queued: 'bg-amber-100 text-amber-800',
  ringing: 'bg-blue-100 text-blue-800',
  'in-progress': 'bg-blue-100 text-blue-800',
  missed: 'bg-stone-200 text-stone-700',
  failed: 'bg-red-100 text-red-800',
  'opted-out': 'bg-stone-100 text-stone-600',
  'blocked-unconfigured': 'bg-amber-50 text-amber-900 border border-amber-200',
};

const LANG_LABEL: Record<VoiceLanguage, string> = {
  te: 'Telugu (తెలుగు)',
  hi: 'Hindi (हिन्दी)',
  ta: 'Tamil (தமிழ்)',
  kn: 'Kannada (ಕನ್ನಡ)',
  en: 'English',
};

const CALL_TYPE_LABEL: Record<VoiceCallType, string> = {
  'booking-confirmation': 'Booking Confirmation',
  'appointment-reminder': 'Appointment Reminder',
  'driver-approaching': 'Driver Approaching',
  'missed-pickup': 'Missed Pickup',
  'satisfaction-survey': 'Satisfaction Survey',
  'reschedule-followup': 'Reschedule Follow-up',
  'admin-test': 'Admin Test Call',
};

function formatDuration(sec: number): string {
  if (!sec || sec <= 0) return '0s';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export const AdminVoiceCallingSection: React.FC<AdminVoiceCallingSectionProps> = ({ bookings }) => {
  const [status, setStatus] = useState<VoiceProviderStatus | null>(null);
  const [calls, setCalls] = useState<VoiceCallRecord[]>([]);
  const [stats, setStats] = useState<VoiceCallStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [filterStatus, setFilterStatus] = useState('all');
  const [filterLang, setFilterLang] = useState('all');
  const [filterType, setFilterType] = useState('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [summarizingId, setSummarizingId] = useState<string | null>(null);

  // Admin test call
  const [testPhone, setTestPhone] = useState('');
  const [testLang, setTestLang] = useState<VoiceLanguage>('en');
  const [placingTest, setPlacingTest] = useState(false);

  // Trigger call for an existing booking
  const [triggerBookingId, setTriggerBookingId] = useState('');
  const [triggerType, setTriggerType] = useState<Exclude<VoiceCallType, 'admin-test'>>('appointment-reminder');
  const [triggerLang, setTriggerLang] = useState<'' | VoiceLanguage>('');
  const [triggering, setTriggering] = useState(false);

  // Preview TTS
  const [previewing, setPreviewing] = useState(false);
  const [previewAudioUrl, setPreviewAudioUrl] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statusRes, callsRes] = await Promise.all([
        econovaApi.voice.status(),
        econovaApi.voice.listCalls({
          status: filterStatus,
          language: filterLang,
          callType: filterType,
        }),
      ]);
      setStatus(statusRes);
      setCalls(callsRes.calls);
      setStats(callsRes.stats);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load AI voice calling console.');
    } finally {
      setLoading(false);
    }
  }, [filterLang, filterStatus, filterType]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    return () => {
      if (previewAudioUrl) URL.revokeObjectURL(previewAudioUrl);
    };
  }, [previewAudioUrl]);

  const handleAdminTestCall = async (e: React.FormEvent) => {
    e.preventDefault();
    setPlacingTest(true);
    setError(null);
    setNotice(null);
    try {
      const res = await econovaApi.voice.testCall({ phone: testPhone.trim(), language: testLang });
      setNotice(`Authorized test call initiated (${res.call.id}). Waiting for provider confirmation.`);
      void loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Test call could not be placed.');
      void loadData();
    } finally {
      setPlacingTest(false);
    }
  };

  const handleTriggerBookingCall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!triggerBookingId) return;
    setTriggering(true);
    setError(null);
    setNotice(null);
    try {
      const res = await econovaApi.voice.triggerCall({
        bookingId: triggerBookingId,
        callType: triggerType,
        language: triggerLang || undefined,
      });
      setNotice(`Call ${res.call.id} submitted to Exotel for ${triggerBookingId}.`);
      void loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to trigger customer voice call.');
      void loadData();
    } finally {
      setTriggering(false);
    }
  };

  const handleSummarize = async (callId: string) => {
    setSummarizingId(callId);
    setError(null);
    try {
      const res = await econovaApi.voice.summarizeCall(callId);
      setCalls((prev) => prev.map((c) => (c.id === callId ? res.call : c)));
      setNotice(`Generated AI summary for call ${callId}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to summarize call transcript.');
    } finally {
      setSummarizingId(null);
    }
  };

  const handlePreviewVoice = async (lang: VoiceLanguage) => {
    setPreviewing(true);
    setError(null);
    try {
      const res = await econovaApi.voice.synthesizeSpeech({ language: lang });
      const bin = Uint8Array.from(atob(res.audioBase64), (c) => c.charCodeAt(0));
      const blob = new Blob([bin], { type: res.mimeType || 'audio/wav' });
      const url = URL.createObjectURL(blob);
      if (previewAudioUrl) URL.revokeObjectURL(previewAudioUrl);
      setPreviewAudioUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to synthesize AI voice preview.');
    } finally {
      setPreviewing(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Provider & Compliance Status Banner */}
      <section className="rounded-xl border border-stone-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900">
              <PhoneCall className="h-5 w-5 text-[#1B4332]" />
              EcoNova AI Voice Assistant — Exotel &amp; Compliance Status
            </h2>
            <p className="mt-1 text-xs text-stone-600">
              {status?.complianceNotice ||
                'Every outbound call identifies the AI assistant upfront, enforces consent and opt-out rules, and never asks for OTPs or passwords.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {status && (
          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5 text-xs">
            <div className={`rounded-lg border p-2.5 ${status.exotelConfigured ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
              <p className="font-semibold">Exotel Provider</p>
              <p className="mt-0.5">{status.exotelConfigured ? 'Connected' : 'Not configured'}</p>
            </div>
            <div className={`rounded-lg border p-2.5 ${status.geminiVoiceConfigured ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
              <p className="font-semibold">AI Voice Engine</p>
              <p className="mt-0.5">{status.geminiVoiceConfigured ? 'Ready' : 'Key not set'}</p>
            </div>
            <div className={`rounded-lg border p-2.5 ${status.webhookSecretConfigured ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-stone-200 bg-stone-50 text-stone-700'}`}>
              <p className="font-semibold">Webhook Signing</p>
              <p className="mt-0.5">{status.webhookSecretConfigured ? 'Verified' : 'Not set'}</p>
            </div>
            <div className={`rounded-lg border p-2.5 ${status.dltEntityIdConfigured ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-stone-200 bg-stone-50 text-stone-700'}`}>
              <p className="font-semibold">TRAI / DLT ID</p>
              <p className="mt-0.5">{status.dltEntityIdConfigured ? 'Configured' : 'Pending'}</p>
            </div>
            <div className="rounded-lg border border-stone-200 bg-stone-50 p-2.5 text-stone-800">
              <p className="font-semibold">Calling Hours</p>
              <p className="mt-0.5">{status.allowedCallingWindowIst}</p>
            </div>
          </div>
        )}

        {status && !status.exotelConfigured && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-950">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
            <span>
              Live PSTN phone calls are strictly paused until Exotel server environment variables are configured. No calls are ever simulated or falsely marked successful.
            </span>
          </div>
        )}
      </section>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#1B4332]" />
          <span>{notice}</span>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-xl border border-stone-200 bg-white p-3.5">
          <p className="text-[11px] font-medium text-stone-500">Total Calls</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-stone-900">{stats?.totalCalls ?? 0}</p>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-3.5">
          <p className="text-[11px] font-medium text-stone-500">Successful</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-[#1B4332]">{stats?.successfulCalls ?? 0}</p>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-3.5">
          <p className="flex items-center gap-1 text-[11px] font-medium text-stone-500">
            <PhoneMissed className="h-3 w-3" /> Missed
          </p>
          <p className="mt-1 text-xl font-bold tabular-nums text-stone-700">{stats?.missedCalls ?? 0}</p>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-3.5">
          <p className="flex items-center gap-1 text-[11px] font-medium text-stone-500">
            <PhoneOff className="h-3 w-3" /> Failed
          </p>
          <p className="mt-1 text-xl font-bold tabular-nums text-red-700">{stats?.failedCalls ?? 0}</p>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-3.5">
          <p className="text-[11px] font-medium text-stone-500">Scheduled / Live</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-[#D97706]">{stats?.scheduledCalls ?? 0}</p>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-3.5">
          <p className="flex items-center gap-1 text-[11px] font-medium text-stone-500">
            <Clock className="h-3 w-3" /> Avg Duration
          </p>
          <p className="mt-1 text-xl font-bold tabular-nums text-stone-900">
            {formatDuration(stats?.avgDurationSec ?? 0)}
          </p>
        </div>
      </div>

      {/* Admin Test Call & Customer Call Trigger */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-stone-200 bg-white p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-stone-900">
            <PhoneOutgoing className="h-4 w-4 text-[#1B4332]" />
            Authorized Admin Test Call
          </h3>
          <p className="mt-1 text-xs text-stone-500">
            Places a real test call via Exotel to your verified mobile number. Fake/placeholder numbers are rejected.
          </p>
          <form onSubmit={handleAdminTestCall} className="mt-3 space-y-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input
                type="tel"
                required
                placeholder="+91 98765 XXXXX"
                value={testPhone}
                onChange={(e) => setTestPhone(e.target.value)}
                className="rounded-lg border border-stone-300 px-3 py-2 text-xs sm:col-span-2"
              />
              <select
                value={testLang}
                onChange={(e) => setTestLang(e.target.value as VoiceLanguage)}
                className="rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-xs"
              >
                <option value="te">Telugu (తెలుగు)</option>
                <option value="hi">Hindi (हिन्दी)</option>
                <option value="ta">Tamil (தமிழ்)</option>
                <option value="kn">Kannada (ಕನ್ನಡ)</option>
                <option value="en">English</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={placingTest}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B4332] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#143326] disabled:opacity-60"
              >
                {placingTest && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Place Real Test Call
              </button>
              <button
                type="button"
                disabled={previewing}
                onClick={() => void handlePreviewVoice(testLang)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-60"
              >
                {previewing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Volume2 className="h-3.5 w-3.5" />}
                Preview AI Voice
              </button>
            </div>
            {previewAudioUrl && (
              <audio controls src={previewAudioUrl} className="mt-2 h-9 w-full" />
            )}
          </form>
        </section>

        <section className="rounded-xl border border-stone-200 bg-white p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-stone-900">
            <PhoneCall className="h-4 w-4 text-[#D97706]" />
            Trigger Customer Booking Call
          </h3>
          <p className="mt-1 text-xs text-stone-500">
            Calls only consented customers inside allowed calling hours for confirmations, reminders, missed pickups, or surveys.
          </p>
          <form onSubmit={handleTriggerBookingCall} className="mt-3 space-y-3">
            <select
              required
              value={triggerBookingId}
              onChange={(e) => setTriggerBookingId(e.target.value)}
              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
            >
              <option value="">Select booking...</option>
              {bookings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.id} — {b.customerName} ({b.pickupDate} {b.timeSlot})
                </option>
              ))}
            </select>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select
                value={triggerType}
                onChange={(e) => setTriggerType(e.target.value as Exclude<VoiceCallType, 'admin-test'>)}
                className="rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-xs"
              >
                <option value="booking-confirmation">Booking Confirmation</option>
                <option value="appointment-reminder">Appointment Reminder</option>
                <option value="driver-approaching">Driver Approaching</option>
                <option value="missed-pickup">Missed Pickup Follow-up</option>
                <option value="satisfaction-survey">Satisfaction Survey</option>
                <option value="reschedule-followup">Reschedule Follow-up</option>
              </select>
              <select
                value={triggerLang}
                onChange={(e) => setTriggerLang(e.target.value as '' | VoiceLanguage)}
                className="rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-xs"
              >
                <option value="">Auto (Customer’s Preferred Language)</option>
                <option value="te">Telugu (తెలుగు)</option>
                <option value="hi">Hindi (हिन्दी)</option>
                <option value="ta">Tamil (தமிழ்)</option>
                <option value="kn">Kannada (ಕನ್ನಡ)</option>
                <option value="en">English</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={triggering || !triggerBookingId}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#D97706] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#B45309] disabled:opacity-60"
            >
              {triggering && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Dispatch Outbound Call
            </button>
          </form>
        </section>
      </div>

      {/* Call History Table + Transcripts + Recordings + AI Summaries */}
      <section className="rounded-xl border border-stone-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-stone-900">
            Call History &amp; Transcripts ({calls.length})
          </h3>
          <div className="flex flex-wrap gap-2">
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="all">All statuses</option>
              <option value="completed">Completed</option>
              <option value="ringing">Ringing</option>
              <option value="queued">Queued</option>
              <option value="missed">Missed</option>
              <option value="failed">Failed</option>
              <option value="opted-out">Opted out</option>
              <option value="blocked-unconfigured">Provider not configured</option>
            </select>
            <select
              value={filterLang}
              onChange={(e) => setFilterLang(e.target.value)}
              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="all">All languages</option>
              <option value="te">Telugu</option>
              <option value="hi">Hindi</option>
              <option value="ta">Tamil</option>
              <option value="kn">Kannada</option>
              <option value="en">English</option>
            </select>
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="all">All call types</option>
              <option value="booking-confirmation">Booking Confirmation</option>
              <option value="appointment-reminder">Reminder</option>
              <option value="driver-approaching">Driver Approaching</option>
              <option value="missed-pickup">Missed Pickup</option>
              <option value="satisfaction-survey">Survey</option>
              <option value="reschedule-followup">Reschedule Follow-up</option>
              <option value="admin-test">Admin Test</option>
            </select>
          </div>
        </div>

        {loading && calls.length === 0 ? (
          <div className="flex items-center justify-center py-10 text-xs text-stone-500">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#1B4332]" />
            Loading call logs...
          </div>
        ) : calls.length === 0 ? (
          <div className="mt-4 rounded-lg border border-dashed border-stone-200 p-8 text-center text-sm text-stone-500">
            No voice call logs recorded yet. Real booking calls and authorized admin test calls will appear here.
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {calls.map((call) => {
              const expanded = expandedId === call.id;
              return (
                <div key={call.id} className="rounded-xl border border-stone-200 bg-stone-50/50 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-stone-900">{call.id}</span>
                        <span className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${CALL_STATUS_STYLE[call.status]}`}>
                          {call.status}
                        </span>
                        <span className="rounded-md bg-stone-200 px-2 py-0.5 text-[11px] font-medium text-stone-700">
                          {CALL_TYPE_LABEL[call.callType]}
                        </span>
                        <span className="text-[11px] text-stone-600">
                          {call.languageHistory && call.languageHistory.length > 1
                            ? call.languageHistory.map((l) => l.toUpperCase()).join(' → ')
                            : LANG_LABEL[call.language]}
                        </span>
                        {call.intentConfirmed === false && call.detectedIntent && (
                          <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                            Unconfirmed Intent
                          </span>
                        )}
                        {call.escalatedToHuman && (
                          <span className="rounded-md bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                            Human Escalation
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-stone-800">
                        <strong>{call.customerName}</strong> ({call.phoneMasked})
                        {call.bookingId && (
                          <span className="ml-2 font-mono text-stone-600">Booking {call.bookingId}</span>
                        )}
                        <span className="ml-2 text-stone-500">
                          · Duration {formatDuration(call.durationSec)} ·{' '}
                          {new Date(call.createdAt).toLocaleString()}
                        </span>
                      </p>
                      {call.statusDetail && (
                        <p className="text-[11px] text-stone-600">{call.statusDetail}</p>
                      )}
                      {call.customerResponse && (
                        <p className="text-xs text-stone-700">
                          <strong>Original Customer Response ({call.language.toUpperCase()}):</strong>{' '}
                          {call.customerResponse}
                          {call.detectedIntent && (
                            <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#1B4332]">
                              {call.detectedIntent}
                            </span>
                          )}
                          {call.surveyRating && (
                            <span className="ml-2 text-[11px] font-semibold text-[#D97706]">
                              Rating: {call.surveyRating}/5
                            </span>
                          )}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {call.transcript.length > 0 && (
                        <button
                          type="button"
                          disabled={summarizingId === call.id}
                          onClick={() => void handleSummarize(call.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-60"
                        >
                          {summarizingId === call.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Sparkles className="h-3 w-3 text-[#1B4332]" />
                          )}
                          Translate &amp; Summarize
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setExpandedId(expanded ? null : call.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-stone-700 hover:bg-stone-50"
                      >
                        Transcript
                        {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>

                  {(call.aiSummaryEnglish || call.aiSummary) && (
                    <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-950 space-y-1.5">
                      <p className="font-semibold text-[#1B4332]">AI Call Summary (Translated to English)</p>
                      <p>{call.aiSummaryEnglish || call.aiSummary}</p>
                      {call.aiSummaryOriginal && call.aiSummaryOriginal !== (call.aiSummaryEnglish || call.aiSummary) && (
                        <p className="text-[11px] text-emerald-900/80 border-t border-emerald-200/70 pt-1">
                          <strong>Original ({call.language.toUpperCase()}):</strong> {call.aiSummaryOriginal}
                        </p>
                      )}
                      {call.aiActionItems && call.aiActionItems.length > 0 && (
                        <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-emerald-900">
                          {call.aiActionItems.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  {call.recordingAllowed && call.recordingUrl && (
                    <div className="mt-3">
                      <p className="mb-1 text-[11px] font-medium text-stone-600">Call Recording (Permitted)</p>
                      <audio controls src={call.recordingUrl} className="h-9 w-full" />
                    </div>
                  )}

                  {expanded && (
                    <div className="mt-3 space-y-2 border-t border-stone-200 pt-3">
                      {call.transcript.length === 0 ? (
                        <p className="text-xs text-stone-500">No transcript turns recorded for this call.</p>
                      ) : (
                        call.transcript.map((turn) => (
                          <div
                            key={turn.id}
                            className={`rounded-lg p-2.5 text-xs ${
                              turn.speaker === 'ai'
                                ? 'bg-white border border-stone-200 text-stone-800'
                                : turn.speaker === 'customer'
                                ? 'bg-emerald-50 border border-emerald-200 text-emerald-950'
                                : 'bg-amber-50 border border-amber-200 text-amber-900'
                            }`}
                          >
                            <span className="font-semibold uppercase tracking-wide text-[10px] mr-2">
                              {turn.speaker}
                            </span>
                            <span>{turn.text}</span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
