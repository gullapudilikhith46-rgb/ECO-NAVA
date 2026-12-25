import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Headphones,
  MessageCircle,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Search,
  Send,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
  WifiOff,
  X,
} from 'lucide-react';
import { voiceV2Api } from '../services/voiceV2Api.ts';
import {
  saveVoiceCallV2ToFirestore,
  saveVoiceFeedbackToFirestore,
} from '../services/firestoreSync.ts';
import {
  VOICE_V2_LANGUAGES,
  VOICE_V2_STORAGE_META,
  type MatchedCallerProfile,
  type ParsedVoiceIntake,
  type VoiceV2CallState,
  type VoiceV2Lang,
  type VoiceV2ProviderStatus,
  type VoiceV2RecordingMode,
  type VoiceV2StorageClass,
} from '../types/voiceV2.ts';

interface CaptionLine {
  id: string;
  speaker: 'ai' | 'caller' | 'system';
  text: string;
}

const LANG_ORDER: VoiceV2Lang[] = ['en', 'te', 'hi', 'ta', 'kn'];
const QUICK_REPLIES: Record<VoiceV2Lang, string[]> = {
  en: ['30 meals veg biryani at Balusumudi by 8 pm', 'Yes, confirm', '15 kg vegetable peels for biogas'],
  te: ['బలుసుమూడిలో 30 భోజనాలు సిద్ధంగా ఉన్నాయి', 'అవును', '15 కేజీల కూరగాయ వ్యర్థాలు బయోగ్యాస్ కోసం'],
  hi: ['बलुसुमुडी में 30 पैक्ड भोजन तैयार हैं', 'हाँ', '15 किलो सब्जी के छिलके बायोगैस के लिए'],
  ta: ['பலசுமூடியில் 30 உணவுப் பொட்டலங்கள் தயாராக உள்ளன', 'ஆம்', '15 கிலோ காய்கறி கழிவு பயோகேஸ்'],
  kn: ['ಬಲುಸುಮುಡಿಯಲ್ಲಿ 30 ಊಟಗಳು ಸಿದ್ಧವಾಗಿವೆ', 'ಹೌದು', '15 ಕೆಜಿ ತರಕಾರಿ ತ್ಯಾಜ್ಯ ಬಯೋಗ್ಯಾಸ್'],
};

const STORAGE_KEYS: VoiceV2StorageClass[] = ['ambient', 'dry', 'chilled', 'frozen'];

const DEFAULT_SUPPORT_DISPLAY = '+91 9059242364';
const DEFAULT_TEL_HREF = 'tel:+919059242364';
const DEFAULT_WA_HREF = 'https://wa.me/919059242364';

function safeTelHref(href?: string): string {
  return href && /^tel:\+[0-9]{10,15}$/.test(href) ? href : DEFAULT_TEL_HREF;
}

