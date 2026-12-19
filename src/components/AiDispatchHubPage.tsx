import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Globe,
  Loader2,
  MapPin,
  Mic,
  MicOff,
  Radio,
  Scale,
  Send,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { BHIMAVARAM_CENTER } from '../utils/distance';
import { FOOD_SAFETY_RULES } from '../utils/safetyAndPriority';
import { auth } from '../lib/firebase';
import { econovaApi } from '../services/api';
import type {
  DecisionTriageResponse,
  FoodCategory,
  FoodListing,
  GeoPoint,
  GroundedAdvisorResponse,
  LiveVoicePreset,
  TrackingItem,
  WastePickupRequest,
} from '../types/econova';

interface AiDispatchHubPageProps {
  listings: FoodListing[];
  trackingItems: TrackingItem[];
  wasteRequests: WastePickupRequest[];
  userCoords: GeoPoint;
  onNavigateToFoodDonation: () => void;
}

type HubSection = 'grounded' | 'decisions' | 'voice';

interface VoiceTranscriptItem {
  id: string;
  speaker: 'you' | 'assistant' | 'system';
  text: string;
}

const PATHWAY_LABELS: Record<string, string> = {
  priority_ngo_donation: 'Priority NGO Donation',
  bulk_pantry_distribution: 'Bulk Pantry Distribution',
  biogas_digester_routing: 'Route to Biogas Digester',
  supervisor_review: 'Manual Operator Review',
};

const QUICK_SEARCH_PROMPTS = [
  'FSSAI surplus food donation guidelines in India for restaurants and NGOs',
  'Andhra Pradesh organic waste to biogas community programs and subsidies',
  'Best community food rescue packaging practices without cold storage',
];

const QUICK_MAPS_PROMPTS = [
  'Charities, NGOs, and community kitchens near Bhimavaram',
  'Organic composting centers and agricultural markets around Bhimavaram',
  'Hotels, bakeries, and catering hubs in Bhimavaram',
];

