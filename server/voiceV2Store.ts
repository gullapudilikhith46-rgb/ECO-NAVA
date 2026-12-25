/**
 * ECONOVA Multilingual AI Voice Calling Module (v2) — Persistent Server Store & Guardrail Engine
 *
 * - Strictly enforces zero thermal / numeric reading fields (duration-based classes only).
 * - Never simulates live PSTN calls or exposes server-side secrets.
 * - Persists ai_calls, call_transcripts_summaries, callback_tickets, voice_feedback,
 *   draft_donations, and system_settings atomically in .data/voice-v2-state.json.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  VOICE_V2_LANGUAGES,
  VOICE_V2_STORAGE_META,
  type CallbackTicketStatus,
  type CallbackTicketV2,
  type CallTranscriptSummary,
  type MatchedCallerProfile,
  type ParsedVoiceIntake,
  type VoiceDraftDonation,
  type VoiceFeedbackRecord,
  type VoiceLanguageAccuracyPoint,
  type VoiceScenario,
  type VoiceSystemSettings,
  type VoiceV2CallMode,
  type VoiceV2CallRecord,
  type VoiceV2CallStatus,
  type VoiceV2ConfirmationStatus,
  type VoiceV2DashboardSnapshot,
  type VoiceV2Lang,
  type VoiceV2Priority,
  type VoiceV2ProviderStatus,
  type VoiceV2RecordingMode,
  type VoiceV2StorageClass,
} from '../src/types/voiceV2.ts';

interface VoiceV2PersistedState {
  settings: VoiceSystemSettings;
  aiCalls: VoiceV2CallRecord[];
  transcripts: CallTranscriptSummary[];
  callbacks: CallbackTicketV2[];
  drafts: VoiceDraftDonation[];
  feedback: VoiceFeedbackRecord[];
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const DATA_FILE = path.resolve(DATA_DIR, 'voice-v2-state.json');

if (!DATA_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid voice v2 storage path configuration.');
}

const THERMAL_TRANSCRIPT_PATTERN =
  /\b(thermometer|celsius|fahrenheit|degrees|deg\.?|kelvin|cold[\s-]?chain|refrigerat\w*|sensor reading)\b|°\s*[cfk]|\b\d{1,3}\s*°|\b\d{1,3}\s*(?:deg|celsius|fahrenheit)\b|\btemp(?:erature)?\b/i;

const CRITICAL_KEYWORDS: { term: string; lang: VoiceV2Lang | 'any' }[] = [
  { term: 'spoil', lang: 'en' },
  { term: 'spoiled', lang: 'en' },
  { term: 'rotten', lang: 'en' },
  { term: 'poison', lang: 'en' },
  { term: 'illness', lang: 'en' },
  { term: 'sick', lang: 'en' },
  { term: 'vomit', lang: 'en' },
  { term: 'accident', lang: 'en' },
  { term: 'crash', lang: 'en' },
  { term: 'injury', lang: 'en' },
  { term: 'emergency', lang: 'en' },
  { term: 'road trouble', lang: 'en' },
  { term: 'bad smell', lang: 'en' },
  { term: 'fire', lang: 'en' },
  { term: 'చెడిపోయింది', lang: 'te' },
  { term: 'చెడి', lang: 'te' },
  { term: 'ప్రమాదం', lang: 'te' },
  { term: 'అనారోగ్యం', lang: 'te' },
  { term: 'విషం', lang: 'te' },
  { term: 'దుర్వాసన', lang: 'te' },
  { term: 'खराब', lang: 'hi' },
  { term: 'सड़ा', lang: 'hi' },
  { term: 'दुर्घटना', lang: 'hi' },
  { term: 'एक्सीडेंट', lang: 'hi' },
  { term: 'बीमार', lang: 'hi' },
  { term: 'फूड पॉइजनिंग', lang: 'hi' },
  { term: 'जहर', lang: 'hi' },
  { term: 'बदबू', lang: 'hi' },
  { term: 'கெட்டுவிட்டது', lang: 'ta' },
  { term: 'விபத்து', lang: 'ta' },
  { term: 'நோய்', lang: 'ta' },
  { term: 'விஷம்', lang: 'ta' },
  { term: 'துர்நாற்றம்', lang: 'ta' },
  { term: 'ಹಾಳಾಗಿದೆ', lang: 'kn' },
  { term: 'ಅಪಘಾತ', lang: 'kn' },
  { term: 'ಅನಾರೋಗ್ಯ', lang: 'kn' },
  { term: 'ವಿಷ', lang: 'kn' },
  { term: 'ದುರ್ವಾಸನೆ', lang: 'kn' },
];

const DEFAULT_SUPPORT_PHONE = '+91 9059242364';

const DEFAULT_SETTINGS: VoiceSystemSettings = {
  voiceMaxDurationSec: 240,
  voiceDailyOutboundCap: 100,
  voiceMonthlyMinuteBudget: 600,
  voiceRecordingMode: 'transcript_only',
  budgetAlertPercent: 80,
  supportPhoneNumber: DEFAULT_SUPPORT_PHONE,
  updatedAt: new Date().toISOString(),
};

export function normalizeSupportPhone(raw?: string): {
  formatted: string;
  displayLocal: string;
  e164Compact: string;
  waDigits: string;
  telHref: string;
  whatsappHref: string;
} {
  const digits = String(raw ?? DEFAULT_SUPPORT_PHONE).replace(/\D/g, '');
  const safeDigits = digits.length >= 10 && digits.length <= 15 ? digits : '919059242364';
  const waDigits = safeDigits.length === 10 ? `91${safeDigits}` : safeDigits;
  const displayLocal = safeDigits.length > 10 ? safeDigits.slice(-10) : safeDigits;
  const formatted = waDigits.startsWith('91') && waDigits.length === 12 ? `+91 ${waDigits.slice(2)}` : `+${waDigits}`;
  const e164Compact = `+${waDigits}`;
  return {
    formatted,
    displayLocal,
    e164Compact,
    waDigits,
    telHref: `tel:${e164Compact}`,
    whatsappHref: `https://wa.me/${waDigits}`,
  };
}

function genId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

export function maskPhoneNumber(raw: string | undefined): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length >= 4) return `••••••${digits.slice(-4)}`;
  return '••••••';
}

export function normalizeLast10Digits(raw: string | undefined): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export function detectSpokenLanguage(text: string, hint?: VoiceV2Lang): VoiceV2Lang {
  if (/[\u0C00-\u0C7F]/.test(text)) return 'te';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta';
  if (/[\u0C80-\u0CFF]/.test(text)) return 'kn';
  if (hint && hint in VOICE_V2_LANGUAGES) return hint;
  return 'en';
}

export function detectCriticalKeywords(text: string): string[] {
  const lower = text.toLowerCase();
  const hits: string[] = [];
  for (const item of CRITICAL_KEYWORDS) {
    if (lower.includes(item.term.toLowerCase()) || text.includes(item.term)) {
      if (!hits.includes(item.term)) hits.push(item.term);
    }
  }
  return hits;
}

export function buildReadBackPrompt(params: {
  lang: VoiceV2Lang;
  foodCategory: string;
  approxKg: number;
  storageClass: VoiceV2StorageClass;
  pickupWindow: string;
  location: string;
  pathway: 'human_rescue' | 'biogas_compost';
}): string {
  const storageLabel = VOICE_V2_STORAGE_META[params.storageClass].label;
  const route = params.pathway === 'biogas_compost' ? 'biogas diversion' : 'food rescue pickup';
  switch (params.lang) {
    case 'te':
      return `దయచేసి నిర్ధారించండి: ${params.location} నుండి ${params.approxKg} కేజీల ${params.foodCategory} (${storageLabel}), ${params.pickupWindow} లో ${route}. అవును అనండి లేదా 1 నొక్కండి.`;
    case 'hi':
      return `कृपया पुष्टि करें: ${params.location} से लगभग ${params.approxKg} किलो ${params.foodCategory} (${storageLabel}), ${params.pickupWindow} में पिकअप। हाँ कहें या 1 दबाएँ।`;
    case 'ta':
      return `தயவுசெய்து உறுதிப்படுத்தவும்: ${params.location} இல் சுமார் ${params.approxKg} கிலோ ${params.foodCategory} (${storageLabel}), ${params.pickupWindow} நேரம். ஆம் என கூறுங்கள் அல்லது 1 அழுத்தவும்.`;
    case 'kn':
      return `ದಯವಿಟ್ಟು ಖಚಿತಪಡಿಸಿ: ${params.location} ಇಂದ ಸುಮಾರು ${params.approxKg} ಕೆಜಿ ${params.foodCategory} (${storageLabel}), ${params.pickupWindow} ಸಮಯದಲ್ಲಿ. ಹೌದು ಎನ್ನಿ ಅಥವಾ 1 ಒತ್ತಿರಿ.`;
    default:
      return `Please confirm: approx. ${params.approxKg} kg of ${params.foodCategory} (${storageLabel}) at ${params.location}, window ${params.pickupWindow}, for ${route}. Say Yes or press 1.`;
  }
}

export function isConfirmationInput(text: string, lang: VoiceV2Lang): 'confirmed' | 'rejected' | 'pending' {
  const clean = text.trim().toLowerCase();
  if (!clean) return 'pending';
  const meta = VOICE_V2_LANGUAGES[lang];
  if (clean === '1' || meta.yesWords.some((w) => clean === w.toLowerCase() || clean.includes(w.toLowerCase()))) {
    if (!meta.noWords.some((w) => clean === w.toLowerCase())) return 'confirmed';
  }
  if (clean === '2' || meta.noWords.some((w) => clean === w.toLowerCase())) {
    return 'rejected';
  }
  return 'pending';
}

export function parseMultilingualIntakeTranscript(input: {
  transcript: string;
  languageHint?: VoiceV2Lang;
  callerName?: string;
  callerPhone?: string;
  savedLocation?: string;
  storageOverride?: VoiceV2StorageClass;
}): ParsedVoiceIntake {
  const raw = input.transcript.trim();
  const language = detectSpokenLanguage(raw, input.languageHint);

  // Strict zero-thermal rejection check
  const thermalMatch = raw.match(THERMAL_TRANSCRIPT_PATTERN);
  const rejectedThermalTerm = Boolean(thermalMatch);
  const thermalRejectionReason = thermalMatch
    ? `Blocked prohibited thermal phrase ("${thermalMatch[0]}"). EcoNova tracks category safe-duration windows only (Dry / Ambient / Chilled / Frozen).`
    : undefined;

  // Critical escalation keywords across EN/TE/HI/TA/KN
  const escalationKeywords = detectCriticalKeywords(raw);
  const criticalDetected = escalationKeywords.length > 0;

  const lower = raw.toLowerCase();

  // Pathway detection
  const biogasHint =
    /biogas|organic waste|peels|compost|expired|waste|బయోగ్యాస్|వ్యర్థాలు|बायोगैस|कचरा|பயோகேஸ்|கழிவு|ಬಯೋಗ್ಯಾಸ್|ತ್ಯಾಜ್ಯ/i.test(
      raw
    );
  const pathway: 'human_rescue' | 'biogas_compost' = biogasHint ? 'biogas_compost' : 'human_rescue';

  // Weight / meal count extraction
  const kgMatch = raw.match(/(\d+(?:\.\d+)?)\s*(?:kg|kilo|kilogram|కేజీ|కిలో|किलो|கிலோ|ಕೆಜಿ)/i);
  const mealsMatch = raw.match(/(\d{1,4})\s*(?:meals?|plates?|packs?|boxes?|భోజన|ప్యాక్|भोजन|प्लेट|உணவு|பொட்டல|ಊಟ|ಪ್ಯಾಕ್)/i);
  const fallbackNum = raw.match(/\b(\d{1,4})\b/);

  let approxKg = 10;
  let estimatedMeals = pathway === 'biogas_compost' ? 0 : 30;
  if (kgMatch) {
    approxKg = Math.max(0.5, Math.min(2000, Number(kgMatch[1])));
    estimatedMeals = pathway === 'biogas_compost' ? 0 : Math.round(approxKg * 3);
  } else if (mealsMatch) {
    estimatedMeals = pathway === 'biogas_compost' ? 0 : Math.max(1, Math.min(5000, Number(mealsMatch[1])));
    approxKg = Math.max(1, Number((estimatedMeals / 3).toFixed(1)));
  } else if (fallbackNum) {
    const n = Number(fallbackNum[1]);
    if (n > 0 && n <= 2000) {
      approxKg = Math.max(1, Number((n / 3).toFixed(1)));
      estimatedMeals = pathway === 'biogas_compost' ? 0 : n;
    }
  }

  // Storage duration category inference (strictly no thermal fields)
  let storageClass: VoiceV2StorageClass = input.storageOverride ?? 'ambient';
  if (!input.storageOverride) {
    if (/frozen|freeze|deep.?freeze|ఫ్రోజెన్|फ़्रोज़न|உறைந்த|ಫ್ರೋಜನ್/i.test(raw)) storageClass = 'frozen';
    else if (/chill|cool|curd|milk|dairy|చిల్|चिल|குளிர்|ಚಿಲ್/i.test(raw)) storageClass = 'chilled';
    else if (/dry|bread|biscuit|grain|rice bag|packed dry|పొడి|सूखा|உலர்|ಒಣ/i.test(raw)) storageClass = 'dry';
    else storageClass = 'ambient';
  }

  // Pickup window extraction
  const windowMatch = raw.match(
    /(?:before|by|within|between|at)\s+([0-9]{1,2}(?::[0-9]{2})?\s*(?:am|pm)?(?:\s*-\s*[0-9]{1,2}(?::[0-9]{2})?\s*(?:am|pm)?)?)/i
  );
  const pickupWindow = windowMatch
    ? `By ${windowMatch[1].trim()}`
    : /urgent|now|immediate|అత్యవసర|तुरंत|அவசர|ತುರ್ತು/i.test(raw)
    ? 'Within 90 mins (Urgent)'
    : 'Next available 2-hr window';

  // Location extraction
  const atMatch = raw.match(/(?:at|from|in|near)\s+([A-Za-z0-9 ,'-]{3,48})/i);
  const location =
    input.savedLocation?.trim() ||
    (atMatch ? atMatch[1].replace(/[.,;]+$/, '').trim() : '') ||
    'Bhimavaram Central';

  // Food category summary
  let foodCategory = pathway === 'biogas_compost' ? 'Organic Kitchen Waste' : 'Prepared Veg Meals';
  if (/biryani|pulao|rice|బిర్యానీ|పులావ్|బొజన|बिरयानी|चावल|பிரியாணி|ಬಿರಿಯಾನಿ|ಅನ್ನ/i.test(lower + raw)) {
    foodCategory = 'Cooked Rice / Biryani Trays';
  } else if (/bread|bakery|bun|cake|బేకరీ|ब्रेड|ரொட்டி|ಬ್ರೆಡ್/i.test(lower + raw)) {
    foodCategory = 'Bakery & Bread Surplus';
  } else if (/fruit|veg|produce|peels|కూరగాయ|सब्जी|காய்கறி|ತರಕಾರಿ/i.test(lower + raw)) {
    foodCategory = pathway === 'biogas_compost' ? 'Vegetable Peels & Trimmings' : 'Fresh Produce';
  } else if (/curry|dal|sambar|కూర|दाल|சாம்பார்|ಸಾರು/i.test(lower + raw)) {
    foodCategory = 'Cooked Curry & Lentil Trays';
  } else if (pathway === 'biogas_compost') {
    foodCategory = 'Organic Kitchen Waste';
  }

  const callerName = input.callerName?.trim() || 'Voice Caller';
  const dayKey = new Date().toISOString().slice(0, 10);
  const phoneKey = normalizeLast10Digits(input.callerPhone) || 'anon';
  const dedupeKey = crypto
    .createHash('sha256')
    .update(`${phoneKey}|${foodCategory}|${Math.round(approxKg)}|${storageClass}|${dayKey}|${pathway}`)
    .digest('hex')
    .slice(0, 16);

  const readBackPrompt = buildReadBackPrompt({
    lang: language,
    foodCategory,
    approxKg,
    storageClass,
    pickupWindow,
    location,
    pathway,
  });

  return {
    language,
    callerName,
    location,
    foodCategory,
    pathway,
    approxKg,
    estimatedMeals,
    storageClass,
    pickupWindow,
    readBackPrompt,
    criticalDetected,
    escalationKeywords,
    rejectedThermalTerm,
    thermalRejectionReason,
    dedupeKey,
  };
}

function loadState(): VoiceV2PersistedState {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) as Partial<VoiceV2PersistedState>;
      return {
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
        aiCalls: Array.isArray(parsed.aiCalls) ? parsed.aiCalls : [],
        transcripts: Array.isArray(parsed.transcripts) ? parsed.transcripts : [],
        callbacks: Array.isArray(parsed.callbacks) ? parsed.callbacks : [],
        drafts: Array.isArray(parsed.drafts) ? parsed.drafts : [],
        feedback: Array.isArray(parsed.feedback) ? parsed.feedback : [],
      };
    }
  } catch {
    // Recreate clean state below
  }
  const initial: VoiceV2PersistedState = {
    settings: { ...DEFAULT_SETTINGS },
    aiCalls: [],
    transcripts: [],
    callbacks: [],
    drafts: [],
    feedback: [],
  };
  saveState(initial);
  return initial;
}

function saveState(next: VoiceV2PersistedState): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${DATA_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
    fs.renameSync(tmp, DATA_FILE);
  } catch {
    // Read-only filesystem safe fallback
  }
}

let state: VoiceV2PersistedState = loadState();

function persist(): void {
  saveState(state);
}

export const voiceV2Store = {
  getSettings(): VoiceSystemSettings {
    return { ...state.settings };
  },

  updateSettings(
    patch: Partial<
      Pick<
        VoiceSystemSettings,
        | 'voiceMaxDurationSec'
        | 'voiceDailyOutboundCap'
        | 'voiceMonthlyMinuteBudget'
        | 'voiceRecordingMode'
        | 'budgetAlertPercent'
        | 'supportPhoneNumber'
      >
    >,
    updatedBy: string
  ): VoiceSystemSettings {
    const allowedModes: VoiceV2RecordingMode[] = ['full', 'transcript_only', 'off'];
    const rawPhone = patch.supportPhoneNumber !== undefined ? String(patch.supportPhoneNumber).trim() : undefined;
    const cleanedPhoneDigits = rawPhone !== undefined ? rawPhone.replace(/\D/g, '') : '';
    const nextPhone =
      rawPhone !== undefined && cleanedPhoneDigits.length >= 10 && cleanedPhoneDigits.length <= 15
        ? normalizeSupportPhone(rawPhone).formatted
        : state.settings.supportPhoneNumber || DEFAULT_SUPPORT_PHONE;

    const next: VoiceSystemSettings = {
      voiceMaxDurationSec:
        patch.voiceMaxDurationSec !== undefined
          ? Math.max(30, Math.min(900, Math.round(Number(patch.voiceMaxDurationSec) || 240)))
          : state.settings.voiceMaxDurationSec,
      voiceDailyOutboundCap:
        patch.voiceDailyOutboundCap !== undefined
          ? Math.max(0, Math.min(5000, Math.round(Number(patch.voiceDailyOutboundCap) || 100)))
          : state.settings.voiceDailyOutboundCap,
      voiceMonthlyMinuteBudget:
        patch.voiceMonthlyMinuteBudget !== undefined
          ? Math.max(10, Math.min(100000, Math.round(Number(patch.voiceMonthlyMinuteBudget) || 600)))
          : state.settings.voiceMonthlyMinuteBudget,
      voiceRecordingMode:
        patch.voiceRecordingMode && allowedModes.includes(patch.voiceRecordingMode)
          ? patch.voiceRecordingMode
          : state.settings.voiceRecordingMode,
      budgetAlertPercent:
        patch.budgetAlertPercent !== undefined
          ? Math.max(20, Math.min(100, Math.round(Number(patch.budgetAlertPercent) || 80)))
          : state.settings.budgetAlertPercent,
      supportPhoneNumber: nextPhone,
      updatedAt: new Date().toISOString(),
      updatedBy,
    };
    state.settings = next;
    persist();
    return { ...next };
  },

  getProviderStatus(): VoiceV2ProviderStatus {
    const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
    const exotelConfigured = Boolean(
      process.env.EXOTEL_SID?.trim() &&
        process.env.EXOTEL_API_KEY?.trim() &&
        process.env.EXOTEL_API_TOKEN?.trim() &&
        process.env.EXOTEL_SUBDOMAIN?.trim() &&
        process.env.EXOTEL_CALLER_ID?.trim()
    );
    const twilioConfigured = Boolean(
      process.env.TWILIO_ACCOUNT_SID?.trim() &&
        process.env.TWILIO_AUTH_TOKEN?.trim() &&
        process.env.TWILIO_FROM_NUMBER?.trim()
    );
    const bolnaConfigured = Boolean(process.env.BOLNA_API_KEY?.trim() && process.env.BOLNA_CALLER_ID?.trim());
    const smsFallbackConfigured = Boolean(process.env.SMS_API_KEY?.trim() || exotelConfigured || twilioConfigured);
    const support = normalizeSupportPhone(state.settings.supportPhoneNumber || DEFAULT_SUPPORT_PHONE);

    const telephonyConfigured = exotelConfigured || twilioConfigured || bolnaConfigured;
    const outboundProvider: VoiceV2ProviderStatus['outboundProvider'] = exotelConfigured
      ? 'exotel'
      : twilioConfigured
      ? 'twilio'
      : bolnaConfigured
      ? 'bolna'
      : 'none';

    const todayKey = new Date().toISOString().slice(0, 10);
    const monthKey = todayKey.slice(0, 7);
    const liveCalls = state.aiCalls.filter((c) => c.callMode === 'live');
    const outboundCallsToday = liveCalls.filter(
      (c) => c.direction === 'outbound' && c.createdAt.startsWith(todayKey)
    ).length;
    const secondsThisMonth = liveCalls
      .filter((c) => c.createdAt.startsWith(monthKey))
      .reduce((sum, c) => sum + Math.max(0, c.durationSec), 0);
    const minutesThisMonth = Number((secondsThisMonth / 60).toFixed(1));
    const budgetUsedPercent =
      state.settings.voiceMonthlyMinuteBudget > 0
        ? Math.min(100, Math.round((minutesThisMonth / state.settings.voiceMonthlyMinuteBudget) * 100))
        : 0;

    return {
      geminiConfigured,
      telephonyConfigured,
      outboundProvider,
      smsFallbackConfigured,
      overallStatusLabel:
        geminiConfigured && telephonyConfigured
          ? `In-Browser Voice & Outbound AI Configured (${support.formatted})`
          : `In-Browser Voice / Direct Call Fallback Active (${support.formatted}) — Outbound AI Calls Require Telephony API Key`,
      outboundStatusLabel: telephonyConfigured
        ? `Configured (${outboundProvider.toUpperCase()})`
        : `Direct Call Fallback Active (${support.formatted}) — Requires Telephony API Key`,
      supportPhoneNumber: support.formatted,
      supportPhoneDisplay: support.displayLocal,
      supportTelHref: support.telHref,
      supportWhatsappHref: support.whatsappHref,
      providers: [
        {
          id: 'gemini',
          label: 'Gemini Multilingual Voice AI',
          configured: geminiConfigured,
          statusLabel: geminiConfigured ? 'Configured' : 'Requires Voice/Telephony API Key — Fallback Form Active',
        },
        {
          id: 'exotel',
          label: 'Exotel PSTN Telephony',
          configured: exotelConfigured,
          statusLabel: exotelConfigured ? 'Configured' : 'Requires API Key — Fallback Active',
        },
        {
          id: 'twilio',
          label: 'Twilio Voice Telephony',
          configured: twilioConfigured,
          statusLabel: twilioConfigured ? 'Configured' : 'Requires API Key — Fallback Active',
        },
        {
          id: 'bolna',
          label: 'Bolna AI Voice Telephony',
          configured: bolnaConfigured,
          statusLabel: bolnaConfigured ? 'Configured' : 'Requires API Key — Fallback Active',
        },
        {
          id: 'sms',
          label: 'SMS / Fallback Callback Alert',
          configured: smsFallbackConfigured,
          statusLabel: smsFallbackConfigured ? 'Configured' : 'Requires API Key — Fallback Active',
        },
      ],
      usage: {
        outboundCallsToday,
        dailyOutboundCap: state.settings.voiceDailyOutboundCap,
        minutesThisMonth,
        monthlyMinuteBudget: state.settings.voiceMonthlyMinuteBudget,
        budgetUsedPercent,
        budgetAlertActive: budgetUsedPercent >= state.settings.budgetAlertPercent,
        dailyCapReached: outboundCallsToday >= state.settings.voiceDailyOutboundCap,
      },
    };
  },

  recordCall(input: {
    status: VoiceV2CallStatus;
    callerName: string;
    callerPhone?: string;
    matchedProfile?: MatchedCallerProfile | null;
    language: VoiceV2Lang;
    direction: 'inbound' | 'outbound';
    scenario: VoiceScenario;
    durationSec: number;
    priority: VoiceV2Priority;
    consentGiven: boolean;
    confirmationStatus: VoiceV2ConfirmationStatus;
    callMode: VoiceV2CallMode;
    summary: string;
    errorCode?: string;
    escalationKeywords?: string[];
    linkedRecordType?: VoiceV2CallRecord['linkedRecordType'];
    linkedRecordId?: string;
    dtmfDigits?: string[];
    transcriptText?: string;
    readBackPrompt?: string;
    confirmedBy?: 'verbal' | 'dtmf' | 'none';
  }): { call: VoiceV2CallRecord; transcript?: CallTranscriptSummary; callbackTicket?: CallbackTicketV2 } {
    const now = new Date().toISOString();
    const masked = input.matchedProfile?.phoneMasked ?? maskPhoneNumber(input.callerPhone);
    const recordingMode = state.settings.voiceRecordingMode;
    const callId = genId('VCALL2');

    const cappedDuration = Math.max(0, Math.min(state.settings.voiceMaxDurationSec, Math.round(input.durationSec || 0)));

    const call: VoiceV2CallRecord = {
      id: callId,
      status: input.status,
      callerName: input.callerName.trim() || input.matchedProfile?.name || 'Anonymous Caller',
      callerPhoneMasked: masked,
      matchedProfileId: input.matchedProfile?.profileId,
      matchedProfileType: input.matchedProfile?.profileType,
      matchedProfileName: input.matchedProfile?.name,
      language: input.language,
      direction: input.direction,
      scenario: input.scenario,
      durationSec: cappedDuration,
      priority: input.priority,
      consentGiven: Boolean(input.consentGiven),
      recordingModeAtCall: recordingMode,
      confirmationStatus: input.confirmationStatus,
      callMode: input.callMode,
      summary: input.summary.trim().slice(0, 400),
      errorCode: input.errorCode,
      escalationKeywords: input.escalationKeywords?.length ? input.escalationKeywords : undefined,
      linkedRecordType: input.linkedRecordType ?? 'none',
      linkedRecordId: input.linkedRecordId,
      dtmfDigits: Array.isArray(input.dtmfDigits) ? input.dtmfDigits.slice(0, 32) : [],
      createdAt: now,
    };

    state.aiCalls.unshift(call);
    if (state.aiCalls.length > 500) state.aiCalls.length = 500;

    let transcript: CallTranscriptSummary | undefined;
    if (input.consentGiven && recordingMode !== 'off' && input.transcriptText?.trim()) {
      transcript = {
        id: genId('TRNS'),
        callId,
        language: input.language,
        transcriptText: input.transcriptText.trim().slice(0, 2000),
        summaryText: call.summary,
        readBackPrompt: input.readBackPrompt,
        confirmedBy: input.confirmedBy ?? 'none',
        createdAt: now,
      };
      state.transcripts.unshift(transcript);
      if (state.transcripts.length > 500) state.transcripts.length = 500;
    }

    let callbackTicket: CallbackTicketV2 | undefined;
    const needsCallback =
      input.status === 'Dropped' ||
      input.status === 'Failed' ||
      input.status === 'Escalated' ||
      input.status === 'Voicemail' ||
      input.status === 'Busy' ||
      input.status === 'NoAnswer' ||
      input.priority === 'critical';

    if (needsCallback && input.callMode === 'live') {
      callbackTicket = this.createCallbackTicket({
        callId,
        callerName: call.callerName,
        callerPhone: input.callerPhone,
        language: input.language,
        priority: input.priority,
        reason:
          input.priority === 'critical'
            ? `Critical safety/escalation keyword (${(input.escalationKeywords ?? []).join(', ')})`
            : input.status === 'Voicemail'
            ? 'Voicemail detected on outbound call — hung up cleanly'
            : input.status === 'Busy'
            ? 'Busy tone detected on outbound call'
            : input.status === 'NoAnswer'
            ? 'Unanswered outbound call'
            : input.status === 'Escalated'
            ? 'Caller requested human Admin escalation'
            : input.errorCode
            ? `Call ended (${input.status}): ${input.errorCode}`
            : `Auto callback queued for ${input.status} call`,
      });
      call.linkedRecordType = call.linkedRecordType === 'draft_donation' ? 'draft_donation' : 'callback_ticket';
      call.linkedRecordId = call.linkedRecordId ?? callbackTicket.id;
    }

    persist();
    return { call, transcript, callbackTicket };
  },

  createCallbackTicket(input: {
    callId?: string;
    callerName: string;
    callerPhone?: string;
    language: VoiceV2Lang;
    reason: string;
    priority: VoiceV2Priority;
  }): CallbackTicketV2 {
    const status = this.getProviderStatus();
    const now = new Date().toISOString();
    const ticket: CallbackTicketV2 = {
      id: genId('CBK2'),
      callId: input.callId,
      callerName: input.callerName.trim() || 'Caller',
      callerPhoneMasked: maskPhoneNumber(input.callerPhone),
      language: input.language,
      reason: input.reason.trim().slice(0, 260),
      priority: input.priority,
      status: 'Pending',
      smsFallbackStatus: status.smsFallbackConfigured
        ? `SMS fallback ready · Direct escalation: ${status.supportPhoneNumber}`
        : `Direct Call Fallback Active (${status.supportPhoneNumber}) — Requires API Key`,
      retryCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    state.callbacks.unshift(ticket);
    if (state.callbacks.length > 300) state.callbacks.length = 300;
    persist();
    return ticket;
  },

  updateCallbackTicket(
    id: string,
    patch: { status?: CallbackTicketStatus; notes?: string; incrementRetry?: boolean }
  ): CallbackTicketV2 | null {
    const ticket = state.callbacks.find((t) => t.id === id);
    if (!ticket) return null;
    if (patch.status && ['Pending', 'Retried', 'Resolved'].includes(patch.status)) {
      ticket.status = patch.status;
    }
    if (patch.incrementRetry) {
      ticket.retryCount += 1;
      ticket.status = 'Retried';
    }
    if (patch.notes !== undefined) {
      ticket.notes = patch.notes.trim().slice(0, 300);
    }
    ticket.updatedAt = new Date().toISOString();
    persist();
    return { ...ticket };
  },

  saveDraftDonation(input: {
    callId: string;
    parsed: ParsedVoiceIntake;
    callerPhone?: string;
    matchedProfile?: MatchedCallerProfile | null;
    confirmed: boolean;
    callMode: VoiceV2CallMode;
  }): { created: boolean; duplicate: boolean; draft: VoiceDraftDonation } {
    const existing = state.drafts.find(
      (d) => d.dedupeKey === input.parsed.dedupeKey && d.reviewStatus !== 'Rejected'
    );
    if (existing) {
      return { created: false, duplicate: true, draft: { ...existing } };
    }

    const draft: VoiceDraftDonation = {
      id: genId('DRFT'),
      callId: input.callId,
      dedupeKey: input.parsed.dedupeKey,
      callerName: input.parsed.callerName,
      callerPhoneMasked: input.matchedProfile?.phoneMasked ?? maskPhoneNumber(input.callerPhone),
      matchedProfileId: input.matchedProfile?.profileId,
      location: input.parsed.location,
      foodCategory: input.parsed.foodCategory,
      pathway: input.parsed.pathway,
      approxKg: input.parsed.approxKg,
      estimatedMeals: input.parsed.estimatedMeals,
      storageClass: input.parsed.storageClass,
      pickupWindow: input.parsed.pickupWindow,
      language: input.parsed.language,
      readBackSummary: input.parsed.readBackPrompt,
      confirmationStatus: input.confirmed ? 'confirmed' : 'pending_review',
      safetyNote:
        'Human review required before dispatch. AI voice cannot certify food safety independently. Tracked by storage duration only (no thermal fields).',
      reviewStatus: 'Needs Human Review',
      callMode: input.callMode,
      createdAt: new Date().toISOString(),
    };
    state.drafts.unshift(draft);
    if (state.drafts.length > 300) state.drafts.length = 300;
    persist();
    return { created: true, duplicate: false, draft };
  },

  reviewDraftDonation(
    id: string,
    decision: 'Approved' | 'Rejected',
    reviewedBy: string
  ): VoiceDraftDonation | null {
    const draft = state.drafts.find((d) => d.id === id);
    if (!draft) return null;
    draft.reviewStatus = decision;
    draft.reviewedAt = new Date().toISOString();
    draft.reviewedBy = reviewedBy;
    persist();
    return { ...draft };
  },

  recordFeedback(input: { callId: string; language: VoiceV2Lang; understoodBoolean: boolean }): VoiceFeedbackRecord {
    const entry: VoiceFeedbackRecord = {
      id: genId('VFB'),
      callId: input.callId.trim(),
      language: input.language,
      understoodBoolean: Boolean(input.understoodBoolean),
      createdAt: new Date().toISOString(),
    };
    state.feedback.unshift(entry);
    if (state.feedback.length > 1000) state.feedback.length = 1000;
    persist();
    return entry;
  },

  getAccuracyByLanguage(): VoiceLanguageAccuracyPoint[] {
    const langs: VoiceV2Lang[] = ['en', 'te', 'hi', 'ta', 'kn'];
    return langs.map((lang) => {
      const items = state.feedback.filter((f) => f.language === lang);
      const understoodCount = items.filter((f) => f.understoodBoolean).length;
      const accuracyPercent = items.length > 0 ? Math.round((understoodCount / items.length) * 100) : 0;
      return {
        language: lang,
        label: VOICE_V2_LANGUAGES[lang].englishName,
        totalFeedback: items.length,
        understoodCount,
        accuracyPercent,
      };
    });
  },

  getDashboardSnapshot(): VoiceV2DashboardSnapshot {
    return {
      status: this.getProviderStatus(),
      settings: this.getSettings(),
      calls: [...state.aiCalls],
      transcripts: [...state.transcripts],
      callbacks: [...state.callbacks],
      drafts: [...state.drafts],
      feedback: [...state.feedback],
      accuracyByLanguage: this.getAccuracyByLanguage(),
    };
  },

  /** Isolated reset helper used only by automated tests. */
  __resetForTest(): void {
    state = {
      settings: { ...DEFAULT_SETTINGS, updatedAt: new Date().toISOString() },
      aiCalls: [],
      transcripts: [],
      callbacks: [],
      drafts: [],
      feedback: [],
    };
    persist();
  },
};
