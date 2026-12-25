import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Headphones,
  Loader2,
  MessageCircle,
  Phone,
  PhoneCall,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  ThumbsUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { voiceV2Api } from '../services/voiceV2Api.ts';
import { saveVoiceSettingsToFirestore } from '../services/firestoreSync.ts';
import type {
  CallbackTicketStatus,
  VoiceSystemSettings,
  VoiceV2DashboardSnapshot,
  VoiceV2Lang,
  VoiceV2RecordingMode,
} from '../types/voiceV2.ts';

function safeTelHref(href?: string): string {
  return href && /^tel:\+[0-9]{10,15}$/.test(href) ? href : 'tel:+919059242364';
}

function safeWhatsappHref(href?: string): string {
  return href && /^https:\/\/wa\.me\/[0-9]{10,15}$/.test(href) ? href : 'https://wa.me/919059242364';
}

const SANDBOX_SAMPLES: { label: string; lang: VoiceV2Lang; text: string }[] = [
  {
    label: 'EN Surplus',
    lang: 'en',
    text: '20 kg veg biryani trays at SRKR Hostel Gate by 9 pm ambient safe',
  },
  {
    label: 'TE Telugu',
    lang: 'te',
    text: 'బలుసుమూడి శ్రీ సాయి కిచెన్ నుండి 35 భోజనాలు సిద్ధంగా ఉన్నాయి',
  },
  {
    label: 'HI Hindi',
    lang: 'hi',
    text: 'बलुसुमुडी में 15 किलो दाल और चावल तैयार हैं',
  },
  {
    label: 'TA Tamil',
    lang: 'ta',
    text: 'பலசுமூடியில் 25 உணவுப் பொட்டலங்கள் தயாராக உள்ளன',
  },
  {
    label: 'KN Kannada',
    lang: 'kn',
    text: 'ಬಲುಸುಮುಡಿಯಲ್ಲಿ 18 ಕೆಜಿ ಅನ್ನ ಮತ್ತು ಸಾರು ಸಿದ್ಧವಾಗಿದೆ',
  },
  {
    label: 'Critical Keyword',
    lang: 'en',
    text: 'Urgent driver road accident and spoiled curry smell near Undi Road',
  },
];

