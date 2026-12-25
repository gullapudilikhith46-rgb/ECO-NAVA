import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ApiValidationError, assertNoTemperaturePayload } from './store.ts';
import type {
  ComplaintPriority,
  ComplaintRecord,
  ComplaintStatus,
  DriverProfile,
  DriverStatus,
  EcoNovaChatMessage,
  GeoPoint,
  NotificationPreferencesServer,
  PlatformAnnouncement,
  PlatformNotification,
  PointTransaction,
  RewardRules,
  ServiceArea,
  UploadedPhoto,
  WasteBooking,
  WasteBookingStatus,
  WasteRecognitionCategory,
  WasteScanRecord,
  VoiceCallingScheduleConfig,
  VoiceCallRecord,
  VoiceCallStats,
  VoiceCallStatus,
  VoiceCallType,
  VoiceConsentPreferences,
  VoiceCustomerIntent,
  VoiceLanguage,
  VoiceTranscriptTurn,
  CommunityCampaign,
  CorporateAccount,
  CorporateLocation,
  CustomerSubscription,
  DigitalCertificate,
  DumpingReportStatus,
  GeneratedQuestionItem,
  IllegalDumpingReport,
  MockTest,
  OperationalDecisionResult,
  OperationalDecisionType,
  PracticeQuestionType,
  PublicMockTestQuestion,
  ReasoningCategory,
  ReasoningDashboardStats,
  ReasoningDifficulty,
  ReasoningFeedbackRecord,
  RecyclingPartner,
  ReferralRecord,
  ServicePricingPlan,
  SmartBin,
  SmartBinStatus,
  SolvedQuestionRecord,
  StaffAttendanceLog,
  StructuredSolution,
  TestAnswerSubmission,
  TestAttempt,
  VehicleMaintenanceLog,
} from '../src/types/econova.ts';

export interface PlatformDatabase {
  wasteScans: WasteScanRecord[];
  bookings: WasteBooking[];
  drivers: DriverProfile[];
  pointTransactions: PointTransaction[];
  rewardRules: RewardRules;
  complaints: ComplaintRecord[];
  notifications: PlatformNotification[];
  userNotificationPrefs: Record<string, NotificationPreferencesServer>;
  serviceAreas: ServiceArea[];
  announcements: PlatformAnnouncement[];
  chatHistories: Record<string, EcoNovaChatMessage[]>;
  voiceCalls: VoiceCallRecord[];
  voiceConsentPrefs: Record<string, VoiceConsentPreferences>;
  voiceScheduleConfig: VoiceCallingScheduleConfig;
  // AI Intelligence Center
  solvedQuestions: SolvedQuestionRecord[];
  generatedQuestions: GeneratedQuestionItem[];
  mockTests: MockTest[];
  testAttempts: TestAttempt[];
  reasoningFeedback: ReasoningFeedbackRecord[];
  // Next-Gen Ecosystem
  smartBins: SmartBin[];
  corporateAccounts: CorporateAccount[];
  recyclingPartners: RecyclingPartner[];
  certificates: DigitalCertificate[];
  dumpingReports: IllegalDumpingReport[];
  staffAttendance: StaffAttendanceLog[];
  vehicleMaintenance: VehicleMaintenanceLog[];
  pricingPlans: ServicePricingPlan[];
  subscriptions: CustomerSubscription[];
  referrals: ReferralRecord[];
  campaigns: CommunityCampaign[];
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const PLATFORM_DB_FILE = path.resolve(DATA_DIR, 'econova-platform.json');

export const DEFAULT_TIME_SLOTS = [
  '08:00 - 10:00',
  '10:00 - 12:00',
  '12:00 - 14:00',
  '14:00 - 16:00',
  '16:00 - 18:00',
];

export const DEFAULT_REWARD_RULES: RewardRules = {
  pointsPerKg: 10,
  segregationBonusPoints: 25,
  recyclableBonusPoints: 15,
  minKgForBonus: 2,
  maxDailyBookingsPerUser: 5,
  badgeThresholds: [
    { id: 'green-beginner', label: 'Green Beginner', minPoints: 0, description: 'Joined EcoNova Smart Waste Recovery' },
    { id: 'eco-warrior', label: 'Eco Warrior', minPoints: 150, description: 'Verified 150+ EcoPoints from clean collections' },
    { id: 'recycling-champion', label: 'Recycling Champion', minPoints: 500, description: 'Verified 500+ EcoPoints diverting recyclables' },
    { id: 'environment-hero', label: 'Environment Hero', minPoints: 1200, description: 'Verified 1,200+ EcoPoints leading community impact' },
  ],
};

export function createDefaultVoiceScheduleConfig(): VoiceCallingScheduleConfig {
  const envStart = process.env.VOICE_QUIET_HOURS_START?.trim();
  const envEnd = process.env.VOICE_QUIET_HOURS_END?.trim();
  const validHhMm = (v?: string) => Boolean(v && /^([01]\d|2[0-3]):([0-5]\d)$/.test(v));
  return {
    enabled: true,
    allowedWindowStartIst: validHhMm(envStart) ? envStart! : '09:00',
    allowedWindowEndIst: validHhMm(envEnd) ? envEnd! : '21:00',
    reminderLeadMinutes: 60,
    missedPickupGraceMinutes: 30,
    surveyDelayMinutes: 30,
    rescheduleFollowupDelayMinutes: 5,
    pollIntervalSeconds: 60,
    maxRetries: 2,
    retryDelayMinutes: 15,
  };
}

function mergeVoiceScheduleConfig(raw: unknown): VoiceCallingScheduleConfig {
  const defaults = createDefaultVoiceScheduleConfig();
  if (!raw || typeof raw !== 'object') return defaults;
  const r = raw as Partial<VoiceCallingScheduleConfig>;
  const validHhMm = (v?: string) => Boolean(v && /^([01]\d|2[0-3]):([0-5]\d)$/.test(v));
  const numIn = (v: unknown, min: number, max: number, fb: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fb;
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : defaults.enabled,
    allowedWindowStartIst: validHhMm(r.allowedWindowStartIst) ? r.allowedWindowStartIst! : defaults.allowedWindowStartIst,
    allowedWindowEndIst: validHhMm(r.allowedWindowEndIst) ? r.allowedWindowEndIst! : defaults.allowedWindowEndIst,
    reminderLeadMinutes: numIn(r.reminderLeadMinutes, 10, 1440, defaults.reminderLeadMinutes),
    missedPickupGraceMinutes: numIn(r.missedPickupGraceMinutes, 10, 720, defaults.missedPickupGraceMinutes),
    surveyDelayMinutes: numIn(r.surveyDelayMinutes, 5, 1440, defaults.surveyDelayMinutes),
    rescheduleFollowupDelayMinutes: numIn(r.rescheduleFollowupDelayMinutes, 0, 240, defaults.rescheduleFollowupDelayMinutes),
    pollIntervalSeconds: numIn(r.pollIntervalSeconds, 15, 3600, defaults.pollIntervalSeconds),
    maxRetries: numIn(r.maxRetries, 0, 5, defaults.maxRetries),
    retryDelayMinutes: numIn(r.retryDelayMinutes, 5, 240, defaults.retryDelayMinutes),
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : undefined,
  };
}

function createEmptyPlatformDb(): PlatformDatabase {
  return {
    wasteScans: [],
    bookings: [],
    drivers: [],
    pointTransactions: [],
    rewardRules: structuredClone(DEFAULT_REWARD_RULES),
    complaints: [],
    notifications: [],
    userNotificationPrefs: {},
    serviceAreas: [
      {
        id: 'area-bhimavaram-central',
        name: 'Bhimavaram Central',
        pincode: '534201',
        active: true,
        dailySlotCapacity: 4,
      },
      {
        id: 'area-gunupudi',
        name: 'Gunupudi & Town Hall',
        pincode: '534201',
        active: true,
        dailySlotCapacity: 3,
      },
      {
        id: 'area-palakollu-rd',
        name: 'Palakollu Road Corridor',
        pincode: '534202',
        active: true,
        dailySlotCapacity: 3,
      },
    ],
    announcements: [],
    chatHistories: {},
    voiceCalls: [],
    voiceConsentPrefs: {},
    voiceScheduleConfig: createDefaultVoiceScheduleConfig(),
    solvedQuestions: [],
    generatedQuestions: [],
    mockTests: [],
    testAttempts: [],
    reasoningFeedback: [],
    smartBins: [],
    corporateAccounts: [],
    recyclingPartners: [],
    certificates: [],
    dumpingReports: [],
    staffAttendance: [],
    vehicleMaintenance: [],
    pricingPlans: [
      {
        id: 'plan-household',
        name: 'EcoNova Household',
        audience: 'household',
        priceInrMonthly: 199,
        includedPickupsPerMonth: 8,
        features: ['Doorstep segregated pickup', 'Live GPS driver tracking', 'EcoPoints rewards & badges', 'Multilingual voice reminders'],
        active: true,
        updatedAt: new Date().toISOString(),
      },
      {
        id: 'plan-business',
        name: 'EcoNova Business',
        audience: 'business',
        priceInrMonthly: 1499,
        includedPickupsPerMonth: 24,
        features: ['Priority daily pickup slots', 'Digital recycling certificates', 'Dedicated driver routing', 'Compliance summary reports'],
        active: true,
        updatedAt: new Date().toISOString(),
      },
      {
        id: 'plan-corporate',
        name: 'EcoNova Bulk Corporate',
        audience: 'bulk-corporate',
        priceInrMonthly: 4999,
        includedPickupsPerMonth: 60,
        features: ['Multi-location account management', 'Bulk tonnage scheduling', 'Smart IoT bin telemetry integration', 'Executive sustainability analytics'],
        active: true,
        updatedAt: new Date().toISOString(),
      },
    ],
    subscriptions: [],
    referrals: [],
    campaigns: [],
  };
}

function sanitizeCoordsOptional(raw: unknown): GeoPoint | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const c = raw as { lat?: unknown; lng?: unknown };
  const lat = Number(c.lat);
  const lng = Number(c.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return undefined;
  }
  return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
}

function sanitizePhotosList(raw: unknown): UploadedPhoto[] {
  if (!Array.isArray(raw)) return [];
  const out: UploadedPhoto[] = [];
  for (const item of raw.slice(0, 5)) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Partial<UploadedPhoto>;
    const url = typeof p.url === 'string' ? p.url.trim() : '';
    if (!url.startsWith('/api/uploads/') && !/^data:image\/(jpeg|png|webp);base64,/i.test(url)) {
      continue;
    }
    out.push({
      id: typeof p.id === 'string' && p.id.trim() ? p.id.trim() : `ph-${crypto.randomUUID().slice(0, 8)}`,
      url,
      caption: typeof p.caption === 'string' ? p.caption.trim().slice(0, 140) : undefined,
      uploadedAt: typeof p.uploadedAt === 'string' ? p.uploadedAt : new Date().toISOString(),
      sizeBytes: Number.isFinite(Number(p.sizeBytes)) ? Number(p.sizeBytes) : 0,
      mimeType: typeof p.mimeType === 'string' ? p.mimeType : 'image/jpeg',
    });
  }
  return out;
}

const VALID_BOOKING_STATUSES: WasteBookingStatus[] = [
  'Pending',
  'Confirmed',
  'Assigned',
  'In Progress',
  'Completed',
  'Cancelled',
];

const VALID_COMPLAINT_STATUSES: ComplaintStatus[] = [
  'Submitted',
  'Under Review',
  'In Progress',
  'Resolved',
  'Closed',
];

const VALID_COMPLAINT_PRIORITIES: ComplaintPriority[] = ['Low', 'Normal', 'High', 'Urgent'];

const VALID_DRIVER_STATUSES: DriverStatus[] = [
  'Available',
  'Assigned',
  'On the way',
  'Collecting',
  'Completed',
  'Offline',
];

const VALID_WASTE_CATEGORIES: WasteRecognitionCategory[] = [
  'Biodegradable',
  'Non-biodegradable',
  'Recyclable',
  'Plastic',
  'Paper',
  'Glass',
  'Metal',
  'Food waste',
  'Hazardous waste',
];

export class PlatformStore {
  private db: PlatformDatabase;
  private filePath: string;

  constructor(customFilePath: string = PLATFORM_DB_FILE) {
    this.filePath = customFilePath;
    this.db = this.load();
  }

