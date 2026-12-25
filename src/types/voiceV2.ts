/**
 * ECONOVA Multilingual AI Voice Calling Module (v2) — Shared Types
 * Strict Zero-Sensor Policy: storage classes are duration-based only (dry, ambient, chilled, frozen).
 */

export type VoiceV2Lang = 'en' | 'te' | 'hi' | 'ta' | 'kn';

export type VoiceV2StorageClass = 'dry' | 'ambient' | 'chilled' | 'frozen';

export type VoiceV2CallState =
  | 'Idle'
  | 'Connecting'
  | 'Connected'
  | 'Speaking'
  | 'Listening'
  | 'Ending'
  | 'Ended'
  | 'Failed';

export type VoiceV2CallStatus =
  | 'Completed'
  | 'Failed'
  | 'Escalated'
  | 'Dropped'
  | 'Voicemail'
  | 'Busy'
  | 'NoAnswer';

export type VoiceV2Priority = 'normal' | 'high' | 'critical';

export type VoiceV2RecordingMode = 'full' | 'transcript_only' | 'off';

export type VoiceV2CallMode = 'live' | 'sandbox_transcript_test';

export type VoiceV2ConfirmationStatus = 'pending' | 'confirmed' | 'rejected' | 'not_required';

export type CallbackTicketStatus = 'Pending' | 'Retried' | 'Resolved';

export type VoiceScenario =
  | 'urgent_intake'
  | 'pickup_reminder'
  | 'auto_escalation'
  | 'booking_status'
  | 'callback_rescue'
  | 'faq';

export interface VoiceV2StorageMeta {
  id: VoiceV2StorageClass;
  label: string;
  maxSafeHours: number;
  guidance: string;
}

export const VOICE_V2_STORAGE_META: Record<VoiceV2StorageClass, VoiceV2StorageMeta> = {
  dry: {
    id: 'dry',
    label: 'Dry Goods',
    maxSafeHours: 168,
    guidance: 'Sealed dry packaging on a clean, moisture-free shelf.',
  },
  ambient: {
    id: 'ambient',
    label: 'Ambient (Room-Safe)',
    maxSafeHours: 6,
    guidance: 'Covered food-grade containers handled hygienically within safe duration.',
  },
  chilled: {
    id: 'chilled',
    label: 'Chilled Storage',
    maxSafeHours: 24,
    guidance: 'Stored in dedicated chilled cabinet; tracked by safe duration only.',
  },
  frozen: {
    id: 'frozen',
    label: 'Frozen Storage',
    maxSafeHours: 72,
    guidance: 'Sealed deep-freeze packs; verify packaging integrity before handoff.',
  },
};

export interface VoiceV2LanguageMeta {
  code: VoiceV2Lang;
  nativeName: string;
  englishName: string;
  bcp47: string;
  yesWords: string[];
  noWords: string[];
}

export const VOICE_V2_LANGUAGES: Record<VoiceV2Lang, VoiceV2LanguageMeta> = {
  en: {
    code: 'en',
    nativeName: 'English',
    englishName: 'English',
    bcp47: 'en-IN',
    yesWords: ['yes', 'confirm', 'confirmed', 'correct', 'ok', 'okay', 'sure', 'proceed', '1'],
    noWords: ['no', 'cancel', 'wrong', 'change', 'retry', 'stop', '2'],
  },
  te: {
    code: 'te',
    nativeName: 'తెలుగు',
    englishName: 'Telugu',
    bcp47: 'te-IN',
    yesWords: ['అవును', 'సరే', 'నిర్ధారించు', 'yes', 'ok', '1'],
    noWords: ['కాదు', 'వద్దు', 'మార్చు', 'no', '2'],
  },
  hi: {
    code: 'hi',
    nativeName: 'हिन्दी',
    englishName: 'Hindi',
    bcp47: 'hi-IN',
    yesWords: ['हाँ', 'हां', 'जी', 'सही', 'ठीक', 'कन्फर्म', 'yes', 'ok', '1'],
    noWords: ['नहीं', 'नही', 'बदलें', 'रद्द', 'no', '2'],
  },
  ta: {
    code: 'ta',
    nativeName: 'தமிழ்',
    englishName: 'Tamil',
    bcp47: 'ta-IN',
    yesWords: ['ஆம்', 'சரி', 'உறுதி', 'yes', 'ok', '1'],
    noWords: ['இல்லை', 'வேண்டாம்', 'மாற்று', 'no', '2'],
  },
  kn: {
    code: 'kn',
    nativeName: 'ಕನ್ನಡ',
    englishName: 'Kannada',
    bcp47: 'kn-IN',
    yesWords: ['ಹೌದು', 'ಸರಿ', 'ಖಚಿತ', 'yes', 'ok', '1'],
    noWords: ['ಇಲ್ಲ', 'ಬೇಡ', 'ಬದಲಾಯಿಸಿ', 'no', '2'],
  },
};

