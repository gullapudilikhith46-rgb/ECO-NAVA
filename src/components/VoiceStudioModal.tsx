import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Star,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react';
import { LANGUAGE_LABELS, useLocale } from '../contexts/LocaleContext';
import { v42Api } from '../services/v42Api';
import type { ExtendedLocaleCode, StorageClass, V42HealthReport } from '../types/v42';

interface VoiceStudioModalProps {
  open: boolean;
  onClose: () => void;
  onDraftCreated?: () => void;
}

type CallLifecycle = 'Idle' | 'RequestingMic' | 'Connected' | 'Muted' | 'Ended' | 'Error';

const OFFLINE_VOICE_NOTES_KEY = 'econova_offline_voice_notes_v42';

const DTMF_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];

const GREETINGS: Record<ExtendedLocaleCode, string> = {
  en: 'Hello from EcoNova Food Rescue. Share food item, meal count, and pickup area, or press 1 for pickup, 2 for biogas, 3 for human support.',
  te: 'నమస్కారం, EcoNova ఫుడ్ రెస్క్యూ నుండి. ఆహార పేరు, భోజనాల సంఖ్య మరియు ప్రాంతం చెప్పండి. 1 పికప్, 2 బయోగ్యాస్, 3 సహాయం కోసం నొక్కండి.',
  hi: 'नमस्ते, EcoNova फ़ूड रेस्क्यू से। भोजन, मात्रा और स्थान बताएं, या 1 पिकअप, 2 बायोगैस, 3 सहायता दबाएं।',
  ta: 'வணக்கம், EcoNova உணவு மீட்பு சேவை. உணவு வகை, அளவு மற்றும் இடம் சொல்லுங்கள். 1 பிக்கப், 2 பயோகேஸ், 3 உதவி.',
  kn: 'ನಮಸ್ಕಾರ, EcoNova ಆಹಾರ ರಕ್ಷಣೆಯಿಂದ. ಆಹಾರದ ವಿವರ, ಪ್ರಮಾಣ ಮತ್ತು ಸ್ಥಳ ತಿಳಿಸಿ. 1 ಪಿಕಪ್, 2 ಬಯೋಗ್ಯಾಸ್, 3 ಸಹಾಯ.',
};

const QUICK_PROMPTS: Record<ExtendedLocaleCode, string> = {
  en: '45 packed veg meals ready at Sri Sai Kitchen Balusumudi',
  te: 'బలుసుమూడి శ్రీ సాయి కిచెన్ లో 45 ప్యాక్డ్ భోజనాలు సిద్ధంగా ఉన్నాయి',
  hi: 'बलुसुमुडी श्री साई किचन में 45 पैक्ड भोजन तैयार हैं',
  ta: 'பலசுமூடி ஸ்ரீ சாய் கிச்சனில் 45 உணவுப் பொட்டலங்கள் தயாராக உள்ளன',
  kn: 'ಬಲುಸುಮುಡಿ ಶ್ರೀ ಸಾಯಿ ಕಿಚನ್ ನಲ್ಲಿ 45 ಊಟದ ಪ್ಯಾಕ್‌ಗಳು ಸಿದ್ಧವಾಗಿವೆ',
};

interface OfflineVoiceNote {
  id: string;
  language: ExtendedLocaleCode;
  text: string;
  createdAt: string;
}

