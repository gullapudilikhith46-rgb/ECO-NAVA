import type {
  AuditLogEntry,
  AuthUser,
  BadgeThreshold,
  BiogasFacility,
  BiogasMonthlyMetric,
  BiogasStatus,
  ComplaintPriority,
  ComplaintRecord,
  ComplaintStatus,
  DecisionTriageResponse,
  DonationRecord,
  DonationStatus,
  DriverProfile,
  DriverStatus,
  EcoNovaChatMessage,
  FoodListing,
  GeoPoint,
  GroundedAdvisorResponse,
  ImpactAnalyticsResponse,
  ImpactSummaryResponse,
  LiveVoicePreset,
  LocaleCode,
  MealAllocation,
  MealAllocationStatus,
  NotificationPreferencesServer,
  PathwayLabel,
  PhotoAnalysisResponse,
  PlatformAnnouncement,
  PlatformNotification,
  PointTransaction,
  ReceiverOrg,
  RewardRules,
  ServiceArea,
  SmartRecommendationResponse,
  SmartSearchFilterResponse,
  SurplusForecastItem,
  TrackingItem,
  TrackingStatus,
  UploadedPhoto,
  UserRole,
  WasteBooking,
  WasteBookingStatus,
  WastePickupRequest,
  WasteRecognitionCategory,
  WasteScanRecord,
  VoiceCallingScheduleConfig,
  VoiceCallRecord,
  VoiceCallStats,
  VoiceCallType,
  VoiceConsentPreferences,
  VoiceCustomerIntent,
  VoiceLanguage,
  VoiceProviderStatus,
  VoiceSchedulerRunSummary,
  VoiceSchedulerStatus,
  CommunityCampaign,
  CorporateAccount,
  CustomerSubscription,
  DigitalCertificate,
  DumpingReportStatus,
  IllegalDumpingReport,
  MockTest,
  NextGenDashboardSnapshot,
  OperationalDecisionResult,
  OperationalDecisionType,
  PracticeQuestionType,
  PublicMockTestQuestion,
  ReasoningCategory,
  ReasoningDashboardStats,
  ReasoningDifficulty,
  ReasoningFeedbackRecord,
  RecyclingPartner,
  ServicePricingPlan,
  SmartBin,
  SolvedQuestionRecord,
  StaffAttendanceLog,
  StructuredSolution,
  TestAnswerSubmission,
  TestAttempt,
  VehicleMaintenanceLog,
  NgoActivityLog,
  NgoAnalyticsSummary,
  NgoDeliveryConfirmation,
  NgoDiscrepancyRecord,
  NgoDistributionRecord,
  NgoDocument,
  NgoDocumentType,
  NgoDonationRequest,
  NgoMarketplaceListing,
  NgoNotification,
  NgoNotificationPrefs,
  NgoPickupRecord,
  NgoPickupStatus,
  NgoProfile,
  NgoServiceAreaRecord,
  NgoStaffMember,
  NgoStaffRole,
  NgoVerificationStatus,
} from '../types/econova.ts';
import { auth } from '../lib/firebase.ts';

export interface BackendStateResponse {
  listings: FoodListing[];
  receivers: ReceiverOrg[];
  records: DonationRecord[];
  forecasts: SurplusForecastItem[];
  facilities: BiogasFacility[];
  wasteRequests: WastePickupRequest[];
  monthlyBiogas: BiogasMonthlyMetric[];
  trackingItems: TrackingItem[];
  auditLogs?: AuditLogEntry[];
  serverTimeMs: number;
}

