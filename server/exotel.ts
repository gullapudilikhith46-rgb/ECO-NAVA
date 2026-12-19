import crypto from 'node:crypto';
import { ApiValidationError } from './store.ts';
import type { VoiceCallType, VoiceLanguage, VoiceProviderStatus } from '../src/types/econova.ts';

export interface ExotelConfig {
  apiKey: string;
  apiToken: string;
  subdomain: string;
  sid: string;
  callerId: string;
  appUrl: string;
  webhookSecret: string;
  dltEntityId: string;
  allowRecording: boolean;
  quietStart: string;
  quietEnd: string;
}

export function getExotelConfig(): ExotelConfig {
  return {
    apiKey: process.env.EXOTEL_API_KEY?.trim() ?? '',
    apiToken: process.env.EXOTEL_API_TOKEN?.trim() ?? '',
    subdomain: (process.env.EXOTEL_SUBDOMAIN?.trim() || 'api.exotel.com').replace(/^https?:\/\//, ''),
    sid: process.env.EXOTEL_SID?.trim() ?? '',
    callerId: process.env.EXOTEL_CALLER_ID?.trim() ?? '',
    appUrl: process.env.EXOTEL_APP_URL?.trim() ?? '',
    webhookSecret: process.env.EXOTEL_WEBHOOK_SECRET?.trim() ?? '',
    dltEntityId: process.env.EXOTEL_DLT_ENTITY_ID?.trim() ?? '',
    allowRecording: String(process.env.EXOTEL_ALLOW_RECORDING ?? 'false').toLowerCase() === 'true',
    quietStart: process.env.VOICE_QUIET_HOURS_START?.trim() || '09:00',
    quietEnd: process.env.VOICE_QUIET_HOURS_END?.trim() || '21:00',
  };
}

export function isExotelConfigured(cfg: ExotelConfig = getExotelConfig()): boolean {
  return Boolean(cfg.apiKey && cfg.apiToken && cfg.sid && cfg.callerId && cfg.subdomain);
}

export const SUPPORTED_VOICE_LANGUAGES: {
  code: VoiceLanguage;
  label: string;
  nativeLabel: string;
  bcp47: string;
}[] = [
  { code: 'te', label: 'Telugu', nativeLabel: 'తెలుగు', bcp47: 'te-IN' },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी', bcp47: 'hi-IN' },
  { code: 'ta', label: 'Tamil', nativeLabel: 'தமிழ்', bcp47: 'ta-IN' },
  { code: 'kn', label: 'Kannada', nativeLabel: 'ಕನ್ನಡ', bcp47: 'kn-IN' },
  { code: 'en', label: 'English', nativeLabel: 'English', bcp47: 'en-IN' },
];

export function isSupportedVoiceLanguage(value: unknown): value is VoiceLanguage {
  return value === 'te' || value === 'hi' || value === 'ta' || value === 'kn' || value === 'en';
}

export function resolveVoiceLanguageOrFallback(raw: unknown): {
  language: VoiceLanguage;
  wasFallback: boolean;
  requested?: string;
} {
  if (typeof raw === 'string') {
    const clean = raw.trim().toLowerCase();
    if (isSupportedVoiceLanguage(clean)) {
      return { language: clean, wasFallback: false };
    }
    if (clean) {
      return { language: 'en', wasFallback: true, requested: clean.slice(0, 32) };
    }
  }
  return { language: 'en', wasFallback: false };
}

export function buildLanguageSelectionPrompt(requested?: string): string {
  const prefix = requested
    ? `Sorry, ${requested} is not currently available. `
    : 'Please choose your preferred language: ';
  return (
    `${prefix}` +
    'తెలుగు కోసం తెలుగు అని చెప్పండి (Telugu). ' +
    'हिन्दी के लिए हिन्दी बोलें (Hindi). ' +
    'தமிழுக்கு தமிழ் எனக் கூறவும் (Tamil). ' +
    'ಕನ್ನಡಕ್ಕಾಗಿ ಕನ್ನಡ ಎಂದು ಹೇಳಿ (Kannada). ' +
    'Or say English for English.'
  );
}

export function buildUnclearSpeechPrompt(language: VoiceLanguage): string {
  switch (language) {
    case 'te':
      return 'క్షమించండి, మీ మాట స్పష్టంగా వినిపించలేదు. దయచేసి మళ్లీ నెమ్మదిగా చెప్పగలరా?';
    case 'hi':
      return 'क्षमा करें, आपकी आवाज़ स्पष्ट नहीं सुनाई दी। कृपया दोबारा धीरे से बोलें।';
    case 'ta':
      return 'மன்னிக்கவும், நீங்கள் கூறியது தெளிவாகக் கேட்கவில்லை. தயவுசெய்து மீண்டும் மெதுவாகச் சொல்ல முடியுமா?';
    case 'kn':
      return 'ಕ್ಷಮಿಸಿ, ನಿಮ್ಮ ಮಾತು ಸ್ಪಷ್ಟವಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ನಿಧಾನವಾಗಿ ಹೇಳಬಹುದೇ?';
    default:
      return 'Sorry, I could not hear that clearly. Could you please repeat that slowly?';
  }
}

export function buildHumanEscalationPrompt(language: VoiceLanguage): string {
  switch (language) {
    case 'te':
      return 'క్షమించండి, నేను సరిగ్గా అర్థం చేసుకోలేకపోతున్నాను. మీకు సహాయం చేయడానికి మా హ్యూమన్ సపోర్ట్ బృందం త్వరలో సంప్రదిస్తుంది.';
    case 'hi':
      return 'क्षमा करें, मैं स्पष्ट रूप से समझ नहीं पा रहा हूँ। हमारी ह्यूमन सपोर्ट टीम जल्द ही आपसे संपर्क करेगी।';
    case 'ta':
      return 'மன்னிக்கவும், என்னால் தெளிவாகப் புரிந்துகொள்ள முடியவில்லை. எங்கள் மனித ஆதரவு குழு விரைவில் உங்களைத் தொடர்பு கொள்ளும்.';
    case 'kn':
      return 'ಕ್ಷಮಿಸಿ, ನನಗೆ ಸ್ಪಷ್ಟವಾಗಿ ಅರ್ಥವಾಗುತ್ತಿಲ್ಲ. ನಮ್ಮ ಮಾನವ ಬೆಂಬಲ ತಂಡವು ಶೀಘ್ರದಲ್ಲೇ ನಿಮ್ಮನ್ನು ಸಂಪರ್ಕಿಸುತ್ತದೆ.';
    default:
      return 'I apologize for the difficulty understanding. I am transferring this request to our human support team, who will follow up with you shortly.';
  }
}

export function getVoiceProviderStatus(): VoiceProviderStatus {
  const cfg = getExotelConfig();
  return {
    exotelConfigured: isExotelConfigured(cfg),
    geminiVoiceConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    webhookSecretConfigured: Boolean(cfg.webhookSecret),
    dltEntityIdConfigured: Boolean(cfg.dltEntityId),
    recordingEnabled: cfg.allowRecording,
    allowedCallingWindowIst: `${cfg.quietStart} – ${cfg.quietEnd} IST`,
    supportedLanguages: SUPPORTED_VOICE_LANGUAGES.map(({ code, label, nativeLabel }) => ({
      code,
      label,
      nativeLabel,
    })),
    complianceNotice:
      'Every call identifies the EcoNova AI Voice Assistant upfront in the customer’s preferred language (Telugu, Hindi, Tamil, Kannada, or English), supports mid-call language switching, respects TRAI/DLT consent and opt-out rules, calls only inside permitted hours, and never asks for passwords, OTPs, or bank card details.',
  };
}

const KNOWN_FAKE_PHONES = new Set([
  '0000000000',
  '1111111111',
  '2222222222',
  '3333333333',
  '4444444444',
  '5555555555',
  '6666666666',
  '7777777777',
  '8888888888',
  '9999999999',
  '1234567890',
  '0123456789',
  '9876543210',
]);

/**
 * Validates and normalizes real phone numbers to E.164 format (+91XXXXXXXXXX for Indian 10-digit numbers).
 * Rejects placeholder/fake sequences so EcoNova never places calls to synthetic numbers.
 */
export function normalizeAndValidatePhone(raw: string): { e164: string; masked: string; last4: string } {
  const cleaned = String(raw ?? '').replace(/[\s\-()]/g, '');
  if (!cleaned) {
    throw new ApiValidationError('A valid customer phone number is required for voice calls.', 400);
  }

  let digits = cleaned.startsWith('+') ? cleaned.slice(1) : cleaned;
  if (!/^\d+$/.test(digits)) {
    throw new ApiValidationError('Phone number must contain only digits and optional leading +.', 400);
  }

  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    digits = `91${digits}`;
  } else if (digits.length === 11 && digits.startsWith('0') && /^[6-9]/.test(digits[1])) {
    digits = `91${digits.slice(1)}`;
  }

  if (digits.length < 10 || digits.length > 15) {
    throw new ApiValidationError('Enter a valid E.164 phone number (e.g., +919876543210).', 400);
  }

  const tail10 = digits.slice(-10);
  if (KNOWN_FAKE_PHONES.has(tail10) || /^(\d)\1{9}$/.test(tail10)) {
    throw new ApiValidationError(
      'Placeholder or fake phone numbers are blocked. Provide a real verified mobile number.',
      400
    );
  }

  const last4 = digits.slice(-4);
  const masked = `+${digits.slice(0, Math.min(2, digits.length - 4))}${'*'.repeat(Math.max(4, digits.length - 6))}${last4}`;
  return { e164: `+${digits}`, masked, last4 };
}

