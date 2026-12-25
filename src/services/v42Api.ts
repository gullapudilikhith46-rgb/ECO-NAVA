import type {
  AccountSubtype,
  DiversionTier,
  DualAdminApproval,
  ExtendedLocaleCode,
  NgoNeedRequest,
  RescueState,
  ReusableCrate,
  StorageClass,
  V42Batch,
  V42HealthReport,
  V42Snapshot,
  VenueStandee,
  VenueType,
  ExpressRescueSubmission,
  VoiceCallRecordV42,
  VoiceCallbackTicket,
  VoiceDraftListing,
} from '../types/v42.ts';

async function v42Fetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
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

export const v42Api = {
  snapshot: () => v42Fetch<V42Snapshot>('/api/v42/snapshot'),
  health: () => v42Fetch<V42HealthReport>('/api/v42/health'),
  webhookTest: () =>
    v42Fetch<{ ok: boolean; testedAt: string; message: string; report: V42HealthReport }>(
      '/api/v42/health/webhook-test',
      { method: 'POST' }
    ),
  setMode: (mode: 'production' | 'sandbox') =>
    v42Fetch<V42Snapshot>('/api/v42/mode', {
      method: 'POST',
      body: JSON.stringify({ mode }),
    }),
  resetSandbox: () => v42Fetch<V42Snapshot>('/api/v42/sandbox/reset', { method: 'POST' }),

  createBatch: (payload: {
    title: string;
    donorName: string;
    donorSubtype: AccountSubtype;
    storageClass: StorageClass;
    quantityMeals: number;
    weightKg: number;
    packagingIntact: boolean;
    hygieneDeclared: boolean;
    neighborhood: string;
    tier?: DiversionTier;
    initialState?: RescueState;
  }) =>
    v42Fetch('/api/v42/batches', { method: 'POST', body: JSON.stringify(payload) }),

  bulkCsvImport: (rows: Array<{ title: string; donorName: string; storageClass: StorageClass; quantityMeals: number; weightKg: number; neighborhood: string }>) =>
    v42Fetch<{ createdCount: number }>('/api/v42/batches/bulk-csv', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    }),

  transitionBatch: (
    id: string,
    payload: {
      targetState: RescueState;
      note?: string;
      assignedDriver?: string;
      beforeProofNote?: string;
      afterProofNote?: string;
      claimMeals?: number;
      otpProvided?: string;
    }
  ) =>
    v42Fetch(`/api/v42/batches/${encodeURIComponent(id)}/transition`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  addLedgerEntry: (payload: {
    title: string;
    tier: DiversionTier;
    weightKg: number;
    mealsCount?: number;
    sourceOrg: string;
    destinationOrg: string;
  }) => v42Fetch('/api/v42/ledger', { method: 'POST', body: JSON.stringify(payload) }),

  issueCrate: (holderName: string, depositInr: number) =>
    v42Fetch<{ crate: ReusableCrate }>('/api/v42/crates', {
      method: 'POST',
      body: JSON.stringify({ holderName, depositInr }),
    }),

  updateCrate: (id: string, status: ReusableCrate['status']) =>
    v42Fetch<{ crate: ReusableCrate }>(`/api/v42/crates/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  createNeedRequest: (payload: {
    ngoName: string;
    mealsNeeded: number;
    preferredStorage: StorageClass;
    neighborhood: string;
    urgency: NgoNeedRequest['urgency'];
  }) => v42Fetch('/api/v42/need-requests', { method: 'POST', body: JSON.stringify(payload) }),

  updateNeedStatus: (id: string, status: NgoNeedRequest['status']) =>
    v42Fetch(`/api/v42/need-requests/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  createEventTemplate: (payload: {
    name: string;
    eventType: string;
    defaultMeals: number;
    storageClass: StorageClass;
    notes: string;
  }) => v42Fetch('/api/v42/event-templates', { method: 'POST', body: JSON.stringify(payload) }),

  addCapacitySlot: (payload: {
    partnerName: string;
    partnerType: 'biogas_compost_partner' | 'animal_feed_partner';
    date: string;
    capacityKg: number;
    slotLabel: string;
  }) => v42Fetch('/api/v42/capacity-slots', { method: 'POST', body: JSON.stringify(payload) }),

  addRecurringPickup: (payload: {
    businessName: string;
    scheduleLabel: string;
    estimatedKg: number;
    tier: 'animal_feed' | 'biogas_compost';
  }) => v42Fetch('/api/v42/recurring-pickups', { method: 'POST', body: JSON.stringify(payload) }),

  addCompostPreOrder: (payload: {
    buyerName: string;
    productType: 'Compost' | 'Organic Slurry';
    quantityKg: number;
  }) => v42Fetch('/api/v42/compost-preorders', { method: 'POST', body: JSON.stringify(payload) }),

  addPackagingItem: (payload: {
    ownerName: string;
    itemName: string;
    quantity: number;
    kind: 'Offer' | 'Request';
  }) => v42Fetch('/api/v42/packaging-exchange', { method: 'POST', body: JSON.stringify(payload) }),

  claimPackagingItem: (id: string) =>
    v42Fetch(`/api/v42/packaging-exchange/${encodeURIComponent(id)}/claim`, { method: 'PATCH' }),

  addHubPin: (payload: {
    name: string;
    hubType: 'Community Drop-off' | 'Community Fridge Cabinet' | 'Eco-Club Point' | 'Biogas Drop Point';
    neighborhood: string;
    hours: string;
    lat: number;
    lng: number;
  }) => v42Fetch('/api/v42/hub-pins', { method: 'POST', body: JSON.stringify(payload) }),

  setSurgeMode: (active: boolean, reason: string, radiusMultiplier: number) =>
    v42Fetch('/api/v42/surge', {
      method: 'POST',
      body: JSON.stringify({ active, reason, radiusMultiplier }),
    }),

  requestDualApproval: (actionType: DualAdminApproval['actionType'], summary: string) =>
    v42Fetch('/api/v42/dual-approvals', {
      method: 'POST',
      body: JSON.stringify({ actionType, summary }),
    }),

  approveDualAction: (id: string, coAdminId?: string) =>
    v42Fetch(`/api/v42/dual-approvals/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      body: JSON.stringify({ coAdminId }),
    }),

  logVoiceCall: (payload: Omit<VoiceCallRecordV42, 'id' | 'createdAt'>) =>
    v42Fetch<{ call: VoiceCallRecordV42 }>('/api/v42/voice/calls', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  rateVoiceCall: (id: string, accuracyRating: number) =>
    v42Fetch<{ call: VoiceCallRecordV42 }>(`/api/v42/voice/calls/${encodeURIComponent(id)}/rate`, {
      method: 'POST',
      body: JSON.stringify({ accuracyRating }),
    }),

  createVoiceDraft: (payload: {
    sourceChannel: 'voice-call' | 'whatsapp-voice-note';
    language: ExtendedLocaleCode;
    rawTranscript: string;
    parsedTitle?: string;
    parsedMeals?: number;
    parsedStorageClass?: StorageClass;
    parsedLocation?: string;
  }) =>
    v42Fetch<{ draft: VoiceDraftListing }>('/api/v42/voice/drafts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  reviewVoiceDraft: (id: string, decision: 'approve' | 'reject') =>
    v42Fetch(`/api/v42/voice/drafts/${encodeURIComponent(id)}/review`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    }),

  createCallback: (payload: {
    callerLabel: string;
    language: ExtendedLocaleCode;
    reason: VoiceCallbackTicket['reason'];
  }) =>
    v42Fetch<{ ticket: VoiceCallbackTicket }>('/api/v42/voice/callbacks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  resolveCallback: (id: string) =>
    v42Fetch(`/api/v42/voice/callbacks/${encodeURIComponent(id)}/resolve`, { method: 'PATCH' }),

  createStandee: (payload: {
    venueName: string;
    venueType: VenueType;
    pickupAddress: string;
    neighborhood: string;
    managerName: string;
    managerPhone: string;
    defaultStorageClass: StorageClass;
  }) =>
    v42Fetch<{ standee: VenueStandee }>('/api/v42/standees', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateStandee: (id: string, patch: { active?: boolean; regenerateToken?: boolean }) =>
    v42Fetch<{ standee: VenueStandee }>(`/api/v42/standees/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  getPublicVenue: (token: string) =>
    v42Fetch<{ mode: 'production' | 'sandbox'; venue: VenueStandee }>(
      `/api/v42/express/${encodeURIComponent(token)}`
    ),

  submitExpressRescue: (
    token: string,
    payload: {
      pathway: 'human_rescue' | 'biogas_compost';
      title: string;
      storageClass: StorageClass;
      quantityMeals: number;
      weightKg: number;
      packagingIntact: boolean;
      hygieneDeclared: boolean;
      photoDataUrl?: string;
    }
  ) =>
    v42Fetch<{
      ok: true;
      submission: ExpressRescueSubmission;
      smsConfigured: boolean;
      fallbackOtpCode?: string;
    }>(`/api/v42/express/${encodeURIComponent(token)}/submit`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  verifyExpressOtp: (token: string, submissionId: string, otpCode: string) =>
    v42Fetch<{
      ok: true;
      submission: ExpressRescueSubmission;
      batch: V42Batch;
    }>(`/api/v42/express/${encodeURIComponent(token)}/verify-otp`, {
      method: 'POST',
      body: JSON.stringify({ submissionId, otpCode }),
    }),
};