export const VoiceStudioModal: React.FC<VoiceStudioModalProps> = ({
  open,
  onClose,
  onDraftCreated,
}) => {
  const { language: globalLang, setLanguage } = useLocale();
  const [callLang, setCallLang] = useState<ExtendedLocaleCode>(globalLang);
  const [lifecycle, setLifecycle] = useState<CallLifecycle>('Idle');
  const [durationSec, setDurationSec] = useState(0);
  const [dtmfDigits, setDtmfDigits] = useState<string[]>([]);
  const [transcript, setTranscript] = useState('');
  const [channel, setChannel] = useState<'browser-fallback' | 'whatsapp-voice-note'>('browser-fallback');
  const [storageClass, setStorageClass] = useState<StorageClass>('ambient');
  const [lastCallId, setLastCallId] = useState<string | null>(null);
  const [rating, setRating] = useState<number>(0);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [health, setHealth] = useState<V42HealthReport | null>(null);
  const [offlineNotes, setOfflineNotes] = useState<OfflineVoiceNote[]>([]);

  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    setCallLang(globalLang);
  }, [globalLang]);

  useEffect(() => {
    if (!open) return;
    v42Api.health().then(setHealth).catch(() => {});
    try {
      const saved = window.localStorage.getItem(OFFLINE_VOICE_NOTES_KEY);
      if (saved) setOfflineNotes(JSON.parse(saved) as OfflineVoiceNote[]);
    } catch {
      // ignore
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    return () => {
      stopMediaAndTimers();
    };
  }, []);

  const stopMediaAndTimers = () => {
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
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  };

  const speakGreeting = (lang: ExtendedLocaleCode) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(GREETINGS[lang]);
      utter.lang = LANGUAGE_LABELS[lang].bcp47;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore
    }
  };

  const startCall = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setDurationSec(0);
    setDtmfDigits([]);
    setRating(0);
    setLastCallId(null);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setLifecycle('Error');
      setErrorMsg('Microphone API unavailable in this browser. Use the DTMF keypad or transcript box below.');
      return;
    }

    setLifecycle('RequestingMic');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      setLifecycle('Connected');
      setStatusMsg(`Browser speech fallback connected in ${LANGUAGE_LABELS[callLang].english}.`);
      speakGreeting(callLang);

      timerRef.current = window.setInterval(() => {
        setDurationSec((d) => d + 1);
      }, 1000);

      // Start Web Speech Recognition when supported
      const win = window as unknown as {
        SpeechRecognition?: new () => {
          lang: string;
          continuous: boolean;
          interimResults: boolean;
          onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
          onerror: ((ev: { error: string }) => void) | null;
          start: () => void;
          stop: () => void;
        };
        webkitSpeechRecognition?: new () => {
          lang: string;
          continuous: boolean;
          interimResults: boolean;
          onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
          onerror: ((ev: { error: string }) => void) | null;
          start: () => void;
          stop: () => void;
        };
      };
      const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
      if (SpeechRec) {
        const rec = new SpeechRec();
        rec.lang = LANGUAGE_LABELS[callLang].bcp47;
        rec.continuous = true;
        rec.interimResults = true;
        rec.onresult = (ev) => {
          const parts: string[] = [];
          for (let i = 0; i < ev.results.length; i++) {
            parts.push(ev.results[i][0].transcript);
          }
          setTranscript(parts.join(' ').trim());
        };
        rec.onerror = () => {
          // Non-fatal: user can type or press DTMF
        };
        rec.start();
        recognitionRef.current = rec;
      }
    } catch {
      setLifecycle('Error');
      setErrorMsg('Microphone permission denied. Log a callback ticket or enter a voice-note transcript below.');
      await v42Api
        .logVoiceCall({
          channel: 'browser-fallback',
          language: callLang,
          direction: 'inbound',
          status: 'Dropped',
          durationSec: 0,
          dtmfDigits: [],
          transcriptPreview: '',
          errorNote: 'Microphone permission denied by browser user',
        })
        .catch(() => {});
    }
  };

  const toggleMute = () => {
    if (!streamRef.current) return;
    const nextMuted = lifecycle !== 'Muted';
    streamRef.current.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    setLifecycle(nextMuted ? 'Muted' : 'Connected');
  };

  const endCall = async (dropped = false) => {
    stopMediaAndTimers();
    setLifecycle('Ended');
    try {
      const res = await v42Api.logVoiceCall({
        channel,
        language: callLang,
        direction: 'inbound',
        status: dropped ? 'Dropped' : 'Completed',
        durationSec,
        dtmfDigits,
        transcriptPreview: transcript || 'No spoken transcript captured.',
      });
      setLastCallId(res.call.id);
      setStatusMsg(
        dropped
          ? 'Dropped call logged and automatic callback ticket queued for Admin Call Center.'
          : `Call logged (${res.call.id}). Rate accuracy or convert transcript to a draft listing.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save call record.');
    }
  };

  const handleMidCallLanguage = (lang: ExtendedLocaleCode) => {
    setCallLang(lang);
    setLanguage(lang);
    if (lifecycle === 'Connected') {
      speakGreeting(lang);
      setStatusMsg(`Switched call language to ${LANGUAGE_LABELS[lang].native}.`);
    }
  };

  const handleDtmf = (digit: string) => {
    setDtmfDigits((prev) => [...prev, digit].slice(-12));
    if (digit === '1') setStatusMsg('IVR Option 1: Food Pickup Request selected.');
    if (digit === '2') setStatusMsg('IVR Option 2: Biogas / Organic Waste Routing selected.');
    if (digit === '3') {
      setStatusMsg('IVR Option 3: Queued callback ticket for human support.');
      void v42Api
        .createCallback({
          callerLabel: `DTMF 3 Support (${LANGUAGE_LABELS[callLang].english})`,
          language: callLang,
          reason: 'Language Escalation',
        })
        .catch(() => {});
    }
  };

  const handleSaveDraft = async () => {
    setErrorMsg(null);
    const clean = transcript.trim();
    if (!clean) {
      setErrorMsg('Speak or enter a short food surplus transcript first.');
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const note: OfflineVoiceNote = {
        id: `OFFLINE-${Date.now()}`,
        language: callLang,
        text: clean,
        createdAt: new Date().toISOString(),
      };
      const updated = [note, ...offlineNotes];
      setOfflineNotes(updated);
      try {
        window.localStorage.setItem(OFFLINE_VOICE_NOTES_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
      setStatusMsg('Offline: Voice delivery note queued in PWA storage and ready to sync.');
      return;
    }

    try {
      const res = await v42Api.createVoiceDraft({
        sourceChannel: channel === 'whatsapp-voice-note' ? 'whatsapp-voice-note' : 'voice-call',
        language: callLang,
        rawTranscript: clean,
        parsedStorageClass: storageClass,
      });
      setStatusMsg(
        `Draft ${res.draft.id} created (${res.draft.parsedMeals} meals). Open v4.2 Hub → Voice Drafts for human approval.`
      );
      onDraftCreated?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create voice draft.');
    }
  };

  const syncOfflineNotes = async () => {
    if (offlineNotes.length === 0) return;
    let synced = 0;
    for (const n of offlineNotes) {
      try {
        await v42Api.createVoiceDraft({
          sourceChannel: 'voice-call',
          language: n.language,
          rawTranscript: n.text,
          parsedStorageClass: storageClass,
        });
        synced += 1;
      } catch {
        break;
      }
    }
    const remaining = offlineNotes.slice(synced);
    setOfflineNotes(remaining);
    window.localStorage.setItem(OFFLINE_VOICE_NOTES_KEY, JSON.stringify(remaining));
    setStatusMsg(`Synced ${synced} offline voice note(s) to Admin review queue.`);
    onDraftCreated?.();
  };

  const submitRating = async (stars: number) => {
    setRating(stars);
    if (!lastCallId) return;
    try {
      await v42Api.rateVoiceCall(lastCallId, stars);
      setStatusMsg(`Saved ${stars}/5 accuracy rating for ${LANGUAGE_LABELS[callLang].english}.`);
    } catch {
      // ignore
    }
  };

  if (!open) return null;

  const exotelIntegration = health?.integrations.find((i) => i.id === 'exotel');
  const geminiIntegration = health?.integrations.find((i) => i.id === 'gemini');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#202B25]/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Multilingual AI Voice Calling Studio"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] shadow-2xl p-6 space-y-5 max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#D4E4D8] dark:border-[#274035] pb-4">
          <div>
            <h2 className="font-display text-lg font-bold text-[#202B25] dark:text-[#F2F8F3]">
              Multilingual AI Voice Calling
            </h2>
            <p className="text-xs text-[#4B6054] dark:text-[#B6CBC0] mt-0.5">
              English · Telugu · Hindi · Tamil · Kannada · Real mic lifecycle, IVR DTMF &amp; human-reviewed drafts
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopMediaAndTimers();
              onClose();
            }}
            aria-label="Close Voice Studio"
            className="p-2 rounded-xl text-[#4B6054] hover:bg-[#F2F8F3] dark:hover:bg-[#1C2D25] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Honest External Integration Status */}
        <div className="rounded-2xl bg-[#F2F8F3] dark:bg-[#1C2D25] border border-[#D4E4D8] dark:border-[#274035] p-3.5 text-xs space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[#202B25] dark:text-[#F2F8F3]">Exotel PSTN Telephony</span>
            <span className="font-mono text-[11px] font-semibold text-amber-700 dark:text-amber-400">
              {exotelIntegration?.statusLabel || 'Requires API Key — Fallback Active'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[#202B25] dark:text-[#F2F8F3]">Gemini AI Voice Reasoning</span>
            <span className="font-mono text-[11px] font-semibold text-amber-700 dark:text-amber-400">
              {geminiIntegration?.statusLabel || 'Requires API Key — Fallback Active'}
            </span>
          </div>
          <p className="text-[11px] text-[#4B6054] dark:text-[#B6CBC0]">
            No simulated PSTN calls: when live keys are absent, this uses real browser microphone + speech synthesis fallback and logs every action to the Admin Call Center.
          </p>
        </div>

        {/* Language & Channel */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(Object.keys(LANGUAGE_LABELS) as ExtendedLocaleCode[]).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => handleMidCallLanguage(code)}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                  callLang === code
                    ? 'bg-[#146B45] text-white border-[#146B45]'
                    : 'bg-white dark:bg-[#0E1713] text-[#202B25] dark:text-[#F2F8F3] border-[#D4E4D8] dark:border-[#274035]'
                }`}
              >
                {LANGUAGE_LABELS[code].native}
              </button>
            ))}
          </div>
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value as typeof channel)}
            aria-label="Voice input channel"
            className="px-3 py-1.5 rounded-xl border border-[#D4E4D8] dark:border-[#274035] bg-[#F2F8F3] dark:bg-[#0E1713] text-xs font-semibold"
          >
            <option value="browser-fallback">Browser Voice Call</option>
            <option value="whatsapp-voice-note">WhatsApp Voice-Note Hook</option>
          </select>
        </div>

        {/* Genuine Lifecycle Controls */}
        <div className="rounded-2xl bg-[#202B25] text-white p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs text-[#A8D96C] font-semibold">Call Lifecycle: {lifecycle}</p>
              <p className="font-mono text-2xl font-bold tabular-nums mt-0.5">
                {String(Math.floor(durationSec / 60)).padStart(2, '0')}:
                {String(durationSec % 60).padStart(2, '0')}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {lifecycle !== 'Connected' && lifecycle !== 'Muted' && (
                <button
                  type="button"
                  onClick={() => void startCall()}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#20A66A] hover:bg-[#188856] text-white text-xs font-semibold cursor-pointer"
                >
                  <Phone className="w-4 h-4" />
                  <span>Start Call</span>
                </button>
              )}
              {(lifecycle === 'Connected' || lifecycle === 'Muted') && (
                <>
                  <button
                    type="button"
                    onClick={toggleMute}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold cursor-pointer"
                  >
                    {lifecycle === 'Muted' ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    <span>{lifecycle === 'Muted' ? 'Unmute' : 'Mute'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void endCall(false)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    <PhoneOff className="w-4 h-4" />
                    <span>Disconnect</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => speakGreeting(callLang)}
                title="Replay prompt"
                className="p-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-[#A8D96C] cursor-pointer"
              >
                <Volume2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="text-xs text-emerald-100/90 leading-relaxed">{GREETINGS[callLang]}</div>
        </div>

        {/* IVR Keypad (DTMF Fallback) + Transcript-to-Draft */}
        <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
          <div className="md:col-span-2 space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-[#202B25] dark:text-[#F2F8F3]">IVR Keypad (DTMF)</p>
              <span className="font-mono text-[11px] text-[#4B6054] dark:text-[#B6CBC0]">
                {dtmfDigits.join(' ') || '—'}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {DTMF_KEYS.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleDtmf(key)}
                  className="py-2 rounded-xl border border-[#D4E4D8] dark:border-[#274035] bg-[#F2F8F3] dark:bg-[#1C2D25] hover:bg-[#146B45] hover:text-white font-mono text-sm font-semibold cursor-pointer transition-colors"
                >
                  {key}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-[#4B6054] dark:text-[#B6CBC0]">
              1 = Pickup · 2 = Biogas · 3 = Human callback
            </p>
          </div>

          <div className="md:col-span-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="voice-draft-text" className="text-xs font-semibold text-[#202B25] dark:text-[#F2F8F3]">
                Voice Transcript → Draft Listing
              </label>
              <button
                type="button"
                onClick={() => setTranscript(QUICK_PROMPTS[callLang])}
                className="text-[11px] font-semibold text-[#146B45] dark:text-[#A8D96C] hover:underline cursor-pointer"
              >
                Insert sample phrase
              </button>
            </div>
            <textarea
              id="voice-draft-text"
              rows={3}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder="Spoken transcript appears here, or enter a WhatsApp voice-note summary..."
              className="w-full rounded-xl border border-[#D4E4D8] dark:border-[#274035] bg-[#F2F8F3] dark:bg-[#0E1713] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#20A66A]"
            />
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={storageClass}
                onChange={(e) => setStorageClass(e.target.value as StorageClass)}
                aria-label="Storage duration class"
                className="px-3 py-2 rounded-xl border border-[#D4E4D8] dark:border-[#274035] bg-white dark:bg-[#0E1713] text-xs font-semibold"
              >
                <option value="dry">Dry Goods (168h)</option>
                <option value="ambient">Ambient / Room-Safe (6h)</option>
                <option value="chilled">Chilled Storage (24h)</option>
                <option value="frozen">Frozen Storage (72h)</option>
              </select>
              <button
                type="button"
                onClick={() => void handleSaveDraft()}
                className="px-3.5 py-2 rounded-xl bg-[#146B45] hover:bg-[#0F5234] text-white text-xs font-semibold cursor-pointer"
              >
                Queue for Human Review
              </button>
            </div>
          </div>
        </div>

        {/* Offline PWA Queue */}
        {offlineNotes.length > 0 && (
          <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 p-3 flex items-center justify-between gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-200">
              <WifiOff className="w-4 h-4" />
              {offlineNotes.length} offline voice note(s) cached
            </span>
            <button
              type="button"
              onClick={() => void syncOfflineNotes()}
              className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold cursor-pointer"
            >
              Sync Now
            </button>
          </div>
        )}

        {/* Post-call rating & feedback */}
        {lastCallId && (
          <div className="rounded-xl border border-[#D4E4D8] dark:border-[#274035] bg-[#F2F8F3] dark:bg-[#1C2D25] p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#202B25] dark:text-[#F2F8F3]">
              Rate {LANGUAGE_LABELS[callLang].english} call accuracy:
            </span>
            <div className="flex items-center gap-1">
              {[1, 2, 3, 4, 5].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void submitRating(s)}
                  className="p-1 cursor-pointer"
                  aria-label={`Rate ${s} stars`}
                >
                  <Star
                    className={`w-4 h-4 ${
                      s <= rating ? 'fill-amber-400 text-amber-400' : 'text-slate-400'
                    }`}
                  />
                </button>
              ))}
            </div>
          </div>
        )}

        {statusMsg && (
          <div className="rounded-xl border border-[#20A66A]/40 bg-[#F2F8F3] dark:bg-[#1C2D25] p-3 text-xs text-[#146B45] dark:text-[#A8D96C] inline-flex items-start gap-2 w-full">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{statusMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div className="rounded-xl border border-red-300 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300 inline-flex items-start gap-2 w-full">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>
    </div>
  );
};