function parseHhMm(value: string, fallbackMin: number): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return fallbackMin;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return fallbackMin;
  return h * 60 + m;
}

/**
 * Checks if current time in Asia/Kolkata (IST) falls within the permitted outbound calling window.
 */
export function isWithinAllowedCallingWindowIst(cfg: ExotelConfig = getExotelConfig()): boolean {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '12');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const currentMin = hour * 60 + minute;

  const startMin = parseHhMm(cfg.quietStart, 9 * 60);
  const endMin = parseHhMm(cfg.quietEnd, 21 * 60);
  return currentMin >= startMin && currentMin <= endMin;
}

/**
 * Compliant opening disclosure identifying the EcoNova AI Voice Assistant in Telugu, Hindi, Tamil, Kannada, or English.
 */
export function buildOpeningDisclosure(params: {
  language: VoiceLanguage;
  callType: VoiceCallType;
  customerName: string;
  bookingId?: string;
  pickupDate?: string;
  timeSlot?: string;
  driverName?: string;
  recordingAllowed: boolean;
}): string {
  const name = params.customerName || 'Customer';
  const recNote: Record<VoiceLanguage, string> = {
    en: params.recordingAllowed ? 'This call may be recorded for service quality.' : 'This call is not recorded.',
    te: params.recordingAllowed
      ? 'సేవా నాణ్యత కోసం ఈ కాల్ రికార్డ్ చేయబడవచ్చు.'
      : 'ఈ కాల్ రికార్డ్ చేయబడదు.',
    hi: params.recordingAllowed
      ? 'सेवा गुणवत्ता के लिए यह कॉल रिकॉर्ड की जा सकती है।'
      : 'यह कॉल रिकॉर्ड नहीं की जाएगी।',
    ta: params.recordingAllowed
      ? 'சேவைத் தரத்திற்காக இந்த அழைப்பு பதிவு செய்யப்படலாம்.'
      : 'இந்த அழைப்பு பதிவு செய்யப்படாது.',
    kn: params.recordingAllowed
      ? 'ಸೇವಾ ಗುಣಮಟ್ಟಕ್ಕಾಗಿ ಈ ಕರೆಯನ್ನು ರೆಕಾರ್ಡ್ ಮಾಡಬಹುದು.'
      : 'ಈ ಕರೆಯನ್ನು ರೆಕಾರ್ಡ್ ಮಾಡಲಾಗುವುದಿಲ್ಲ.',
  };

  const slotInfo = params.pickupDate && params.timeSlot ? `${params.pickupDate} (${params.timeSlot})` : 'your scheduled slot';
  const ref = params.bookingId ? ` ${params.bookingId}` : '';

  if (params.language === 'te') {
    const core =
      params.callType === 'booking-confirmation'
        ? `మీ పికప్ బుకింగ్${ref} తేదీ ${slotInfo} కోసం నమోదు చేయబడింది. మీరు అందుబాటులో ఉంటారా?`
        : params.callType === 'appointment-reminder'
        ? `ఇది మీ వ్యర్థాల సేకరణ బుకింగ్${ref} ${slotInfo} కోసం రిమైండర్ కాల్.`
        : params.callType === 'driver-approaching'
        ? `మీ సేకరణ డ్రైవర్ ${params.driverName || ''} త్వరలో మీ వద్దకు వస్తున్నారు.`
        : params.callType === 'missed-pickup'
        ? `మీ బుకింగ్${ref} కోసం పికప్ మిస్ అయినట్లు మాకు తెలిసింది. మళ్లీ షెడ్యూల్ చేయమంటారా?`
        : params.callType === 'satisfaction-survey'
        ? `మీ ఇటీవలి ఎకోనోవా సేవను 1 నుండి 5 వరకు ఎలా రేట్ చేస్తారు?`
        : params.callType === 'admin-test'
        ? 'ఇది అధికృత నిర్వాహక పరీక్ష కాల్.'
        : `మీ బుకింగ్${ref} కోసం రీషెడ్యూల్ సహాయం కోసం కాల్ చేస్తున్నాము.`;
    return `నమస్కారం ${name}! నేను ఎకోనోవా ఏఐ వాయిస్ అసిస్టెంట్ మాట్లాడుతున్నాను. ${recNote.te} ${core} మీరు ఎప్పుడైనా భాషను మార్చుకోవచ్చు లేదా కాల్ ఆపవచ్చు. మేము ఎప్పటికీ OTP లేదా పాస్‌వర్డ్ అడగము.`;
  }

  if (params.language === 'hi') {
    const core =
      params.callType === 'booking-confirmation'
        ? `आपकी पिकअप बुकिंग${ref} दिनांक ${slotInfo} के लिए दर्ज की गई है। क्या आप उपलब्ध रहेंगे?`
        : params.callType === 'appointment-reminder'
        ? `यह आपकी कचरा संग्रहण बुकिंग${ref} ${slotInfo} के लिए रिमाइंडर कॉल है।`
        : params.callType === 'driver-approaching'
        ? `आपके कलेक्शन ड्राइवर ${params.driverName || ''} जल्द ही पहुँचने वाले हैं।`
        : params.callType === 'missed-pickup'
        ? `हमें जानकारी मिली है कि आपकी बुकिंग${ref} का पिकअप छूट गया। क्या आप इसे दोबारा शेड्यूल करना चाहेंगे?`
        : params.callType === 'satisfaction-survey'
        ? `आप हमारी हालिया इकोनोवा सेवा को 1 से 5 के बीच कितनी रेटिंग देंगे?`
        : params.callType === 'admin-test'
        ? 'यह एक अधिकृत एडमिन परीक्षण कॉल है।'
        : `हम आपकी बुकिंग${ref} को रीशेड्यूल करने में मदद के लिए कॉल कर रहे हैं।`;
    return `नमस्ते ${name}! मैं इकोनोवा एआई वॉयस असिस्टेंट बोल रहा हूँ। ${recNote.hi} ${core} आप कभी भी भाषा बदल सकते हैं या ऑप्ट-आउट कर सकते हैं। हम कभी भी ओटीपी, पासवर्ड या बैंक विवरण नहीं मांगते।`;
  }

  if (params.language === 'ta') {
    const core =
      params.callType === 'booking-confirmation'
        ? `உங்கள் கழிவு சேகரிப்பு முன்பதிவு${ref} ${slotInfo} அன்று திட்டமிடப்பட்டுள்ளது. அந்த நேரத்தில் நீங்கள் கிடைப்பீர்களா?`
        : params.callType === 'appointment-reminder'
        ? `இது உங்கள் முன்பதிவு${ref} ${slotInfo} குறித்த நினைவூட்டல் அழைப்பு.`
        : params.callType === 'driver-approaching'
        ? `உங்கள் சேகரிப்பு ஓட்டுநர் ${params.driverName || ''} விரைவில் உங்கள் இடத்திற்கு வந்து கொண்டிருக்கிறார்.`
        : params.callType === 'missed-pickup'
        ? `உங்கள் முன்பதிவு${ref} சேகரிப்பு தவறியதாக அறிந்தோம். மீண்டும் நேரம் மாற்ற விரும்புகிறீர்களா?`
        : params.callType === 'satisfaction-survey'
        ? `சமீபத்திய ஈக்கோநோவா சேவையை 1 முதல் 5 வரை எவ்வாறு மதிப்பிடுவீர்கள்?`
        : params.callType === 'admin-test'
        ? 'இது அங்கீகரிக்கப்பட்ட நிர்வாகி சோதனை அழைப்பு.'
        : `உங்கள் முன்பதிவு${ref} நேரத்தை மாற்றுவது குறித்து உதவ அழைக்கிறோம்.`;
    return `வணக்கம் ${name}! நான் ஈக்கோநோவா ஏஐ குரல் உதவியாளர் பேசுகிறேன். ${recNote.ta} ${core} எப்போது வேண்டுமானாலும் மொழியை மாற்றலாம் அல்லது அழைப்பை நிறுத்தலாம். நாங்கள் ஒருபோதும் OTP அல்லது கடவுச்சொல்லைக் கேட்க மாட்டோம்.`;
  }

  if (params.language === 'kn') {
    const core =
      params.callType === 'booking-confirmation'
        ? `ನಿಮ್ಮ ಕಸ ಸಂಗ್ರಹಣೆ ಬುಕಿಂಗ್${ref} ದಿನಾಂಕ ${slotInfo} ಕ್ಕೆ ನಿಗದಿಯಾಗಿದೆ. ಆ ಸಮಯದಲ್ಲಿ ನೀವು ಲಭ್ಯವಿರುತ್ತೀರಾ?`
        : params.callType === 'appointment-reminder'
        ? `ಇದು ನಿಮ್ಮ ಬುಕಿಂಗ್${ref} ${slotInfo} ಕುರಿತು ನೆನಪಿಸುವ ಕರೆಯಾಗಿದೆ.`
        : params.callType === 'driver-approaching'
        ? `ನಿಮ್ಮ ಸಂಗ್ರಹಣೆ ಚಾಲಕ ${params.driverName || ''} ಶೀಘ್ರದಲ್ಲೇ ನಿಮ್ಮ ಸ್ಥಳಕ್ಕೆ ತಲುಪಲಿದ್ದಾರೆ.`
        : params.callType === 'missed-pickup'
        ? `ನಿಮ್ಮ ಬುಕಿಂಗ್${ref} ಪಿಕಪ್ ತಪ್ಪಿದಂತೆ ಕಂಡುಬಂದಿದೆ. ಮತ್ತೊಮ್ಮೆ ನಿಗದಿಪಡಿಸಲು ಬಯಸುತ್ತೀರಾ?`
        : params.callType === 'satisfaction-survey'
        ? `ಇತ್ತೀಚಿನ ಇಕೋನೋವಾ ಸೇವೆಗೆ 1 ರಿಂದ 5 ರವರೆಗೆ ಎಷ್ಟು ರೇಟಿಂಗ್ ನೀಡುತ್ತೀರಿ?`
        : params.callType === 'admin-test'
        ? 'ಇದು ಅಧಿಕೃತ ನಿರ್ವಾಹಕ ಪರೀಕ್ಷಾ ಕರೆ.'
        : `ನಿಮ್ಮ ಬುಕಿಂಗ್${ref} ಸಮಯ ಬದಲಾಯಿಸಲು ಸಹಾಯ ಮಾಡಲು ಕರೆ ಮಾಡುತ್ತಿದ್ದೇವೆ.`;
    return `ನಮಸ್ಕಾರ ${name}! ನಾನು ಇಕೋನೋವಾ ಎಐ ಧ್ವನಿ ಸಹಾಯಕ ಮಾತನಾಡುತ್ತಿದ್ದೇನೆ. ${recNote.kn} ${core} ನೀವು ಯಾವುದೇ ಸಮಯದಲ್ಲಿ ಭಾಷೆಯನ್ನು ಬದಲಾಯಿಸಬಹುದು ಅಥವಾ ಕರೆಯನ್ನು ನಿಲ್ಲಿಸಬಹುದು. ನಾವು ಎಂದಿಗೂ OTP ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್ ಕೇಳುವುದಿಲ್ಲ.`;
  }

  const core =
    params.callType === 'booking-confirmation'
      ? `Your waste pickup booking${ref} is scheduled for ${slotInfo}. Will you be available during this window?`
      : params.callType === 'appointment-reminder'
      ? `This is a friendly reminder about your waste pickup${ref} scheduled for ${slotInfo}.`
      : params.callType === 'driver-approaching'
      ? `Your collection driver ${params.driverName || ''} is on the way to your location for booking${ref}.`
      : params.callType === 'missed-pickup'
      ? `We noticed a missed pickup for booking${ref}. Would you like to reschedule or speak with support?`
      : params.callType === 'satisfaction-survey'
      ? `How would you rate your recent EcoNova pickup experience from 1 to 5?`
      : params.callType === 'admin-test'
      ? 'This is an authorized administrator connectivity test call.'
      : `We are calling to confirm rescheduling options for booking${ref}.`;

  return `Hello ${name}, this is the EcoNova AI Voice Assistant calling. ${recNote.en} ${core} You may switch languages or opt out at any time, and we will never ask for passwords, OTPs, or bank card details.`;
}