  private load(): PlatformDatabase {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<PlatformDatabase>;
        return {
          wasteScans: Array.isArray(parsed.wasteScans) ? parsed.wasteScans : [],
          bookings: Array.isArray(parsed.bookings) ? parsed.bookings : [],
          drivers: Array.isArray(parsed.drivers) ? parsed.drivers : [],
          pointTransactions: Array.isArray(parsed.pointTransactions) ? parsed.pointTransactions : [],
          rewardRules: parsed.rewardRules ?? structuredClone(DEFAULT_REWARD_RULES),
          complaints: Array.isArray(parsed.complaints) ? parsed.complaints : [],
          notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
          userNotificationPrefs:
            parsed.userNotificationPrefs && typeof parsed.userNotificationPrefs === 'object'
              ? parsed.userNotificationPrefs
              : {},
          serviceAreas:
            Array.isArray(parsed.serviceAreas) && parsed.serviceAreas.length > 0
              ? parsed.serviceAreas
              : createEmptyPlatformDb().serviceAreas,
          announcements: Array.isArray(parsed.announcements) ? parsed.announcements : [],
          chatHistories:
            parsed.chatHistories && typeof parsed.chatHistories === 'object'
              ? parsed.chatHistories
              : {},
          voiceCalls: Array.isArray(parsed.voiceCalls) ? parsed.voiceCalls : [],
          voiceConsentPrefs:
            parsed.voiceConsentPrefs && typeof parsed.voiceConsentPrefs === 'object'
              ? parsed.voiceConsentPrefs
              : {},
          voiceScheduleConfig: mergeVoiceScheduleConfig(parsed.voiceScheduleConfig),
          solvedQuestions: Array.isArray(parsed.solvedQuestions) ? parsed.solvedQuestions : [],
          generatedQuestions: Array.isArray(parsed.generatedQuestions) ? parsed.generatedQuestions : [],
          mockTests: Array.isArray(parsed.mockTests) ? parsed.mockTests : [],
          testAttempts: Array.isArray(parsed.testAttempts) ? parsed.testAttempts : [],
          reasoningFeedback: Array.isArray(parsed.reasoningFeedback) ? parsed.reasoningFeedback : [],
          smartBins: Array.isArray(parsed.smartBins) ? parsed.smartBins : [],
          corporateAccounts: Array.isArray(parsed.corporateAccounts) ? parsed.corporateAccounts : [],
          recyclingPartners: Array.isArray(parsed.recyclingPartners) ? parsed.recyclingPartners : [],
          certificates: Array.isArray(parsed.certificates) ? parsed.certificates : [],
          dumpingReports: Array.isArray(parsed.dumpingReports) ? parsed.dumpingReports : [],
          staffAttendance: Array.isArray(parsed.staffAttendance) ? parsed.staffAttendance : [],
          vehicleMaintenance: Array.isArray(parsed.vehicleMaintenance) ? parsed.vehicleMaintenance : [],
          pricingPlans:
            Array.isArray(parsed.pricingPlans) && parsed.pricingPlans.length > 0
              ? parsed.pricingPlans
              : createEmptyPlatformDb().pricingPlans,
          subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [],
          referrals: Array.isArray(parsed.referrals) ? parsed.referrals : [],
          campaigns: Array.isArray(parsed.campaigns) ? parsed.campaigns : [],
        };
      }
    } catch {
      // Fallback to empty clean database if file is unreadable
    }
    const fresh = createEmptyPlatformDb();
    this.save(fresh);
    return fresh;
  }

  private save(data: PlatformDatabase = this.db): void {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  private nextBookingId(): string {
    const num = 1001 + this.db.bookings.length;
    const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    return `BK-2026-${num}-${suffix}`;
  }

  private nextComplaintRef(): string {
    const num = 1001 + this.db.complaints.length;
    return `CMP-2026-${num}`;
  }

  // ---------- Notifications ----------
  addNotification(input: {
    userId: string; // specific user id or 'ALL_ADMINS' / 'ALL_USERS'
    type: PlatformNotification['type'];
    title: string;
    message: string;
    referenceId?: string;
  }): PlatformNotification {
    const notif: PlatformNotification = {
      id: `ntf-${crypto.randomUUID().slice(0, 10)}`,
      userId: input.userId,
      type: input.type,
      title: input.title.trim().slice(0, 120),
      message: input.message.trim().slice(0, 320),
      referenceId: input.referenceId,
      read: false,
      createdAt: new Date().toISOString(),
    };
    this.db.notifications.unshift(notif);
    this.db.notifications = this.db.notifications.slice(0, 500);
    this.save();
    return notif;
  }

  listNotificationsForUser(userId: string, isAdmin: boolean): PlatformNotification[] {
    return this.db.notifications.filter(
      (n) => n.userId === userId || n.userId === 'ALL_USERS' || (isAdmin && n.userId === 'ALL_ADMINS')
    );
  }

  markNotificationRead(userId: string, isAdmin: boolean, id: string): PlatformNotification {
    const found = this.db.notifications.find(
      (n) =>
        n.id === id &&
        (n.userId === userId || n.userId === 'ALL_USERS' || (isAdmin && n.userId === 'ALL_ADMINS'))
    );
    if (!found) {
      throw new ApiValidationError('Notification not found.', 404);
    }
    found.read = true;
    this.save();
    return found;
  }

  markAllNotificationsRead(userId: string, isAdmin: boolean): number {
    let count = 0;
    for (const n of this.db.notifications) {
      if (
        !n.read &&
        (n.userId === userId || n.userId === 'ALL_USERS' || (isAdmin && n.userId === 'ALL_ADMINS'))
      ) {
        n.read = true;
        count++;
      }
    }
    this.save();
    return count;
  }

  getNotificationPrefs(userId: string): NotificationPreferencesServer {
    return (
      this.db.userNotificationPrefs[userId] ?? {
        inApp: true,
        email: true,
        sms: false,
        announcements: true,
        phone: '',
      }
    );
  }

  updateNotificationPrefs(
    userId: string,
    patch: Partial<NotificationPreferencesServer>
  ): NotificationPreferencesServer {
    const current = this.getNotificationPrefs(userId);
    const updated: NotificationPreferencesServer = {
      inApp: typeof patch.inApp === 'boolean' ? patch.inApp : current.inApp,
      email: typeof patch.email === 'boolean' ? patch.email : current.email,
      sms: typeof patch.sms === 'boolean' ? patch.sms : current.sms,
      announcements:
        typeof patch.announcements === 'boolean' ? patch.announcements : current.announcements,
      phone: typeof patch.phone === 'string' ? patch.phone.trim().slice(0, 24) : current.phone,
    };
    this.db.userNotificationPrefs[userId] = updated;
    this.save();
    return updated;
  }

  // ---------- AI Waste Scan History ----------
  saveWasteScan(record: Omit<WasteScanRecord, 'id' | 'createdAt'>): WasteScanRecord {
    const entry: WasteScanRecord = {
      ...record,
      id: `SCN-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      createdAt: new Date().toISOString(),
    };
    this.db.wasteScans.unshift(entry);
    this.db.wasteScans = this.db.wasteScans.slice(0, 500);
    this.save();
    return entry;
  }

  listWasteScans(userId: string, isAdmin: boolean): WasteScanRecord[] {
    if (isAdmin) return this.db.wasteScans;
    return this.db.wasteScans.filter((s) => s.userId === userId);
  }

  // ---------- Drivers ----------
  listDrivers(): DriverProfile[] {
    return this.db.drivers;
  }

  getDriverByUserId(userId: string): DriverProfile | undefined {
    return this.db.drivers.find((d) => d.userId === userId);
  }

  getDriverById(id: string): DriverProfile | undefined {
    return this.db.drivers.find((d) => d.id === id);
  }

  upsertDriver(input: {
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
  }): DriverProfile {
    assertNoTemperaturePayload(input);
    const fullName = input.fullName.trim();
    const phone = input.phone.trim();
    const vehicleNumber = input.vehicleNumber.trim();
    if (!fullName || !phone || !vehicleNumber) {
      throw new ApiValidationError('Driver name, phone, and vehicle number are required.', 400);
    }

    const existing =
      (input.id && this.db.drivers.find((d) => d.id === input.id)) ||
      (input.userId && this.db.drivers.find((d) => d.userId === input.userId));

    if (existing) {
      existing.fullName = fullName.slice(0, 80);
      existing.phone = phone.slice(0, 24);
      if (input.email !== undefined) existing.email = input.email.trim().slice(0, 140);
      existing.vehicleNumber = vehicleNumber.slice(0, 32);
      if (input.vehicleType !== undefined) existing.vehicleType = input.vehicleType.trim().slice(0, 40);
      if (input.zone !== undefined) existing.zone = input.zone.trim().slice(0, 60);
      if (typeof input.active === 'boolean') existing.active = input.active;
      if (input.status && VALID_DRIVER_STATUSES.includes(input.status)) {
        existing.status = input.status;
      }
      this.save();
      return existing;
    }

    const created: DriverProfile = {
      id: `DRV-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
      userId: input.userId?.trim() || undefined,
      fullName: fullName.slice(0, 80),
      phone: phone.slice(0, 24),
      email: input.email?.trim().slice(0, 140) || undefined,
      vehicleNumber: vehicleNumber.slice(0, 32),
      vehicleType: input.vehicleType?.trim().slice(0, 40) || 'Electric Collection Van',
      zone: input.zone?.trim().slice(0, 60) || 'Bhimavaram Central',
      active: input.active ?? true,
      status: input.status && VALID_DRIVER_STATUSES.includes(input.status) ? input.status : 'Available',
      locationSharingActive: false,
      totalCompleted: 0,
      createdAt: new Date().toISOString(),
    };
    this.db.drivers.unshift(created);
    this.save();
    return created;
  }

  updateDriverStatus(driverId: string, status: DriverStatus): DriverProfile {
    const drv = this.db.drivers.find((d) => d.id === driverId || d.userId === driverId);
    if (!drv) throw new ApiValidationError('Driver profile not found.', 404);
    if (!VALID_DRIVER_STATUSES.includes(status)) {
      throw new ApiValidationError('Invalid driver status.', 400);
    }
    drv.status = status;
    if (status === 'Offline' || status === 'Completed' || status === 'Available') {
      drv.locationSharingActive = false;
    }
    this.save();
    return drv;
  }

  recordDriverLiveLocation(params: {
    driverId: string;
    bookingId?: string;
    lat: number;
    lng: number;
    accuracy?: number;
    active: boolean;
  }): { driver: DriverProfile; booking?: WasteBooking } {
    const drv = this.db.drivers.find((d) => d.id === params.driverId || d.userId === params.driverId);
    if (!drv) throw new ApiValidationError('Driver profile not found.', 404);

    if (!params.active) {
      drv.locationSharingActive = false;
      if (params.bookingId) {
        const b = this.db.bookings.find((item) => item.id === params.bookingId);
        if (!b || b.assignedDriverId !== drv.id) {
          throw new ApiValidationError('Driver is not assigned to this booking.', 403);
        }
        b.driverLocationSharing = false;
        this.save();
        return { driver: drv, booking: b };
      }
      this.save();
      return { driver: drv };
    }

    if (
      !Number.isFinite(params.lat) ||
      !Number.isFinite(params.lng) ||
      params.lat < -90 ||
      params.lat > 90 ||
      params.lng < -180 ||
      params.lng > 180
    ) {
      throw new ApiValidationError('Valid GPS latitude and longitude are required.', 400);
    }

    const nowIso = new Date().toISOString();
    const point: GeoPoint = {
      lat: Number(params.lat.toFixed(6)),
      lng: Number(params.lng.toFixed(6)),
    };

    drv.lastLocation = point;
    drv.lastLocationAt = nowIso;
    drv.lastAccuracyMeters = Number.isFinite(params.accuracy) ? Math.round(Number(params.accuracy)) : undefined;
    drv.locationSharingActive = true;

    let updatedBooking: WasteBooking | undefined;
    if (params.bookingId) {
      const b = this.db.bookings.find((item) => item.id === params.bookingId);
      if (!b || b.assignedDriverId !== drv.id) {
        throw new ApiValidationError('Driver is not assigned to this booking.', 403);
      }
      b.driverLiveCoords = point;
      b.driverLocationUpdatedAt = nowIso;
      b.driverLocationSharing = true;
      updatedBooking = b;
    }

    this.save();
    return { driver: drv, booking: updatedBooking };
  }

  // ---------- Slot Availability & Smart Bookings ----------
  getSlotAvailability(date: string, serviceArea?: string): {
    date: string;
    slots: { slot: string; booked: number; capacity: number; available: boolean }[];
  } {
    const cleanDate = date.trim();
    const areaObj = serviceArea
      ? this.db.serviceAreas.find((a) => a.name.toLowerCase() === serviceArea.toLowerCase())
      : undefined;
    const capacity = areaObj?.dailySlotCapacity ?? 3;

    const slots = DEFAULT_TIME_SLOTS.map((slot) => {
      const booked = this.db.bookings.filter(
        (b) =>
          b.pickupDate === cleanDate &&
          b.timeSlot === slot &&
          b.status !== 'Cancelled' &&
          (!serviceArea || b.serviceArea === serviceArea)
      ).length;
      return {
        slot,
        booked,
        capacity,
        available: booked < capacity,
      };
    });

    return { date: cleanDate, slots };
  }

  createBooking(
    user: { id: string; fullName: string; email: string },
    raw: Record<string, unknown>
  ): WasteBooking {
    assertNoTemperaturePayload(raw);

    const wasteCategory = String(raw.wasteCategory ?? '') as WasteRecognitionCategory;
    if (!VALID_WASTE_CATEGORIES.includes(wasteCategory)) {
      throw new ApiValidationError('Select a valid waste category.', 400);
    }
    const estimatedQtyKg = Number(raw.estimatedQtyKg);
    if (!Number.isFinite(estimatedQtyKg) || estimatedQtyKg <= 0 || estimatedQtyKg > 5000) {
      throw new ApiValidationError('Estimated quantity must be between 0.1 kg and 5,000 kg.', 400);
    }
    const pickupAddress = typeof raw.pickupAddress === 'string' ? raw.pickupAddress.trim() : '';
    if (pickupAddress.length < 5) {
      throw new ApiValidationError('Please enter a complete pickup address.', 400);
    }
    const pickupDate = typeof raw.pickupDate === 'string' ? raw.pickupDate.trim() : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(pickupDate)) {
      throw new ApiValidationError('Select a valid pickup date (YYYY-MM-DD).', 400);
    }
    const timeSlot = typeof raw.timeSlot === 'string' ? raw.timeSlot.trim() : '';
    if (!DEFAULT_TIME_SLOTS.includes(timeSlot)) {
      throw new ApiValidationError('Select a valid available collection time slot.', 400);
    }

    const serviceArea =
      typeof raw.serviceArea === 'string' && raw.serviceArea.trim()
        ? raw.serviceArea.trim()
        : this.db.serviceAreas[0]?.name ?? 'Bhimavaram Central';

    // Guard duplicate same-user booking for same date + slot + category
    const dup = this.db.bookings.find(
      (b) =>
        b.customerId === user.id &&
        b.pickupDate === pickupDate &&
        b.timeSlot === timeSlot &&
        b.wasteCategory === wasteCategory &&
        b.status !== 'Cancelled'
    );
    if (dup) {
      throw new ApiValidationError(
        `Duplicate booking prevented: you already booked ${dup.id} for ${pickupDate} (${timeSlot}).`,
        409
      );
    }

    // Guard double-booking capacity
    const availability = this.getSlotAvailability(pickupDate, serviceArea);
    const chosenSlot = availability.slots.find((s) => s.slot === timeSlot);
    if (!chosenSlot || !chosenSlot.available) {
      throw new ApiValidationError(
        `The ${timeSlot} slot on ${pickupDate} is full for ${serviceArea}. Please choose another slot.`,
        409
      );
    }

    // Guard daily limit per user
    const todayBookings = this.db.bookings.filter(
      (b) => b.customerId === user.id && b.pickupDate === pickupDate && b.status !== 'Cancelled'
    ).length;
    if (todayBookings >= this.db.rewardRules.maxDailyBookingsPerUser) {
      throw new ApiValidationError(
        `Daily booking limit (${this.db.rewardRules.maxDailyBookingsPerUser}) reached for ${pickupDate}.`,
        429
      );
    }

    const nowIso = new Date().toISOString();
    const booking: WasteBooking = {
      id: this.nextBookingId(),
      customerId: user.id,
      customerName: user.fullName,
      customerEmail: user.email,
      customerPhone: typeof raw.customerPhone === 'string' ? raw.customerPhone.trim().slice(0, 24) : '',
      wasteCategory,
      estimatedQtyKg: Number(estimatedQtyKg.toFixed(2)),
      segregated: Boolean(raw.segregated),
      pickupAddress: pickupAddress.slice(0, 240),
      serviceArea,
      pickupCoords: sanitizeCoordsOptional(raw.pickupCoords),
      pickupDate,
      timeSlot,
      notes: typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 320) : '',
      scanId: typeof raw.scanId === 'string' ? raw.scanId.trim() : undefined,
      photos: sanitizePhotosList(raw.photos),
      beforePhotos: [],
      afterPhotos: [],
      status: 'Pending',
      trackingStage: 'Request received',
      driverLocationSharing: false,
      pointsAwarded: false,
      pointsAmount: 0,
      statusHistory: [
        {
          stage: 'Request received',
          status: 'Pending',
          timestamp: nowIso,
          note: `Booking ${wasteCategory} (${estimatedQtyKg} kg) submitted for ${pickupDate} ${timeSlot}.`,
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.db.bookings.unshift(booking);
    this.save();

    this.addNotification({
      userId: user.id,
      type: 'booking',
      title: `Pickup Request Received (${booking.id})`,
      message: `Scheduled ${booking.wasteCategory} (${booking.estimatedQtyKg} kg) on ${pickupDate}, ${timeSlot}.`,
      referenceId: booking.id,
    });
    this.addNotification({
      userId: 'ALL_ADMINS',
      type: 'admin',
      title: `New Waste Pickup Request (${booking.id})`,
      message: `${user.fullName} requested ${booking.estimatedQtyKg} kg ${booking.wasteCategory} in ${serviceArea}.`,
      referenceId: booking.id,
    });

    return booking;
  }

  listBookings(params: {
    userId: string;
    isAdmin: boolean;
    driverId?: string;
    status?: string;
    category?: string;
  }): WasteBooking[] {
    return this.db.bookings.filter((b) => {
      if (!params.isAdmin) {
        if (params.driverId) {
          if (b.assignedDriverId !== params.driverId && b.customerId !== params.userId) return false;
        } else if (b.customerId !== params.userId) {
          return false;
        }
      }
      if (params.status && params.status !== 'all' && b.status !== params.status) return false;
      if (params.category && params.category !== 'all' && b.wasteCategory !== params.category) return false;
      return true;
    });
  }

  getBookingById(id: string): WasteBooking | undefined {
    return this.db.bookings.find((b) => b.id === id);
  }

  cancelOrRescheduleBooking(
    bookingId: string,
    actor: { id: string; isAdmin: boolean },
    payload: { action: 'cancel' | 'reschedule'; pickupDate?: string; timeSlot?: string; reason?: string }
  ): WasteBooking {
    const b = this.db.bookings.find((item) => item.id === bookingId);
    if (!b) throw new ApiValidationError('Booking not found.', 404);
    if (!actor.isAdmin && b.customerId !== actor.id) {
      throw new ApiValidationError('You can only modify your own bookings.', 403);
    }
    if (b.status === 'Completed' || b.status === 'Cancelled') {
      throw new ApiValidationError(`Cannot modify a booking that is already ${b.status}.`, 400);
    }

    const nowIso = new Date().toISOString();
    if (payload.action === 'cancel') {
      b.status = 'Cancelled';
      b.driverLocationSharing = false;
      b.updatedAt = nowIso;
      b.statusHistory.push({
        stage: b.trackingStage,
        status: 'Cancelled',
        timestamp: nowIso,
        note: payload.reason?.trim() || 'Booking cancelled by user.',
      });
      this.save();
      this.addNotification({
        userId: b.customerId,
        type: 'booking',
        title: `Booking Cancelled (${b.id})`,
        message: `Your pickup on ${b.pickupDate} (${b.timeSlot}) has been cancelled.`,
        referenceId: b.id,
      });
      return b;
    }

    // Reschedule
    const newDate = payload.pickupDate?.trim() || '';
    const newSlot = payload.timeSlot?.trim() || '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate) || !DEFAULT_TIME_SLOTS.includes(newSlot)) {
      throw new ApiValidationError('Provide a valid date and time slot to reschedule.', 400);
    }
    const todayStr = new Date().toISOString().slice(0, 10);
    if (newDate < todayStr) {
      throw new ApiValidationError('Cannot reschedule a pickup to a past date.', 400);
    }
    const isSameSlot = b.pickupDate === newDate && b.timeSlot === newSlot;
    if (!isSameSlot) {
      const collision = this.db.bookings.find(
        (other) =>
          other.id !== b.id &&
          other.customerId === b.customerId &&
          other.pickupDate === newDate &&
          other.timeSlot === newSlot &&
          other.wasteCategory === b.wasteCategory &&
          other.status !== 'Cancelled'
      );
      if (collision) {
        throw new ApiValidationError(
          `You already have booking ${collision.id} scheduled for ${newDate} (${newSlot}).`,
          409
        );
      }
      const avail = this.getSlotAvailability(newDate, b.serviceArea);
      const chosen = avail.slots.find((s) => s.slot === newSlot);
      if (!chosen || !chosen.available) {
        throw new ApiValidationError(`Slot ${newSlot} on ${newDate} is not available.`, 409);
      }
    }
    const wasAssigned = Boolean(b.assignedDriverId);
    b.pickupDate = newDate;
    b.timeSlot = newSlot;
    if (!isSameSlot && wasAssigned) {
      // Clear stale driver assignment so dispatch can confirm availability for the new slot
      b.assignedDriverId = undefined;
      b.assignedDriverName = undefined;
      b.assignedDriverPhone = undefined;
      b.assignedVehicleNumber = undefined;
      b.driverLocationSharing = false;
      b.trackingStage = 'Request received';
      b.status = 'Pending';
    } else {
      b.status = b.assignedDriverId ? 'Assigned' : 'Pending';
    }
    b.updatedAt = nowIso;
    b.statusHistory.push({
      stage: b.trackingStage,
      status: b.status,
      timestamp: nowIso,
      note: `Rescheduled to ${newDate} (${newSlot}).${!isSameSlot && wasAssigned ? ' Driver will be reassigned.' : ''}`,
    });
    this.save();
    this.addNotification({
      userId: b.customerId,
      type: 'booking',
      title: `Booking Rescheduled (${b.id})`,
      message: `Updated pickup window to ${newDate}, ${newSlot}.`,
      referenceId: b.id,
    });
    return b;
  }

  assignDriverToBooking(bookingId: string, driverId: string): WasteBooking {
    const b = this.db.bookings.find((item) => item.id === bookingId);
    if (!b) throw new ApiValidationError('Booking not found.', 404);
    if (b.status === 'Cancelled' || b.status === 'Completed') {
      throw new ApiValidationError(`Cannot assign a driver to a ${b.status} booking.`, 400);
    }
    const drv = this.db.drivers.find((d) => d.id === driverId);
    if (!drv || !drv.active) {
      throw new ApiValidationError('Selected driver is unavailable or deactivated.', 400);
    }
    const nowIso = new Date().toISOString();
    b.assignedDriverId = drv.id;
    b.assignedDriverName = drv.fullName;
    b.assignedDriverPhone = drv.phone;
    b.assignedVehicleNumber = drv.vehicleNumber;
    b.status = 'Assigned';
    b.trackingStage = 'Driver assigned';
    b.updatedAt = nowIso;
    b.statusHistory.push({
      stage: 'Driver assigned',
      status: 'Assigned',
      timestamp: nowIso,
      note: `Assigned driver ${drv.fullName} (${drv.vehicleNumber}).`,
    });
    drv.status = 'Assigned';
    this.save();

    this.addNotification({
      userId: b.customerId,
      type: 'tracking',
      title: `Driver Assigned (${b.id})`,
      message: `${drv.fullName} (${drv.vehicleNumber}) is assigned for ${b.pickupDate}, ${b.timeSlot}.`,
      referenceId: b.id,
    });
    if (drv.userId) {
      this.addNotification({
        userId: drv.userId,
        type: 'driver',
        title: `New Pickup Assignment (${b.id})`,
        message: `${b.estimatedQtyKg} kg ${b.wasteCategory} at ${b.pickupAddress}.`,
        referenceId: b.id,
      });
    }
    return b;
  }

  updateBookingLifecycle(
    bookingId: string,
    actor: { id: string; isAdmin: boolean; driverProfile?: DriverProfile },
    payload: {
      status?: WasteBookingStatus;
      trackingStage?: WasteBooking['trackingStage'];
      actualQuantityKg?: number;
      beforePhotos?: UploadedPhoto[];
      afterPhotos?: UploadedPhoto[];
      note?: string;
      driverAction?: 'accept' | 'reject';
    }
  ): { booking: WasteBooking; awardedTransaction?: PointTransaction } {
    assertNoTemperaturePayload(payload);
    const b = this.db.bookings.find((item) => item.id === bookingId);
    if (!b) throw new ApiValidationError('Booking not found.', 404);

    const isAssignedDriver = Boolean(
      actor.driverProfile && b.assignedDriverId === actor.driverProfile.id
    );
    if (!actor.isAdmin && !isAssignedDriver) {
      throw new ApiValidationError('Restricted to assigned driver or administrator.', 403);
    }
    if (b.status === 'Cancelled') {
      throw new ApiValidationError('Cannot update a cancelled booking.', 400);
    }
    const wasAlreadyCompleted = b.status === 'Completed';
    if (wasAlreadyCompleted && payload.status && payload.status !== 'Completed') {
      throw new ApiValidationError('Completed bookings cannot be reopened to an earlier status.', 400);
    }

    const nowIso = new Date().toISOString();

    // Driver accept/reject
    if (payload.driverAction === 'reject' && isAssignedDriver) {
      const oldName = b.assignedDriverName;
      b.assignedDriverId = undefined;
      b.assignedDriverName = undefined;
      b.assignedDriverPhone = undefined;
      b.assignedVehicleNumber = undefined;
      b.driverLocationSharing = false;
      b.status = 'Confirmed';
      b.trackingStage = 'Request received';
      b.statusHistory.push({
        stage: 'Request received',
        status: 'Confirmed',
        timestamp: nowIso,
        note: `Assignment rejected by ${oldName ?? 'driver'}. Awaiting reassignment.`,
      });
      if (actor.driverProfile) actor.driverProfile.status = 'Available';
      b.updatedAt = nowIso;
      this.save();
      this.addNotification({
        userId: 'ALL_ADMINS',
        type: 'admin',
        title: `Driver Rejected Assignment (${b.id})`,
        message: `${oldName ?? 'Driver'} rejected ${b.id}. Please assign another driver.`,
        referenceId: b.id,
      });
      return { booking: b };
    }

    if (payload.beforePhotos?.length) {
      b.beforePhotos = sanitizePhotosList([...(b.beforePhotos ?? []), ...payload.beforePhotos]);
    }
    if (payload.afterPhotos?.length) {
      b.afterPhotos = sanitizePhotosList([...(b.afterPhotos ?? []), ...payload.afterPhotos]);
    }
    if (payload.actualQuantityKg !== undefined) {
      const qty = Number(payload.actualQuantityKg);
      if (!Number.isFinite(qty) || qty <= 0 || qty > 10000) {
        throw new ApiValidationError('Actual collected quantity must be between 0.1 and 10,000 kg.', 400);
      }
      b.actualQuantityKg = Number(qty.toFixed(2));
    }

    if (payload.trackingStage) {
      b.trackingStage = payload.trackingStage;
      if (payload.trackingStage === 'Driver on the way') {
        b.status = 'In Progress';
        if (actor.driverProfile) actor.driverProfile.status = 'On the way';
        this.addNotification({
          userId: b.customerId,
          type: 'tracking',
          title: `Driver On The Way (${b.id})`,
          message: `${b.assignedDriverName ?? 'Your driver'} has started travelling to your pickup location.`,
          referenceId: b.id,
        });
      } else if (payload.trackingStage === 'Driver arrived') {
        b.status = 'In Progress';
        if (actor.driverProfile) actor.driverProfile.status = 'Collecting';
        this.addNotification({
          userId: b.customerId,
          type: 'tracking',
          title: `Driver Arrived (${b.id})`,
          message: `${b.assignedDriverName ?? 'Your driver'} has arrived at ${b.pickupAddress}.`,
          referenceId: b.id,
        });
      } else if (payload.trackingStage === 'Waste collected') {
        b.status = 'In Progress';
        if (actor.driverProfile) actor.driverProfile.status = 'Collecting';
      } else if (payload.trackingStage === 'Collection completed') {
        b.status = 'Completed';
      }
    }

    if (payload.status && VALID_BOOKING_STATUSES.includes(payload.status)) {
      b.status = payload.status;
      if (payload.status === 'Confirmed') {
        this.addNotification({
          userId: b.customerId,
          type: 'booking',
          title: `Pickup Confirmed (${b.id})`,
          message: `Your pickup for ${b.pickupDate} (${b.timeSlot}) is confirmed.`,
          referenceId: b.id,
        });
      }
      if (payload.status === 'Completed') {
        b.trackingStage = 'Collection completed';
        b.driverLocationSharing = false;
      }
    }

    let awardedTransaction: PointTransaction | undefined;
    if (b.status === 'Completed') {
      b.trackingStage = 'Collection completed';
      b.driverLocationSharing = false;
      if (!wasAlreadyCompleted && b.assignedDriverId) {
        const drv = this.db.drivers.find((d) => d.id === b.assignedDriverId);
        if (drv) {
          drv.totalCompleted += 1;
          drv.status = 'Available';
          drv.locationSharingActive = false;
        }
      }

      // Strictly award EcoPoints once per verified booking ID
      if (!b.pointsAwarded) {
        const verifiedKg = b.actualQuantityKg && b.actualQuantityKg > 0 ? b.actualQuantityKg : b.estimatedQtyKg;
        const basePts = Math.round(verifiedKg * this.db.rewardRules.pointsPerKg);
        const segBonus =
          b.segregated && verifiedKg >= this.db.rewardRules.minKgForBonus
            ? this.db.rewardRules.segregationBonusPoints
            : 0;
        const recycleBonus =
          b.wasteCategory === 'Recyclable' ||
          b.wasteCategory === 'Plastic' ||
          b.wasteCategory === 'Paper' ||
          b.wasteCategory === 'Glass' ||
          b.wasteCategory === 'Metal'
            ? this.db.rewardRules.recyclableBonusPoints
            : 0;
        const totalPts = Math.max(5, basePts + segBonus + recycleBonus);

        const existingTx = this.db.pointTransactions.find((tx) => tx.bookingId === b.id);
        if (!existingTx) {
          awardedTransaction = {
            id: `PTS-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
            userId: b.customerId,
            userName: b.customerName,
            bookingId: b.id,
            wasteCategory: b.wasteCategory,
            verifiedKg,
            points: totalPts,
            reason: `Verified collection (${verifiedKg} kg ${b.wasteCategory})${
              segBonus ? ' + segregation bonus' : ''
            }${recycleBonus ? ' + recycling bonus' : ''}`,
            flaggedSuspicious: false,
            createdAt: nowIso,
          };
          this.db.pointTransactions.unshift(awardedTransaction);
          b.pointsAwarded = true;
          b.pointsAmount = totalPts;

          this.addNotification({
            userId: b.customerId,
            type: 'points',
            title: `Collection Completed · +${totalPts} EcoPoints!`,
            message: `Thank you! ${verifiedKg} kg of ${b.wasteCategory} was verified and credited for ${b.id}.`,
            referenceId: b.id,
          });
        }
      }
    }

    b.updatedAt = nowIso;
    b.statusHistory.push({
      stage: b.trackingStage,
      status: b.status,
      timestamp: nowIso,
      note:
        payload.note?.trim() ||
        (payload.driverAction === 'accept'
          ? 'Driver accepted assignment.'
          : `Updated to ${b.trackingStage} (${b.status}).`),
    });

    this.save();
    return { booking: b, awardedTransaction };
  }

  // ---------- EcoPoints & Leaderboards ----------
  getEcoPointsSummary(userId: string) {
    const userTxs = this.db.pointTransactions.filter((t) => t.userId === userId);
    const totalPoints = userTxs.reduce((s, t) => s + t.points, 0);
    const rules = this.db.rewardRules;

    const sortedBadges = [...rules.badgeThresholds].sort((a, b) => a.minPoints - b.minPoints);
    let currentBadge = sortedBadges[0];
    let nextBadge: (typeof sortedBadges)[number] | null = null;
    for (const b of sortedBadges) {
      if (totalPoints >= b.minPoints) currentBadge = b;
      else if (!nextBadge) nextBadge = b;
    }

    // Weekly / Monthly leaderboards from REAL point transactions
    const now = Date.now();
    const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
    const monthAgo = now - 30 * 24 * 60 * 60 * 1000;

    const buildBoard = (sinceMs: number) => {
      const totals = new Map<string, { userId: string; userName: string; points: number; collections: number }>();
      for (const tx of this.db.pointTransactions) {
        if (new Date(tx.createdAt).getTime() < sinceMs) continue;
        const curr = totals.get(tx.userId) ?? {
          userId: tx.userId,
          userName: tx.userName,
          points: 0,
          collections: 0,
        };
        curr.points += tx.points;
        curr.collections += 1;
        totals.set(tx.userId, curr);
      }
      return Array.from(totals.values())
        .sort((a, b) => b.points - a.points)
        .slice(0, 10);
    };

    const userCompletedCount = this.db.bookings.filter(
      (b) => b.customerId === userId && b.status === 'Completed'
    ).length;

    const challenges = [
      {
        id: 'chal-first-pickup',
        title: 'Complete Your First Verified Pickup',
        progress: Math.min(1, userCompletedCount),
        target: 1,
        rewardPoints: 25,
      },
      {
        id: 'chal-five-pickups',
        title: 'Monthly Zero-Waste Streak (5 Pickups)',
        progress: Math.min(5, userCompletedCount),
        target: 5,
        rewardPoints: 100,
      },
      {
        id: 'chal-segregation',
        title: 'Segregated Recycling (3 Recyclable/Clean Batches)',
        progress: Math.min(
          3,
          userTxs.filter(
            (t) =>
              t.wasteCategory === 'Recyclable' ||
              t.wasteCategory === 'Plastic' ||
              t.wasteCategory === 'Paper' ||
              t.wasteCategory === 'Glass' ||
              t.wasteCategory === 'Metal'
          ).length
        ),
        target: 3,
        rewardPoints: 75,
      },
    ];

    return {
      totalPoints,
      currentBadge,
      nextBadge,
      badges: sortedBadges.map((b) => ({ ...b, unlocked: totalPoints >= b.minPoints })),
      transactions: userTxs,
      weeklyLeaderboard: buildBoard(weekAgo),
      monthlyLeaderboard: buildBoard(monthAgo),
      challenges,
      rules,
    };
  }

  getAllPointTransactions(): PointTransaction[] {
    return this.db.pointTransactions;
  }

  flagPointTransaction(txId: string, flagged: boolean): PointTransaction {
    const tx = this.db.pointTransactions.find((t) => t.id === txId);
    if (!tx) throw new ApiValidationError('Reward transaction not found.', 404);
    tx.flaggedSuspicious = flagged;
    this.save();
    return tx;
  }

  updateRewardRules(patch: Partial<RewardRules>): RewardRules {
    const curr = this.db.rewardRules;
    const next: RewardRules = {
      ...curr,
      pointsPerKg:
        Number.isFinite(Number(patch.pointsPerKg)) && Number(patch.pointsPerKg) >= 0
          ? Math.min(500, Math.round(Number(patch.pointsPerKg)))
          : curr.pointsPerKg,
      segregationBonusPoints:
        Number.isFinite(Number(patch.segregationBonusPoints)) && Number(patch.segregationBonusPoints) >= 0
          ? Math.min(500, Math.round(Number(patch.segregationBonusPoints)))
          : curr.segregationBonusPoints,
      recyclableBonusPoints:
        Number.isFinite(Number(patch.recyclableBonusPoints)) && Number(patch.recyclableBonusPoints) >= 0
          ? Math.min(500, Math.round(Number(patch.recyclableBonusPoints)))
          : curr.recyclableBonusPoints,
      minKgForBonus:
        Number.isFinite(Number(patch.minKgForBonus)) && Number(patch.minKgForBonus) >= 0
          ? Number(Number(patch.minKgForBonus).toFixed(1))
          : curr.minKgForBonus,
      maxDailyBookingsPerUser:
        Number.isFinite(Number(patch.maxDailyBookingsPerUser)) && Number(patch.maxDailyBookingsPerUser) >= 1
          ? Math.min(20, Math.round(Number(patch.maxDailyBookingsPerUser)))
          : curr.maxDailyBookingsPerUser,
    };
    this.db.rewardRules = next;
    this.save();
    return next;
  }

  // ---------- Complaints & Feedback ----------
  createComplaint(
    user: { id: string; fullName: string; email: string },
    raw: Record<string, unknown>
  ): ComplaintRecord {
    assertNoTemperaturePayload(raw);
    const category = typeof raw.category === 'string' ? raw.category.trim() : '';
    const description = typeof raw.description === 'string' ? raw.description.trim() : '';
    if (!category || description.length < 10) {
      throw new ApiValidationError('Select a complaint category and provide at least 10 characters.', 400);
    }
    const nowIso = new Date().toISOString();
    const record: ComplaintRecord = {
      id: this.nextComplaintRef(),
      customerId: user.id,
      customerName: user.fullName,
      customerEmail: user.email,
      bookingId: typeof raw.bookingId === 'string' && raw.bookingId.trim() ? raw.bookingId.trim() : undefined,
      category: category.slice(0, 80),
      description: description.slice(0, 1000),
      photos: sanitizePhotosList(raw.photos),
      priority: 'Normal',
      status: 'Submitted',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.db.complaints.unshift(record);
    this.save();
    this.addNotification({
      userId: 'ALL_ADMINS',
      type: 'complaint',
      title: `New Complaint (${record.id})`,
      message: `${user.fullName}: ${record.category}${record.bookingId ? ` · Booking ${record.bookingId}` : ''}.`,
      referenceId: record.id,
    });
    return record;
  }

  listComplaints(userId: string, isAdmin: boolean): ComplaintRecord[] {
    if (isAdmin) return this.db.complaints;
    return this.db.complaints.filter((c) => c.customerId === userId);
  }

  updateComplaint(
    id: string,
    patch: {
      status?: ComplaintStatus;
      priority?: ComplaintPriority;
      assignedStaff?: string;
      adminResponse?: string;
    }
  ): ComplaintRecord {
    const c = this.db.complaints.find((item) => item.id === id);
    if (!c) throw new ApiValidationError('Complaint not found.', 404);
    if (patch.status && VALID_COMPLAINT_STATUSES.includes(patch.status)) {
      c.status = patch.status;
    }
    if (patch.priority && VALID_COMPLAINT_PRIORITIES.includes(patch.priority)) {
      c.priority = patch.priority;
    }
    if (typeof patch.assignedStaff === 'string') {
      c.assignedStaff = patch.assignedStaff.trim().slice(0, 80);
    }
    if (typeof patch.adminResponse === 'string' && patch.adminResponse.trim()) {
      c.adminResponse = patch.adminResponse.trim().slice(0, 1000);
      this.addNotification({
        userId: c.customerId,
        type: 'complaint',
        title: `Response on Complaint ${c.id}`,
        message: c.adminResponse.slice(0, 180),
        referenceId: c.id,
      });
    }
    c.updatedAt = new Date().toISOString();
    this.save();
    return c;
  }

  rateComplaint(id: string, userId: string, rating: number, feedback?: string): ComplaintRecord {
    const c = this.db.complaints.find((item) => item.id === id);
    if (!c) throw new ApiValidationError('Complaint not found.', 404);
    if (c.customerId !== userId) throw new ApiValidationError('Not authorized to rate this complaint.', 403);
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
      throw new ApiValidationError('Rating must be between 1 and 5.', 400);
    }
    c.rating = Math.round(rating);
    if (feedback) c.ratingFeedback = feedback.trim().slice(0, 300);
    c.updatedAt = new Date().toISOString();
    this.save();
    return c;
  }

  // ---------- Service Areas & Announcements ----------
  listServiceAreas(): ServiceArea[] {
    return this.db.serviceAreas;
  }

  upsertServiceArea(input: { id?: string; name: string; pincode: string; dailySlotCapacity: number; active?: boolean }): ServiceArea {
    const name = input.name.trim();
    const pincode = input.pincode.trim();
    if (!name || !pincode) throw new ApiValidationError('Area name and pincode are required.', 400);
    const cap = Math.max(1, Math.min(50, Math.round(Number(input.dailySlotCapacity) || 3)));
    const existing = input.id ? this.db.serviceAreas.find((a) => a.id === input.id) : undefined;
    if (existing) {
      existing.name = name.slice(0, 80);
      existing.pincode = pincode.slice(0, 12);
      existing.dailySlotCapacity = cap;
      if (typeof input.active === 'boolean') existing.active = input.active;
      this.save();
      return existing;
    }
    const created: ServiceArea = {
      id: `area-${crypto.randomUUID().slice(0, 6)}`,
      name: name.slice(0, 80),
      pincode: pincode.slice(0, 12),
      dailySlotCapacity: cap,
      active: input.active ?? true,
    };
    this.db.serviceAreas.push(created);
    this.save();
    return created;
  }

  listAnnouncements(): PlatformAnnouncement[] {
    return this.db.announcements;
  }

  publishAnnouncement(authorName: string, title: string, message: string): PlatformAnnouncement {
    if (!title.trim() || !message.trim()) {
      throw new ApiValidationError('Title and message are required for announcements.', 400);
    }
    const a: PlatformAnnouncement = {
      id: `ann-${crypto.randomUUID().slice(0, 8)}`,
      title: title.trim().slice(0, 120),
      message: message.trim().slice(0, 500),
      authorName,
      createdAt: new Date().toISOString(),
    };
    this.db.announcements.unshift(a);
    this.save();
    this.addNotification({
      userId: 'ALL_USERS',
      type: 'announcement',
      title: a.title,
      message: a.message.slice(0, 200),
      referenceId: a.id,
    });
    return a;
  }

  // ---------- Chat History ----------
  getChatHistory(userId: string): EcoNovaChatMessage[] {
    return this.db.chatHistories[userId] ?? [];
  }

  appendChatTurn(userId: string, userText: string, assistantText: string): EcoNovaChatMessage[] {
    const existing = this.db.chatHistories[userId] ?? [];
    const now = new Date().toISOString();
    const next: EcoNovaChatMessage[] = [
      ...existing,
      { id: `u-${Date.now()}`, role: 'user' as const, content: userText, createdAt: now },
      { id: `a-${Date.now() + 1}`, role: 'assistant' as const, content: assistantText, createdAt: now },
    ].slice(-40);
    this.db.chatHistories[userId] = next;
    this.save();
    return next;
  }

  clearChatHistory(userId: string): void {
    this.db.chatHistories[userId] = [];
    this.save();
  }

  // ---------- Real Database Impact & Analytics ----------
  computeImpactAnalytics(params: { userId?: string; startDate?: string; endDate?: string; category?: string }) {
    const bookings = this.db.bookings.filter((b) => {
      if (params.userId && b.customerId !== params.userId) return false;
      if (params.startDate && b.pickupDate < params.startDate) return false;
      if (params.endDate && b.pickupDate > params.endDate) return false;
      if (params.category && params.category !== 'all' && b.wasteCategory !== params.category) return false;
      return true;
    });

    const completed = bookings.filter((b) => b.status === 'Completed');
    const getKg = (b: WasteBooking) =>
      b.actualQuantityKg && b.actualQuantityKg > 0 ? b.actualQuantityKg : b.estimatedQtyKg;

    const totalWasteKg = Number(completed.reduce((s, b) => s + getKg(b), 0).toFixed(2));
    const recyclableCats = new Set(['Recyclable', 'Plastic', 'Paper', 'Glass', 'Metal']);
    const bioCats = new Set(['Biodegradable', 'Food waste']);

    const recyclableKg = Number(
      completed.filter((b) => recyclableCats.has(b.wasteCategory)).reduce((s, b) => s + getKg(b), 0).toFixed(2)
    );
    const biodegradableKg = Number(
      completed.filter((b) => bioCats.has(b.wasteCategory)).reduce((s, b) => s + getKg(b), 0).toFixed(2)
    );
    const foodWasteKg = Number(
      completed.filter((b) => b.wasteCategory === 'Food waste').reduce((s, b) => s + getKg(b), 0).toFixed(2)
    );
    const hazardousKg = Number(
      completed.filter((b) => b.wasteCategory === 'Hazardous waste').reduce((s, b) => s + getKg(b), 0).toFixed(2)
    );
    const divertedFromLandfillKg = Number((recyclableKg + biodegradableKg).toFixed(2));
    const recyclingPct = totalWasteKg > 0 ? Number(((recyclableKg / totalWasteKg) * 100).toFixed(1)) : 0;

    // Estimated environmental benefit strictly labeled separately from measured quantities
    const estimatedCo2eSavedKg = Number((divertedFromLandfillKg * 0.45).toFixed(2));

    const categoryMap = new Map<string, number>();
    const monthlyMap = new Map<string, { month: string; measuredKg: number; collections: number }>();

    for (const b of completed) {
      const kg = getKg(b);
      categoryMap.set(b.wasteCategory, Number(((categoryMap.get(b.wasteCategory) ?? 0) + kg).toFixed(2)));
      const month = b.pickupDate.slice(0, 7);
      const curr = monthlyMap.get(month) ?? { month, measuredKg: 0, collections: 0 };
      curr.measuredKg = Number((curr.measuredKg + kg).toFixed(2));
      curr.collections += 1;
      monthlyMap.set(month, curr);
    }

    const participants = new Set(completed.map((b) => b.customerId)).size;

    return {
      measured: {
        totalCollections: bookings.length,
        completedCollections: completed.length,
        pendingCollections: bookings.filter((b) => b.status === 'Pending' || b.status === 'Confirmed' || b.status === 'Assigned' || b.status === 'In Progress').length,
        cancelledCollections: bookings.filter((b) => b.status === 'Cancelled').length,
        totalWasteKg,
        totalWasteTonnes: Number((totalWasteKg / 1000).toFixed(4)),
        recyclableKg,
        biodegradableKg,
        foodWasteKg,
        hazardousKg,
        divertedFromLandfillKg,
        recyclingPct,
        participantsCount: participants,
      },
      estimated: {
        estimatedCo2eSavedKg,
        note: 'Estimated environmental benefit derived from measured diverted kg (0.45 kg CO₂e per kg diverted). Clearly separate from measured scale weights.',
      },
      byCategory: Array.from(categoryMap.entries()).map(([category, kg]) => ({ category, kg })),
      monthlyTrends: Array.from(monthlyMap.values()).sort((a, b) => a.month.localeCompare(b.month)),
    };
  }

  bookingsToCsv(rows: WasteBooking[]): string {
    const header = [
      'Booking ID',
      'Customer',
      'Category',
      'Est. Qty (kg)',
      'Actual Qty (kg)',
      'Segregated',
      'Service Area',
      'Date',
      'Time Slot',
      'Status',
      'Tracking Stage',
      'Assigned Driver',
      'EcoPoints Credited',
    ];
    const esc = (v: unknown) => {
      let s = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return [
      header.map(esc).join(','),
      ...rows.map((r) =>
        [
          r.id,
          r.customerName,
          r.wasteCategory,
          r.estimatedQtyKg,
          r.actualQuantityKg ?? '',
          r.segregated ? 'Yes' : 'No',
          r.serviceArea,
          r.pickupDate,
          r.timeSlot,
          r.status,
          r.trackingStage,
          r.assignedDriverName ?? '',
          r.pointsAmount,
        ]
          .map(esc)
          .join(',')
      ),
    ].join('\n');
  }

  // ---------- EcoNova AI Voice Assistant Persistence ----------
  getVoiceConsentPrefs(userId: string): VoiceConsentPreferences {
    const existing = this.db.voiceConsentPrefs[userId];
    if (existing) return existing;
    const notifPhone = this.db.userNotificationPrefs[userId]?.phone ?? '';
    return {
      userId,
      preferredLanguage: 'en',
      phone: notifPhone,
      voiceCallConsent: false,
      optedOut: false,
      allowBookingConfirmation: true,
      allowReminders: true,
      allowDriverAlerts: true,
      allowSurveys: true,
      allowCallRecording: false,
    };
  }

  updateVoiceConsentPrefs(
    userId: string,
    patch: Partial<Omit<VoiceConsentPreferences, 'userId'>>
  ): VoiceConsentPreferences {
    const current = this.getVoiceConsentPrefs(userId);
    const validLang: VoiceLanguage =
      patch.preferredLanguage === 'te' ||
      patch.preferredLanguage === 'hi' ||
      patch.preferredLanguage === 'ta' ||
      patch.preferredLanguage === 'kn' ||
      patch.preferredLanguage === 'en'
        ? patch.preferredLanguage
        : current.preferredLanguage;

    const now = new Date().toISOString();
    const optedOut = typeof patch.optedOut === 'boolean' ? patch.optedOut : current.optedOut;
    const voiceCallConsent =
      optedOut
        ? false
        : typeof patch.voiceCallConsent === 'boolean'
        ? patch.voiceCallConsent
        : current.voiceCallConsent;

    const next: VoiceConsentPreferences = {
      userId,
      preferredLanguage: validLang,
      phone: typeof patch.phone === 'string' ? patch.phone.trim().slice(0, 24) : current.phone,
      voiceCallConsent,
      consentUpdatedAt:
        typeof patch.voiceCallConsent === 'boolean' || typeof patch.optedOut === 'boolean'
          ? now
          : current.consentUpdatedAt,
      optedOut,
      optedOutAt: optedOut ? now : current.optedOutAt,
      allowBookingConfirmation:
        typeof patch.allowBookingConfirmation === 'boolean'
          ? patch.allowBookingConfirmation
          : current.allowBookingConfirmation,
      allowReminders:
        typeof patch.allowReminders === 'boolean' ? patch.allowReminders : current.allowReminders,
      allowDriverAlerts:
        typeof patch.allowDriverAlerts === 'boolean' ? patch.allowDriverAlerts : current.allowDriverAlerts,
      allowSurveys:
        typeof patch.allowSurveys === 'boolean' ? patch.allowSurveys : current.allowSurveys,
      allowCallRecording:
        typeof patch.allowCallRecording === 'boolean' ? patch.allowCallRecording : current.allowCallRecording,
    };

    this.db.voiceConsentPrefs[userId] = next;
    if (next.phone && !this.db.userNotificationPrefs[userId]?.phone) {
      const notif = this.db.userNotificationPrefs[userId] ?? {
        inApp: true,
        email: false,
        sms: false,
        announcements: true,
        phone: '',
      };
      this.db.userNotificationPrefs[userId] = { ...notif, phone: next.phone };
    }
    this.save();
    return next;
  }

  private nextVoiceCallId(): string {
    const num = 1001 + this.db.voiceCalls.length;
    const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    return `VC-2026-${num}-${suffix}`;
  }

  getVoiceScheduleConfig(): VoiceCallingScheduleConfig {
    if (!this.db.voiceScheduleConfig) {
      this.db.voiceScheduleConfig = createDefaultVoiceScheduleConfig();
    }
    return { ...this.db.voiceScheduleConfig };
  }

  updateVoiceScheduleConfig(
    patch: Partial<Omit<VoiceCallingScheduleConfig, 'updatedAt'>>
  ): VoiceCallingScheduleConfig {
    const current = this.getVoiceScheduleConfig();
    const validHhMm = (v: string) => /^([01]\d|2[0-3]):([0-5]\d)$/.test(v.trim());
    const toMinutes = (v: string) => {
      const [h, m] = v.trim().split(':').map(Number);
      return h * 60 + m;
    };

    const nextStart =
      typeof patch.allowedWindowStartIst === 'string'
        ? patch.allowedWindowStartIst.trim()
        : current.allowedWindowStartIst;
    const nextEnd =
      typeof patch.allowedWindowEndIst === 'string'
        ? patch.allowedWindowEndIst.trim()
        : current.allowedWindowEndIst;

    if (!validHhMm(nextStart) || !validHhMm(nextEnd)) {
      throw new ApiValidationError('Calling window start and end times must use HH:MM (24-hour IST) format.', 400);
    }
    if (toMinutes(nextStart) >= toMinutes(nextEnd)) {
      throw new ApiValidationError('Calling window start time must be earlier than end time.', 400);
    }

    const checkRange = (
      val: unknown,
      fallback: number,
      min: number,
      max: number,
      label: string
    ): number => {
      if (val === undefined) return fallback;
      const n = Number(val);
      if (!Number.isFinite(n) || n < min || n > max) {
        throw new ApiValidationError(`${label} must be between ${min} and ${max}.`, 400);
      }
      return Math.round(n);
    };

    const next: VoiceCallingScheduleConfig = {
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled,
      allowedWindowStartIst: nextStart,
      allowedWindowEndIst: nextEnd,
      reminderLeadMinutes: checkRange(patch.reminderLeadMinutes, current.reminderLeadMinutes, 10, 1440, 'Reminder lead minutes'),
      missedPickupGraceMinutes: checkRange(patch.missedPickupGraceMinutes, current.missedPickupGraceMinutes, 10, 720, 'Missed pickup grace minutes'),
      surveyDelayMinutes: checkRange(patch.surveyDelayMinutes, current.surveyDelayMinutes, 5, 1440, 'Survey delay minutes'),
      rescheduleFollowupDelayMinutes: checkRange(patch.rescheduleFollowupDelayMinutes, current.rescheduleFollowupDelayMinutes, 0, 240, 'Reschedule follow-up delay minutes'),
      pollIntervalSeconds: checkRange(patch.pollIntervalSeconds, current.pollIntervalSeconds, 15, 3600, 'Poll interval seconds'),
      maxRetries: checkRange(patch.maxRetries, current.maxRetries, 0, 5, 'Max retries'),
      retryDelayMinutes: checkRange(patch.retryDelayMinutes, current.retryDelayMinutes, 5, 240, 'Retry delay minutes'),
      updatedAt: new Date().toISOString(),
    };

    this.db.voiceScheduleConfig = next;
    this.save();
    return { ...next };
  }

  hasActiveOrCompletedCallForBooking(bookingId: string, callType: VoiceCallType): boolean {
    return this.db.voiceCalls.some(
      (c) =>
        c.bookingId === bookingId &&
        c.callType === callType &&
        c.status !== 'cancelled' &&
        c.status !== 'failed'
    );
  }

  cancelScheduledVoiceCallsForBooking(
    bookingId: string,
    reason: string,
    callTypes?: VoiceCallType[]
  ): number {
    const now = new Date().toISOString();
    let cancelled = 0;
    for (const c of this.db.voiceCalls) {
      if (c.bookingId !== bookingId) continue;
      if (callTypes && !callTypes.includes(c.callType)) continue;
      if (c.status === 'queued' || c.status === 'blocked-unconfigured') {
        c.status = 'cancelled';
        c.statusDetail = reason.slice(0, 280);
        c.cancelledAt = now;
        c.updatedAt = now;
        cancelled += 1;
      }
    }
    if (cancelled > 0) this.save();
    return cancelled;
  }

  createVoiceCall(input: {
    userId: string;
    customerName: string;
    phoneMasked: string;
    phoneLast4: string;
    bookingId?: string;
    callType: VoiceCallType;
    language: VoiceLanguage;
    status: VoiceCallStatus;
    statusDetail?: string;
    providerCallSid?: string;
    scheduledFor?: string;
    autoScheduled?: boolean;
    scheduleReason?: string;
    retryCount?: number;
    recordingAllowed: boolean;
    disclosurePlayed: boolean;
    dltEntityIdConfigured: boolean;
    isTestCall: boolean;
    initialTranscript?: VoiceTranscriptTurn[];
  }): VoiceCallRecord {
    const now = new Date().toISOString();
    const record: VoiceCallRecord = {
      id: this.nextVoiceCallId(),
      provider: 'exotel',
      providerCallSid: input.providerCallSid,
      userId: input.userId,
      customerName: input.customerName,
      phoneMasked: input.phoneMasked,
      phoneLast4: input.phoneLast4,
      bookingId: input.bookingId,
      callType: input.callType,
      language: input.language,
      languageHistory: [input.language],
      status: input.status,
      statusDetail: input.statusDetail,
      scheduledFor: input.scheduledFor,
      autoScheduled: input.autoScheduled,
      scheduleReason: input.scheduleReason,
      retryCount: input.retryCount ?? 0,
      startedAt: input.status === 'ringing' || input.status === 'in-progress' ? now : undefined,
      durationSec: 0,
      originalCustomerResponses: [],
      consecutiveUnclearCount: 0,
      escalatedToHuman: false,
      recordingAllowed: input.recordingAllowed,
      transcript: input.initialTranscript ?? [],
      disclosurePlayed: input.disclosurePlayed,
      dltEntityIdConfigured: input.dltEntityIdConfigured,
      isTestCall: input.isTestCall,
      createdAt: now,
      updatedAt: now,
    };

    this.db.voiceCalls.unshift(record);
    this.save();
    return record;
  }

  getVoiceCallById(id: string): VoiceCallRecord | undefined {
    return this.db.voiceCalls.find((c) => c.id === id);
  }

  getVoiceCallBySid(sid: string): VoiceCallRecord | undefined {
    return this.db.voiceCalls.find((c) => c.providerCallSid === sid);
  }

  updateVoiceCallById(
    id: string,
    patch: Partial<
      Pick<
        VoiceCallRecord,
        | 'providerCallSid'
        | 'language'
        | 'status'
        | 'statusDetail'
        | 'scheduledFor'
        | 'scheduleReason'
        | 'retryCount'
        | 'cancelledAt'
        | 'startedAt'
        | 'endedAt'
        | 'durationSec'
        | 'customerResponse'
        | 'detectedIntent'
        | 'intentConfirmed'
        | 'consecutiveUnclearCount'
        | 'surveyRating'
        | 'escalatedToHuman'
        | 'recordingUrl'
        | 'aiSummary'
        | 'aiSummaryEnglish'
        | 'aiSummaryOriginal'
        | 'aiActionItems'
      >
    >
  ): VoiceCallRecord {
    const call = this.db.voiceCalls.find((c) => c.id === id);
    if (!call) {
      throw new ApiValidationError(`Voice call ${id} not found.`, 404);
    }
    if (patch.providerCallSid !== undefined) call.providerCallSid = patch.providerCallSid;
    if (patch.language !== undefined && patch.language !== call.language) {
      call.language = patch.language;
      if (!call.languageHistory) call.languageHistory = [];
      if (call.languageHistory[call.languageHistory.length - 1] !== patch.language) {
        call.languageHistory.push(patch.language);
      }
    }
    if (patch.status !== undefined) call.status = patch.status;
    if (patch.statusDetail !== undefined) call.statusDetail = patch.statusDetail.slice(0, 280);
    if (patch.scheduledFor !== undefined) call.scheduledFor = patch.scheduledFor;
    if (patch.scheduleReason !== undefined) call.scheduleReason = patch.scheduleReason.slice(0, 200);
    if (patch.retryCount !== undefined && Number.isFinite(patch.retryCount)) {
      call.retryCount = Math.max(0, Math.round(patch.retryCount));
    }
    if (patch.cancelledAt !== undefined) call.cancelledAt = patch.cancelledAt;
    if (patch.startedAt !== undefined) call.startedAt = patch.startedAt;
    if (patch.endedAt !== undefined) call.endedAt = patch.endedAt;
    if (patch.durationSec !== undefined && Number.isFinite(patch.durationSec)) {
      call.durationSec = Math.max(0, Math.round(patch.durationSec));
    }
    if (patch.customerResponse !== undefined) {
      call.customerResponse = patch.customerResponse.slice(0, 500);
    }
    if (patch.detectedIntent !== undefined) call.detectedIntent = patch.detectedIntent;
    if (patch.intentConfirmed !== undefined) call.intentConfirmed = patch.intentConfirmed;
    if (patch.consecutiveUnclearCount !== undefined && Number.isFinite(patch.consecutiveUnclearCount)) {
      call.consecutiveUnclearCount = Math.max(0, Math.round(patch.consecutiveUnclearCount));
    }
    if (patch.surveyRating !== undefined) call.surveyRating = patch.surveyRating;
    if (patch.escalatedToHuman !== undefined) call.escalatedToHuman = patch.escalatedToHuman;
    if (patch.recordingUrl !== undefined && call.recordingAllowed) {
      call.recordingUrl = patch.recordingUrl;
    }
    if (patch.aiSummary !== undefined) call.aiSummary = patch.aiSummary.slice(0, 500);
    if (patch.aiSummaryEnglish !== undefined) call.aiSummaryEnglish = patch.aiSummaryEnglish.slice(0, 500);
    if (patch.aiSummaryOriginal !== undefined) call.aiSummaryOriginal = patch.aiSummaryOriginal.slice(0, 500);
    if (patch.aiActionItems !== undefined) call.aiActionItems = patch.aiActionItems;
    call.updatedAt = new Date().toISOString();
    this.save();
    return call;
  }

  appendVoiceCallTurn(
    id: string,
    turn: Omit<VoiceTranscriptTurn, 'id' | 'timestamp'>
  ): VoiceCallRecord {
    const call = this.db.voiceCalls.find((c) => c.id === id);
    if (!call) throw new ApiValidationError(`Voice call ${id} not found.`, 404);
    call.transcript.push({
      id: `vt-${crypto.randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
      ...turn,
    });
    if (turn.speaker === 'customer') {
      const clean = turn.text.slice(0, 500);
      call.customerResponse = clean;
      if (!call.originalCustomerResponses) call.originalCustomerResponses = [];
      call.originalCustomerResponses.push(clean);
    }
    if (turn.intent) {
      call.detectedIntent = turn.intent;
    }
    if (turn.intentConfirmed !== undefined) {
      call.intentConfirmed = turn.intentConfirmed;
    }
    call.updatedAt = new Date().toISOString();
    this.save();
    return call;
  }

  applyVoiceBookingOutcome(params: {
    bookingId: string;
    callId: string;
    voiceStatus: NonNullable<WasteBooking['voiceConfirmationStatus']>;
    intent?: VoiceCustomerIntent;
    note: string;
    notifyAdmin?: boolean;
  }): WasteBooking | undefined {
    const booking = this.db.bookings.find((b) => b.id === params.bookingId);
    if (!booking) return undefined;
    booking.voiceConfirmationStatus = params.voiceStatus;
    booking.lastVoiceCallId = params.callId;
    if (params.intent === 'confirm' && booking.status === 'Pending') {
      booking.status = 'Confirmed';
      booking.statusHistory.push({
        stage: booking.trackingStage,
        status: 'Confirmed',
        timestamp: new Date().toISOString(),
        note: params.note,
      });
    } else if (params.intent === 'cancel' && booking.status !== 'Completed') {
      booking.status = 'Cancelled';
      booking.driverLocationSharing = false;
      booking.updatedAt = new Date().toISOString();
      booking.statusHistory.push({
        stage: booking.trackingStage,
        status: 'Cancelled',
        timestamp: booking.updatedAt,
        note: params.note,
      });
    }
    booking.updatedAt = new Date().toISOString();
    this.save();

    if (params.notifyAdmin) {
      this.addNotification({
        userId: 'ALL_ADMINS',
        type: 'booking',
        title: `AI Voice Update: ${booking.id}`,
        message: params.note,
        referenceId: booking.id,
      });
    }
    return booking;
  }

  listVoiceCalls(params: {
    userId?: string;
    isAdmin: boolean;
    status?: string;
    language?: string;
    callType?: string;
  }): VoiceCallRecord[] {
    return this.db.voiceCalls.filter((c) => {
      if (!params.isAdmin && c.userId !== params.userId) return false;
      if (params.status && params.status !== 'all' && c.status !== params.status) return false;
      if (params.language && params.language !== 'all' && c.language !== params.language) return false;
      if (params.callType && params.callType !== 'all' && c.callType !== params.callType) return false;
      return true;
    });
  }

  computeVoiceCallStats(calls: VoiceCallRecord[] = this.db.voiceCalls): VoiceCallStats {
    const successful = calls.filter((c) => c.status === 'completed');
    const totalDurationSec = successful.reduce((sum, c) => sum + c.durationSec, 0);
    return {
      totalCalls: calls.length,
      successfulCalls: successful.length,
      missedCalls: calls.filter((c) => c.status === 'missed').length,
      failedCalls: calls.filter((c) => c.status === 'failed').length,
      scheduledCalls: calls.filter((c) => c.status === 'queued' || c.status === 'ringing' || c.status === 'in-progress').length,
      optedOutOrBlockedCalls: calls.filter((c) => c.status === 'opted-out' || c.status === 'blocked-unconfigured').length,
      escalatedCalls: calls.filter((c) => c.escalatedToHuman).length,
      totalDurationSec,
      avgDurationSec: successful.length > 0 ? Math.round(totalDurationSec / successful.length) : 0,
    };
  }

  // =========================================================================
  // EcoNova AI Intelligence Center Persistence, Scoring & Decisions
  // =========================================================================

  saveSolvedQuestion(params: {
    userId: string;
    userName: string;
    question: string;
    solution: StructuredSolution;
    language: VoiceLanguage;
    hasImage: boolean;
  }): SolvedQuestionRecord {
    const rec: SolvedQuestionRecord = {
      id: `sq-${crypto.randomUUID().slice(0, 10)}`,
      userId: params.userId,
      userName: params.userName,
      question: params.question.trim().slice(0, 2000),
      category: params.solution.category,
      language: params.language,
      hasImage: params.hasImage,
      solution: params.solution,
      saved: false,
      createdAt: new Date().toISOString(),
    };
    this.db.solvedQuestions.unshift(rec);
    if (this.db.solvedQuestions.length > 500) {
      this.db.solvedQuestions = this.db.solvedQuestions.slice(0, 500);
    }
    this.save();
    return rec;
  }

  listSolvedQuestions(userId: string, isAdmin = false, savedOnly = false): SolvedQuestionRecord[] {
    return this.db.solvedQuestions.filter((q) => {
      if (!isAdmin && q.userId !== userId) return false;
      if (savedOnly && !q.saved) return false;
      return true;
    });
  }

  toggleSaveSolvedQuestion(id: string, userId: string, isAdmin = false): SolvedQuestionRecord {
    const rec = this.db.solvedQuestions.find((q) => q.id === id);
    if (!rec) throw new ApiValidationError('Solved question record not found.', 404);
    if (!isAdmin && rec.userId !== userId) throw new ApiValidationError('Forbidden.', 403);
    rec.saved = !rec.saved;
    this.save();
    return rec;
  }

  createGeneratedQuestionsAndTest(params: {
    userId: string;
    title: string;
    subject: string;
    topic: string;
    difficulty: ReasoningDifficulty;
    durationMinutes: number;
    drafts: Array<{
      subject: string;
      topic: string;
      difficulty: ReasoningDifficulty;
      type: PracticeQuestionType;
      prompt: string;
      options?: string[];
      correctAnswer: string;
      explanation: string;
      hint?: string;
    }>;
  }): { test: MockTest; questions: PublicMockTestQuestion[] } {
    const now = new Date().toISOString();
    const createdItems: GeneratedQuestionItem[] = params.drafts.map((d) => ({
      id: `gq-${crypto.randomUUID().slice(0, 10)}`,
      subject: d.subject,
      topic: d.topic,
      difficulty: d.difficulty,
      type: d.type,
      prompt: d.prompt,
      options: d.options,
      correctAnswer: d.correctAnswer,
      explanation: d.explanation,
      hint: d.hint,
      createdByUserId: params.userId,
      createdAt: now,
    }));
    this.db.generatedQuestions.unshift(...createdItems);
    const test: MockTest = {
      id: `test-${crypto.randomUUID().slice(0, 8)}`,
      title: params.title.trim() || `${params.subject} — ${params.topic} (${params.difficulty})`,
      subject: params.subject,
      topic: params.topic,
      difficulty: params.difficulty,
      durationMinutes: Math.min(180, Math.max(2, Math.round(params.durationMinutes || createdItems.length * 2))),
      questionIds: createdItems.map((q) => q.id),
      createdByUserId: params.userId,
      createdAt: now,
    };
    this.db.mockTests.unshift(test);
    this.save();
    return {
      test,
      questions: createdItems.map(({ id, subject, topic, difficulty, type, prompt, options, hint }) => ({
        id,
        subject,
        topic,
        difficulty,
        type,
        prompt,
        options,
        hint,
      })),
    };
  }

  listMockTests(userId: string, isAdmin = false): MockTest[] {
    return this.db.mockTests.filter((t) => isAdmin || t.createdByUserId === userId);
  }

  getMockTestPublic(testId: string, userId: string, isAdmin = false): { test: MockTest; questions: PublicMockTestQuestion[] } {
    const test = this.db.mockTests.find((t) => t.id === testId);
    if (!test) throw new ApiValidationError('Mock test not found.', 404);
    if (!isAdmin && test.createdByUserId !== userId) throw new ApiValidationError('Forbidden.', 403);
    const questions = test.questionIds
      .map((qid) => this.db.generatedQuestions.find((g) => g.id === qid))
      .filter((g): g is GeneratedQuestionItem => Boolean(g))
      .map(({ id, subject, topic, difficulty, type, prompt, options, hint }) => ({
        id,
        subject,
        topic,
        difficulty,
        type,
        prompt,
        options,
        hint,
      }));
    return { test, questions };
  }

  submitMockTestAttempt(params: {
    testId: string;
    userId: string;
    userName: string;
    answers: TestAnswerSubmission[];
    timeTakenSec: number;
    isAdmin?: boolean;
  }): TestAttempt {
    const test = this.db.mockTests.find((t) => t.id === params.testId);
    if (!test) throw new ApiValidationError('Mock test not found.', 404);
    if (!params.isAdmin && test.createdByUserId !== params.userId) {
      throw new ApiValidationError('Forbidden.', 403);
    }

    const answerMap = new Map<string, string>();
    for (const a of params.answers ?? []) {
      if (a && typeof a.questionId === 'string') {
        answerMap.set(a.questionId, String(a.answer ?? '').trim());
      }
    }

    const topicTotals = new Map<string, { correct: number; total: number }>();
    const results = test.questionIds
      .map((qid) => this.db.generatedQuestions.find((g) => g.id === qid))
      .filter((g): g is GeneratedQuestionItem => Boolean(g))
      .map((q) => {
        const userAnswer = answerMap.get(q.id) ?? '';
        const normUser = userAnswer.toLowerCase().replace(/\s+/g, ' ').trim();
        const normKey = q.correctAnswer.toLowerCase().replace(/\s+/g, ' ').trim();
        const isCorrect = normUser.length > 0 && normUser === normKey;
        const stat = topicTotals.get(q.topic) ?? { correct: 0, total: 0 };
        stat.total += 1;
        if (isCorrect) stat.correct += 1;
        topicTotals.set(q.topic, stat);
        return {
          questionId: q.id,
          topic: q.topic,
          prompt: q.prompt,
          type: q.type,
          userAnswer,
          correctAnswer: q.correctAnswer,
          isCorrect,
          explanation: q.explanation,
        };
      });

    const correctCount = results.filter((r) => r.isCorrect).length;
    const totalQuestions = results.length;
    const scorePct = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;
    const topicAccuracy = [...topicTotals.entries()].map(([topic, s]) => ({
      topic,
      correct: s.correct,
      total: s.total,
      accuracyPct: Math.round((s.correct / s.total) * 100),
    }));
    const weakTopics = topicAccuracy.filter((t) => t.accuracyPct < 70).map((t) => t.topic);
    const improvementTips =
      weakTopics.length > 0
        ? weakTopics.map((t) => `Review core rules and practice 3–5 more problems in "${t}" using the Step-by-Step Solver.`)
        : ['Strong performance across every topic in this test. Try increasing difficulty to the next level!'];

    const attempt: TestAttempt = {
      id: `att-${crypto.randomUUID().slice(0, 10)}`,
      testId: test.id,
      testTitle: test.title,
      userId: params.userId,
      userName: params.userName,
      totalQuestions,
      correctCount,
      scorePct,
      timeTakenSec: Math.max(0, Math.round(params.timeTakenSec || 0)),
      results,
      topicAccuracy,
      improvementTips,
      submittedAt: new Date().toISOString(),
    };
    this.db.testAttempts.unshift(attempt);
    this.save();
    return attempt;
  }

  getReasoningDashboard(userId: string): ReasoningDashboardStats {
    const mine = this.db.solvedQuestions.filter((q) => q.userId === userId);
    const saved = mine.filter((q) => q.saved);
    const attempts = this.db.testAttempts.filter((a) => a.userId === userId);
    const avgAcc =
      attempts.length > 0
        ? Math.round(attempts.reduce((sum, a) => sum + a.scorePct, 0) / attempts.length)
        : 0;

    const topicAgg = new Map<string, { correct: number; total: number }>();
    for (const a of attempts) {
      for (const t of a.topicAccuracy) {
        const cur = topicAgg.get(t.topic) ?? { correct: 0, total: 0 };
        cur.correct += t.correct;
        cur.total += t.total;
        topicAgg.set(t.topic, cur);
      }
    }
    const weakTopics = [...topicAgg.entries()]
      .map(([topic, s]) => ({
        topic,
        attempts: s.total,
        accuracyPct: Math.round((s.correct / s.total) * 100),
      }))
      .sort((a, b) => a.accuracyPct - b.accuracyPct)
      .slice(0, 5);

    const catAgg = new Map<ReasoningCategory, number>();
    for (const q of mine) catAgg.set(q.category, (catAgg.get(q.category) ?? 0) + 1);
    const categoryBreakdown = [...catAgg.entries()]
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count);

    return {
      totalSolved: mine.length,
      savedCount: saved.length,
      testsTaken: attempts.length,
      averageAccuracyPct: avgAcc,
      recentQuestions: mine.slice(0, 12),
      savedQuestions: saved.slice(0, 20),
      weakTopics,
      categoryBreakdown,
      testHistory: attempts.slice(0, 20),
    };
  }

  addReasoningFeedback(params: {
    userId: string;
    userName: string;
    solvedQuestionId?: string;
    questionText: string;
    reportedIssue: string;
  }): ReasoningFeedbackRecord {
    const rec: ReasoningFeedbackRecord = {
      id: `rfb-${crypto.randomUUID().slice(0, 8)}`,
      userId: params.userId,
      userName: params.userName,
      solvedQuestionId: params.solvedQuestionId,
      questionText: params.questionText.trim().slice(0, 1000),
      reportedIssue: params.reportedIssue.trim().slice(0, 1000),
      status: 'open',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.db.reasoningFeedback.unshift(rec);
    this.save();
    return rec;
  }

  listReasoningFeedback(): ReasoningFeedbackRecord[] {
    return this.db.reasoningFeedback;
  }

  updateReasoningFeedback(id: string, status: 'open' | 'reviewed' | 'resolved', adminNote?: string): ReasoningFeedbackRecord {
    const rec = this.db.reasoningFeedback.find((r) => r.id === id);
    if (!rec) throw new ApiValidationError('Feedback report not found.', 404);
    rec.status = status;
    if (adminNote !== undefined) rec.adminNote = adminNote.trim().slice(0, 600);
    rec.updatedAt = new Date().toISOString();
    this.save();
    return rec;
  }

  getIntelligenceAdminOverview() {
    const catCounts: Record<string, number> = {};
    for (const q of this.db.solvedQuestions) {
      catCounts[q.category] = (catCounts[q.category] ?? 0) + 1;
    }
    return {
      totalSolved: this.db.solvedQuestions.length,
      totalQuestionBank: this.db.generatedQuestions.length,
      totalMockTests: this.db.mockTests.length,
      totalTestAttempts: this.db.testAttempts.length,
      openFeedbackCount: this.db.reasoningFeedback.filter((f) => f.status === 'open').length,
      categoryCounts: catCounts,
      recentFeedback: this.db.reasoningFeedback.slice(0, 25),
    };
  }

  private haversineKm(a: GeoPoint, b: GeoPoint): number {
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);
    const s =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return Number((R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s))).toFixed(2));
  }

  computeOperationalDecision(
    type: OperationalDecisionType,
    params: { serviceArea?: string; pickupDate?: string; coords?: GeoPoint } = {}
  ): OperationalDecisionResult {
    const now = new Date().toISOString();
    const today = params.pickupDate || now.slice(0, 10);

    switch (type) {
      case 'slot-availability': {
        const areas = this.db.serviceAreas.filter(
          (a) => a.active && (!params.serviceArea || a.name === params.serviceArea)
        );
        const items: Record<string, unknown>[] = [];
        for (const area of areas) {
          for (const slot of DEFAULT_TIME_SLOTS) {
            const booked = this.db.bookings.filter(
              (b) =>
                b.serviceArea === area.name &&
                b.pickupDate === today &&
                b.timeSlot === slot &&
                b.status !== 'Cancelled'
            ).length;
            const remaining = Math.max(0, area.dailySlotCapacity - booked);
            items.push({
              serviceArea: area.name,
              date: today,
              timeSlot: slot,
              booked,
              capacity: area.dailySlotCapacity,
              remaining,
              status: remaining === 0 ? 'Full' : remaining <= 1 ? 'Limited' : 'Available',
            });
          }
        }
        const openCount = items.filter((i) => Number(i.remaining) > 0).length;
        return {
          type,
          generatedAt: now,
          summary: `${openCount} of ${items.length} real pickup slots are available on ${today}.`,
          dataSource: 'Live EcoNova Service Areas & Bookings Store',
          items,
          recommendations:
            openCount === 0
              ? ['All configured slots are full for this date. Expand dailySlotCapacity in Admin or select the next day.']
              : ['Steer new bookings toward slots with highest remaining capacity to balance driver workloads.'],
        };
      }

      case 'driver-assignment': {
        const activeDrivers = this.db.drivers.filter((d) => d.active);
        const ranked = activeDrivers
          .map((d) => {
            const openLoad = this.db.bookings.filter(
              (b) => b.assignedDriverId === d.id && b.status !== 'Completed' && b.status !== 'Cancelled'
            ).length;
            const distKm =
              params.coords && d.lastLocation ? this.haversineKm(params.coords, d.lastLocation) : null;
            return {
              driverId: d.id,
              name: d.fullName,
              zone: d.zone,
              status: d.status,
              openLoad,
              distanceKm: distKm,
              score: Math.max(0, 100 - openLoad * 20 - (distKm !== null ? distKm * 3 : 10)),
            };
          })
          .sort((a, b) => b.score - a.score);
        return {
          type,
          generatedAt: now,
          summary:
            ranked.length > 0
              ? `Ranked ${ranked.length} active driver(s) by current workload${params.coords ? ' and real GPS distance' : ''}.`
              : 'No active drivers registered yet. Add drivers in Admin Dashboard first.',
          dataSource: 'Live EcoNova Drivers & Bookings Store',
          items: ranked,
          recommendations:
            ranked.length > 0
              ? [`Best candidate: ${ranked[0].name} (${ranked[0].zone}, open load: ${ranked[0].openLoad}).`]
              : ['Register at least one active driver to enable automatic assignment recommendations.'],
        };
      }

      case 'route-optimization': {
        const pendingWithCoords = this.db.bookings.filter(
          (b) => b.status !== 'Completed' && b.status !== 'Cancelled' && b.pickupCoords
        );
        const ordered: Record<string, unknown>[] = [];
        const remaining = [...pendingWithCoords];
        let current: GeoPoint = params.coords ?? { lat: 16.5449, lng: 81.5212 };
        let totalKm = 0;
        let stop = 1;
        while (remaining.length > 0) {
          let bestIdx = 0;
          let bestDist = Infinity;
          for (let i = 0; i < remaining.length; i++) {
            const d = this.haversineKm(current, remaining[i].pickupCoords!);
            if (d < bestDist) {
              bestDist = d;
              bestIdx = i;
            }
          }
          const next = remaining.splice(bestIdx, 1)[0];
          totalKm += bestDist;
          ordered.push({
            stopNumber: stop++,
            bookingId: next.id,
            area: next.serviceArea,
            address: next.pickupAddress,
            timeSlot: next.timeSlot,
            legDistanceKm: bestDist,
          });
          current = next.pickupCoords!;
        }
        return {
          type,
          generatedAt: now,
          summary:
            ordered.length > 0
              ? `Nearest-neighbor route across ${ordered.length} active geotagged pickup(s): ~${totalKm.toFixed(2)} km total.`
              : 'No active bookings currently carry GPS coordinates for route sequencing.',
          dataSource: 'Live EcoNova Bookings with Real GPS Coordinates',
          items: ordered,
          recommendations:
            ordered.length > 1
              ? ['Dispatch stops in the listed sequence to reduce deadhead travel distance between pickups.']
              : ['Ensure customers pin GPS pickup coordinates during booking to unlock multi-stop optimization.'],
        };
      }

      case 'missed-pickups': {
        const todayStr = now.slice(0, 10);
        const missed = this.db.bookings.filter(
          (b) =>
            b.status !== 'Completed' &&
            b.status !== 'Cancelled' &&
            b.pickupDate < todayStr
        );
        return {
          type,
          generatedAt: now,
          summary: `Detected ${missed.length} overdue/missed pickup booking(s) prior to ${todayStr}.`,
          dataSource: 'Live EcoNova Bookings Store',
          items: missed.map((b) => ({
            bookingId: b.id,
            customerName: b.customerName,
            serviceArea: b.serviceArea,
            pickupDate: b.pickupDate,
            timeSlot: b.timeSlot,
            status: b.status,
            assignedDriverName: b.assignedDriverName ?? 'Unassigned',
          })),
          recommendations:
            missed.length > 0
              ? ['Contact affected customers immediately via Admin Voice Calling or SMS and reassign available drivers.']
              : ['Zero overdue bookings detected in the database.'],
        };
      }

      case 'suspicious-activity': {
        const flags: Record<string, unknown>[] = [];
        for (const tx of this.db.pointTransactions) {
          if (tx.flaggedSuspicious || tx.verifiedKg > 200) {
            flags.push({
              kind: 'EcoPoints Anomaly',
              referenceId: tx.id,
              userName: tx.userName,
              detail: `${tx.verifiedKg} kg / ${tx.points} pts on booking ${tx.bookingId}`,
              createdAt: tx.createdAt,
            });
          }
        }
        const byUserDay = new Map<string, number>();
        for (const b of this.db.bookings) {
          const k = `${b.customerId}|${b.pickupDate}`;
          byUserDay.set(k, (byUserDay.get(k) ?? 0) + 1);
        }
        for (const [key, count] of byUserDay.entries()) {
          if (count > this.db.rewardRules.maxDailyBookingsPerUser) {
            const [uid, date] = key.split('|');
            flags.push({
              kind: 'Booking Velocity Spike',
              referenceId: uid,
              userName: uid,
              detail: `${count} bookings on ${date} (limit: ${this.db.rewardRules.maxDailyBookingsPerUser})`,
              createdAt: date,
            });
          }
        }
        return {
          type,
          generatedAt: now,
          summary: `Found ${flags.length} suspicious activity alert(s) across EcoPoints and booking velocity.`,
          dataSource: 'Live EcoNova PointTransactions & Bookings Store',
          items: flags,
          recommendations:
            flags.length > 0
              ? ['Audit flagged transactions and verify driver before/after photos before releasing rewards.']
              : ['No suspicious velocity or weight anomalies detected right now.'],
        };
      }

      case 'complaint-analysis': {
        const open = this.db.complaints.filter((c) => c.status !== 'Resolved' && c.status !== 'Closed');
        return {
          type,
          generatedAt: now,
          summary: `${open.length} open complaint(s) out of ${this.db.complaints.length} total.`,
          dataSource: 'Live EcoNova Complaints Store',
          items: open.map((c) => ({
            id: c.id,
            category: c.category,
            priority: c.priority,
            status: c.status,
            customerName: c.customerName,
            bookingId: c.bookingId ?? null,
            createdAt: c.createdAt,
          })),
          recommendations:
            open.some((c) => c.priority === 'Urgent')
              ? ['Prioritize Urgent complaints immediately before standard SLA tickets.']
              : ['Continue resolving open complaints within the 24-hour service window.'],
        };
      }
    }
  }

  // =========================================================================
  // EcoNova Next-Generation Smart Ecosystem Persistence
  // =========================================================================

  registerSmartBin(params: {
    label: string;
    locationName: string;
    serviceArea: string;
    wasteStream: WasteRecognitionCategory;
    capacityLiters: number;
    overflowThresholdPct?: number;
    coords?: GeoPoint;
  }): SmartBin {
    const label = params.label.trim();
    if (!label) throw new ApiValidationError('Bin label is required.', 400);
    const now = new Date().toISOString();
    const bin: SmartBin = {
      id: `bin-${crypto.randomUUID().slice(0, 8)}`,
      label,
      locationName: params.locationName.trim() || label,
      serviceArea: params.serviceArea.trim() || 'Bhimavaram Central',
      coords: sanitizeCoordsOptional(params.coords),
      wasteStream: VALID_WASTE_CATEGORIES.includes(params.wasteStream) ? params.wasteStream : 'Biodegradable',
      capacityLiters: Math.min(10000, Math.max(20, Math.round(Number(params.capacityLiters) || 240))),
      overflowThresholdPct: Math.min(99, Math.max(50, Math.round(Number(params.overflowThresholdPct) || 80))),
      status: 'awaiting-data',
      recentReadings: [],
      createdAt: now,
      updatedAt: now,
    };
    this.db.smartBins.unshift(bin);
    this.save();
    return bin;
  }

  ingestBinTelemetry(params: {
    binId: string;
    fillPct: number;
    weightKg?: number;
    batteryPct?: number;
    sourceDeviceId: string;
  }): SmartBin {
    const bin = this.db.smartBins.find((b) => b.id === params.binId);
    if (!bin) throw new ApiValidationError('Smart bin not found.', 404);
    const fillPct = Number(params.fillPct);
    if (!Number.isFinite(fillPct) || fillPct < 0 || fillPct > 100) {
      throw new ApiValidationError('fillPct must be between 0 and 100.', 400);
    }
    const now = new Date().toISOString();
    const reading = {
      timestamp: now,
      fillPct: Math.round(fillPct * 10) / 10,
      weightKg: Number.isFinite(Number(params.weightKg)) ? Math.max(0, Number(params.weightKg)) : undefined,
      batteryPct: Number.isFinite(Number(params.batteryPct))
        ? Math.min(100, Math.max(0, Number(params.batteryPct)))
        : undefined,
      sourceDeviceId: String(params.sourceDeviceId || 'iot-sensor').trim().slice(0, 80),
    };
    bin.lastTelemetry = reading;
    bin.recentReadings.unshift(reading);
    if (bin.recentReadings.length > 30) bin.recentReadings = bin.recentReadings.slice(0, 30);

    const status: SmartBinStatus =
      reading.fillPct >= bin.overflowThresholdPct
        ? 'overflow'
        : reading.fillPct >= Math.max(50, bin.overflowThresholdPct - 20)
        ? 'warning'
        : 'normal';
    bin.status = status;
    bin.updatedAt = now;
    this.save();

    if (status === 'overflow') {
      this.addNotification({
        userId: 'ALL_ADMINS',
        type: 'admin',
        title: `Smart Bin Overflow Alert: ${bin.label}`,
        message: `${bin.locationName} (${bin.serviceArea}) reached ${reading.fillPct}% fill (threshold ${bin.overflowThresholdPct}%).`,
        referenceId: bin.id,
      });
    }
    return bin;
  }

  createCorporateAccount(params: {
    companyName: string;
    industry: string;
    contactEmail: string;
    contactPhone: string;
    ownerUserId: string;
    estimatedMonthlyKg: number;
    locations: Array<Omit<CorporateLocation, 'id'>>;
  }): CorporateAccount {
    if (!params.companyName.trim()) throw new ApiValidationError('Company name is required.', 400);
    const acc: CorporateAccount = {
      id: `corp-${crypto.randomUUID().slice(0, 8)}`,
      companyName: params.companyName.trim(),
      industry: params.industry.trim() || 'Commercial',
      contactEmail: params.contactEmail.trim(),
      contactPhone: params.contactPhone.trim(),
      ownerUserId: params.ownerUserId,
      estimatedMonthlyKg: Math.max(0, Number(params.estimatedMonthlyKg) || 0),
      locations: (params.locations ?? []).map((l) => ({
        id: `loc-${crypto.randomUUID().slice(0, 6)}`,
        name: String(l.name || 'Main Site').trim(),
        address: String(l.address || '').trim(),
        serviceArea: String(l.serviceArea || 'Bhimavaram Central').trim(),
        contactName: String(l.contactName || '').trim(),
        contactPhone: String(l.contactPhone || '').trim(),
      })),
      verified: false,
      createdAt: new Date().toISOString(),
    };
    this.db.corporateAccounts.unshift(acc);
    this.save();
    return acc;
  }

  createRecyclingPartner(params: {
    name: string;
    acceptedCategories: WasteRecognitionCategory[];
    serviceArea: string;
    contactEmail: string;
    contactPhone: string;
    authorizationRef: string;
    verified?: boolean;
  }): RecyclingPartner {
    if (!params.name.trim()) throw new ApiValidationError('Partner name is required.', 400);
    const partner: RecyclingPartner = {
      id: `rp-${crypto.randomUUID().slice(0, 8)}`,
      name: params.name.trim(),
      acceptedCategories: params.acceptedCategories.filter((c) => VALID_WASTE_CATEGORIES.includes(c)),
      serviceArea: params.serviceArea.trim() || 'Bhimavaram Central',
      contactEmail: params.contactEmail.trim(),
      contactPhone: params.contactPhone.trim(),
      authorizationRef: params.authorizationRef.trim() || 'Pending verification',
      verified: Boolean(params.verified),
      createdAt: new Date().toISOString(),
    };
    this.db.recyclingPartners.unshift(partner);
    this.save();
    return partner;
  }

  issueDigitalCertificate(params: {
    bookingId: string;
    partnerName: string;
    requestingUserId: string;
    isAdmin: boolean;
  }): DigitalCertificate {
    const booking = this.db.bookings.find((b) => b.id === params.bookingId);
    if (!booking) throw new ApiValidationError('Booking not found.', 404);
    if (!params.isAdmin && booking.customerId !== params.requestingUserId) {
      throw new ApiValidationError('Forbidden.', 403);
    }
    if (booking.status !== 'Completed') {
      throw new ApiValidationError('Digital recycling certificates can only be issued for Completed bookings.', 400);
    }
    const existing = this.db.certificates.find((c) => c.bookingId === booking.id);
    if (existing) return existing;

    const verifiedKg = booking.actualQuantityKg ?? booking.estimatedQtyKg;
    const issuedAt = new Date().toISOString();
    const certNumber = `ECN-CERT-${booking.pickupDate.replace(/-/g, '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const verificationHash = crypto
      .createHash('sha256')
      .update(`${certNumber}|${booking.id}|${verifiedKg}|${issuedAt}`)
      .digest('hex')
      .slice(0, 16)
      .toUpperCase();

    const cert: DigitalCertificate = {
      id: `cert-${crypto.randomUUID().slice(0, 8)}`,
      certificateNumber: certNumber,
      bookingId: booking.id,
      issuedToName: booking.customerName,
      issuedToUserId: booking.customerId,
      partnerName: params.partnerName.trim() || 'EcoNova Verified Recovery Partner',
      wasteCategory: booking.wasteCategory,
      verifiedKg,
      pickupDate: booking.pickupDate,
      serviceArea: booking.serviceArea,
      issuedAt,
      verificationHash,
    };
    this.db.certificates.unshift(cert);
    this.save();
    return cert;
  }

  createDumpingReport(params: {
    reporterUserId: string;
    reporterName: string;
    title: string;
    description: string;
    locationLabel: string;
    serviceArea: string;
    coords?: GeoPoint;
    severity: 'Low' | 'Medium' | 'High';
    photos?: UploadedPhoto[];
  }): IllegalDumpingReport {
    if (!params.title.trim() || !params.locationLabel.trim()) {
      throw new ApiValidationError('Title and location are required for illegal dumping reports.', 400);
    }
    const now = new Date().toISOString();
    const report: IllegalDumpingReport = {
      id: `dmp-${crypto.randomUUID().slice(0, 8)}`,
      reporterUserId: params.reporterUserId,
      reporterName: params.reporterName,
      title: params.title.trim().slice(0, 160),
      description: params.description.trim().slice(0, 1500),
      locationLabel: params.locationLabel.trim().slice(0, 200),
      serviceArea: params.serviceArea.trim() || 'Bhimavaram Central',
      coords: sanitizeCoordsOptional(params.coords),
      severity: ['Low', 'Medium', 'High'].includes(params.severity) ? params.severity : 'Medium',
      photos: sanitizePhotosList(params.photos),
      status: 'Reported',
      createdAt: now,
      updatedAt: now,
    };
    this.db.dumpingReports.unshift(report);
    this.save();
    this.addNotification({
      userId: 'ALL_ADMINS',
      type: 'admin',
      title: `Illegal Dumping Reported: ${report.severity}`,
      message: `${report.title} at ${report.locationLabel} (${report.serviceArea}).`,
      referenceId: report.id,
    });
    return report;
  }

  updateDumpingReportStatus(id: string, status: DumpingReportStatus, adminNote?: string): IllegalDumpingReport {
    const report = this.db.dumpingReports.find((r) => r.id === id);
    if (!report) throw new ApiValidationError('Illegal dumping report not found.', 404);
    report.status = status;
    if (adminNote !== undefined) report.adminNote = adminNote.trim().slice(0, 600);
    report.updatedAt = new Date().toISOString();
    this.save();
    this.addNotification({
      userId: report.reporterUserId,
      type: 'complaint',
      title: `Dumping Report Updated: ${status}`,
      message: `${report.title} is now marked "${status}".`,
      referenceId: report.id,
    });
    return report;
  }

  clockStaffAttendance(params: {
    userId: string;
    staffName: string;
    role: string;
    action: 'clock-in' | 'clock-out';
    note?: string;
    coords?: GeoPoint;
  }): StaffAttendanceLog {
    const entry: StaffAttendanceLog = {
      id: `attd-${crypto.randomUUID().slice(0, 8)}`,
      userId: params.userId,
      staffName: params.staffName,
      role: params.role,
      action: params.action,
      note: params.note?.trim().slice(0, 300),
      coords: sanitizeCoordsOptional(params.coords),
      timestamp: new Date().toISOString(),
    };
    this.db.staffAttendance.unshift(entry);
    this.save();
    return entry;
  }

  logVehicleMaintenance(params: {
    vehicleNumber: string;
    driverName: string;
    loggedByUserId: string;
    odometerKm: number;
    serviceType: string;
    notes?: string;
    nextServiceKm: number;
    nextServiceDate: string;
  }): VehicleMaintenanceLog {
    if (!params.vehicleNumber.trim()) throw new ApiValidationError('Vehicle number is required.', 400);
    const odometerKm = Math.max(0, Number(params.odometerKm) || 0);
    const parsedNextKm = Number(params.nextServiceKm);
    const nextServiceKm = Number.isFinite(parsedNextKm) && parsedNextKm > 0 ? parsedNextKm : odometerKm + 5000;
    const kmRemaining = nextServiceKm - odometerKm;
    const daysUntil = params.nextServiceDate
      ? Math.ceil((new Date(params.nextServiceDate).getTime() - Date.now()) / 86400000)
      : 999;

    let predictiveFlag: 'ok' | 'due-soon' | 'overdue' = 'ok';
    let predictiveMessage = `Service on track (${kmRemaining} km remaining).`;
    if (kmRemaining <= 0 || daysUntil < 0) {
      predictiveFlag = 'overdue';
      predictiveMessage = 'Maintenance overdue based on logged odometer/service date. Schedule immediately.';
    } else if (kmRemaining <= 500 || daysUntil <= 14) {
      predictiveFlag = 'due-soon';
      predictiveMessage = `Maintenance due soon (${kmRemaining} km / ${Math.max(0, daysUntil)} days remaining).`;
    }

    const log: VehicleMaintenanceLog = {
      id: `mnt-${crypto.randomUUID().slice(0, 8)}`,
      vehicleNumber: params.vehicleNumber.trim().toUpperCase(),
      driverName: params.driverName.trim() || 'Driver',
      loggedByUserId: params.loggedByUserId,
      odometerKm,
      serviceType: params.serviceType.trim() || 'Routine Inspection',
      notes: params.notes?.trim().slice(0, 600),
      nextServiceKm,
      nextServiceDate: params.nextServiceDate || new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10),
      predictiveFlag,
      predictiveMessage,
      createdAt: new Date().toISOString(),
    };
    this.db.vehicleMaintenance.unshift(log);
    this.save();
    return log;
  }

  upsertPricingPlan(params: {
    id?: string;
    name: string;
    audience: 'household' | 'business' | 'bulk-corporate';
    priceInrMonthly: number;
    includedPickupsPerMonth: number;
    features: string[];
    active: boolean;
  }): ServicePricingPlan {
    const existing = params.id ? this.db.pricingPlans.find((p) => p.id === params.id) : undefined;
    const cleanName = typeof params.name === 'string' ? params.name.trim() : '';
    const cleanFeatures = Array.isArray(params.features)
      ? params.features.map((f) => String(f ?? '').trim()).filter(Boolean).slice(0, 10)
      : [];
    const now = new Date().toISOString();
    if (existing) {
      existing.name = cleanName || existing.name;
      existing.audience = params.audience;
      existing.priceInrMonthly = Math.max(0, Math.round(Number(params.priceInrMonthly) || 0));
      existing.includedPickupsPerMonth = Math.max(1, Math.round(Number(params.includedPickupsPerMonth) || 1));
      existing.features = cleanFeatures.length > 0 ? cleanFeatures : existing.features;
      existing.active = Boolean(params.active);
      existing.updatedAt = now;
      this.save();
      return existing;
    }
    if (!cleanName) {
      throw new ApiValidationError('Pricing plan name is required.', 400);
    }
    const plan: ServicePricingPlan = {
      id: `plan-${crypto.randomUUID().slice(0, 8)}`,
      name: cleanName,
      audience: params.audience,
      priceInrMonthly: Math.max(0, Math.round(Number(params.priceInrMonthly) || 0)),
      includedPickupsPerMonth: Math.max(1, Math.round(Number(params.includedPickupsPerMonth) || 1)),
      features: cleanFeatures,
      active: Boolean(params.active),
      updatedAt: now,
    };
    this.db.pricingPlans.push(plan);
    this.save();
    return plan;
  }

  selectSubscription(params: {
    userId: string;
    userName: string;
    planId: string;
    paymentGatewayConfigured: boolean;
  }): CustomerSubscription {
    const plan = this.db.pricingPlans.find((p) => p.id === params.planId && p.active);
    if (!plan) throw new ApiValidationError('Selected plan was not found or is inactive.', 404);
    const existingPending = this.db.subscriptions.find(
      (s) => s.userId === params.userId && s.planId === plan.id && (s.paymentStatus === 'pending-gateway-config' || s.paymentStatus === 'requested')
    );
    if (existingPending) return existingPending;
    const sub: CustomerSubscription = {
      id: `sub-${crypto.randomUUID().slice(0, 8)}`,
      userId: params.userId,
      userName: params.userName,
      planId: plan.id,
      planName: plan.name,
      priceInrMonthly: plan.priceInrMonthly,
      paymentStatus: params.paymentGatewayConfigured ? 'requested' : 'pending-gateway-config',
      note: params.paymentGatewayConfigured
        ? 'Subscription request saved. Complete checkout with configured payment gateway.'
        : 'Payment gateway is not configured on the server. Request recorded honestly without charging or simulating payment success.',
      createdAt: new Date().toISOString(),
    };
    this.db.subscriptions.unshift(sub);
    this.save();
    return sub;
  }

  getOrCreateReferral(userId: string): ReferralRecord {
    let ref = this.db.referrals.find((r) => r.userId === userId);
    if (!ref) {
      ref = {
        userId,
        referralCode: `ECO-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
        referredUserIds: [],
        bonusPointsEarned: 0,
        createdAt: new Date().toISOString(),
      };
      this.db.referrals.push(ref);
      this.save();
    }
    return ref;
  }

  createCampaign(params: {
    title: string;
    description: string;
    serviceArea: string;
    targetKg: number;
    startDate: string;
    endDate: string;
    rewardPoints: number;
    createdByUserId: string;
  }): CommunityCampaign {
    if (!params.title.trim()) throw new ApiValidationError('Campaign title is required.', 400);
    const camp: CommunityCampaign = {
      id: `cmp-${crypto.randomUUID().slice(0, 8)}`,
      title: params.title.trim().slice(0, 140),
      description: params.description.trim().slice(0, 1000),
      serviceArea: params.serviceArea.trim() || 'All Areas',
      targetKg: Math.max(10, Number(params.targetKg) || 100),
      startDate: params.startDate || new Date().toISOString().slice(0, 10),
      endDate: params.endDate || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
      rewardPoints: Math.max(0, Math.round(Number(params.rewardPoints) || 50)),
      participantIds: [],
      createdByUserId: params.createdByUserId,
      createdAt: new Date().toISOString(),
    };
    this.db.campaigns.unshift(camp);
    this.save();
    return camp;
  }

  joinCampaign(campaignId: string, userId: string): CommunityCampaign {
    const camp = this.db.campaigns.find((c) => c.id === campaignId);
    if (!camp) throw new ApiValidationError('Campaign not found.', 404);
    if (!camp.participantIds.includes(userId)) {
      camp.participantIds.push(userId);
      this.save();
    }
    return camp;
  }

  getNextGenSnapshot(
    userId: string,
    isAdmin: boolean,
    iotKeyConfigured: boolean,
    paymentGatewayConfigured: boolean,
    isStaff: boolean = isAdmin
  ) {
    return {
      bins: this.db.smartBins,
      iotKeyConfigured,
      corporateAccounts: isAdmin
        ? this.db.corporateAccounts
        : this.db.corporateAccounts.filter((c) => c.ownerUserId === userId),
      recyclingPartners: this.db.recyclingPartners,
      certificates: isAdmin
        ? this.db.certificates
        : this.db.certificates.filter((c) => c.issuedToUserId === userId),
      dumpingReports: isAdmin
        ? this.db.dumpingReports
        : this.db.dumpingReports.filter((r) => r.reporterUserId === userId),
      attendanceLogs: isAdmin
        ? this.db.staffAttendance.slice(0, 50)
        : isStaff
        ? this.db.staffAttendance.filter((a) => a.userId === userId).slice(0, 25)
        : [],
      maintenanceLogs: isStaff ? this.db.vehicleMaintenance.slice(0, 50) : [],
      pricingPlans: this.db.pricingPlans,
      subscriptions: isAdmin
        ? this.db.subscriptions
        : this.db.subscriptions.filter((s) => s.userId === userId),
      paymentGatewayConfigured,
      referral: this.getOrCreateReferral(userId),
      campaigns: this.db.campaigns,
    };
  }
}