export const AdminAiCallCenterV2: React.FC = () => {
  const [snap, setSnap] = useState<VoiceV2DashboardSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [settingsDraft, setSettingsDraft] = useState<VoiceSystemSettings | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  // Sandbox Transcript Tester
  const [sandboxText, setSandboxText] = useState(SANDBOX_SAMPLES[0].text);
  const [sandboxLang, setSandboxLang] = useState<VoiceV2Lang>('en');
  const [sandboxCreateDraft, setSandboxCreateDraft] = useState(true);
  const [sandboxBusy, setSandboxBusy] = useState(false);
  const [sandboxResult, setSandboxResult] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await voiceV2Api.adminDashboard();
      setSnap(data);
      setSettingsDraft(data.settings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load AI Call Center v2.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsDraft) return;
    setSavingSettings(true);
    setError(null);
    setNotice(null);
    try {
      const res = await voiceV2Api.adminUpdateSettings(settingsDraft);
      setSettingsDraft(res.settings);
      void saveVoiceSettingsToFirestore(res.settings).catch(() => {});
      setNotice('Voice guardrails & recording mode saved.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCallbackAction = async (
    id: string,
    patch: { status?: CallbackTicketStatus; incrementRetry?: boolean }
  ) => {
    setError(null);
    try {
      await voiceV2Api.adminUpdateCallback(id, patch);
      setNotice(`Callback ticket ${id} updated.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Callback update failed.');
    }
  };

  const handleDraftReview = async (id: string, decision: 'Approved' | 'Rejected') => {
    setError(null);
    try {
      await voiceV2Api.adminReviewDraft(id, decision);
      setNotice(`Draft Donation Card ${id} marked ${decision}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Draft review failed.');
    }
  };

  const handleRunSandbox = async (runPolicyCheck = false) => {
    if (!runPolicyCheck && !sandboxText.trim()) return;
    setSandboxBusy(true);
    setSandboxResult(null);
    setError(null);
    try {
      const res = await voiceV2Api.adminSandboxParse({
        transcript: runPolicyCheck ? '' : sandboxText,
        language: sandboxLang,
        createDraft: runPolicyCheck ? false : sandboxCreateDraft,
        runPolicyCheck,
      });
      if (res.action === 'critical_escalation') {
        setSandboxResult(
          `${res.label} — CRITICAL escalation verified (${(res.parsed?.escalationKeywords ?? []).join(', ')}).`
        );
      } else if (res.draft) {
        setSandboxResult(
          `${res.label} — ${res.duplicate ? 'Duplicate prevented:' : 'Draft created:'} ${res.draft.id} (${res.draft.approxKg} kg ${res.draft.foodCategory}, ${res.draft.storageClass}).`
        );
      } else {
        setSandboxResult(
          `${res.label} — Parsed ${res.parsed?.language.toUpperCase()}: ${res.parsed?.readBackPrompt}`
        );
      }
      await load();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sandbox test rejected input.';
      setSandboxResult(`[SANDBOX TEST — Transcript Only] Blocked as expected: ${msg}`);
      await load();
    } finally {
      setSandboxBusy(false);
    }
  };

  if (loading && !snap) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-stone-200 bg-white p-12 text-sm text-stone-600">
        <Loader2 className="h-4 w-4 animate-spin text-[#146B45]" />
        Loading AI Call Center v2…
      </div>
    );
  }

  if (!snap || !settingsDraft) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        {error || 'Unable to load AI Call Center v2 snapshot.'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Banner & Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#146B45] p-5 text-white">
        <div>
          <div className="flex items-center gap-2">
            <Headphones className="h-5 w-5 text-[#A8D96C]" />
            <h2 className="font-display text-lg font-bold">AI Call Center v2 (Multilingual &amp; Guardrails)</h2>
          </div>
          <p className="mt-1 text-xs text-emerald-100">
            Status: <strong>{snap.status.overallStatusLabel}</strong> · Recording Mode:{' '}
            <strong>{snap.settings.voiceRecordingMode.replace('_', ' ')}</strong>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={safeTelHref(snap.status.supportTelHref)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-[#146B45] hover:bg-emerald-50"
          >
            <Phone className="h-3.5 w-3.5" />
            Call {snap.status.supportPhoneNumber || '+91 9059242364'}
          </a>
          <a
            href={safeWhatsappHref(snap.status.supportWhatsappHref)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#A8D96C] px-3 py-2 text-xs font-semibold text-[#143022] hover:brightness-95"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            WhatsApp
          </a>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3.5 py-2 text-xs font-semibold hover:bg-white/25 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-[#146B45]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {notice}
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {/* Provider Integration Status Grid */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {snap.status.providers.map((p) => (
          <div
            key={p.id}
            className="rounded-xl border border-[#D4E4D8] bg-white p-3.5 text-xs"
          >
            <div className="font-semibold text-[#202B25]">{p.label}</div>
            <div
              className={`mt-1 font-mono text-[10px] font-bold ${
                p.configured ? 'text-[#146B45]' : 'text-amber-700'
              }`}
            >
              {p.statusLabel}
            </div>
          </div>
        ))}
      </div>

      {/* Budget Alert */}
      {snap.status.usage.budgetAlertActive && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          Monthly voice-minute budget alert active: {snap.status.usage.minutesThisMonth} /{' '}
          {snap.status.usage.monthlyMinuteBudget} mins ({snap.status.usage.budgetUsedPercent}%).
        </div>
      )}

      {/* Row: Guardrails Settings + Language Accuracy Chart */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <form
          onSubmit={handleSaveSettings}
          className="rounded-2xl border border-[#D4E4D8] bg-white p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="inline-flex items-center gap-1.5 text-sm font-bold text-[#202B25]">
              <ShieldCheck className="h-4 w-4 text-[#146B45]" />
              Recording Policy &amp; Budget Guardrails
            </h3>
            <span className="font-mono text-[11px] text-[#4B6054] tabular-nums">
              {snap.status.usage.outboundCallsToday}/{snap.status.usage.dailyOutboundCap} outbound today
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="font-medium text-[#4B6054]">Recording Mode</span>
              <select
                value={settingsDraft.voiceRecordingMode}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    voiceRecordingMode: e.target.value as VoiceV2RecordingMode,
                  })
                }
                className="w-full rounded-xl border border-[#D4E4D8] px-3 py-2 text-xs"
              >
                <option value="full">Full Recording</option>
                <option value="transcript_only">Transcript Only</option>
                <option value="off">Off</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium text-[#4B6054]">Max Call Duration (sec)</span>
              <input
                type="number"
                min={30}
                max={900}
                value={settingsDraft.voiceMaxDurationSec}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, voiceMaxDurationSec: Number(e.target.value) })
                }
                className="w-full rounded-xl border border-[#D4E4D8] px-3 py-2 text-xs tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-[#4B6054]">Daily Outbound Cap</span>
              <input
                type="number"
                min={0}
                max={5000}
                value={settingsDraft.voiceDailyOutboundCap}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, voiceDailyOutboundCap: Number(e.target.value) })
                }
                className="w-full rounded-xl border border-[#D4E4D8] px-3 py-2 text-xs tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-[#4B6054]">Monthly Minute Budget</span>
              <input
                type="number"
                min={10}
                max={100000}
                value={settingsDraft.voiceMonthlyMinuteBudget}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    voiceMonthlyMinuteBudget: Number(e.target.value),
                  })
                }
                className="w-full rounded-xl border border-[#D4E4D8] px-3 py-2 text-xs tabular-nums"
              />
            </label>
            <label className="col-span-2 space-y-1">
              <span className="font-medium text-[#4B6054]">Official Support &amp; Escalation Number</span>
              <input
                type="tel"
                value={settingsDraft.supportPhoneNumber ?? '+91 9059242364'}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    supportPhoneNumber: e.target.value,
                  })
                }
                placeholder="+91 9059242364"
                className="w-full rounded-xl border border-[#D4E4D8] px-3 py-2 text-xs font-mono"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={savingSettings}
            className="rounded-xl bg-[#146B45] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
          >
            {savingSettings ? 'Saving…' : 'Save Guardrails'}
          </button>
        </form>

        {/* Per-Language Accuracy Breakdown Chart */}
        <div className="rounded-2xl border border-[#D4E4D8] bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="inline-flex items-center gap-1.5 text-sm font-bold text-[#202B25]">
              <ThumbsUp className="h-4 w-4 text-[#20A66A]" />
              Per-Language Understanding Accuracy (%)
            </h3>
            <span className="text-[11px] text-[#4B6054] tabular-nums">
              {snap.feedback.length} rating(s)
            </span>
          </div>
          <div className="h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={snap.accuracyByLanguage}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2EBE5" />
                <XAxis dataKey="language" tick={{ fontSize: 11 }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="accuracyPercent" fill="#20A66A" radius={[6, 6, 0, 0]} name="Accuracy %" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Sandbox Transcript Tester Panel */}
      <div className="rounded-2xl border border-amber-300 bg-amber-50/60 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="inline-flex items-center gap-1.5 text-sm font-bold text-amber-950">
            <FlaskConical className="h-4 w-4 text-amber-700" />
            [SANDBOX TEST — Transcript Only] Multilingual Parser Utility
          </h3>
          <span className="rounded bg-amber-200 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-950">
            Does NOT place live phone calls
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {SANDBOX_SAMPLES.map((s) => (
            <button
              key={s.label}
              type="button"
              onClick={() => {
                setSandboxText(s.text);
                setSandboxLang(s.lang);
              }}
              className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-medium text-amber-950 hover:bg-amber-100 cursor-pointer"
            >
              {s.label}
            </button>
          ))}
          <button
            type="button"
            disabled={sandboxBusy}
            onClick={() => void handleRunSandbox(true)}
            className="rounded-lg border border-red-300 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-800 hover:bg-red-100 cursor-pointer"
          >
            Policy Reject Check
          </button>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            value={sandboxText}
            onChange={(e) => setSandboxText(e.target.value)}
            className="flex-1 rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs"
            placeholder="Paste sample transcript in EN / TE / HI / TA / KN…"
          />
          <label className="inline-flex items-center gap-1.5 text-xs text-amber-950 whitespace-nowrap cursor-pointer">
            <input
              type="checkbox"
              checked={sandboxCreateDraft}
              onChange={(e) => setSandboxCreateDraft(e.target.checked)}
            />
            Create Draft Card
          </label>
          <button
            type="button"
            disabled={sandboxBusy}
            onClick={() => void handleRunSandbox()}
            className="rounded-xl bg-[#202B25] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            {sandboxBusy ? 'Parsing…' : 'Run Parser Test'}
          </button>
        </div>
        {sandboxResult && (
          <div className="rounded-xl border border-amber-300 bg-white p-3 text-xs text-[#202B25]">
            {sandboxResult}
          </div>
        )}
      </div>

      {/* Callback Queue */}
      <div className="rounded-2xl border border-[#D4E4D8] bg-white p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="inline-flex items-center gap-1.5 text-sm font-bold text-[#202B25]">
            <RotateCcw className="h-4 w-4 text-[#146B45]" />
            Callback Queue ({snap.callbacks.length})
          </h3>
          <div className="flex items-center gap-2 text-[11px]">
            <a
              href={safeTelHref(snap.status.supportTelHref)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D4E4D8] bg-[#F2F8F3] px-2.5 py-1 font-semibold text-[#146B45] hover:bg-emerald-100"
            >
              <Phone className="h-3 w-3" />
              {snap.status.supportPhoneNumber || '+91 9059242364'}
            </a>
            <a
              href={safeWhatsappHref(snap.status.supportWhatsappHref)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-[#D4E4D8] bg-white px-2.5 py-1 font-semibold text-[#146B45] hover:bg-[#F2F8F3]"
            >
              <MessageCircle className="h-3 w-3" />
              WhatsApp Escalation
            </a>
          </div>
        </div>
        {snap.callbacks.length === 0 ? (
          <p className="text-xs text-[#4B6054]">No pending callbacks. Dropped, failed, voicemail, and critical calls appear here automatically.</p>
        ) : (
          <div className="space-y-2">
            {snap.callbacks.map((cb) => (
              <div
                key={cb.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D4E4D8] bg-[#F2F8F3]/60 p-3 text-xs"
              >
                <div>
                  <div className="font-semibold text-[#202B25]">
                    {cb.callerName} ({cb.callerPhoneMasked}) · {cb.language.toUpperCase()} ·{' '}
                    <span className={cb.priority === 'critical' ? 'text-red-700 font-bold' : ''}>
                      {cb.priority}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#4B6054]">
                    {cb.reason} · Retries: {cb.retryCount} · Status: <strong>{cb.status}</strong> · {cb.smsFallbackStatus}
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCallbackAction(cb.id, { incrementRetry: true })}
                    className="rounded-lg bg-[#146B45] px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    Retry
                  </button>
                  {cb.status !== 'Resolved' && (
                    <button
                      type="button"
                      onClick={() => void handleCallbackAction(cb.id, { status: 'Resolved' })}
                      className="rounded-lg border border-[#D4E4D8] bg-white px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                    >
                      Mark Resolved
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Draft Donation Cards (Human-in-the-Loop Safety Gate) */}
      <div className="rounded-2xl border border-[#D4E4D8] bg-white p-5 space-y-3">
        <h3 className="text-sm font-bold text-[#202B25]">
          Voice-Created Draft Donation Cards ({snap.drafts.length})
        </h3>
        {snap.drafts.length === 0 ? (
          <p className="text-xs text-[#4B6054]">No draft donation cards yet.</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {snap.drafts.map((d) => (
              <div key={d.id} className="rounded-xl border border-[#D4E4D8] bg-[#F2F8F3]/60 p-3.5 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold text-[#146B45]">{d.id}</span>
                  <span className="rounded bg-white px-2 py-0.5 font-mono text-[10px] border border-[#D4E4D8]">
                    {d.callMode === 'sandbox_transcript_test' ? 'SANDBOX' : 'LIVE'} · {d.reviewStatus}
                  </span>
                </div>
                <p className="font-semibold text-[#202B25]">
                  {d.foodCategory} · {d.approxKg} kg · {d.storageClass}
                </p>
                <p className="text-[11px] text-[#4B6054]">
                  {d.callerName} · {d.location} · {d.pickupWindow} · {d.language.toUpperCase()}
                </p>
                {d.reviewStatus === 'Needs Human Review' && (
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleDraftReview(d.id, 'Approved')}
                      className="rounded-lg bg-[#146B45] px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                    >
                      Approve Draft
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDraftReview(d.id, 'Rejected')}
                      className="rounded-lg border border-red-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-700 cursor-pointer"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Call History Table */}
      <div className="rounded-2xl border border-[#D4E4D8] bg-white p-5 overflow-x-auto">
        <h3 className="mb-3 inline-flex items-center gap-1.5 text-sm font-bold text-[#202B25]">
          <PhoneCall className="h-4 w-4 text-[#146B45]" />
          Call History Audit Log ({snap.calls.length})
        </h3>
        {snap.calls.length === 0 ? (
          <p className="text-xs text-[#4B6054]">No v2 calls recorded yet.</p>
        ) : (
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead>
              <tr className="border-b border-[#D4E4D8] text-[#4B6054]">
                <th className="py-2 pr-3">Time</th>
                <th className="py-2 pr-3">Caller</th>
                <th className="py-2 pr-3">Lang</th>
                <th className="py-2 pr-3">Mode</th>
                <th className="py-2 pr-3">Dur</th>
                <th className="py-2 pr-3">Priority</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Confirm</th>
                <th className="py-2 pr-3">Linked</th>
                <th className="py-2">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D4E4D8]/60 tabular-nums">
              {snap.calls.map((c) => (
                <tr key={c.id}>
                  <td className="py-2 pr-3 whitespace-nowrap text-[11px] text-[#4B6054]">
                    {new Date(c.createdAt).toLocaleString()}
                  </td>
                  <td className="py-2 pr-3">
                    <div className="font-semibold text-[#202B25]">{c.callerName}</div>
                    <div className="text-[10px] text-[#4B6054]">
                      {c.callerPhoneMasked}
                      {c.matchedProfileType ? ` · matched ${c.matchedProfileType}` : ''}
                    </div>
                  </td>
                  <td className="py-2 pr-3 font-mono uppercase">{c.language}</td>
                  <td className="py-2 pr-3 font-mono text-[10px]">
                    {c.callMode === 'sandbox_transcript_test' ? 'SANDBOX' : 'LIVE'}
                  </td>
                  <td className="py-2 pr-3 font-mono">{c.durationSec}s</td>
                  <td className="py-2 pr-3">
                    <span
                      className={`font-mono text-[10px] font-bold ${
                        c.priority === 'critical'
                          ? 'text-red-700'
                          : c.priority === 'high'
                          ? 'text-amber-700'
                          : 'text-[#4B6054]'
                      }`}
                    >
                      {c.priority}
                    </span>
                  </td>
                  <td className="py-2 pr-3 font-semibold">{c.status}</td>
                  <td className="py-2 pr-3 font-mono text-[10px]">{c.confirmationStatus}</td>
                  <td className="py-2 pr-3 font-mono text-[10px]">{c.linkedRecordId || '—'}</td>
                  <td className="py-2 text-[11px] text-[#4B6054] max-w-[260px]">{c.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
