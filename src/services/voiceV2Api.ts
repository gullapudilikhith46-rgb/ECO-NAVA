import type {
  CallbackTicketStatus,
  CallbackTicketV2,
  MatchedCallerProfile,
  ParsedVoiceIntake,
  VoiceDraftDonation,
  VoiceLanguageAccuracyPoint,
  VoiceScenario,
  VoiceSystemSettings,
  VoiceV2CallRecord,
  VoiceV2CallStatus,
  VoiceV2DashboardSnapshot,
  VoiceV2Lang,
  VoiceV2ProviderStatus,
  VoiceV2RecordingMode,
  VoiceV2StorageClass,
} from '../types/voiceV2.ts';

async function voiceFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'EcoNovaClient',
      ...(init?.headers ?? {}),
    },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export interface VoiceSessionResponse {
  sessionMode: 'live_ready' | 'fallback_browser';
  statusBadge: string;
  liveTelephonyAvailable: boolean;
  geminiAvailable: boolean;
  recordingMode: VoiceV2RecordingMode;
  maxDurationSec: number;
  consentRequired: boolean;
  consentGiven: boolean;
  consentNotice: string;
  language: VoiceV2Lang;
  scenario: VoiceScenario;
  matchedProfile: MatchedCallerProfile | null;
  greeting: string;
  urgentUnclaimedCount: number;
  supportPhoneNumber: string;
  supportPhoneDisplay: string;
  supportTelHref: string;
  supportWhatsappHref: string;
}

export const voiceV2Api = {
  getStatus: () =>
    voiceFetch<{
      status: VoiceV2ProviderStatus;
      settings: VoiceSystemSettings;
      urgentUnclaimedCount: number;
    }>('/api/voice/v2/status'),

  createSession: (payload: {
    language: VoiceV2Lang;
    scenario: VoiceScenario;
    callerPhone?: string;
    consentGiven: boolean;
  }) =>
    voiceFetch<VoiceSessionResponse>('/api/voice/session', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  submitIntake: (payload: {
    transcript: string;
    language?: VoiceV2Lang;
    callerName?: string;
    callerPhone?: string;
    location?: string;
    storageClass?: VoiceV2StorageClass;
    consentGiven: boolean;
    confirmed?: boolean;
    confirmationReply?: string;
    confirmedBy?: 'verbal' | 'dtmf' | 'none';
    durationSec?: number;
    dtmfDigits?: string[];
  }) =>
    voiceFetch<{
      action: 'confirm_readback' | 'draft_saved' | 'duplicate_prevented' | 'critical_escalation';
      parsed?: ParsedVoiceIntake;
      matchedProfile?: MatchedCallerProfile | null;
      draft?: VoiceDraftDonation;
      duplicate?: boolean;
      call?: VoiceV2CallRecord;
      callbackTicket?: CallbackTicketV2;
      escalationKeywords?: string[];
      priority?: string;
      message: string;
    }>('/api/voice/v2/intake', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  lookupBooking: (q: string) =>
    voiceFetch<{
      found: boolean;
      id?: string;
      status?: string;
      summary?: string;
      pickupWindow?: string;
      message?: string;
    }>(`/api/voice/v2/booking-status?q=${encodeURIComponent(q)}`),

  logCall: (payload: {
    status: VoiceV2CallStatus;
    callerName?: string;
    callerPhone?: string;
    language?: VoiceV2Lang;
    direction?: 'inbound' | 'outbound';
    scenario?: VoiceScenario;
    durationSec?: number;
    priority?: 'normal' | 'high' | 'critical';
    consentGiven?: boolean;
    confirmationStatus?: 'pending' | 'confirmed' | 'rejected' | 'not_required';
    summary?: string;
    errorCode?: string;
    dtmfDigits?: string[];
    transcriptText?: string;
  }) =>
    voiceFetch<{ call: VoiceV2CallRecord; callbackTicket?: CallbackTicketV2 }>(
      '/api/voice/v2/call-log',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  sendFeedback: (payload: { callId: string; language: VoiceV2Lang; understoodBoolean: boolean }) =>
    voiceFetch<{
      feedback: { id: string; callId: string; language: VoiceV2Lang; understoodBoolean: boolean };
      accuracyByLanguage: VoiceLanguageAccuracyPoint[];
    }>('/api/voice/v2/feedback', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  triggerOutboundHook: (payload: {
    scenario: 'pickup_reminder' | 'auto_escalation';
    targetPhone: string;
    recipientName?: string;
    language?: VoiceV2Lang;
    detectedOutcome?: VoiceV2CallStatus;
  }) =>
    voiceFetch<{
      status: string;
      message: string;
      callbackTicket?: CallbackTicketV2;
    }>('/api/voice/v2/outbound-hook', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminDashboard: () => voiceFetch<VoiceV2DashboardSnapshot>('/api/voice/v2/admin/dashboard'),

  adminUpdateSettings: (patch: Partial<VoiceSystemSettings>) =>
    voiceFetch<{ settings: VoiceSystemSettings; status: VoiceV2ProviderStatus }>(
      '/api/voice/v2/admin/settings',
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    ),

  adminUpdateCallback: (
    id: string,
    patch: { status?: CallbackTicketStatus; notes?: string; incrementRetry?: boolean }
  ) =>
    voiceFetch<{ callback: CallbackTicketV2 }>(
      `/api/voice/v2/admin/callbacks/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    ),

  adminReviewDraft: (id: string, decision: 'Approved' | 'Rejected') =>
    voiceFetch<{ draft: VoiceDraftDonation }>(
      `/api/voice/v2/admin/drafts/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      }
    ),

  adminSandboxParse: (payload: {
    transcript: string;
    language?: VoiceV2Lang;
    callerName?: string;
    callerPhone?: string;
    createDraft?: boolean;
    runPolicyCheck?: boolean;
  }) =>
    voiceFetch<{
      label: string;
      action?: string;
      parsed?: ParsedVoiceIntake;
      draft?: VoiceDraftDonation | null;
      duplicate?: boolean;
      rejectedThermalTerm?: boolean;
      error?: string;
      call: VoiceV2CallRecord;
    }>('/api/voice/v2/admin/sandbox-parse', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
