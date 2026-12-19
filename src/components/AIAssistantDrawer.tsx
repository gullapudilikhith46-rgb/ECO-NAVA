import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Lock,
  MessageSquare,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLocale } from '../contexts/LocaleContext';
import { econovaApi } from '../services/api';
import type {
  BiogasFacility,
  DonationRecord,
  EcoNovaChatMessage,
  FoodListing,
  GeoPoint,
  ReceiverOrg,
  TrackingItem,
  UserRole,
  WastePickupRequest,
} from '../types/econova';
import { BHIMAVARAM_CENTER, haversineDistanceKm } from '../utils/distance';

interface AIAssistantDrawerProps {
  role: UserRole;
  listings: FoodListing[];
  trackingItems: TrackingItem[];
  wasteRequests: WastePickupRequest[];
  receivers: ReceiverOrg[];
  facilities: BiogasFacility[];
  records: DonationRecord[];
  userCoords: GeoPoint;
  onOpenTracking: (trackingId: string) => void;
  onOpenComplaints?: () => void;
}

const MAX_MESSAGE_CHARS = 1000;

const QUICK_PROMPTS_EN = [
  'Where is tracking ID ECO-2026-1044?',
  'Which biogas plant is closest to Bhimavaram?',
  'How many meals were saved?',
  'Which pickups need urgent attention?',
];

const QUICK_PROMPTS_TE = [
  'ECO-2026-1044 ట్రాకింగ్ ఎక్కడ ఉంది?',
  'భీమవరానికి దగ్గరగా ఉన్న బయోగ్యాస్ ప్లాంట్ ఏది?',
  'మొత్తం ఎన్ని భోజనాలు ఆదా అయ్యాయి?',
  'తక్షణమే పికప్ చేయాల్సిన ఆహారం ఏది?',
];