/**
 * Initiates a real outbound call via Exotel REST API.
 * Never simulates or fakes success when credentials are missing or upstream rejects the call.
 */
export async function initiateExotelCall(params: {
  toE164: string;
  callRecordId: string;
  statusCallbackUrl: string;
  recordingAllowed: boolean;
  customField?: string;
}): Promise<{ providerCallSid: string; providerStatus: string }> {
  const cfg = getExotelConfig();
  if (!isExotelConfigured(cfg)) {
    throw new ApiValidationError(
      'Exotel voice calling credentials are not configured on the server. Set EXOTEL_API_KEY, EXOTEL_API_TOKEN, EXOTEL_SID, and EXOTEL_CALLER_ID in server environment variables to place real calls.',
      503
    );
  }

  // Strictly restrict outbound endpoint to validated Exotel hostnames (no arbitrary SSRF host)
  if (!/^[a-z0-9.-]*exotel\.(com|in)$/i.test(cfg.subdomain)) {
    throw new ApiValidationError(
      'EXOTEL_SUBDOMAIN must be a valid Exotel API hostname (e.g., api.exotel.com or api.in.exotel.com).',
      500
    );
  }

  const endpoint = `https://${cfg.subdomain}/v1/Accounts/${encodeURIComponent(cfg.sid)}/Calls/connect.json`;
  const authHeader = `Basic ${Buffer.from(`${cfg.apiKey}:${cfg.apiToken}`).toString('base64')}`;

  const form = new URLSearchParams();
  form.set('From', params.toE164);
  form.set('CallerId', cfg.callerId);
  if (cfg.appUrl) {
    form.set('Url', cfg.appUrl);
  }
  form.set('StatusCallback', params.statusCallbackUrl);
  form.set('StatusCallbackEvents[0]', 'terminal');
  form.set('StatusCallbackContentType', 'application/json');
  form.set('Record', cfg.allowRecording && params.recordingAllowed ? 'true' : 'false');
  form.set('CustomField', params.customField || params.callRecordId);

  let response: globalThis.Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network error';
    throw new ApiValidationError(`Failed to reach Exotel API: ${msg}`, 502);
  }

  const rawText = await response.text();
  if (!response.ok) {
    throw new ApiValidationError(
      `Exotel rejected the call request (${response.status}): ${rawText.slice(0, 240)}`,
      502
    );
  }

  let parsed: { Call?: { Sid?: string; Status?: string } } = {};
  try {
    parsed = JSON.parse(rawText) as { Call?: { Sid?: string; Status?: string } };
  } catch {
    throw new ApiValidationError('Exotel returned an unexpected non-JSON response.', 502);
  }

  const sid = parsed.Call?.Sid?.trim();
  if (!sid) {
    throw new ApiValidationError('Exotel did not return a valid Call Sid confirmation.', 502);
  }

  return {
    providerCallSid: sid,
    providerStatus: String(parsed.Call?.Status || 'queued').toLowerCase(),
  };
}