export interface MatchedCallerProfile {
  profileId: string;
  profileType: 'donor' | 'ngo' | 'venue';
  name: string;
  phoneMasked: string;
  savedAddress: string;
  neighborhood: string;
  preferredLanguage: VoiceV2Lang;
}

export interface VoiceV2CallRecord {
  id: string;
  status: VoiceV2CallStatus;
  callerName: string;
  callerPhoneMasked: string;
  matchedProfileId?: string;
  matchedProfileType?: 'donor' | 'ngo' | 'venue';
  matchedProfileName?: string;
  language: VoiceV2Lang;
  direction: 'inbound' | 'outbound';
  scenario: VoiceScenario;
  durationSec: number;
  priority: VoiceV2Priority;
  consentGiven: boolean;
  recordingModeAtCall: VoiceV2RecordingMode;
  confirmationStatus: VoiceV2ConfirmationStatus;
  callMode: VoiceV2CallMode;
  summary: string;
  errorCode?: string;
  escalationKeywords?: string[];
  linkedRecordType?: 'draft_donation' | 'callback_ticket' | 'complaint' | 'booking' | 'none';
  linkedRecordId?: string;
  dtmfDigits: string[];
  createdAt: string;
}

export interface CallTranscriptSummary {
  id: string;
  callId: string;
  language: VoiceV2Lang;
  transcriptText: string;
  summaryText: string;
  readBackPrompt?: string;
  confirmedBy?: 'verbal' | 'dtmf' | 'none';
  createdAt: string;
}

export interface CallbackTicketV2 {
  id: string;
  callId?: string;
  callerName: string;
  callerPhoneMasked: string;
  language: VoiceV2Lang;
  reason: string;
  priority: VoiceV2Priority;
  status: CallbackTicketStatus;
  smsFallbackStatus: string;
  notes?: string;
  retryCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface VoiceFeedbackRecord {
  id: string;
  callId: string;
  language: VoiceV2Lang;
  understoodBoolean: boolean;
  createdAt: string;
}

export interface VoiceDraftDonation {
  id: string;
  callId: string;
  dedupeKey: string;
  callerName: string;
  callerPhoneMasked: string;
  matchedProfileId?: string;
  location: string;
  foodCategory: string;
  pathway: 'human_rescue' | 'biogas_compost';
  approxKg: number;
  estimatedMeals: number;
  storageClass: VoiceV2StorageClass;
  pickupWindow: string;
  language: VoiceV2Lang;
  readBackSummary: string;
  confirmationStatus: 'confirmed' | 'pending_review';
  safetyNote: string;
  reviewStatus: 'Needs Human Review' | 'Approved' | 'Rejected';
  callMode: VoiceV2CallMode;
  createdAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
}

export interface VoiceSystemSettings {
  voiceMaxDurationSec: number;
  voiceDailyOutboundCap: number;
  voiceMonthlyMinuteBudget: number;
  voiceRecordingMode: VoiceV2RecordingMode;
  budgetAlertPercent: number;
  supportPhoneNumber: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface VoiceV2ProviderStatus {
  geminiConfigured: boolean;
  telephonyConfigured: boolean;
  outboundProvider: 'exotel' | 'twilio' | 'bolna' | 'none';
  smsFallbackConfigured: boolean;
  overallStatusLabel: string;
  outboundStatusLabel: string;
  supportPhoneNumber: string;
  supportPhoneDisplay: string;
  supportTelHref: string;
  supportWhatsappHref: string;
  providers: {
    id: 'gemini' | 'exotel' | 'twilio' | 'bolna' | 'sms';
    label: string;
    configured: boolean;
    statusLabel: string;
  }[];
  usage: {
    outboundCallsToday: number;
    dailyOutboundCap: number;
    minutesThisMonth: number;
    monthlyMinuteBudget: number;
    budgetUsedPercent: number;
    budgetAlertActive: boolean;
    dailyCapReached: boolean;
  };
}

export interface VoiceLanguageAccuracyPoint {
  language: VoiceV2Lang;
  label: string;
  totalFeedback: number;
  understoodCount: number;
  accuracyPercent: number;
}

export interface ParsedVoiceIntake {
  language: VoiceV2Lang;
  callerName: string;
  location: string;
  foodCategory: string;
  pathway: 'human_rescue' | 'biogas_compost';
  approxKg: number;
  estimatedMeals: number;
  storageClass: VoiceV2StorageClass;
  pickupWindow: string;
  readBackPrompt: string;
  criticalDetected: boolean;
  escalationKeywords: string[];
  rejectedThermalTerm: boolean;
  thermalRejectionReason?: string;
  dedupeKey: string;
}

export interface VoiceV2DashboardSnapshot {
  status: VoiceV2ProviderStatus;
  settings: VoiceSystemSettings;
  calls: VoiceV2CallRecord[];
  transcripts: CallTranscriptSummary[];
  callbacks: CallbackTicketV2[];
  drafts: VoiceDraftDonation[];
  feedback: VoiceFeedbackRecord[];
  accuracyByLanguage: VoiceLanguageAccuracyPoint[];
}