function safeWhatsappHref(href?: string): string {
  return href && /^https:\/\/wa\.me\/[0-9]{10,15}$/.test(href) ? href : DEFAULT_WA_HREF;
}

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const AiVoiceSupportWidget: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [modeTab, setModeTab] = useState<'voice' | 'status' | 'fallback'>('voice');
  const [callState, setCallState] = useState<VoiceV2CallState>('Idle');
  const [language, setLanguage] = useState<VoiceV2Lang>('en');
  const [callerPhone, setCallerPhone] = useState('');
  const [callerName, setCallerName] = useState('');
  const [consentGiven, setConsentGiven] = useState(true);
  const [muted, setMuted] = useState(false);
  const [durationSec, setDurationSec] = useState(0);
  const [maxDurationSec, setMaxDurationSec] = useState(240);
  const [recordingMode, setRecordingMode] = useState<VoiceV2RecordingMode>('transcript_only');
  const [providerStatus, setProviderStatus] = useState<VoiceV2ProviderStatus | null>(null);
  const [matchedProfile, setMatchedProfile] = useState<MatchedCallerProfile | null>(null);
  const [captions, setCaptions] = useState<CaptionLine[]>([]);
  const [inputText, setInputText] = useState('');
  const [storageClass, setStorageClass] = useState<VoiceV2StorageClass>('ambient');
  const [pendingReadBack, setPendingReadBack] = useState<{ transcript: string; parsed: ParsedVoiceIntake } | null>(null);
  const [dtmfDigits, setDtmfDigits] = useState<string[]>([]);
  const [lastCallId, setLastCallId] = useState<string | null>(null);
  const [feedbackSent, setFeedbackSent] = useState<'yes' | 'no' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [supportPhone, setSupportPhone] = useState(DEFAULT_SUPPORT_DISPLAY);
  const [supportTelHref, setSupportTelHref] = useState(DEFAULT_TEL_HREF);
  const [supportWaHref, setSupportWaHref] = useState(DEFAULT_WA_HREF);
  const [escalationActive, setEscalationActive] = useState(false);

  // Live booking lookup
  const [bookingQuery, setBookingQuery] = useState('');
  const [bookingResult, setBookingResult] = useState<string | null>(null);

  // Audio refs for real waveform & mic stream
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const captionsEndRef = useRef<HTMLDivElement | null>(null);

  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;

  useEffect(() => {
    if (!open) return;
    voiceV2Api
      .getStatus()
      .then((res) => {
        setProviderStatus(res.status);
        setMaxDurationSec(res.settings.voiceMaxDurationSec);
        setRecordingMode(res.settings.voiceRecordingMode);
        if (res.status.supportPhoneNumber) setSupportPhone(res.status.supportPhoneNumber);
        setSupportTelHref(safeTelHref(res.status.supportTelHref));
        setSupportWaHref(safeWhatsappHref(res.status.supportWhatsappHref));
      })
      .catch(() => {});
  }, [open]);

  useEffect(() => {
    captionsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [captions]);

  useEffect(() => {
    return () => {
      cleanupMedia();
    };
  }, []);

  const addCaption = (speaker: CaptionLine['speaker'], text: string) => {
    setCaptions((prev) => [
      ...prev.slice(-24),
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, speaker, text },
    ]);
  };

  const cleanupMedia = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  };

  const drawWaveform = (stream: MediaStream) => {
    try {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor || !canvasRef.current) return;
      const ctx = new AudioCtor();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const render = () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const c = canvas.getContext('2d');
        if (!c) return;
        analyser.getByteFrequencyData(data);
        c.clearRect(0, 0, canvas.width, canvas.height);
        const barW = Math.max(2, (canvas.width / data.length) - 2);
        data.forEach((v, idx) => {
          const h = muted ? 2 : Math.max(3, (v / 255) * canvas.height);
          c.fillStyle = muted ? '#94A3B8' : '#20A66A';
          c.fillRect(idx * (barW + 2), (canvas.height - h) / 2, barW, h);
        });
        rafRef.current = requestAnimationFrame(render);
      };
      rafRef.current = requestAnimationFrame(render);
    } catch {
      // Waveform gracefully skipped when AudioContext restricted
    }
  };

  const speakText = (text: string, lang: VoiceV2Lang) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = VOICE_V2_LANGUAGES[lang].bcp47;
      utter.onstart = () => setCallState((s) => (s === 'Connected' || s === 'Listening' ? 'Speaking' : s));
      utter.onend = () => setCallState((s) => (s === 'Speaking' ? 'Listening' : s));
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore
    }
  };

  const handleStartCall = async () => {
    setErrorMsg(null);
    setNoticeMsg(null);
    setFeedbackSent(null);
    setLastCallId(null);
    setPendingReadBack(null);
    setDtmfDigits([]);
    setDurationSec(0);

    if (!isOnline) {
      setCallState('Failed');
      setErrorMsg('You are offline. Reconnect or use the manual fallback form.');
      void voiceV2Api.logCall({
        status: 'Failed',
        callerName,
        callerPhone,
        language,
        errorCode: 'OFFLINE',
        summary: 'Call failed because client device is offline.',
        consentGiven,
      }).catch(() => {});
      return;
    }

    if (!consentGiven) {
      setErrorMsg('Please confirm the 1-line recording & logging consent notice before starting.');
      return;
    }

    setCallState('Connecting');
    try {
      // 1. Validate session & repeat caller lookup on server FIRST
      const session = await voiceV2Api.createSession({
        language,
        scenario: 'urgent_intake',
        callerPhone: callerPhone.trim() || undefined,
        consentGiven,
      });
      setMatchedProfile(session.matchedProfile);
      setMaxDurationSec(session.maxDurationSec);
      setRecordingMode(session.recordingMode);
      if (session.supportPhoneNumber) setSupportPhone(session.supportPhoneNumber);
      setSupportTelHref(safeTelHref(session.supportTelHref));
      setSupportWaHref(safeWhatsappHref(session.supportWhatsappHref));
      setEscalationActive(false);
      if (session.matchedProfile) {
        setCallerName((prev) => prev || session.matchedProfile!.name);
      }

      // 2. Check microphone permission honestly
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        throw new Error('MIC_UNAVAILABLE');
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      setMuted(false);
      setCallState('Connected');
      addCaption('system', `${session.statusBadge} · Recording policy: ${session.recordingMode.replace('_', ' ')}`);
      addCaption('ai', session.greeting);
      speakText(session.greeting, session.language);
      drawWaveform(stream);

      // Auto-cutoff at Admin-configured max duration (default 240s)
      timerRef.current = window.setInterval(() => {
        setDurationSec((prev) => {
          const next = prev + 1;
          if (next >= session.maxDurationSec) {
            void handleEndCall('MAX_DURATION_REACHED');
          }
          return next;
        });
      }, 1000);

      // Start Web Speech Recognition if available
      const win = window as unknown as {
        SpeechRecognition?: new () => {
          lang: string;
          continuous: boolean;
          interimResults: boolean;
          onresult: ((ev: { results: ArrayLike<{ isFinal?: boolean; 0: { transcript: string } }> }) => void) | null;
          onerror: ((ev: { error: string }) => void) | null;
          start: () => void;
          stop: () => void;
        };
        webkitSpeechRecognition?: new () => {
          lang: string;
          continuous: boolean;
          interimResults: boolean;
          onresult: ((ev: { results: ArrayLike<{ isFinal?: boolean; 0: { transcript: string } }> }) => void) | null;
          onerror: ((ev: { error: string }) => void) | null;
          start: () => void;
          stop: () => void;
        };
      };
      const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
      if (SpeechCtor) {
        const rec = new SpeechCtor();
        rec.lang = VOICE_V2_LANGUAGES[session.language].bcp47;
        rec.continuous = true;
        rec.interimResults = false;
        rec.onresult = (ev) => {
          const last = ev.results[ev.results.length - 1];
          const text = last?.[0]?.transcript?.trim();
          if (text) {
            setInputText(text);
            addCaption('caller', text);
          }
        };
        rec.onerror = (ev) => {
          addCaption('system', `Speech recognition notice: ${ev.error}. You can type or tap a quick reply below.`);
        };
        rec.start();
        recognitionRef.current = rec;
      }
      setCallState('Listening');
    } catch (err) {
      cleanupMedia();
      const rawMsg = err instanceof Error ? err.message : 'CONNECTION_FAILED';
      const friendly =
        rawMsg === 'MIC_UNAVAILABLE'
          ? 'Microphone API unavailable in this browser. Use captions, DTMF keypad, or the manual fallback form.'
          : /denied|NotAllowed/i.test(rawMsg)
          ? 'Microphone permission denied. Allow mic access or switch to the Manual Fallback Form.'
          : rawMsg;
      setCallState('Failed');
      setEscalationActive(true);
      setErrorMsg(friendly);
      try {
        const res = await voiceV2Api.logCall({
          status: 'Failed',
          callerName,
          callerPhone,
          language,
          durationSec: 0,
          errorCode: rawMsg.slice(0, 60),
          summary: `Voice session failed: ${friendly}`,
          consentGiven,
        });
        setLastCallId(res.call.id);
        void saveVoiceCallV2ToFirestore(res.call).catch(() => {});
      } catch {
        // ignore log failure
      }
    }
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    if (streamRef.current) {
      streamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = !next;
      });
    }
  };

  const handleEndCall = async (errorCode?: string) => {
    setCallState('Ending');
    cleanupMedia();
    try {
      if (!lastCallId) {
        const res = await voiceV2Api.logCall({
          status: errorCode ? 'Dropped' : 'Completed',
          callerName,
          callerPhone,
          language,
          durationSec,
          consentGiven,
          errorCode,
          dtmfDigits,
          summary: errorCode
            ? `Call ended early (${errorCode}) after ${durationSec}s — callback queued.`
            : `Browser voice session completed (${durationSec}s) in ${VOICE_V2_LANGUAGES[language].englishName}.`,
          transcriptText: captions
            .filter((c) => c.speaker === 'caller')
            .map((c) => c.text)
            .join(' | '),
        });
        setLastCallId(res.call.id);
        void saveVoiceCallV2ToFirestore(res.call).catch(() => {});
        if (res.callbackTicket) {
          setNoticeMsg(`Callback ticket ${res.callbackTicket.id} created for Admin follow-up.`);
        }
      }
    } catch {
      // ignore
    }
    setCallState('Ended');
  };

  const handleSendTranscript = async (textOverride?: string, confirmedOverride?: boolean, confirmedBy?: 'verbal' | 'dtmf') => {
    const text = (textOverride ?? inputText).trim();
    if (!text && !pendingReadBack) return;
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const payload =
        pendingReadBack && (confirmedOverride || /^(1|yes|ok|అవును|हाँ|हां|ஆம்|ಹೌದು)$/i.test(text))
          ? {
              transcript: pendingReadBack.transcript,
              language,
              callerName: callerName || undefined,
              callerPhone: callerPhone || undefined,
              location: matchedProfile?.savedAddress,
              storageClass,
              consentGiven,
              confirmed: true,
              confirmationReply: text || '1',
              confirmedBy: confirmedBy ?? 'verbal',
              durationSec,
              dtmfDigits,
            }
          : {
              transcript: text,
              language,
              callerName: callerName || undefined,
              callerPhone: callerPhone || undefined,
              location: matchedProfile?.savedAddress,
              storageClass,
              consentGiven,
              confirmationReply: confirmedOverride ? '1' : undefined,
              confirmed: confirmedOverride,
              confirmedBy,
              durationSec,
              dtmfDigits,
            };

      if (text) addCaption('caller', text);
      const res = await voiceV2Api.submitIntake(payload);
      addCaption('ai', res.message);
      speakText(res.message, res.parsed?.language ?? language);
      setInputText('');

      if (res.action === 'confirm_readback' && res.parsed) {
        setPendingReadBack({ transcript: payload.transcript, parsed: res.parsed });
        setLanguage(res.parsed.language);
      } else if (res.action === 'draft_saved' || res.action === 'duplicate_prevented') {
        setPendingReadBack(null);
        setNoticeMsg(res.message);
        if (res.call) {
          setLastCallId(res.call.id);
          void saveVoiceCallV2ToFirestore(res.call).catch(() => {});
        }
      } else if (res.action === 'critical_escalation') {
        setPendingReadBack(null);
        setEscalationActive(true);
        setErrorMsg(res.message);
        if (res.call) {
          setLastCallId(res.call.id);
          void saveVoiceCallV2ToFirestore(res.call).catch(() => {});
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to parse voice intake.';
      setErrorMsg(msg);
      addCaption('system', msg);
    } finally {
      setBusy(false);
    }
  };

  const handleDtmf = (digit: string) => {
    setDtmfDigits((prev) => [...prev.slice(-19), digit]);
    if (digit === '1') {
      if (pendingReadBack) {
        void handleSendTranscript('1', true, 'dtmf');
        return;
      }
      addCaption('system', 'DTMF 1: Urgent Food Pickup selected.');
      setModeTab('voice');
    } else if (digit === '2') {
      addCaption('system', 'DTMF 2: Biogas / Organic Waste Diversion selected.');
      setInputText('15 kg organic kitchen waste for biogas diversion');
    } else if (digit === '3') {
      const idx = LANG_ORDER.indexOf(language);
      const nextLang = LANG_ORDER[(idx + 1) % LANG_ORDER.length];
      setLanguage(nextLang);
      addCaption('system', `DTMF 3: Switched language to ${VOICE_V2_LANGUAGES[nextLang].englishName}.`);
    } else if (digit === '0') {
      setEscalationActive(true);
      addCaption('system', `DTMF 0: Escalating to Human Admin. Call ${supportPhone} or tap WhatsApp below.`);
      void voiceV2Api
        .logCall({
          status: 'Escalated',
          callerName,
          callerPhone,
          language,
          priority: 'high',
          consentGiven,
          durationSec,
          dtmfDigits: [...dtmfDigits, '0'],
          summary: 'Caller pressed DTMF 0 to escalate to Human Admin.',
        })
        .then((res) => {
          setLastCallId(res.call.id);
          setNoticeMsg(`Escalated to Admin queue (${res.callbackTicket?.id ?? res.call.id}).`);
          void saveVoiceCallV2ToFirestore(res.call).catch(() => {});
        })
        .catch(() => {});
    }
  };

  const handleLookupBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookingQuery.trim()) return;
    setBookingResult(null);
    setErrorMsg(null);
    try {
      const res = await voiceV2Api.lookupBooking(bookingQuery.trim());
      if (!res.found) {
        setBookingResult(res.message || 'No matching booking found.');
      } else {
        setBookingResult(`${res.id} · ${res.status} — ${res.summary} (${res.pickupWindow})`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lookup failed.');
    }
  };

  const handleFeedback = async (understood: boolean) => {
    if (!lastCallId || feedbackSent) return;
    try {
      const res = await voiceV2Api.sendFeedback({
        callId: lastCallId,
        language,
        understoodBoolean: understood,
      });
      setFeedbackSent(understood ? 'yes' : 'no');
      void saveVoiceFeedbackToFirestore(res.feedback).catch(() => {});
    } catch {
      // ignore
    }
  };

  const callActive =
    callState === 'Connecting' ||
    callState === 'Connected' ||
    callState === 'Speaking' ||
    callState === 'Listening';

  return (
    <div className="fixed bottom-4 right-4 z-50 no-print">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open AI Voice Support Widget"
          className="inline-flex items-center gap-2 rounded-full bg-[#146B45] px-4 py-3 text-sm font-semibold text-white shadow-lg transition hover:bg-[#0F5234] cursor-pointer"
        >
          <Headphones className="h-4 w-4 text-[#A8D96C]" />
          <span>AI Voice Support</span>
        </button>
      ) : (
        <div className="flex w-[min(390px,calc(100vw-2rem))] max-h-[82vh] flex-col overflow-hidden rounded-2xl border border-[#D4E4D8] bg-white shadow-2xl">
          {/* Header */}
          <div className="flex items-start justify-between gap-2 bg-[#146B45] px-4 py-3 text-white">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Headphones className="h-4 w-4 shrink-0 text-[#A8D96C]" />
                <span className="font-display text-sm font-bold">EcoNova AI Voice v2</span>
                <span className="rounded bg-white/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold">
                  {callState}
                </span>
              </div>
              <p className="mt-0.5 truncate text-[10px] text-emerald-100">
                {providerStatus?.overallStatusLabel ?? 'Checking live voice providers…'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close voice widget"
              className="rounded-lg p-1 text-emerald-100 hover:bg-white/10 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {!isOnline && (
            <div className="flex items-center gap-1.5 bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-800 border-b border-amber-200">
              <WifiOff className="h-3.5 w-3.5 shrink-0" />
              <span>Offline — use Direct Call or WhatsApp fallback below</span>
            </div>
          )}

          {/* Two-Tier Direct Call & WhatsApp Escalation Bar */}
          <div
            className={`flex items-center justify-between gap-2 border-b px-3 py-2 text-[11px] ${
              escalationActive || !isOnline || callState === 'Failed'
                ? 'border-amber-300 bg-amber-50 text-amber-950'
                : 'border-[#D4E4D8] bg-[#F2F8F3]/80 text-[#202B25]'
            }`}
          >
            <span className="truncate font-semibold">
              {escalationActive ? 'Human Escalation:' : 'Direct Helpline:'}{' '}
              <span className="font-mono">{supportPhone}</span>
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              <a
                href={supportTelHref}
                className="inline-flex items-center gap-1 rounded-lg bg-[#146B45] px-2 py-1 text-[10px] font-semibold text-white hover:bg-[#0F5234]"
              >
                <Phone className="h-3 w-3" />
                Call
              </a>
              <a
                href={supportWaHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-[#146B45] bg-white px-2 py-1 text-[10px] font-semibold text-[#146B45] hover:bg-emerald-50"
              >
                <MessageCircle className="h-3 w-3" />
                WhatsApp
              </a>
            </div>
          </div>

          {/* Language & Mode Tabs */}
          <div className="flex items-center justify-between gap-2 border-b border-[#D4E4D8] bg-[#F2F8F3] px-3 py-2">
            <div className="flex gap-1">
              {LANG_ORDER.map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setLanguage(l)}
                  className={`rounded-md px-1.5 py-1 text-[10px] font-bold cursor-pointer ${
                    language === l
                      ? 'bg-[#146B45] text-white'
                      : 'bg-white text-[#202B25] border border-[#D4E4D8]'
                  }`}
                >
                  {l.toUpperCase()}
                </button>
              ))}
            </div>
            <span className="font-mono text-[10px] font-semibold text-[#4B6054] tabular-nums">
              {formatTimer(durationSec)} / {formatTimer(maxDurationSec)}
            </span>
          </div>

          <div className="grid grid-cols-3 border-b border-[#D4E4D8] text-[11px] font-semibold">
            {(
              [
                { id: 'voice', label: 'Voice Intake' },
                { id: 'status', label: 'Live Status' },
                { id: 'fallback', label: 'Manual Form' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setModeTab(t.id)}
                className={`py-2 cursor-pointer border-b-2 transition ${
                  modeTab === t.id
                    ? 'border-[#146B45] text-[#146B45] bg-white'
                    : 'border-transparent text-[#4B6054] hover:bg-[#F2F8F3]/60'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
            {/* Consent Notice */}
            <label className="flex items-start gap-2 rounded-xl border border-[#D4E4D8] bg-[#F2F8F3]/70 p-2.5 text-[11px] text-[#202B25] cursor-pointer">
              <input
                type="checkbox"
                checked={consentGiven}
                onChange={(e) => setConsentGiven(e.target.checked)}
                className="mt-0.5 accent-[#146B45]"
              />
              <span>
                This call may be logged to coordinate your food rescue.{' '}
                <strong className="font-mono text-[10px]">
                  ({recordingMode.replace('_', ' ')})
                </strong>
              </span>
            </label>

            {errorMsg && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-2.5 text-[11px] text-red-800">
                <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}
            {noticeMsg && (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-2.5 text-[11px] text-[#146B45]">
                <CheckCircle2 className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                <span>{noticeMsg}</span>
              </div>
            )}

            {modeTab === 'status' ? (
              <form onSubmit={handleLookupBooking} className="space-y-2.5">
                <p className="text-[11px] text-[#4B6054]">
                  Check real booking, listing, or batch status directly from the database.
                </p>
                <div className="flex gap-2">
                  <input
                    value={bookingQuery}
                    onChange={(e) => setBookingQuery(e.target.value)}
                    placeholder="Booking or Listing ID (e.g., BK-2026-1001)"
                    className="flex-1 rounded-xl border border-[#D4E4D8] px-3 py-2 text-xs"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-xl bg-[#146B45] px-3 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Search className="h-3.5 w-3.5" />
                    Check
                  </button>
                </div>
                {bookingResult && (
                  <div className="rounded-xl border border-[#D4E4D8] bg-[#F2F8F3] p-3 text-xs text-[#202B25]">
                    {bookingResult}
                  </div>
                )}
              </form>
            ) : modeTab === 'fallback' ? (
              <div className="space-y-2.5">
                <p className="text-[11px] text-[#4B6054]">
                  No microphone needed. Save a <strong>Draft Donation Card</strong> requiring human review before dispatch (duration-safe storage only).
                </p>
                <input
                  value={callerName}
                  onChange={(e) => setCallerName(e.target.value)}
                  placeholder="Your name / kitchen"
                  className="w-full rounded-xl border border-[#D4E4D8] px-3 py-2 text-xs"
                />
                <input
                  value={callerPhone}
                  onChange={(e) => setCallerPhone(e.target.value)}
                  placeholder="10-digit phone (for repeat caller lookup)"
                  className="w-full rounded-xl border border-[#D4E4D8] px-3 py-2 text-xs"
                />
                <select
                  value={storageClass}
                  onChange={(e) => setStorageClass(e.target.value as VoiceV2StorageClass)}
                  aria-label="Storage duration category"
                  className="w-full rounded-xl border border-[#D4E4D8] px-3 py-2 text-xs"
                >
                  {STORAGE_KEYS.map((k) => (
                    <option key={k} value={k}>
                      {VOICE_V2_STORAGE_META[k].label} (max {VOICE_V2_STORAGE_META[k].maxSafeHours}h)
                    </option>
                  ))}
                </select>
                <textarea
                  rows={3}
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder="Describe food item, approx kg, location, and pickup window"
                  className="w-full rounded-xl border border-[#D4E4D8] px-3 py-2 text-xs"
                />
                <button
                  type="button"
                  disabled={busy || !inputText.trim()}
                  onClick={() => void handleSendTranscript()}
                  className="w-full rounded-xl bg-[#146B45] py-2 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
                >
                  {pendingReadBack ? 'Confirm & Save Draft Donation Card' : 'Review Read-Back Summary'}
                </button>
              </div>
            ) : (
              <>
                {/* Caller Phone (Repeat Caller Recognition) */}
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={callerPhone}
                    onChange={(e) => setCallerPhone(e.target.value)}
                    placeholder="Phone (repeat lookup)"
                    className="rounded-xl border border-[#D4E4D8] px-2.5 py-1.5 text-[11px]"
                  />
                  <input
                    value={callerName}
                    onChange={(e) => setCallerName(e.target.value)}
                    placeholder="Name / venue"
                    className="rounded-xl border border-[#D4E4D8] px-2.5 py-1.5 text-[11px]"
                  />
                </div>

                {matchedProfile && (
                  <div className="flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-[#146B45]">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      Recognized {matchedProfile.profileType}: <strong>{matchedProfile.name}</strong> ({matchedProfile.neighborhood})
                    </span>
                  </div>
                )}

                {/* Real Audio Waveform Canvas */}
                <canvas
                  ref={canvasRef}
                  width={320}
                  height={38}
                  className="w-full rounded-xl border border-[#D4E4D8] bg-[#F2F8F3]"
                />

                {/* Call Controls */}
                <div className="flex items-center gap-2">
                  {!callActive ? (
                    <button
                      type="button"
                      onClick={() => void handleStartCall()}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#146B45] py-2 text-xs font-semibold text-white hover:bg-[#0F5234] cursor-pointer"
                    >
                      <Phone className="h-3.5 w-3.5" />
                      Start Call
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={handleToggleMute}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#D4E4D8] bg-white py-2 text-xs font-semibold text-[#202B25] cursor-pointer"
                      >
                        {muted ? <MicOff className="h-3.5 w-3.5 text-red-600" /> : <Mic className="h-3.5 w-3.5 text-[#20A66A]" />}
                        {muted ? 'Unmute' : 'Mute'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleEndCall()}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-600 py-2 text-xs font-semibold text-white cursor-pointer"
                      >
                        <PhoneOff className="h-3.5 w-3.5" />
                        End Call
                      </button>
                    </>
                  )}
                </div>

                {/* Live Text Captions */}
                <div className="max-h-36 overflow-y-auto space-y-1.5 rounded-xl border border-[#D4E4D8] bg-[#F2F8F3]/60 p-2.5">
                  {captions.length === 0 ? (
                    <p className="text-[11px] text-[#4B6054]">
                      Live captions appear here so callers in loud kitchens can read and reply alongside audio.
                    </p>
                  ) : (
                    captions.map((c) => (
                      <div
                        key={c.id}
                        className={`rounded-lg px-2.5 py-1.5 text-[11px] ${
                          c.speaker === 'ai'
                            ? 'bg-white border border-[#D4E4D8] text-[#202B25]'
                            : c.speaker === 'caller'
                            ? 'bg-[#146B45] text-white ml-6'
                            : 'bg-amber-50 text-amber-900 border border-amber-200'
                        }`}
                      >
                        {c.text}
                      </div>
                    ))
                  )}
                  <div ref={captionsEndRef} />
                </div>

                {/* Read-Back Confirmation Actions */}
                {pendingReadBack && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSendTranscript('1', true, 'dtmf')}
                      className="flex-1 rounded-xl bg-[#20A66A] py-2 text-[11px] font-bold text-white cursor-pointer"
                    >
                      Confirm (Yes / 1)
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingReadBack(null)}
                      className="rounded-xl border border-[#D4E4D8] px-3 py-2 text-[11px] font-semibold cursor-pointer"
                    >
                      Edit
                    </button>
                  </div>
                )}

                {/* Caption Reply Input + Quick Taps */}
                <div className="flex gap-1.5">
                  <input
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleSendTranscript();
                      }
                    }}
                    placeholder="Speak or type reply…"
                    className="flex-1 rounded-xl border border-[#D4E4D8] px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    disabled={busy || !inputText.trim()}
                    onClick={() => void handleSendTranscript()}
                    aria-label="Send caption reply"
                    className="rounded-xl bg-[#146B45] px-3 py-1.5 text-white disabled:opacity-40 cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="flex flex-wrap gap-1">
                  {QUICK_REPLIES[language].map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void handleSendTranscript(q)}
                      className="rounded-lg border border-[#D4E4D8] bg-white px-2 py-1 text-[10px] text-[#202B25] hover:border-[#20A66A] cursor-pointer"
                    >
                      {q}
                    </button>
                  ))}
                </div>

                {/* IVR Keypad (DTMF) Fallback */}
                <div className="grid grid-cols-4 gap-1.5 pt-1">
                  {[
                    { d: '1', label: 'Pickup' },
                    { d: '2', label: 'Biogas' },
                    { d: '3', label: 'Lang' },
                    { d: '0', label: 'Admin' },
                  ].map((k) => (
                    <button
                      key={k.d}
                      type="button"
                      onClick={() => handleDtmf(k.d)}
                      className="rounded-lg border border-[#D4E4D8] bg-[#F2F8F3] py-1.5 text-center hover:border-[#146B45] cursor-pointer"
                    >
                      <div className="font-mono text-xs font-bold text-[#146B45]">{k.d}</div>
                      <div className="text-[9px] text-[#4B6054]">{k.label}</div>
                    </button>
                  ))}
                </div>
              </>
            )}

            {/* Post-Call 1-Tap Accuracy Rating */}
            {lastCallId && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#D4E4D8] bg-[#F2F8F3] p-2.5 text-[11px]">
                <span className="font-medium text-[#202B25]">
                  {feedbackSent ? 'Thanks for rating!' : 'Did the AI understand your language?'}
                </span>
                {!feedbackSent && (
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleFeedback(true)}
                      aria-label="Yes understood"
                      className="inline-flex items-center gap-1 rounded-lg bg-[#146B45] px-2 py-1 text-[10px] font-semibold text-white cursor-pointer"
                    >
                      <ThumbsUp className="h-3 w-3" /> Yes
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleFeedback(false)}
                      aria-label="No not understood"
                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2 py-1 text-[10px] font-semibold text-red-700 cursor-pointer"
                    >
                      <ThumbsDown className="h-3 w-3" /> No
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