/**
 * Verifies incoming Exotel webhook requests using shared EXOTEL_WEBHOOK_SECRET (header or HMAC-SHA256).
 * Fails closed when the secret is missing or mismatched.
 */
export function verifyExotelWebhookAuth(params: {
  rawBody: string;
  providedSecretHeader?: string;
  providedSignatureHeader?: string;
}): boolean {
  const cfg = getExotelConfig();
  if (!cfg.webhookSecret) return false;

  const secretBuf = Buffer.from(cfg.webhookSecret, 'utf8');

  if (params.providedSecretHeader) {
    const givenBuf = Buffer.from(params.providedSecretHeader, 'utf8');
    if (givenBuf.length === secretBuf.length && crypto.timingSafeEqual(givenBuf, secretBuf)) {
      return true;
    }
  }

  if (params.providedSignatureHeader) {
    const expected = crypto.createHmac('sha256', cfg.webhookSecret).update(params.rawBody).digest('hex');
    const cleanSig = params.providedSignatureHeader.replace(/^sha256=/i, '').trim();
    const expectedBuf = Buffer.from(expected, 'utf8');
    const sigBuf = Buffer.from(cleanSig, 'utf8');
    if (expectedBuf.length === sigBuf.length && crypto.timingSafeEqual(expectedBuf, sigBuf)) {
      return true;
    }
  }

  return false;
}