function float32ToBase64Pcm16(samples: Float32Array): string {
  const buf = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const numSamples = Math.floor(bytes.byteLength / 2);
  const out = new Float32Array(numSamples);
  for (let i = 0; i < numSamples; i++) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

export const AiDispatchHubPage: React.FC<AiDispatchHubPageProps> = ({
  listings,
  trackingItems,
  wasteRequests,
  userCoords,
  onNavigateToFoodDonation,
}) => {
  const [activeSection, setActiveSection] = useState<HubSection>('grounded');

  // Section 1: Grounded Advisor (Search & Maps)
  const [groundMode, setGroundMode] = useState<'search' | 'maps'>('search');
  const [groundQuery, setGroundQuery] = useState(QUICK_SEARCH_PROMPTS[0]);
  const [groundLoading, setGroundLoading] = useState(false);
  const [groundError, setGroundError] = useState<string | null>(null);
  const [groundResult, setGroundResult] = useState<GroundedAdvisorResponse | null>(null);

  // Section 2: Decisions API Triage
  const activeListings = listings.filter((l) => l.status !== 'Delivered');
  const [selectedListingId, setSelectedListingId] = useState<string>(
    activeListings[0]?.id ?? 'custom'
  );
  const [batchTitle, setBatchTitle] = useState(
    activeListings[0]?.title ?? 'Prepared Vegetable Biryani Trays'
  );
  const [batchCategory, setBatchCategory] = useState<FoodCategory>(
    activeListings[0]?.category ?? 'cooked-meals'
  );
  const [preparedHoursAgo, setPreparedHoursAgo] = useState<number>(
    activeListings[0]?.preparedHoursAgo ?? 1.5
  );
  const [batchNotes, setBatchNotes] = useState(
    activeListings[0]?.notes ?? 'Covered in clean food-grade containers, sealed immediately after service.'
  );
  const [checklistVerified, setChecklistVerified] = useState<boolean>(
    activeListings[0]?.checklistVerified ?? true
  );
  const [decisionLoading, setDecisionLoading] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [decisionResult, setDecisionResult] = useState<DecisionTriageResponse | null>(null);

  // Section 3: Live Voice Dispatch
  const [voices, setVoices] = useState<LiveVoicePreset[]>([
    { id: 'Zephyr', displayName: 'Zephyr', description: 'Bright dispatcher voice' },
    { id: 'Kore', displayName: 'Kore', description: 'Calm operations coordinator' },
    { id: 'Puck', displayName: 'Puck', description: 'Energetic logistics assistant' },
    { id: 'Charon', displayName: 'Charon', description: 'Steady field advisor' },
    { id: 'Fenrir', displayName: 'Fenrir', description: 'Warm recovery coordinator' },
  ]);
  const [selectedVoice, setSelectedVoice] = useState('Zephyr');
  const [voiceState, setVoiceState] = useState<'idle' | 'connecting' | 'live'>('idle');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceTextPrompt, setVoiceTextPrompt] = useState('');
  const [transcripts, setTranscripts] = useState<VoiceTranscriptItem[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const voiceStateRef = useRef<'idle' | 'connecting' | 'live'>('idle');

  useEffect(() => {
    voiceStateRef.current = voiceState;
  }, [voiceState]);

  useEffect(() => {
    let active = true;
    econovaApi.ai
      .listVoices()
      .then((res) => {
        if (active && res.voices?.length > 0) {
          setVoices(res.voices);
        }
      })
      .catch(() => {
        // Retain clean default presets
      });
    return () => {
      active = false;
    };
  }, []);

  const stopLiveVoice = useCallback(() => {
    activeSourcesRef.current.forEach((src) => {
      try {
        src.stop();
      } catch {
        // Ignore already stopped source
      }
    });
    activeSourcesRef.current = [];
    nextStartTimeRef.current = 0;

    if (processorRef.current) {
      processorRef.current.onaudioprocess = null;
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (inputCtxRef.current) {
      void inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      void outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // Ignore close error
      }
      wsRef.current = null;
    }
    setVoiceState('idle');
  }, []);

  useEffect(() => {
    return () => {
      stopLiveVoice();
    };
  }, [stopLiveVoice]);

  const handleRunGroundedQuery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groundQuery.trim()) return;
    setGroundLoading(true);
    setGroundError(null);
    try {
      const coords =
        groundMode === 'maps'
          ? {
              latitude: userCoords.lat || BHIMAVARAM_CENTER.lat,
              longitude: userCoords.lng || BHIMAVARAM_CENTER.lng,
            }
          : {};
      const res = await econovaApi.ai.groundedAdvisor({
        query: groundQuery.trim(),
        mode: groundMode,
        ...coords,
      });
      setGroundResult(res);
    } catch (err) {
      setGroundError(err instanceof Error ? err.message : 'Grounded lookup failed.');
    } finally {
      setGroundLoading(false);
    }
  };

  const handleSelectListingForTriage = (id: string) => {
    setSelectedListingId(id);
    const found = activeListings.find((l) => l.id === id);
    if (found) {
      setBatchTitle(found.title);
      setBatchCategory(found.category);
      setPreparedHoursAgo(found.preparedHoursAgo);
      setBatchNotes(found.notes ?? '');
      setChecklistVerified(found.checklistVerified);
    }
  };

  const handleRunDecisionTriage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!batchTitle.trim()) return;
    setDecisionLoading(true);
    setDecisionError(null);

    const matched = activeListings.find((l) => l.id === selectedListingId);
    const rule = FOOD_SAFETY_RULES[batchCategory];

    try {
      const res = await econovaApi.ai.decisionTriage({
        title: batchTitle.trim(),
        category: rule.label,
        donorName: matched?.donorName,
        quantityLabel: matched
          ? `${matched.quantityValue} ${matched.quantityUnit} (${matched.estimatedMeals} meals)`
          : undefined,
        preparedHoursAgo,
        maxSafeHours: rule.maxSafeHours,
        checklistVerified,
        notes: batchNotes.trim(),
        photoUrl: matched?.photos?.[0]?.url,
      });
      setDecisionResult(res);
    } catch (err) {
      setDecisionError(err instanceof Error ? err.message : 'Decision triage failed.');
    } finally {
      setDecisionLoading(false);
    }
  };

  const schedulePlaybackChunk = (base64Pcm: string) => {
    const ctx = outputCtxRef.current;
    if (!ctx) return;

    const floatData = base64Pcm16ToFloat32(base64Pcm);
    if (floatData.length === 0) return;

    const buffer = ctx.createBuffer(1, floatData.length, 24000);
    buffer.getChannelData(0).set(floatData);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const startTime = Math.max(ctx.currentTime + 0.02, nextStartTimeRef.current);
    source.start(startTime);
    nextStartTimeRef.current = startTime + buffer.duration;

    activeSourcesRef.current.push(source);
    source.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== source);
    };
  };

  const handleStartLiveVoice = async () => {
    if (voiceState !== 'idle') {
      stopLiveVoice();
      return;
    }

    setVoiceError(null);
    setVoiceState('connecting');

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setVoiceError('You appear to be offline. Reconnect to the internet and try again.');
      setVoiceState('idle');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceError('Microphone access is not supported in this browser or context. Use HTTPS on Chrome, Edge, or Safari.');
      setVoiceState('idle');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      micStreamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      if (inputCtx.state === 'suspended') void inputCtx.resume().catch(() => {});
      if (outputCtx.state === 'suspended') void outputCtx.resume().catch(() => {});
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;

      let idTokenQuery = '';
      try {
        const token = await auth.currentUser?.getIdToken();
        if (token) idTokenQuery = `&idToken=${encodeURIComponent(token)}`;
      } catch {
        // Session cookie fallback used
      }

      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${wsProto}//${window.location.host}/api/live-voice?voice=${encodeURIComponent(
        selectedVoice
      )}${idTokenQuery}`;

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      const sourceNode = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      processor.onaudioprocess = (event) => {
        if (wsRef.current?.readyState !== WebSocket.OPEN || voiceStateRef.current !== 'live') {
          return;
        }
        const raw = event.inputBuffer.getChannelData(0);
        const base64 = float32ToBase64Pcm16(raw);
        wsRef.current.send(JSON.stringify({ audio: base64 }));
      };

      sourceNode.connect(processor);
      processor.connect(inputCtx.destination);

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            ready?: boolean;
            audio?: string;
            inputTranscript?: string;
            outputTranscript?: string;
            interrupted?: boolean;
            error?: string;
            closed?: boolean;
          };

          if (msg.ready) {
            setVoiceState('live');
            setTranscripts((prev) => [
              ...prev,
              {
                id: `sys-${Date.now()}`,
                speaker: 'system',
                text: `Connected to EcoNova Voice Dispatch (${selectedVoice}). Speak naturally to query pickups or NGO routing.`,
              },
            ]);
          }
          if (msg.audio) {
            schedulePlaybackChunk(msg.audio);
          }
          if (msg.interrupted) {
            activeSourcesRef.current.forEach((s) => {
              try {
                s.stop();
              } catch {
                // Ignore
              }
            });
            activeSourcesRef.current = [];
            nextStartTimeRef.current = 0;
          }
          if (msg.inputTranscript) {
            setTranscripts((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.speaker === 'you') {
                return [
                  ...prev.slice(0, -1),
                  { ...last, text: `${last.text} ${msg.inputTranscript}`.trim() },
                ];
              }
              return [
                ...prev,
                { id: `u-${Date.now()}`, speaker: 'you', text: msg.inputTranscript! },
              ];
            });
          }
          if (msg.outputTranscript) {
            setTranscripts((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.speaker === 'assistant') {
                return [
                  ...prev.slice(0, -1),
                  { ...last, text: `${last.text} ${msg.outputTranscript}`.trim() },
                ];
              }
              return [
                ...prev,
                { id: `a-${Date.now()}`, speaker: 'assistant', text: msg.outputTranscript! },
              ];
            });
          }
          if (msg.error) {
            setVoiceError(msg.error);
            stopLiveVoice();
          }
          if (msg.closed) {
            stopLiveVoice();
          }
        } catch {
          // Ignore malformed WS message
        }
      };

      ws.onerror = () => {
        setVoiceError('WebSocket connection error with Live Voice service.');
        stopLiveVoice();
      };

      ws.onclose = (ev) => {
        if (voiceStateRef.current === 'live' && !ev.wasClean) {
          setVoiceError('Voice connection ended unexpectedly. Click Start Live Voice to reconnect.');
        }
        if (voiceStateRef.current !== 'idle') {
          stopLiveVoice();
        }
      };
    } catch (err) {
      const errName = err instanceof DOMException ? err.name : '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        setVoiceError('Microphone permission was denied. Allow microphone access in your browser site settings and click Start Live Voice again.');
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setVoiceError('No microphone was found on this device. Connect a microphone and try again.');
      } else {
        setVoiceError(
          err instanceof Error
            ? err.message
            : 'Microphone access or Live Voice connection failed.'
        );
      }
      stopLiveVoice();
    }
  };

  const handleSendVoiceText = (e: React.FormEvent) => {
    e.preventDefault();
    if (!voiceTextPrompt.trim() || wsRef.current?.readyState !== WebSocket.OPEN) return;
    const text = voiceTextPrompt.trim();
    wsRef.current.send(JSON.stringify({ text }));
    setTranscripts((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, speaker: 'you', text },
    ]);
    setVoiceTextPrompt('');
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[#E2E8F0] pb-6">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-[#2D6A4F] tracking-wide">
            EcoNova Intelligence · Bhimavaram Dispatch Copilot
          </p>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#0F172A]">
            AI Dispatch &amp; Verification Studio
          </h1>
          <p className="text-sm text-[#475569] max-w-2xl">
            Ground policy and local partner lookups with Google Search and Google Maps, run
            calibrated surplus triage with Decisions API, or coordinate deliveries hands-free via
            real-time voice.
          </p>
        </div>

        {/* Section Switcher */}
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 border border-[#E2E8F0] rounded-xl shrink-0">
          <button
            type="button"
            onClick={() => setActiveSection('grounded')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              activeSection === 'grounded'
                ? 'bg-white text-[#1B4332] shadow-xs'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Search &amp; Maps</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('decisions')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              activeSection === 'decisions'
                ? 'bg-white text-[#1B4332] shadow-xs'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            <Scale className="w-3.5 h-3.5" />
            <span>Decisions Triage</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('voice')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              activeSection === 'voice'
                ? 'bg-white text-[#1B4332] shadow-xs'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            <span>Live Voice</span>
          </button>
        </div>
      </div>

      {/* SECTION 1: SEARCH & MAPS GROUNDED ADVISOR */}
      {activeSection === 'grounded' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-5 shadow-xs">
            <div className="space-y-1">
              <h2 className="font-display text-lg font-bold text-[#0F172A]">
                Grounded Advisor (Gemini 4 Hydrogen)
              </h2>
              <p className="text-xs text-[#475569]">
                Switch between live Web Search and Google Maps grounding for verified links and
                Bhimavaram places.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl border border-[#E2E8F0]">
              <button
                type="button"
                onClick={() => {
                  setGroundMode('search');
                  setGroundQuery(QUICK_SEARCH_PROMPTS[0]);
                }}
                className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  groundMode === 'search'
                    ? 'bg-[#1B4332] text-white'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                <span>Google Search</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setGroundMode('maps');
                  setGroundQuery(QUICK_MAPS_PROMPTS[0]);
                }}
                className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  groundMode === 'maps'
                    ? 'bg-[#D97706] text-white'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>Google Maps</span>
              </button>
            </div>

            <form onSubmit={handleRunGroundedQuery} className="space-y-4">
              <div>
                <label
                  htmlFor="grounded-query-input"
                  className="block text-xs font-semibold text-[#0F172A] mb-1.5"
                >
                  {groundMode === 'maps'
                    ? 'Find NGOs, food hubs, or organic plants near Bhimavaram'
                    : 'Ask a sustainability, FSSAI food-safety, or biogas question'}
                </label>
                <textarea
                  id="grounded-query-input"
                  rows={3}
                  value={groundQuery}
                  onChange={(e) => setGroundQuery(e.target.value)}
                  className="w-full rounded-xl border border-[#E2E8F0] px-3.5 py-2.5 text-sm text-[#0F172A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
                  placeholder="Enter your query..."
                />
              </div>

              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                  Quick Prompts
                </p>
                <div className="flex flex-col gap-1.5">
                  {(groundMode === 'maps' ? QUICK_MAPS_PROMPTS : QUICK_SEARCH_PROMPTS).map(
                    (preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setGroundQuery(preset)}
                        className="text-left text-xs px-3 py-2 rounded-xl border border-[#E2E8F0] bg-slate-50 hover:bg-slate-100 text-[#0F172A] cursor-pointer"
                      >
                        {preset}
                      </button>
                    )
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={groundLoading || !groundQuery.trim()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
              >
                {groundLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Querying Grounded Model...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>
                      Run {groundMode === 'maps' ? 'Google Maps' : 'Google Search'} Lookup
                    </span>
                  </>
                )}
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-5 shadow-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-base font-bold text-[#0F172A]">
                Grounded Findings &amp; Citations
              </h3>
              {groundResult && (
                <span className="text-[11px] font-mono bg-slate-100 text-[#475569] px-2.5 py-0.5 rounded-md">
                  {groundResult.model} · {groundResult.mode}
                </span>
              )}
            </div>

            {groundError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 bg-red-50 border border-red-200 text-red-800 rounded-xl px-4 py-3 text-xs"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{groundError}</span>
              </div>
            )}

            {!groundResult && !groundLoading && !groundError && (
              <div className="py-12 text-center space-y-2 text-sm text-[#475569]">
                <Globe className="w-8 h-8 mx-auto text-[#2D6A4F]/50" />
                <p>Submit a Search or Maps prompt to view cited guidelines and real places.</p>
              </div>
            )}

            {groundResult && (
              <div className="space-y-5">
                <div className="prose prose-sm max-w-none text-sm text-[#0F172A] leading-relaxed whitespace-pre-wrap">
                  {groundResult.answerText}
                </div>

                {groundResult.places.length > 0 && (
                  <div className="space-y-2.5 pt-3 border-t border-slate-100">
                    <p className="text-xs font-bold uppercase tracking-wider text-[#B45309]">
                      Google Maps Places ({groundResult.places.length})
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {groundResult.places.map((place) => (
                        <a
                          key={place.url}
                          href={place.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block p-3 rounded-xl border border-amber-200 bg-amber-50/50 hover:bg-amber-50 transition-colors"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-semibold text-[#0F172A]">
                              {place.name || 'Open in Google Maps'}
                            </span>
                            <ExternalLink className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
                          </div>
                          {place.reviewSnippets && place.reviewSnippets.length > 0 && (
                            <p className="text-[11px] text-[#475569] mt-1 line-clamp-2">
                              “{place.reviewSnippets[0]}”
                            </p>
                          )}
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {groundResult.sources.length > 0 && (
                  <div className="space-y-2 pt-3 border-t border-slate-100">
                    <p className="text-xs font-bold uppercase tracking-wider text-[#1B4332]">
                      Verified Web Citations ({groundResult.sources.length})
                    </p>
                    <ul className="space-y-1.5">
                      {groundResult.sources.map((src) => (
                        <li key={src.url}>
                          <a
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs text-[#1B4332] hover:underline break-all"
                          >
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                            <span>{src.title || src.url}</span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 2: DECISIONS API TRIAGE */}
      {activeSection === 'decisions' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-4 shadow-xs">
            <div className="space-y-1">
              <h2 className="font-display text-lg font-bold text-[#0F172A]">
                Surplus Pathway Scorer (Decisions API)
              </h2>
              <p className="text-xs text-[#475569]">
                Calibrated zero-token yes/no safety eligibility, pathway classification, and
                urgency scoring via <code className="font-mono">gemini-decision-2</code>.
              </p>
            </div>

            <form onSubmit={handleRunDecisionTriage} className="space-y-4">
              {activeListings.length > 0 && (
                <div>
                  <label
                    htmlFor="decision-listing-select"
                    className="block text-xs font-semibold text-[#0F172A] mb-1.5"
                  >
                    Load Active Listing (or customize below)
                  </label>
                  <select
                    id="decision-listing-select"
                    value={selectedListingId}
                    onChange={(e) => handleSelectListingForTriage(e.target.value)}
                    className="w-full rounded-xl border border-[#E2E8F0] bg-slate-50 px-3 py-2 text-xs font-medium text-[#0F172A]"
                  >
                    {activeListings.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.title} ({l.donorName} · {l.estimatedMeals} meals)
                      </option>
                    ))}
                    <option value="custom">Custom Batch Evaluation</option>
                  </select>
                </div>
              )}

              <div>
                <label
                  htmlFor="decision-batch-title"
                  className="block text-xs font-semibold text-[#0F172A] mb-1.5"
                >
                  Batch Description
                </label>
                <input
                  id="decision-batch-title"
                  type="text"
                  value={batchTitle}
                  onChange={(e) => setBatchTitle(e.target.value)}
                  className="w-full rounded-xl border border-[#E2E8F0] px-3.5 py-2 text-sm text-[#0F172A]"
                  placeholder="e.g., Surplus Rice & Dal Trays"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="decision-category"
                    className="block text-xs font-semibold text-[#0F172A] mb-1.5"
                  >
                    Food Category
                  </label>
                  <select
                    id="decision-category"
                    value={batchCategory}
                    onChange={(e) => setBatchCategory(e.target.value as FoodCategory)}
                    className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-xs font-medium text-[#0F172A]"
                  >
                    <option value="cooked-meals">Cooked Meals (4h max)</option>
                    <option value="fresh-produce">Fresh Produce (24h max)</option>
                    <option value="baked-goods">Baked Goods (36h max)</option>
                    <option value="packaged-items">Packaged Items (72h max)</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="decision-hours"
                    className="block text-xs font-semibold text-[#0F172A] mb-1.5"
                  >
                    Hours Since Prepared
                  </label>
                  <input
                    id="decision-hours"
                    type="number"
                    min={0}
                    max={96}
                    step={0.5}
                    value={preparedHoursAgo}
                    onChange={(e) => setPreparedHoursAgo(Number(e.target.value))}
                    className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-xs font-mono text-[#0F172A]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="decision-notes"
                  className="block text-xs font-semibold text-[#0F172A] mb-1.5"
                >
                  Condition &amp; Packaging Notes
                </label>
                <textarea
                  id="decision-notes"
                  rows={2}
                  value={batchNotes}
                  onChange={(e) => setBatchNotes(e.target.value)}
                  className="w-full rounded-xl border border-[#E2E8F0] px-3.5 py-2 text-xs text-[#0F172A]"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-[#0F172A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={checklistVerified}
                  onChange={(e) => setChecklistVerified(e.target.checked)}
                  className="rounded border-slate-300 text-[#1B4332]"
                />
                <span>3-item EcoNova sealed &amp; hygiene checklist passed</span>
              </label>

              <button
                type="submit"
                disabled={decisionLoading || !batchTitle.trim()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
              >
                {decisionLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Calibrating Decision Probabilities...</span>
                  </>
                ) : (
                  <>
                    <Scale className="w-4 h-4" />
                    <span>Score Batch with Decisions API</span>
                  </>
                )}
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-5 shadow-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-base font-bold text-[#0F172A]">
                Calibrated Decision Output
              </h3>
              {decisionResult && (
                <span className="text-[11px] font-mono bg-slate-100 text-[#475569] px-2.5 py-0.5 rounded-md">
                  {decisionResult.model} · {decisionResult.totalOutputTokens} generated tokens
                </span>
              )}
            </div>

            {decisionError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 bg-red-50 border border-red-200 text-red-800 rounded-xl px-4 py-3 text-xs"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{decisionError}</span>
              </div>
            )}

            {!decisionResult && !decisionLoading && !decisionError && (
              <div className="py-12 text-center space-y-2 text-sm text-[#475569]">
                <Scale className="w-8 h-8 mx-auto text-[#2D6A4F]/50" />
                <p>
                  Select an active listing or describe a surplus batch to compute calibrated
                  eligibility, routing pathway, and urgency scores.
                </p>
              </div>
            )}

            {decisionResult && (
              <div className="space-y-5">
                {/* 1. Eligibility Gate */}
                <div
                  className={`p-4 rounded-xl border ${
                    decisionResult.eligibleForHumanConsumption.passed
                      ? 'bg-[#D8F3DC]/40 border-[#2D6A4F]/30'
                      : 'bg-amber-50 border-amber-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
                      <CheckCircle2
                        className={`w-4 h-4 ${
                          decisionResult.eligibleForHumanConsumption.passed
                            ? 'text-[#1B4332]'
                            : 'text-[#D97706]'
                        }`}
                      />
                      Human Consumption Eligibility (`noul`)
                    </span>
                    <span className="font-mono text-sm font-bold text-[#0F172A]">
                      {(decisionResult.eligibleForHumanConsumption.probabilityYes * 100).toFixed(
                        1
                      )}
                      % Yes
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full rounded-full bg-white/80 overflow-hidden border border-slate-200">
                    <div
                      className={`h-full transition-all ${
                        decisionResult.eligibleForHumanConsumption.passed
                          ? 'bg-[#1B4332]'
                          : 'bg-[#D97706]'
                      }`}
                      style={{
                        width: `${Math.round(
                          decisionResult.eligibleForHumanConsumption.probabilityYes * 100
                        )}%`,
                      }}
                    />
                  </div>
                  <p className="text-[11px] text-[#475569] mt-1.5">
                    Decision confidence:{' '}
                    {(decisionResult.eligibleForHumanConsumption.confidence * 100).toFixed(1)}%
                  </p>
                </div>

                {/* 2. Pathway Distribution */}
                <div className="p-4 rounded-xl border border-[#E2E8F0] space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#0F172A]">
                      Recommended Pathway (`choice`)
                    </span>
                    <span className="text-xs font-semibold text-[#1B4332]">
                      {PATHWAY_LABELS[decisionResult.recommendedPathway.choice] ??
                        decisionResult.recommendedPathway.choice}
                    </span>
                  </div>
                  <div className="space-y-2">
                    {Object.entries(decisionResult.recommendedPathway.probabilities)
                      .sort(([, a], [, b]) => b - a)
                      .map(([key, prob]) => (
                        <div key={key} className="space-y-1">
                          <div className="flex justify-between text-[11px]">
                            <span className="text-[#0F172A] font-medium">
                              {PATHWAY_LABELS[key] ?? key}
                            </span>
                            <span className="font-mono text-[#475569]">
                              {(prob * 100).toFixed(1)}%
                            </span>
                          </div>
                          <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full ${
                                key === 'biogas_digester_routing'
                                  ? 'bg-[#D97706]'
                                  : 'bg-[#1B4332]'
                              }`}
                              style={{ width: `${Math.round(prob * 100)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                  </div>
                </div>

                {/* 3. Urgency Rubric */}
                <div className="p-4 rounded-xl border border-[#E2E8F0] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#0F172A]">
                      Dispatch Urgency Rubric (`score`)
                    </span>
                    <span className="font-mono text-sm font-bold text-[#D97706]">
                      {decisionResult.urgencyScore.score.toFixed(2)} / 3.00
                    </span>
                  </div>
                  <p className="text-xs text-[#475569]">
                    Top bucket: <strong className="text-[#0F172A]">{decisionResult.urgencyScore.topLabel}</strong>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={onNavigateToFoodDonation}
                  className="text-xs font-semibold text-[#1B4332] hover:underline cursor-pointer"
                >
                  Open Food Donation Queue to execute routing →
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 3: LIVE VOICE DISPATCH (GEMINI 4 LIVE) */}
      {activeSection === 'voice' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-5 shadow-xs">
            <div className="space-y-1">
              <h2 className="font-display text-lg font-bold text-[#0F172A]">
                Real-Time Voice Dispatch (`gemini-4-live`)
              </h2>
              <p className="text-xs text-[#475569]">
                Low-latency bidirectional voice assistant connected to live EcoNova queue status (
                {listings.filter((l) => l.status !== 'Delivered').length} open listings,{' '}
                {trackingItems.filter((t) => t.status !== 'Completed / Delivered').length} active
                pickups, {wasteRequests.length} biogas logs).
              </p>
            </div>

            <div>
              <label
                htmlFor="live-voice-select"
                className="block text-xs font-semibold text-[#0F172A] mb-1.5"
              >
                Dispatcher Voice Preset
              </label>
              <select
                id="live-voice-select"
                value={selectedVoice}
                disabled={voiceState !== 'idle'}
                onChange={(e) => setSelectedVoice(e.target.value)}
                className="w-full rounded-xl border border-[#E2E8F0] bg-slate-50 px-3 py-2 text-xs font-medium text-[#0F172A] disabled:opacity-60"
              >
                {voices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.displayName} {v.gender ? `(${v.gender})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => void handleStartLiveVoice()}
              className={`w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
                voiceState === 'live'
                  ? 'bg-red-600 hover:bg-red-700 text-white'
                  : voiceState === 'connecting'
                  ? 'bg-amber-600 text-white'
                  : 'bg-[#1B4332] hover:bg-[#2D6A4F] text-white'
              }`}
            >
              {voiceState === 'connecting' ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Connecting Voice Session...</span>
                </>
              ) : voiceState === 'live' ? (
                <>
                  <MicOff className="w-4 h-4" />
                  <span>End Live Voice Session</span>
                </>
              ) : (
                <>
                  <Mic className="w-4 h-4" />
                  <span>Start Voice Conversation</span>
                </>
              )}
            </button>

            {voiceState === 'live' && (
              <form onSubmit={handleSendVoiceText} className="flex gap-2 pt-2 border-t border-slate-100">
                <input
                  type="text"
                  value={voiceTextPrompt}
                  onChange={(e) => setVoiceTextPrompt(e.target.value)}
                  placeholder="Or send a quick text prompt..."
                  className="flex-1 rounded-xl border border-[#E2E8F0] px-3 py-2 text-xs text-[#0F172A]"
                />
                <button
                  type="submit"
                  className="px-3 py-2 rounded-xl bg-[#1B4332] text-white text-xs font-semibold cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            )}

            {voiceError && (
              <div
                role="alert"
                className="flex items-start gap-2 bg-red-50 border border-red-200 text-red-800 rounded-xl px-3.5 py-2.5 text-xs"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{voiceError}</span>
              </div>
            )}
          </div>

          <div className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-2xl p-6 flex flex-col justify-between min-h-[340px] shadow-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <span className="inline-flex items-center gap-2 font-display text-base font-bold text-[#0F172A]">
                <Volume2 className="w-4 h-4 text-[#1B4332]" />
                Live Conversation Transcript
              </span>
              <span
                className={`text-[11px] font-mono px-2.5 py-0.5 rounded-md ${
                  voiceState === 'live'
                    ? 'bg-[#D8F3DC] text-[#1B4332]'
                    : 'bg-slate-100 text-[#475569]'
                }`}
              >
                {voiceState === 'live' ? 'Mic Streaming (16kHz / 24kHz)' : 'Standby'}
              </span>
            </div>

            <div className="flex-1 py-4 space-y-3 max-h-[320px] overflow-y-auto">
              {transcripts.length === 0 ? (
                <p className="text-sm text-[#475569] text-center py-10">
                  Press <strong>Start Voice Conversation</strong> and ask:{' '}
                  <em>“What surplus food pickups are active right now?”</em>
                </p>
              ) : (
                transcripts.map((item) => (
                  <div
                    key={item.id}
                    className={`rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                      item.speaker === 'you'
                        ? 'bg-slate-100 text-[#0F172A] ml-8'
                        : item.speaker === 'assistant'
                        ? 'bg-[#D8F3DC]/40 border border-[#2D6A4F]/20 text-[#0F172A] mr-8'
                        : 'bg-amber-50 border border-amber-200 text-[#B45309] text-center'
                    }`}
                  >
                    {item.speaker !== 'system' && (
                      <span className="block text-[10px] font-bold uppercase tracking-wider mb-0.5 opacity-70">
                        {item.speaker === 'you' ? 'You' : 'EcoNova Voice'}
                      </span>
                    )}
                    {item.text}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