async function getOptionalBearerHeader(): Promise<Record<string, string>> {
  if (typeof window === 'undefined') return {};
  try {
    const current = auth.currentUser;
    if (!current) return {};
    const token = await current.getIdToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const bearerHeader = await getOptionalBearerHeader();
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'EcoNovaClient',
      ...bearerHeader,
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const errBody = (await res.json()) as { error?: string };
      if (errBody?.error) message = errBody.error;
    } catch {
      // Ignore parse failure
    }
    if (res.status === 401 && !url.startsWith('/api/auth/') && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('econova-session-expired', { detail: message }));
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export const econovaApi = {
  auth: {
    bootstrapStatus(): Promise<{ hasUsers: boolean }> {
      return requestJson<{ hasUsers: boolean }>('/api/auth/bootstrap-status');
    },
    me(): Promise<{ user: AuthUser }> {
      return requestJson<{ user: AuthUser }>('/api/auth/me');
    },
    register(payload: {
      fullName: string;
      email: string;
      organization?: string;
      role: UserRole;
      preferredLanguage?: VoiceLanguage;
      password: string;
      confirmPassword: string;
    }): Promise<{ user: AuthUser; preferredLanguage?: VoiceLanguage }> {
      return requestJson<{ user: AuthUser; preferredLanguage?: VoiceLanguage }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    login(payload: {
      email: string;
      password: string;
      rememberMe: boolean;
    }): Promise<{ user: AuthUser }> {
      return requestJson<{ user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    firebaseSession(idToken: string, requestedRole?: UserRole): Promise<{ user: AuthUser }> {
      return requestJson<{ user: AuthUser }>('/api/auth/firebase-session', {
        method: 'POST',
        body: JSON.stringify({ idToken, requestedRole }),
      });
    },
    logout(): Promise<{ success: boolean }> {
      return requestJson<{ success: boolean }>('/api/auth/logout', {
        method: 'POST',
      });
    },
    forgotPassword(email: string): Promise<{ message: string }> {
      return requestJson<{ message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
    },
    resetPassword(payload: {
      token: string;
      password: string;
      confirmPassword: string;
    }): Promise<{ message: string }> {
      return requestJson<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    listUsers(): Promise<{ users: AuthUser[] }> {
      return requestJson<{ users: AuthUser[] }>('/api/auth/users');
    },
    setUserDisabled(userId: string, disabled: boolean): Promise<{ user: AuthUser; users: AuthUser[] }> {
      return requestJson<{ user: AuthUser; users: AuthUser[] }>(
        `/api/auth/users/${encodeURIComponent(userId)}/status`,
        {
          method: 'PATCH',
          body: JSON.stringify({ disabled }),
        }
      );
    },
  },

  fetchState(): Promise<BackendStateResponse> {
    return requestJson<BackendStateResponse>('/api/state');
  },

  async uploadPhotos(
    files: File[],
    captions: string[]
  ): Promise<{ photos: UploadedPhoto[] }> {
    const form = new FormData();
    files.forEach((f) => form.append('photos', f));
    form.append('captions', JSON.stringify(captions));

    const bearerHeader = await getOptionalBearerHeader();
    const res = await fetch('/api/uploads', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'X-Requested-With': 'EcoNovaClient',
        ...bearerHeader,
      },
      body: form,
    });
    if (!res.ok) {
      let message = `Photo upload failed (${res.status})`;
      try {
        const errBody = (await res.json()) as { error?: string };
        if (errBody?.error) message = errBody.error;
      } catch {
        // Ignore parse failure
      }
      throw new Error(message);
    }
    return (await res.json()) as { photos: UploadedPhoto[] };
  },

  createListing(
    payload: Omit<
      FoodListing,
      'id' | 'createdAtMs' | 'expiresAtMs' | 'status' | 'maxSafeHours'
    >
  ): Promise<{ listing: FoodListing; trackingItems?: TrackingItem[] }> {
    return requestJson<{ listing: FoodListing; trackingItems?: TrackingItem[] }>(
      '/api/listings',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  claimListing(
    listingId: string,
    receiverId: string,
    scheduledPickupTime: string
  ): Promise<{ listing: FoodListing; trackingItems?: TrackingItem[] }> {
    return requestJson<{ listing: FoodListing; trackingItems?: TrackingItem[] }>(
      `/api/listings/${encodeURIComponent(listingId)}/claim`,
      {
        method: 'PATCH',
        body: JSON.stringify({ receiverId, scheduledPickupTime }),
      }
    );
  },

  getListingAllocations(listingId: string): Promise<{
    listingId: string;
    title: string;
    totalMeals: number;
    allocatedMeals: number;
    remainingMeals: number;
    isExpired: boolean;
    checklistVerified: boolean;
    status: DonationStatus;
    allocations: MealAllocation[];
  }> {
    return requestJson(`/api/listings/${encodeURIComponent(listingId)}/allocations`);
  },

  allocateMeals(
    listingId: string,
    payload: {
      receiverId: string;
      requestedMeals: number;
      scheduledPickupTime: string;
      idempotencyKey?: string;
      notes?: string;
    }
  ): Promise<{
    listing: FoodListing;
    allocation: MealAllocation;
    totalMeals: number;
    allocatedMeals: number;
    remainingMeals: number;
    trackingItems?: TrackingItem[];
    auditLog?: AuditLogEntry;
    auditLogs?: AuditLogEntry[];
  }> {
    return requestJson(`/api/listings/${encodeURIComponent(listingId)}/allocations`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  batchAllocateMeals(
    listingId: string,
    payload: {
      requests: { receiverId: string; requestedMeals: number; scheduledPickupTime?: string; notes?: string }[];
      scheduledPickupTime: string;
      idempotencyKey?: string;
    }
  ): Promise<{
    listing: FoodListing;
    allocations: MealAllocation[];
    totalMeals: number;
    allocatedMeals: number;
    remainingMeals: number;
    trackingItems?: TrackingItem[];
    auditLog?: AuditLogEntry;
    auditLogs?: AuditLogEntry[];
  }> {
    return requestJson(`/api/listings/${encodeURIComponent(listingId)}/allocations/batch`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateAllocationStatus(
    listingId: string,
    allocationId: string,
    nextStatus: MealAllocationStatus
  ): Promise<{
    listing: FoodListing;
    allocation: MealAllocation;
    createdRecord?: DonationRecord;
    totalMeals: number;
    allocatedMeals: number;
    remainingMeals: number;
    trackingItems?: TrackingItem[];
    auditLog?: AuditLogEntry;
    auditLogs?: AuditLogEntry[];
  }> {
    return requestJson(
      `/api/listings/${encodeURIComponent(listingId)}/allocations/${encodeURIComponent(allocationId)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ nextStatus }),
      }
    );
  },

  advanceListingStatus(
    listingId: string,
    nextStatus: DonationStatus
  ): Promise<{
    listing: FoodListing;
    createdRecord?: DonationRecord;
    trackingItems?: TrackingItem[];
  }> {
    return requestJson<{
      listing: FoodListing;
      createdRecord?: DonationRecord;
      trackingItems?: TrackingItem[];
    }>(`/api/listings/${encodeURIComponent(listingId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ nextStatus }),
    });
  },

  rerouteListingToBiogas(listingId: string): Promise<{
    removedListingId: string;
    wasteRequest: WastePickupRequest;
    trackingItems?: TrackingItem[];
  }> {
    return requestJson<{
      removedListingId: string;
      wasteRequest: WastePickupRequest;
      trackingItems?: TrackingItem[];
    }>(`/api/listings/${encodeURIComponent(listingId)}/reroute-biogas`, {
      method: 'POST',
    });
  },

  createWasteRequest(payload: {
    businessName: string;
    businessType: string;
    wasteType: WastePickupRequest['wasteType'];
    weightKg: number;
    pickupLocation: string;
    pickupSlot: string;
    facilityId: string;
    coords?: GeoPoint;
    photos?: UploadedPhoto[];
  }): Promise<{ wasteRequest: WastePickupRequest; trackingItems?: TrackingItem[] }> {
    return requestJson<{ wasteRequest: WastePickupRequest; trackingItems?: TrackingItem[] }>(
      '/api/waste-requests',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  advanceWasteStatus(
    requestId: string,
    nextStatus: BiogasStatus
  ): Promise<{
    wasteRequest: WastePickupRequest;
    createdRecord?: DonationRecord;
    trackingItems?: TrackingItem[];
  }> {
    return requestJson<{
      wasteRequest: WastePickupRequest;
      createdRecord?: DonationRecord;
      trackingItems?: TrackingItem[];
    }>(`/api/waste-requests/${encodeURIComponent(requestId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ nextStatus }),
    });
  },

  fetchTrackingById(trackingId: string): Promise<{ trackingItem: TrackingItem }> {
    return requestJson<{ trackingItem: TrackingItem }>(
      `/api/tracking/${encodeURIComponent(trackingId)}`
    );
  },

  updateTrackingStatus(
    trackingId: string,
    payload: {
      nextStatus: TrackingStatus;
      location: string;
      note: string;
      updatedByRole: string;
      currentCoords?: GeoPoint;
      photos?: UploadedPhoto[];
    }
  ): Promise<{
    trackingItem: TrackingItem;
    updatedListing?: FoodListing;
    updatedWasteRequest?: WastePickupRequest;
    createdRecord?: DonationRecord;
    trackingItems?: TrackingItem[];
  }> {
    return requestJson<{
      trackingItem: TrackingItem;
      updatedListing?: FoodListing;
      updatedWasteRequest?: WastePickupRequest;
      createdRecord?: DonationRecord;
      trackingItems?: TrackingItem[];
    }>(`/api/tracking/${encodeURIComponent(trackingId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  async downloadTrackingCsv(params: {
    pathway?: string;
    status?: string;
    q?: string;
    sort?: string;
  }): Promise<void> {
    const query = new URLSearchParams();
    if (params.pathway && params.pathway !== 'all') query.set('pathway', params.pathway);
    if (params.status && params.status !== 'all') query.set('status', params.status);
    if (params.q?.trim()) query.set('q', params.q.trim());
    if (params.sort) query.set('sort', params.sort);

    const res = await fetch(`/api/tracking/export?${query.toString()}`, {
      credentials: 'include',
    });
    if (!res.ok) {
      throw new Error('Failed to export tracking CSV from server.');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'econova-tracking-logs.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  },

  async downloadRecordsCsv(params: {
    pathway?: string;
    status?: string;
    date?: string;
    q?: string;
  }): Promise<void> {
    const query = new URLSearchParams();
    if (params.pathway && params.pathway !== 'all') query.set('pathway', params.pathway);
    if (params.status && params.status !== 'all') query.set('status', params.status);
    if (params.date) query.set('date', params.date);
    if (params.q?.trim()) query.set('q', params.q.trim());

    const res = await fetch(`/api/records/export?${query.toString()}`, {
      credentials: 'include',
    });
    if (!res.ok) {
      throw new Error('Failed to export CSV records from server.');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'econova-records-export.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  },

  auditLogs: {
    list(): Promise<{ auditLogs: AuditLogEntry[] }> {
      return requestJson<{ auditLogs: AuditLogEntry[] }>('/api/audit-logs');
    },
    create(payload: {
      action: string;
      targetId: string;
      pathway: PathwayLabel | 'System';
      note: string;
      coords?: GeoPoint;
    }): Promise<{ auditLog: AuditLogEntry; auditLogs: AuditLogEntry[] }> {
      return requestJson<{ auditLog: AuditLogEntry; auditLogs: AuditLogEntry[] }>(
        '/api/audit-logs',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
    },
  },

  ai: {
    groundedAdvisor(payload: {
      query: string;
      mode: 'search' | 'maps';
      latitude?: number;
      longitude?: number;
    }): Promise<GroundedAdvisorResponse> {
      return requestJson<GroundedAdvisorResponse>('/api/ai/grounded-advisor', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    decisionTriage(payload: {
      title: string;
      category: string;
      donorName?: string;
      quantityLabel?: string;
      preparedHoursAgo?: number;
      maxSafeHours?: number;
      checklistVerified?: boolean;
      notes?: string;
      photoUrl?: string;
    }): Promise<DecisionTriageResponse> {
      return requestJson<DecisionTriageResponse>('/api/ai/decision-triage', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    listVoices(): Promise<{ voices: LiveVoicePreset[] }> {
      return requestJson<{ voices: LiveVoicePreset[] }>('/api/ai/voices');
    },
    chat(payload: {
      message: string;
      history: EcoNovaChatMessage[];
      locale: LocaleCode;
      context: Record<string, unknown>;
    }): Promise<{ reply: string; model: string }> {
      return requestJson<{ reply: string; model: string }>('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({ ...payload, stream: false }),
      });
    },
    async streamChat(
      payload: {
        message: string;
        history: EcoNovaChatMessage[];
        locale: LocaleCode;
        context: Record<string, unknown>;
      },
      onDelta: (chunk: string) => void
    ): Promise<{ reply: string; model: string }> {
      const bearerHeader = await getOptionalBearerHeader();
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'EcoNovaClient',
          ...bearerHeader,
        },
        body: JSON.stringify({ ...payload, stream: true }),
      });

      if (!res.ok) {
        let message = `AI chat failed (${res.status})`;
        try {
          const errBody = (await res.json()) as { error?: string };
          if (errBody?.error) message = errBody.error;
        } catch {
          // Ignore parse failure
        }
        if (res.status === 401 && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('econova-session-expired', { detail: message }));
        }
        throw new Error(message);
      }

      if (!res.body) {
        throw new Error('Streaming response body unavailable.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let fullReply = '';
      let model = 'gemini-4-hydrogen';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';

        for (const rawEvent of events) {
          const line = rawEvent
            .split('\n')
            .find((l) => l.startsWith('data:'));
          if (!line) continue;
          const jsonText = line.slice(5).trim();
          if (!jsonText) continue;
          const parsed = JSON.parse(jsonText) as {
            delta?: string;
            done?: boolean;
            reply?: string;
            model?: string;
            error?: string;
          };
          if (parsed.error) {
            throw new Error(parsed.error);
          }
          if (parsed.delta) {
            fullReply += parsed.delta;
            onDelta(parsed.delta);
          }
          if (parsed.done) {
            if (typeof parsed.reply === 'string' && parsed.reply.length > fullReply.length) {
              fullReply = parsed.reply;
            }
            if (parsed.model) model = parsed.model;
          }
        }
      }

      return { reply: fullReply.trim(), model };
    },
    analyzePhoto(payload: {
      photoUrl?: string;
      imageDataUrl?: string;
      hintText?: string;
    }): Promise<PhotoAnalysisResponse> {
      return requestJson<PhotoAnalysisResponse>('/api/ai/analyze-photo', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    recommend(payload: {
      entry: Record<string, unknown>;
      candidates: Record<string, unknown>;
      locale: LocaleCode;
    }): Promise<SmartRecommendationResponse> {
      return requestJson<SmartRecommendationResponse>('/api/ai/recommend', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    summarize(payload: {
      scope: 'dashboard' | 'tracking';
      metricsSnapshot: Record<string, unknown>;
      locale: LocaleCode;
    }): Promise<ImpactSummaryResponse> {
      return requestJson<ImpactSummaryResponse>('/api/ai/summarize', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    smartSearch(query: string): Promise<SmartSearchFilterResponse> {
      return requestJson<SmartSearchFilterResponse>('/api/ai/smart-search', {
        method: 'POST',
        body: JSON.stringify({ query }),
      });
    },
    getChatHistory(): Promise<{ history: EcoNovaChatMessage[] }> {
      return requestJson<{ history: EcoNovaChatMessage[] }>('/api/ai/chat/history');
    },
    saveChatTurn(userText: string, assistantText: string): Promise<{ history: EcoNovaChatMessage[] }> {
      return requestJson<{ history: EcoNovaChatMessage[] }>('/api/ai/chat/history', {
        method: 'POST',
        body: JSON.stringify({ userText, assistantText }),
      });
    },
    clearChatHistory(): Promise<{ history: EcoNovaChatMessage[] }> {
      return requestJson<{ history: EcoNovaChatMessage[] }>('/api/ai/chat/history', {
        method: 'DELETE',
      });
    },
    wasteScan(payload: {
      photoUrl?: string;
      imageDataUrl?: string;
      note?: string;
    }): Promise<{ scan: WasteScanRecord }> {
      return requestJson<{ scan: WasteScanRecord }>('/api/ai/waste-scan', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    listWasteScans(): Promise<{ scans: WasteScanRecord[] }> {
      return requestJson<{ scans: WasteScanRecord[] }>('/api/ai/waste-scans');
    },
  },

  profile: {
    get(): Promise<{
      user: AuthUser;
      notificationPrefs: NotificationPreferencesServer;
      driverProfile: DriverProfile | null;
    }> {
      return requestJson('/api/profile');
    },
    update(payload: {
      fullName?: string;
      organization?: string;
      notificationPrefs?: Partial<NotificationPreferencesServer>;
    }): Promise<{ user: AuthUser; notificationPrefs: NotificationPreferencesServer }> {
      return requestJson('/api/profile', { method: 'PATCH', body: JSON.stringify(payload) });
    },
  },

  bookings: {
    slots(
      date: string,
      area?: string
    ): Promise<{
      date: string;
      slots: { slot: string; booked: number; capacity: number; available: boolean }[];
    }> {
      const q = new URLSearchParams({ date });
      if (area) q.set('area', area);
      return requestJson(`/api/bookings/slots?${q.toString()}`);
    },
    list(params?: { status?: string; category?: string }): Promise<{ bookings: WasteBooking[] }> {
      const q = new URLSearchParams();
      if (params?.status) q.set('status', params.status);
      if (params?.category) q.set('category', params.category);
      const qs = q.toString();
      return requestJson(`/api/bookings${qs ? `?${qs}` : ''}`);
    },
    create(payload: {
      wasteCategory: WasteRecognitionCategory;
      estimatedQtyKg: number;
      segregated: boolean;
      pickupAddress: string;
      serviceArea: string;
      pickupCoords?: GeoPoint;
      pickupDate: string;
      timeSlot: string;
      customerPhone?: string;
      notes?: string;
      scanId?: string;
      photos?: UploadedPhoto[];
    }): Promise<{ booking: WasteBooking }> {
      return requestJson('/api/bookings', { method: 'POST', body: JSON.stringify(payload) });
    },
    manage(
      id: string,
      payload: { action: 'cancel' | 'reschedule'; pickupDate?: string; timeSlot?: string; reason?: string }
    ): Promise<{ booking: WasteBooking }> {
      return requestJson(`/api/bookings/${encodeURIComponent(id)}/manage`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    },
    assignDriver(id: string, driverId: string): Promise<{ booking: WasteBooking }> {
      return requestJson(`/api/bookings/${encodeURIComponent(id)}/assign-driver`, {
        method: 'POST',
        body: JSON.stringify({ driverId }),
      });
    },
    updateStatus(
      id: string,
      payload: {
        status?: WasteBookingStatus;
        trackingStage?: WasteBooking['trackingStage'];
        actualQuantityKg?: number;
        beforePhotos?: UploadedPhoto[];
        afterPhotos?: UploadedPhoto[];
        note?: string;
        driverAction?: 'accept' | 'reject';
      }
    ): Promise<{ booking: WasteBooking; awardedTransaction?: PointTransaction }> {
      return requestJson(`/api/bookings/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    },
  },

  drivers: {
    list(): Promise<{ drivers: DriverProfile[] }> {
      return requestJson('/api/drivers');
    },
    upsert(payload: {
      id?: string;
      userId?: string;
      fullName: string;
      phone: string;
      email?: string;
      vehicleNumber: string;
      vehicleType?: string;
      zone?: string;
      active?: boolean;
      status?: DriverStatus;
    }): Promise<{ driver: DriverProfile; drivers: DriverProfile[] }> {
      return requestJson('/api/drivers', { method: 'POST', body: JSON.stringify(payload) });
    },
    updateMyProfile(payload: {
      fullName?: string;
      phone?: string;
      vehicleNumber?: string;
      vehicleType?: string;
      zone?: string;
    }): Promise<{ driver: DriverProfile }> {
      return requestJson('/api/drivers/me/profile', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    },
    updateMyStatus(status: DriverStatus): Promise<{ driver: DriverProfile }> {
      return requestJson('/api/drivers/me/status', {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
    },
    sendLocation(payload: {
      bookingId?: string;
      lat: number;
      lng: number;
      accuracy?: number;
      active: boolean;
    }): Promise<{ driver: DriverProfile; booking?: WasteBooking }> {
      return requestJson('/api/drivers/me/location', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
  },

  ecopoints: {
    summary(): Promise<{
      totalPoints: number;
      currentBadge: BadgeThreshold;
      nextBadge: BadgeThreshold | null;
      badges: (BadgeThreshold & { unlocked: boolean })[];
      transactions: PointTransaction[];
      weeklyLeaderboard: { userId: string; userName: string; points: number; collections: number }[];
      monthlyLeaderboard: { userId: string; userName: string; points: number; collections: number }[];
      challenges: { id: string; title: string; progress: number; target: number; rewardPoints: number }[];
      rules: RewardRules;
    }> {
      return requestJson('/api/ecopoints');
    },
    adminList(): Promise<{ transactions: PointTransaction[]; rules: RewardRules }> {
      return requestJson('/api/ecopoints/admin');
    },
    updateRules(patch: Partial<RewardRules>): Promise<{ rules: RewardRules }> {
      return requestJson('/api/ecopoints/rules', { method: 'PATCH', body: JSON.stringify(patch) });
    },
    flagTransaction(id: string, flagged: boolean): Promise<{ transaction: PointTransaction }> {
      return requestJson(`/api/ecopoints/transactions/${encodeURIComponent(id)}/flag`, {
        method: 'PATCH',
        body: JSON.stringify({ flagged }),
      });
    },
  },

  complaints: {
    list(): Promise<{ complaints: ComplaintRecord[] }> {
      return requestJson('/api/complaints');
    },
    create(payload: {
      category: string;
      description: string;
      bookingId?: string;
      photos?: UploadedPhoto[];
    }): Promise<{ complaint: ComplaintRecord }> {
      return requestJson('/api/complaints', { method: 'POST', body: JSON.stringify(payload) });
    },
    update(
      id: string,
      payload: {
        status?: ComplaintStatus;
        priority?: ComplaintPriority;
        assignedStaff?: string;
        adminResponse?: string;
      }
    ): Promise<{ complaint: ComplaintRecord }> {
      return requestJson(`/api/complaints/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    },
    rate(id: string, rating: number, feedback?: string): Promise<{ complaint: ComplaintRecord }> {
      return requestJson(`/api/complaints/${encodeURIComponent(id)}/rate`, {
        method: 'POST',
        body: JSON.stringify({ rating, feedback }),
      });
    },
  },

  notifications: {
    list(): Promise<{
      notifications: PlatformNotification[];
      unreadCount: number;
      preferences: NotificationPreferencesServer;
      deliveryProviders: { emailConfigured: boolean; smsConfigured: boolean };
    }> {
      return requestJson('/api/notifications');
    },
    markRead(id: string): Promise<{ notification: PlatformNotification }> {
      return requestJson(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' });
    },
    markAllRead(): Promise<{ updated: number }> {
      return requestJson('/api/notifications/read-all', { method: 'POST' });
    },
  },

  serviceAreas: {
    list(): Promise<{ serviceAreas: ServiceArea[] }> {
      return requestJson('/api/service-areas');
    },
    upsert(payload: Partial<ServiceArea> & { name: string; pincode: string; dailySlotCapacity: number }): Promise<{
      serviceArea: ServiceArea;
      serviceAreas: ServiceArea[];
    }> {
      return requestJson('/api/service-areas', { method: 'POST', body: JSON.stringify(payload) });
    },
  },

  announcements: {
    list(): Promise<{ announcements: PlatformAnnouncement[] }> {
      return requestJson('/api/announcements');
    },
    publish(title: string, message: string): Promise<{
      announcement: PlatformAnnouncement;
      announcements: PlatformAnnouncement[];
    }> {
      return requestJson('/api/announcements', {
        method: 'POST',
        body: JSON.stringify({ title, message }),
      });
    },
  },

  impact: {
    global(params?: { startDate?: string; endDate?: string; category?: string }): Promise<ImpactAnalyticsResponse> {
      const q = new URLSearchParams();
      if (params?.startDate) q.set('startDate', params.startDate);
      if (params?.endDate) q.set('endDate', params.endDate);
      if (params?.category) q.set('category', params.category);
      const qs = q.toString();
      return requestJson(`/api/impact${qs ? `?${qs}` : ''}`);
    },
    me(): Promise<ImpactAnalyticsResponse> {
      return requestJson('/api/impact/me');
    },
  },

  reports: {
    overview(params?: { startDate?: string; endDate?: string; category?: string }): Promise<{
      analytics: ImpactAnalyticsResponse;
      totalUsers: number;
      totalDrivers: number;
      activeDrivers: number;
      complaintStats: { total: number; open: number; resolved: number };
      driverPerformance: {
        id: string;
        fullName: string;
        vehicleNumber: string;
        status: DriverStatus;
        active: boolean;
        totalCompleted: number;
        locationSharingActive: boolean;
      }[];
    }> {
      const q = new URLSearchParams();
      if (params?.startDate) q.set('startDate', params.startDate);
      if (params?.endDate) q.set('endDate', params.endDate);
      if (params?.category) q.set('category', params.category);
      const qs = q.toString();
      return requestJson(`/api/reports/overview${qs ? `?${qs}` : ''}`);
    },
    async downloadBookingsCsv(params?: { status?: string; category?: string }): Promise<void> {
      const q = new URLSearchParams();
      if (params?.status) q.set('status', params.status);
      if (params?.category) q.set('category', params.category);
      const res = await fetch(`/api/reports/bookings.csv${q.toString() ? `?${q.toString()}` : ''}`, {
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Failed to export bookings report CSV.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', 'econova-bookings-report.csv');
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    },
  },

  voice: {
    status(): Promise<VoiceProviderStatus> {
      return requestJson('/api/voice/status');
    },
    getSchedule(): Promise<{
      scheduleConfig: Partial<VoiceCallingScheduleConfig> & {
        enabled: boolean;
        allowedWindowStartIst: string;
        allowedWindowEndIst: string;
        reminderLeadMinutes: number;
        missedPickupGraceMinutes: number;
        surveyDelayMinutes: number;
      };
      scheduler: Partial<VoiceSchedulerStatus> & {
        currentlyWithinAllowedWindow: boolean;
        currentIstTime: string;
        nextAllowedWindowStartIso: string;
      };
    }> {
      return requestJson('/api/voice/schedule');
    },
    updateSchedule(
      patch: Partial<Omit<VoiceCallingScheduleConfig, 'updatedAt'>>
    ): Promise<{ scheduleConfig: VoiceCallingScheduleConfig; scheduler: VoiceSchedulerStatus }> {
      return requestJson('/api/voice/schedule', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
    },
    runScheduler(): Promise<{ summary: VoiceSchedulerRunSummary; scheduler: VoiceSchedulerStatus }> {
      return requestJson('/api/voice/scheduler/run', {
        method: 'POST',
      });
    },
    rescheduleCall(
      callId: string,
      scheduledFor: string
    ): Promise<{ call: VoiceCallRecord; adjustedForCallingWindow: boolean }> {
      return requestJson(`/api/voice/calls/${encodeURIComponent(callId)}/schedule`, {
        method: 'PATCH',
        body: JSON.stringify({ scheduledFor }),
      });
    },
    cancelCall(callId: string, reason?: string): Promise<{ call: VoiceCallRecord }> {
      return requestJson(`/api/voice/calls/${encodeURIComponent(callId)}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
    },
    getConsent(): Promise<{ preferences: VoiceConsentPreferences }> {
      return requestJson('/api/voice/consent');
    },
    updateConsent(
      patch: Partial<Omit<VoiceConsentPreferences, 'userId'>>
    ): Promise<{ preferences: VoiceConsentPreferences }> {
      return requestJson('/api/voice/consent', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
    },
    listCalls(params?: {
      status?: string;
      language?: string;
      callType?: string;
    }): Promise<{ calls: VoiceCallRecord[]; stats: VoiceCallStats }> {
      const q = new URLSearchParams();
      if (params?.status && params.status !== 'all') q.set('status', params.status);
      if (params?.language && params.language !== 'all') q.set('language', params.language);
      if (params?.callType && params.callType !== 'all') q.set('callType', params.callType);
      const qs = q.toString();
      return requestJson(`/api/voice/calls${qs ? `?${qs}` : ''}`);
    },
    triggerCall(payload: {
      userId?: string;
      bookingId?: string;
      phone?: string;
      customerName?: string;
      callType: Exclude<VoiceCallType, 'admin-test'>;
      language?: VoiceLanguage;
      scheduledFor?: string;
      queueForNextWindow?: boolean;
    }): Promise<{ call: VoiceCallRecord; scheduled?: boolean; adjustedForCallingWindow?: boolean }> {
      return requestJson('/api/voice/calls/trigger', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    testCall(payload: { phone: string; language: VoiceLanguage }): Promise<{ call: VoiceCallRecord }> {
      return requestJson('/api/voice/calls/test', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    summarizeCall(callId: string): Promise<{ call: VoiceCallRecord }> {
      return requestJson(`/api/voice/calls/${encodeURIComponent(callId)}/summarize`, {
        method: 'POST',
      });
    },
    synthesizeSpeech(payload: {
      text?: string;
      language: VoiceLanguage;
      voice?: string;
    }): Promise<{ audioBase64: string; mimeType: string; model: string }> {
      return requestJson('/api/voice/tts', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    conversationTurn(payload: {
      language: VoiceLanguage;
      utterance: string;
      bookingId?: string;
      callType?: VoiceCallType;
      consecutiveUnclearCount?: number;
      history?: { speaker: 'ai' | 'customer' | 'system'; text: string }[];
    }): Promise<{
      replyText: string;
      detectedLanguage: VoiceLanguage;
      switchedLanguage: boolean;
      unclearSpeech: boolean;
      intent: VoiceCustomerIntent;
      intentConfirmed: boolean;
      confidence: number;
      proposedDate?: string;
      proposedSlot?: string;
      surveyRating?: number;
      escalateToHuman: boolean;
      optedOut: boolean;
      endCall: boolean;
      languageUnavailable?: boolean;
      model?: string;
    }> {
      return requestJson('/api/voice/conversation/turn', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
  },

  intelligence: {
    solveDeterministic(mode: string, params: Record<string, unknown>): Promise<{ solution: StructuredSolution; record: SolvedQuestionRecord }> {
      return requestJson('/api/intelligence/deterministic', {
        method: 'POST',
        body: JSON.stringify({ mode, params }),
      });
    },
    solve(payload: {
      question: string;
      language?: VoiceLanguage;
      explanationStyle?: 'concise' | 'detailed';
      categoryHint?: ReasoningCategory;
      followUpContext?: string;
      imageDataUrl?: string;
    }): Promise<{ solution: StructuredSolution; record: SolvedQuestionRecord }> {
      return requestJson('/api/intelligence/solve', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    dashboard(): Promise<{ dashboard: ReasoningDashboardStats; geminiConfigured: boolean }> {
      return requestJson('/api/intelligence/dashboard');
    },
    history(savedOnly = false): Promise<{ history: SolvedQuestionRecord[] }> {
      return requestJson(`/api/intelligence/history${savedOnly ? '?saved=true' : ''}`);
    },
    toggleSave(id: string): Promise<{ record: SolvedQuestionRecord }> {
      return requestJson(`/api/intelligence/history/${encodeURIComponent(id)}/save`, { method: 'POST' });
    },
    submitFeedback(payload: {
      solvedQuestionId?: string;
      questionText: string;
      reportedIssue: string;
    }): Promise<{ feedback: ReasoningFeedbackRecord }> {
      return requestJson('/api/intelligence/feedback', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    generateQuestions(payload: {
      title?: string;
      subject: string;
      topic: string;
      difficulty: ReasoningDifficulty;
      types: PracticeQuestionType[];
      count: number;
      durationMinutes?: number;
      language?: VoiceLanguage;
    }): Promise<{ test: MockTest; questions: PublicMockTestQuestion[] }> {
      return requestJson('/api/intelligence/generate-questions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    listMockTests(): Promise<{ tests: MockTest[] }> {
      return requestJson('/api/intelligence/mock-tests');
    },
    getMockTest(id: string): Promise<{ test: MockTest; questions: PublicMockTestQuestion[] }> {
      return requestJson(`/api/intelligence/mock-tests/${encodeURIComponent(id)}`);
    },
    submitMockTest(id: string, answers: TestAnswerSubmission[], timeTakenSec: number): Promise<{ attempt: TestAttempt }> {
      return requestJson(`/api/intelligence/mock-tests/${encodeURIComponent(id)}/submit`, {
        method: 'POST',
        body: JSON.stringify({ answers, timeTakenSec }),
      });
    },
    runDecision(payload: {
      type: OperationalDecisionType;
      serviceArea?: string;
      pickupDate?: string;
      coords?: { lat: number; lng: number };
      complaintText?: string;
    }): Promise<{
      decision: OperationalDecisionResult;
      complaintClassification?: { category: string; priority: string; summary: string };
    }> {
      return requestJson('/api/intelligence/decisions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    adminOverview(): Promise<{
      overview: {
        totalSolved: number;
        totalQuestionBank: number;
        totalMockTests: number;
        totalTestAttempts: number;
        openFeedbackCount: number;
        categoryCounts: Record<string, number>;
        recentFeedback: ReasoningFeedbackRecord[];
      };
    }> {
      return requestJson('/api/intelligence/admin/overview');
    },
    updateFeedback(id: string, status: 'open' | 'reviewed' | 'resolved', adminNote?: string): Promise<{ feedback: ReasoningFeedbackRecord }> {
      return requestJson(`/api/intelligence/admin/feedback/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, adminNote }),
      });
    },
  },

  nextGen: {
    snapshot(): Promise<{ snapshot: NextGenDashboardSnapshot }> {
      return requestJson('/api/nextgen/snapshot');
    },
    registerBin(payload: {
      label: string;
      locationName: string;
      serviceArea: string;
      wasteStream: WasteRecognitionCategory;
      capacityLiters: number;
      overflowThresholdPct?: number;
    }): Promise<{ bin: SmartBin }> {
      return requestJson('/api/nextgen/bins', { method: 'POST', body: JSON.stringify(payload) });
    },
    ingestBinTelemetry(binId: string, payload: { fillPct: number; weightKg?: number; batteryPct?: number; sourceDeviceId: string }): Promise<{ bin: SmartBin }> {
      return requestJson(`/api/nextgen/bins/${encodeURIComponent(binId)}/telemetry`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    createCorporate(payload: {
      companyName: string;
      industry: string;
      contactEmail: string;
      contactPhone: string;
      estimatedMonthlyKg: number;
      locations: Array<{ name: string; address: string; serviceArea: string; contactName: string; contactPhone: string }>;
    }): Promise<{ account: CorporateAccount }> {
      return requestJson('/api/nextgen/corporate', { method: 'POST', body: JSON.stringify(payload) });
    },
    createPartner(payload: {
      name: string;
      acceptedCategories: WasteRecognitionCategory[];
      serviceArea: string;
      contactEmail: string;
      contactPhone: string;
      authorizationRef: string;
      verified?: boolean;
    }): Promise<{ partner: RecyclingPartner }> {
      return requestJson('/api/nextgen/partners', { method: 'POST', body: JSON.stringify(payload) });
    },
    issueCertificate(bookingId: string, partnerName: string): Promise<{ certificate: DigitalCertificate }> {
      return requestJson('/api/nextgen/certificates', {
        method: 'POST',
        body: JSON.stringify({ bookingId, partnerName }),
      });
    },
    createDumpingReport(payload: {
      title: string;
      description: string;
      locationLabel: string;
      serviceArea: string;
      severity: 'Low' | 'Medium' | 'High';
      coords?: { lat: number; lng: number };
      photos?: UploadedPhoto[];
    }): Promise<{ report: IllegalDumpingReport }> {
      return requestJson('/api/nextgen/dumping-reports', { method: 'POST', body: JSON.stringify(payload) });
    },
    updateDumpingReport(id: string, status: DumpingReportStatus, adminNote?: string): Promise<{ report: IllegalDumpingReport }> {
      return requestJson(`/api/nextgen/dumping-reports/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, adminNote }),
      });
    },
    clockAttendance(action: 'clock-in' | 'clock-out', note?: string): Promise<{ entry: StaffAttendanceLog }> {
      return requestJson('/api/nextgen/attendance', { method: 'POST', body: JSON.stringify({ action, note }) });
    },
    logMaintenance(payload: {
      vehicleNumber: string;
      driverName: string;
      odometerKm: number;
      serviceType: string;
      notes?: string;
      nextServiceKm: number;
      nextServiceDate: string;
    }): Promise<{ log: VehicleMaintenanceLog }> {
      return requestJson('/api/nextgen/maintenance', { method: 'POST', body: JSON.stringify(payload) });
    },
    upsertPricingPlan(payload: Omit<ServicePricingPlan, 'id' | 'updatedAt'> & { id?: string }): Promise<{ plan: ServicePricingPlan }> {
      return requestJson('/api/nextgen/pricing', { method: 'POST', body: JSON.stringify(payload) });
    },
    subscribe(planId: string): Promise<{ subscription: CustomerSubscription; paymentGatewayConfigured: boolean }> {
      return requestJson('/api/nextgen/subscriptions', { method: 'POST', body: JSON.stringify({ planId }) });
    },
    createCampaign(payload: {
      title: string;
      description: string;
      serviceArea: string;
      targetKg: number;
      startDate: string;
      endDate: string;
      rewardPoints: number;
    }): Promise<{ campaign: CommunityCampaign }> {
      return requestJson('/api/nextgen/campaigns', { method: 'POST', body: JSON.stringify(payload) });
    },
    joinCampaign(campaignId: string): Promise<{ campaign: CommunityCampaign }> {
      return requestJson(`/api/nextgen/campaigns/${encodeURIComponent(campaignId)}/join`, { method: 'POST' });
    },
    generateAdminReport(): Promise<{
      report: { headline: string; executiveSummary: string; strengths: string[]; risks: string[]; actionPlan: string[]; model: string };
      generatedAt: string;
    }> {
      return requestJson('/api/nextgen/admin/report', { method: 'POST' });
    },
  },

  ngo: {
    register(payload: {
      organizationName: string;
      registrationNumber: string;
      organizationType: 'NGO' | 'Orphanage' | 'Community Kitchen';
      contactPerson: string;
      officialEmail: string;
      phone: string;
      address: string;
      city: string;
      district: string;
      state: string;
      postalCode: string;
      operatingAreas: string[] | string;
      description?: string;
      dailyMealCapacity: number;
      storageFacilities?: string;
      transportationFacilities?: string;
      authorizedRepresentative?: string;
      password: string;
      confirmPassword: string;
    }): Promise<{ user: AuthUser; ngo: NgoProfile }> {
      return requestJson('/api/ngo/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    me(): Promise<{
      ngo: NgoProfile;
      staffRole: NgoStaffRole;
      documents: NgoDocument[];
      serviceAreas: NgoServiceAreaRecord[];
      staff: NgoStaffMember[];
      notifications: NgoNotification[];
      notificationPrefs: NgoNotificationPrefs;
      activityLogs: NgoActivityLog[];
      analytics: NgoAnalyticsSummary;
    }> {
      return requestJson('/api/ngo/me');
    },
    updateProfile(patch: Partial<NgoProfile>): Promise<{ ngo: NgoProfile }> {
      return requestJson('/api/ngo/me', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
    },
    uploadDocument(payload: {
      type: NgoDocumentType;
      fileName: string;
      mimeType: string;
      sizeBytes: number;
      url: string;
    }): Promise<{ document: NgoDocument; documents: NgoDocument[]; ngo: NgoProfile }> {
      return requestJson('/api/ngo/documents', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    deleteDocument(docId: string): Promise<{ documents: NgoDocument[]; ngo: NgoProfile }> {
      return requestJson(`/api/ngo/documents/${encodeURIComponent(docId)}`, {
        method: 'DELETE',
      });
    },
    addServiceArea(payload: {
      areaName: string;
      city: string;
      postalCode?: string;
    }): Promise<{ serviceArea: NgoServiceAreaRecord; serviceAreas: NgoServiceAreaRecord[] }> {
      return requestJson('/api/ngo/service-areas', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    removeServiceArea(id: string): Promise<{ serviceAreas: NgoServiceAreaRecord[] }> {
      return requestJson(`/api/ngo/service-areas/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
    },
    marketplace(params?: {
      q?: string;
      category?: string;
      minMeals?: number;
      maxDistanceKm?: number;
      deadlineHours?: number;
      sort?: string;
      page?: number;
      pageSize?: number;
    }): Promise<{ items: NgoMarketplaceListing[]; total: number; page: number; pageSize: number }> {
      const q = new URLSearchParams();
      if (params?.q?.trim()) q.set('q', params.q.trim());
      if (params?.category && params.category !== 'all') q.set('category', params.category);
      if (params?.minMeals && params.minMeals > 0) q.set('minMeals', String(params.minMeals));
      if (params?.maxDistanceKm && params.maxDistanceKm > 0) q.set('maxDistanceKm', String(params.maxDistanceKm));
      if (params?.deadlineHours && params.deadlineHours > 0) q.set('deadlineHours', String(params.deadlineHours));
      if (params?.sort) q.set('sort', params.sort);
      if (params?.page) q.set('page', String(params.page));
      if (params?.pageSize) q.set('pageSize', String(params.pageSize));
      const qs = q.toString();
      return requestJson(`/api/ngo/marketplace${qs ? `?${qs}` : ''}`);
    },
    listRequests(): Promise<{ requests: NgoDonationRequest[] }> {
      return requestJson('/api/ngo/requests');
    },
    createRequest(payload: {
      listingId: string;
      requestedMeals: number;
      requiredPickupDate: string;
      preferredPickupTime: string;
      pickupMethod: NgoDonationRequest['pickupMethod'];
      transportationAvailable: boolean;
      beneficiariesCount: number;
      specialRequirements?: string;
      notes?: string;
      safetyAcknowledged: boolean;
    }): Promise<{ request: NgoDonationRequest; requests: NgoDonationRequest[] }> {
      return requestJson('/api/ngo/requests', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    cancelRequest(requestId: string): Promise<{ request: NgoDonationRequest; requests: NgoDonationRequest[] }> {
      return requestJson(`/api/ngo/requests/${encodeURIComponent(requestId)}/cancel`, {
        method: 'POST',
      });
    },
    reviewRequest(
      requestId: string,
      payload: { decision: 'approve' | 'partial' | 'reject'; approvedMeals?: number; reviewNote?: string }
    ): Promise<{
      request: NgoDonationRequest;
      pickup?: NgoPickupRecord;
      listing?: FoodListing;
      remainingMeals?: number;
    }> {
      return requestJson(`/api/ngo/requests/${encodeURIComponent(requestId)}/review`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    listPickups(): Promise<{ pickups: NgoPickupRecord[] }> {
      return requestJson('/api/ngo/pickups');
    },
    updatePickupStatus(
      pickupId: string,
      payload: {
        status?: NgoPickupStatus;
        assignedDriverName?: string;
        assignedDriverPhone?: string;
        assignedVehicleNumber?: string;
        scheduledDate?: string;
        scheduledTime?: string;
        notes?: string;
      }
    ): Promise<{ pickup: NgoPickupRecord }> {
      return requestJson(`/api/ngo/pickups/${encodeURIComponent(pickupId)}/status`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    },
    confirmDelivery(
      pickupId: string,
      payload: {
        otpCode: string;
        actualReceivedMeals: number;
        conditionStatus: NgoDeliveryConfirmation['conditionStatus'];
        authorizedReceiverName: string;
        notes?: string;
        photos?: UploadedPhoto[];
      }
    ): Promise<{
      confirmation: NgoDeliveryConfirmation;
      pickup: NgoPickupRecord;
      discrepancy?: NgoDiscrepancyRecord;
    }> {
      return requestJson(`/api/ngo/pickups/${encodeURIComponent(pickupId)}/confirm-delivery`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    reportPickupIssue(
      pickupId: string,
      payload: { type: NgoDiscrepancyRecord['type']; description: string; actualMeals?: number }
    ): Promise<{ discrepancy: NgoDiscrepancyRecord }> {
      return requestJson(`/api/ngo/pickups/${encodeURIComponent(pickupId)}/issue`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    listDeliveries(): Promise<{ deliveries: NgoDeliveryConfirmation[] }> {
      return requestJson('/api/ngo/deliveries');
    },
    listDistributions(): Promise<{ distributions: NgoDistributionRecord[] }> {
      return requestJson('/api/ngo/distributions');
    },
    recordDistribution(payload: {
      deliveryConfirmationId: string;
      distributionDate: string;
      quantityDistributedMeals: number;
      estimatedMealPortions: number;
      distributionLocation: string;
      beneficiaryGroup: string;
      staffMemberName: string;
      notes?: string;
      photos?: UploadedPhoto[];
    }): Promise<{ distribution: NgoDistributionRecord; distributions: NgoDistributionRecord[] }> {
      return requestJson('/api/ngo/distributions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    analytics(): Promise<{ analytics: NgoAnalyticsSummary }> {
      return requestJson('/api/ngo/analytics');
    },
    async downloadReportCsv(): Promise<void> {
      const bearerHeader = await getOptionalBearerHeader();
      const res = await fetch('/api/ngo/reports/export.csv', {
        credentials: 'include',
        headers: { ...bearerHeader },
      });
      if (!res.ok) throw new Error('Failed to export NGO impact report CSV.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', 'econova-ngo-impact-report.csv');
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    },
    listNotifications(): Promise<{ notifications: NgoNotification[]; prefs: NgoNotificationPrefs }> {
      return requestJson('/api/ngo/notifications');
    },
    markNotificationRead(id: string): Promise<{ notifications: NgoNotification[] }> {
      return requestJson(`/api/ngo/notifications/${encodeURIComponent(id)}/read`, {
        method: 'PATCH',
      });
    },
    markAllNotificationsRead(): Promise<{ notifications: NgoNotification[] }> {
      return requestJson('/api/ngo/notifications/read-all', { method: 'POST' });
    },
    updateNotificationPrefs(patch: Partial<NgoNotificationPrefs>): Promise<{ prefs: NgoNotificationPrefs }> {
      return requestJson('/api/ngo/notification-prefs', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
    },
    listStaff(): Promise<{ staff: NgoStaffMember[] }> {
      return requestJson('/api/ngo/staff');
    },
    addStaff(payload: {
      fullName: string;
      email: string;
      phone: string;
      role: NgoStaffRole;
    }): Promise<{ member: NgoStaffMember; staff: NgoStaffMember[] }> {
      return requestJson('/api/ngo/staff', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    updateStaff(
      staffId: string,
      patch: { role?: NgoStaffRole; active?: boolean }
    ): Promise<{ member: NgoStaffMember; staff: NgoStaffMember[] }> {
      return requestJson(`/api/ngo/staff/${encodeURIComponent(staffId)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
    },
  },

  admin: {
    ngos: {
      list(): Promise<{
        ngos: (NgoProfile & { documents: NgoDocument[] })[];
        requests: NgoDonationRequest[];
        pickups: NgoPickupRecord[];
        discrepancies: NgoDiscrepancyRecord[];
        activityLogs: NgoActivityLog[];
      }> {
        return requestJson('/api/admin/ngos');
      },
      updateStatus(
        ngoId: string,
        status: NgoVerificationStatus,
        reason?: string
      ): Promise<{ ngo: NgoProfile }> {
        return requestJson(`/api/admin/ngos/${encodeURIComponent(ngoId)}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status, reason }),
        });
      },
      updateDiscrepancy(
        id: string,
        status: NgoDiscrepancyRecord['status'],
        adminNote?: string
      ): Promise<{ discrepancy: NgoDiscrepancyRecord }> {
        return requestJson(`/api/admin/ngos/discrepancies/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ status, adminNote }),
        });
      },
      async downloadCsv(): Promise<void> {
        const bearerHeader = await getOptionalBearerHeader();
        const res = await fetch('/api/admin/ngos/export.csv', {
          credentials: 'include',
          headers: { ...bearerHeader },
        });
        if (!res.ok) throw new Error('Failed to export NGO registry CSV.');
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', 'econova-admin-ngos-report.csv');
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      },
    },
  },

  resetDemoData(): Promise<BackendStateResponse> {
    return requestJson<BackendStateResponse>('/api/reset', { method: 'POST' });
  },
};