export function AIAssistantDrawer({
  role,
  listings,
  trackingItems,
  wasteRequests,
  receivers,
  facilities,
  records,
  userCoords,
  onOpenTracking,
  onOpenComplaints,
}: AIAssistantDrawerProps) {
  const { isAuthenticated, openAuthView } = useAuth();
  const { locale } = useLocale();

  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<EcoNovaChatMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isStreaming, isOpen]);

  useEffect(() => {
    if (isOpen && isAuthenticated) {
      const timer = window.setTimeout(() => inputRef.current?.focus(), 120);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen, isAuthenticated]);

  const [historyLoaded, setHistoryLoaded] = useState(false);

  useEffect(() => {
    if (!isOpen || !isAuthenticated || historyLoaded) return;
    let active = true;
    econovaApi.ai
      .getChatHistory()
      .then((res) => {
        if (!active) return;
        if (Array.isArray(res.history) && res.history.length > 0) {
          setMessages(res.history);
        }
        setHistoryLoaded(true);
      })
      .catch(() => {
        if (active) setHistoryLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [isOpen, isAuthenticated, historyLoaded]);

  const liveContext = useMemo(() => {
    const ref = userCoords || BHIMAVARAM_CENTER;

    const totalMealsSaved = records
      .filter((r) => r.pathway === 'Food Donation')
      .reduce((acc, r) => acc + r.mealsCount, 0);
    const totalWasteDivertedKg = records
      .filter((r) => r.pathway === 'Waste-to-Biogas')
      .reduce((acc, r) => acc + r.wasteKg, 0);
    const totalCo2AvoidedKg = records.reduce((acc, r) => acc + r.co2OffsetKg, 0);
    const totalBiogasM3 = records.reduce((acc, r) => acc + r.biogasM3, 0);

    const nearestFacilities = facilities
      .map((f) => ({
        name: f.name,
        neighborhood: f.neighborhood,
        distanceKm: Number(haversineDistanceKm(ref, f.coords ?? BHIMAVARAM_CENTER).toFixed(2)),
        availableCapacityKg: f.availableCapacityKg,
        acceptedWasteTypes: f.acceptedWasteTypes,
      }))
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, 5);

    const nearestReceivers = receivers
      .map((r) => ({
        name: r.name,
        type: r.type,
        neighborhood: r.neighborhood,
        distanceKm: Number(haversineDistanceKm(ref, r.coords ?? BHIMAVARAM_CENTER).toFixed(2)),
        dailyCapacityMeals: r.dailyCapacityMeals,
        verified: r.verified,
      }))
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, 5);

    const activeTracking = trackingItems.slice(0, 12).map((t) => ({
      trackingId: t.trackingId,
      pathway: t.pathway,
      title: t.title,
      status: t.status,
      destinationName: t.destinationName,
      originLabel: t.originLabel,
      urgencyLabel: t.urgencyLabel,
      estimatedWindow: t.estimatedWindow,
      distanceFromUserKm: Number(haversineDistanceKm(ref, t.currentCoords).toFixed(2)),
    }));

    const activeFoodListings = listings
      .filter((l) => l.status !== 'Delivered')
      .slice(0, 8)
      .map((l) => ({
        id: l.id,
        trackingId: l.trackingId,
        title: l.title,
        category: l.category,
        estimatedMeals: l.estimatedMeals,
        status: l.status,
        neighborhood: l.neighborhood,
        preparedHoursAgo: l.preparedHoursAgo,
        maxSafeHours: l.maxSafeHours,
        remainingSafeHours: Number(Math.max(0, l.maxSafeHours - l.preparedHoursAgo).toFixed(1)),
      }));

    const activeBiogas = wasteRequests
      .filter((w) => w.status !== 'Biogas Verified')
      .slice(0, 6)
      .map((w) => ({
        id: w.id,
        trackingId: w.trackingId,
        wasteType: w.wasteType,
        weightKg: w.weightKg,
        facilityName: w.facilityName,
        status: w.status,
      }));

    return {
      assistantName: 'ECO NOVA',
      userRole: role,
      locale,
      impactTotals: {
        totalMealsSaved,
        totalWasteDivertedKg,
        totalBiogasM3: Number(totalBiogasM3.toFixed(1)),
        totalCo2AvoidedKg: Number(totalCo2AvoidedKg.toFixed(1)),
        completedRecordsCount: records.length,
      },
      activeTracking,
      activeFoodListings,
      activeBiogas,
      nearestReceivers,
      nearestFacilities,
    };
  }, [role, locale, listings, trackingItems, wasteRequests, receivers, facilities, records, userCoords]);

  const sendMessage = async (rawPrompt: string) => {
    const text = rawPrompt.trim();
    if (!text || isStreaming) return;
    if (text.length > MAX_MESSAGE_CHARS) {
      setErrorText(`Message must be ${MAX_MESSAGE_CHARS} characters or fewer.`);
      return;
    }

    setErrorText(null);
    setLastFailedPrompt(null);

    const userMsg: EcoNovaChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: text,
      createdAt: new Date().toISOString(),
    };
    const assistantId = `a-${Date.now() + 1}`;
    const placeholderMsg: EcoNovaChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      createdAt: new Date().toISOString(),
    };

    const historySnapshot = messages
      .filter((m) => m.content.trim().length > 0)
      .slice(-8)
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, userMsg, placeholderMsg]);
    setInputValue('');
    setIsStreaming(true);

    try {
      const result = await econovaApi.ai.streamChat(
        {
          message: text,
          history: historySnapshot,
          locale,
          context: liveContext,
        },
        (chunk) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, content: m.content + chunk } : m
            )
          );
        }
      );

      const finalReply = result.reply || 'No response received.';
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? { ...m, content: finalReply }
            : m
        )
      );
      if (isAuthenticated && result.reply) {
        void econovaApi.ai.saveChatTurn(text, finalReply).catch(() => {});
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to reach ECO NOVA right now.';
      setErrorText(message);
      setLastFailedPrompt(text);
      setMessages((prev) => prev.filter((m) => m.id !== assistantId));
    } finally {
      setIsStreaming(false);
    }
  };

  const handleCopy = async (id: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Ignore clipboard permission failure
    }
  };

  const extractTrackingIds = (content: string): string[] => {
    const matches = content.match(/ECO-\d{4}-\d{4}/g);
    if (!matches) return [];
    return Array.from(new Set(matches));
  };

  const quickPrompts = locale === 'te' ? QUICK_PROMPTS_TE : QUICK_PROMPTS_EN;
  const remainingChars = MAX_MESSAGE_CHARS - inputValue.length;

  return (
    <div className="no-print">
      {/* Floating bottom-right trigger button */}
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label="Open ECO NOVA AI Assistant"
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full bg-[#1B4332] text-white px-4 py-3 shadow-lg hover:bg-[#143326] transition-all cursor-pointer border border-[#2D6A4F]/50"
        >
          <Sparkles className="w-4 h-4 text-emerald-300" />
          <span className="text-sm font-semibold tracking-wide">ECO NOVA</span>
          <MessageSquare className="w-4 h-4 opacity-80" />
        </button>
      )}

      {/* Responsive chat drawer */}
      {isOpen && (
        <div
          role="dialog"
          aria-label="ECO NOVA AI Assistant"
          className="fixed bottom-4 right-4 z-50 w-[calc(100vw-2rem)] sm:w-[400px] h-[min(600px,calc(100vh-5rem))] bg-white border border-[#CBD5E1] rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="bg-[#1B4332] text-white px-4 py-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-white/15 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4 text-emerald-300" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold tracking-wide truncate">ECO NOVA</h2>
                <p className="text-[11px] text-emerald-100/90 truncate">
                  {locale === 'te'
                    ? 'లైవ్ ట్రాకింగ్ & రూటింగ్ సహాయకుడు'
                    : 'Live Tracking & Routing Assistant'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setMessages([]);
                    setErrorText(null);
                    setLastFailedPrompt(null);
                    if (isAuthenticated) {
                      void econovaApi.ai.clearChatHistory().catch(() => {});
                    }
                  }}
                  title="Clear conversation"
                  aria-label="Clear conversation"
                  className="p-1.5 rounded-lg hover:bg-white/15 text-white/90 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                title="Close ECO NOVA"
                aria-label="Close ECO NOVA"
                className="p-1.5 rounded-lg hover:bg-white/15 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Auth Guard */}
          {!isAuthenticated ? (
            <div className="flex-1 p-6 flex flex-col items-center justify-center text-center gap-4 bg-[#F8FAFC]">
              <div className="w-12 h-12 rounded-full bg-emerald-100 text-[#1B4332] flex items-center justify-center">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#0F172A]">
                  Sign in to chat with ECO NOVA
                </h3>
                <p className="text-xs text-[#475569] mt-1">
                  ECO NOVA uses your live tracking IDs, nearby Bhimavaram stops, and impact data to answer questions in English or Telugu.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  openAuthView('login');
                }}
                className="px-4 py-2 rounded-lg bg-[#1B4332] text-white text-xs font-semibold hover:bg-[#143326] cursor-pointer"
              >
                Sign In to Continue
              </button>
            </div>
          ) : (
            <>
              {/* Messages body */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F8FAFC]">
                {messages.length === 0 ? (
                  <div className="space-y-4">
                    <div className="bg-white border border-[#E2E8F0] rounded-xl p-3.5 text-xs text-[#334155] leading-relaxed">
                      <p className="font-semibold text-[#1B4332] mb-1">
                        {locale === 'te'
                          ? 'నమస్కారం! నేను ECO NOVA.'
                          : 'Hello! I am ECO NOVA.'}
                      </p>
                      <p>
                        {locale === 'te'
                          ? 'లైవ్ ట్రాకింగ్ IDలు, సమీప NGOలు, బయోగ్యాస్ ప్లాంట్లు, మరియు ఆహార ఆదా వివరాల గురించి తెలుగు లేదా ఇంగ్లీష్‌లో అడగండి.'
                          : 'Ask me about live tracking IDs, nearby NGOs, closest biogas plants, safe-duration urgency, or meals saved — in English or Telugu (తెలుగు).'}
                      </p>
                    </div>

                    <div className="space-y-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                        {locale === 'te' ? 'త్వరిత ప్రశ్నలు' : 'Quick Prompts'}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {quickPrompts.map((prompt) => (
                          <button
                            key={prompt}
                            type="button"
                            onClick={() => void sendMessage(prompt)}
                            className="text-left text-xs px-2.5 py-1.5 rounded-lg bg-white border border-[#CBD5E1] text-[#0F172A] hover:border-[#1B4332] hover:bg-emerald-50/60 transition-colors cursor-pointer"
                          >
                            {prompt}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isUser = msg.role === 'user';
                    const trackingIds = !isUser ? extractTrackingIds(msg.content) : [];
                    const msgKey = msg.id ?? `${msg.role}-${msg.createdAt ?? ''}`;
                    return (
                      <div
                        key={msgKey}
                        className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                            isUser
                              ? 'bg-[#1B4332] text-white rounded-br-sm'
                              : 'bg-white border border-[#E2E8F0] text-[#0F172A] rounded-bl-sm shadow-xs'
                          }`}
                        >
                          {!isUser && msg.content === '' && isStreaming ? (
                            <div className="flex items-center gap-1.5 py-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#1B4332] animate-bounce" />
                              <span className="w-1.5 h-1.5 rounded-full bg-[#1B4332] animate-bounce [animation-delay:120ms]" />
                              <span className="w-1.5 h-1.5 rounded-full bg-[#1B4332] animate-bounce [animation-delay:240ms]" />
                              <span className="text-[11px] text-[#64748B] ml-1">ECO NOVA is thinking…</span>
                            </div>
                          ) : (
                            msg.content
                          )}
                        </div>

                        {!isUser && msg.content && (
                          <div className="mt-1 flex flex-wrap items-center gap-2 px-1">
                            <button
                              type="button"
                              onClick={() => void handleCopy(msgKey, msg.content)}
                              className="inline-flex items-center gap-1 text-[10px] text-[#64748B] hover:text-[#1B4332] cursor-pointer"
                            >
                              {copiedId === msgKey ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-700" />
                                  <span className="text-emerald-700">Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>

                            {trackingIds.map((tid) => (
                              <button
                                key={tid}
                                type="button"
                                onClick={() => {
                                  onOpenTracking(tid);
                                  setIsOpen(false);
                                }}
                                className="text-[10px] font-semibold text-[#1B4332] bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5 hover:bg-emerald-100 cursor-pointer"
                              >
                                View {tid}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}

                {errorText && (
                  <div
                    role="alert"
                    className="bg-red-50 border border-red-200 rounded-xl p-3 text-xs text-red-800 space-y-2"
                  >
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-medium">{errorText}</p>
                        {errorText.toLowerCase().includes('api key') && (
                          <p className="text-[11px] text-red-700 mt-1">
                            Configure your server AI key in Settings &gt; Secrets to enable live ECO NOVA replies.
                          </p>
                        )}
                      </div>
                    </div>
                    {lastFailedPrompt && (
                      <button
                        type="button"
                        onClick={() => void sendMessage(lastFailedPrompt)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-900 underline cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Retry</span>
                      </button>
                    )}
                  </div>
                )}

                <div ref={endRef} />
              </div>

              {/* Footer disclaimer & input */}
              <div className="border-t border-[#E2E8F0] bg-white p-3 space-y-2">
                <p className="text-[10px] text-[#64748B] text-center">
                  AI suggestion — please verify before confirming handoff.
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendMessage(inputValue);
                  }}
                  className="flex items-end gap-2"
                >
                  <div className="flex-1 relative">
                    <textarea
                      ref={inputRef}
                      rows={1}
                      maxLength={MAX_MESSAGE_CHARS}
                      value={inputValue}
                      onChange={(e) => setInputValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void sendMessage(inputValue);
                        }
                      }}
                      placeholder={
                        locale === 'te'
                          ? 'ECO NOVA ను అడగండి...'
                          : 'Ask ECO NOVA in English or Telugu...'
                      }
                      className="w-full resize-none rounded-xl border border-[#CBD5E1] px-3 py-2 text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#1B4332]/30 focus:border-[#1B4332] max-h-24"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isStreaming || !inputValue.trim()}
                    aria-label="Send message to ECO NOVA"
                    className="p-2.5 rounded-xl bg-[#1B4332] text-white hover:bg-[#143326] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
                <div className="flex items-center justify-between text-[10px] text-[#94A3B8] px-1">
                  <span>Role: {role}</span>
                  {onOpenComplaints && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsOpen(false);
                        onOpenComplaints();
                      }}
                      className="text-[#D97706] hover:underline font-medium cursor-pointer"
                    >
                      Report Missed Pickup
                    </button>
                  )}
                  <span className={remainingChars < 100 ? 'text-amber-700 font-medium' : ''}>
                    {remainingChars} chars left
                  </span>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
