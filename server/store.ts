import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  INITIAL_BIOGAS_FACILITIES,
  INITIAL_BIOGAS_MONTHLY,
  INITIAL_DONATION_RECORDS,
  INITIAL_FOOD_LISTINGS,
  INITIAL_FORECAST_ITEMS,
  INITIAL_RECEIVERS,
  INITIAL_TRACKING_ITEMS,
  INITIAL_WASTE_REQUESTS,
} from '../src/data/mockData.ts';
import type {
  AuditLogEntry,
  AuthUser,
  BiogasFacility,
  BiogasMonthlyMetric,
  BiogasStatus,
  DonationRecord,
  DonationStatus,
  FoodCategory,
  FoodListing,
  GeoPoint,
  MealAllocation,
  MealAllocationStatus,
  PathwayLabel,
  QuantityUnit,
  ReceiverOrg,
  SurplusForecastItem,
  TrackingItem,
  TrackingStatus,
  TrackingTimelineEvent,
  UploadedPhoto,
  UserRole,
  WastePickupRequest,
  WasteType,
} from '../src/types/econova.ts';
import { BHIMAVARAM_CENTER } from '../src/utils/distance.ts';
import {
  evaluateListingPriority,
  FOOD_SAFETY_RULES,
  mapFoodCategoryToWasteType,
  WASTE_TYPE_YIELD_RATES,
} from '../src/utils/safetyAndPriority.ts';

export interface StoredUserRecord extends AuthUser {
  passwordHash: string;
}

export interface PasswordResetRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAtMs: number;
  used: boolean;
  createdAt: string;
}

export interface PersistedDatabase {
  listings: FoodListing[];
  records: DonationRecord[];
  wasteRequests: WastePickupRequest[];
  trackingItems: TrackingItem[];
  users: StoredUserRecord[];
  passwordResets: PasswordResetRecord[];
  auditLogs: AuditLogEntry[];
}

export interface ImpactSummary {
  totalMealsSaved: number;
  verifiedDonationsCompleted: number;
  organicWasteDivertedKg: number;
  estimatedBiogasM3: number;
  estimatedCo2AvoidedKg: number;
}

export class ApiValidationError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const DB_FILE = path.resolve(DATA_DIR, 'econova-db.json');

if (!DB_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid database storage path configuration');
}

const FORBIDDEN_TEMP_PATTERN =
  /temp|thermometer|celsius|fahrenheit|cold.?chain|refrigerat|degrees|°c|°f/i;

export function assertNoTemperaturePayload(input: unknown): void {
  const serialized = JSON.stringify(input ?? {});
  if (FORBIDDEN_TEMP_PATTERN.test(serialized)) {
    throw new ApiValidationError(
      'Temperature fields or thermal logs are prohibited by EcoNova safety policy. Use category duration limits and the 3-item hygiene checklist.',
      400
    );
  }
}

const VALID_TRACKING_STATUSES: TrackingStatus[] = [
  'Pending / Logged',
  'Confirmed / Assigned',
  'In Transit / Picked Up',
  'Completed / Delivered',
  'Cancelled / Rerouted',
];

export interface MealAllocationSummary {
  totalMeals: number;
  allocatedMeals: number;
  remainingMeals: number;
  allocations: MealAllocation[];
}

export function computeMealAllocationSummary(listing: FoodListing): MealAllocationSummary {
  const allocations = Array.isArray(listing.allocations) ? listing.allocations : [];
  const totalMeals = Math.max(0, Math.round(listing.estimatedMeals));
  const activeAllocated = allocations
    .filter((a) => a.status !== 'Cancelled')
    .reduce((sum, a) => sum + Math.max(0, Math.round(a.allocatedMeals)), 0);

  // Backward compatibility: legacy single-NGO matched/picked-up/delivered listings without allocation rows
  const effectiveAllocated =
    allocations.length > 0
      ? Math.min(totalMeals, activeAllocated)
      : listing.status === 'Matched' ||
        listing.status === 'Picked Up' ||
        listing.status === 'Delivered'
      ? totalMeals
      : 0;

  return {
    totalMeals,
    allocatedMeals: effectiveAllocated,
    remainingMeals: Math.max(0, totalMeals - effectiveAllocated),
    allocations,
  };
}

function withAllocationSummary(listing: FoodListing): FoodListing {
  const summary = computeMealAllocationSummary(listing);
  return {
    ...listing,
    allocatedMeals: summary.allocatedMeals,
    remainingMeals: summary.remainingMeals,
    allocations: summary.allocations,
  };
}

function sanitizeCoords(raw: unknown, fallback: GeoPoint = BHIMAVARAM_CENTER): GeoPoint {
  if (raw && typeof raw === 'object') {
    const candidate = raw as { lat?: unknown; lng?: unknown };
    const lat = Number(candidate.lat);
    const lng = Number(candidate.lng);
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180
    ) {
      return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
    }
  }
  return fallback;
}

function sanitizePhotos(raw: unknown): UploadedPhoto[] {
  if (!Array.isArray(raw)) return [];
  const clean: UploadedPhoto[] = [];
  for (const item of raw.slice(0, 5)) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Partial<UploadedPhoto>;
    const url = typeof p.url === 'string' ? p.url.trim() : '';
    if (!url) continue;
    const isSafeApiUrl = url.startsWith('/api/uploads/');
    const isSafeDataImage = /^data:image\/(jpeg|png|webp);base64,/i.test(url);
    if (!isSafeApiUrl && !isSafeDataImage) continue;

    clean.push({
      id: typeof p.id === 'string' && p.id.trim() ? p.id.trim() : `ph-${crypto.randomUUID().slice(0, 8)}`,
      url,
      caption: typeof p.caption === 'string' ? p.caption.trim().slice(0, 140) : undefined,
      uploadedAt: typeof p.uploadedAt === 'string' ? p.uploadedAt : new Date().toISOString(),
      sizeBytes: Number.isFinite(Number(p.sizeBytes)) ? Number(p.sizeBytes) : 0,
      mimeType: typeof p.mimeType === 'string' ? p.mimeType : 'image/jpeg',
    });
  }
  return clean;
}

export function createFreshSeedDatabase(): PersistedDatabase {
  const now = Date.now();
  const MIN = 60 * 1000;
  const HR = 60 * MIN;

  const listings = INITIAL_FOOD_LISTINGS.map((item) => ({
    ...item,
    createdAtMs: now - item.preparedHoursAgo * HR,
    expiresAtMs:
      item.id === 'FD-1051'
        ? now - 12 * MIN
        : item.id === 'FD-1048'
        ? now + 90 * MIN
        : item.id === 'FD-1047'
        ? now + 108 * MIN
        : now + Math.max(0.5, item.maxSafeHours - item.preparedHoursAgo) * HR,
  }));

  const nowIso = new Date(now).toISOString();
  const initialAuditLogs: AuditLogEntry[] = [
    {
      id: 'AUD-1003',
      actorUid: 'system-seed',
      actorName: 'EcoNova Dispatch',
      actorRole: 'admin',
      action: 'TRACKING_LOGGED',
      targetId: 'ECO-2026-1042',
      pathway: 'Food Donation',
      note: 'Safety-verified 4h Cooked Meals listing FD-1048 queued for NGO pickup in Bhimavaram.',
      coords: BHIMAVARAM_CENTER,
      createdAt: new Date(now - 25 * MIN).toISOString(),
    },
    {
      id: 'AUD-1002',
      actorUid: 'system-seed',
      actorName: 'GreenCycle Biogas Ops',
      actorRole: 'biogas-operator',
      action: 'WASTE_MATCHED',
      targetId: 'ECO-2026-1045',
      pathway: 'Waste-to-Biogas',
      note: 'Organic waste batch BIO-402 assigned to GreenCycle Digester Plant 2.',
      coords: { lat: 16.5449, lng: 81.5212 },
      createdAt: new Date(now - 55 * MIN).toISOString(),
    },
    {
      id: 'AUD-1001',
      actorUid: 'system-seed',
      actorName: 'EcoNova Platform',
      actorRole: 'admin',
      action: 'DEMO_INITIALIZED',
      targetId: 'Bhimavaram-Hub',
      pathway: 'System',
      note: 'Two-pathway food rescue & anaerobic biogas ledger initialized.',
      coords: BHIMAVARAM_CENTER,
      createdAt: nowIso,
    },
  ];

  return {
    listings,
    records: INITIAL_DONATION_RECORDS.map((r) => ({ ...r })),
    wasteRequests: INITIAL_WASTE_REQUESTS.map((w) => ({ ...w })),
    trackingItems: INITIAL_TRACKING_ITEMS.map((t) => ({
      ...t,
      photos: [...t.photos],
      timeline: t.timeline.map((evt) => ({ ...evt })),
    })),
    users: [],
    passwordResets: [],
    auditLogs: initialAuditLogs,
  };
}

export class EcoNovaStore {
  private db: PersistedDatabase;
  private receivers: ReceiverOrg[] = [...INITIAL_RECEIVERS];
  private readonly facilities: BiogasFacility[] = INITIAL_BIOGAS_FACILITIES;
  private readonly forecasts: SurplusForecastItem[] = INITIAL_FORECAST_ITEMS;
  private readonly monthlyBiogas: BiogasMonthlyMetric[] = INITIAL_BIOGAS_MONTHLY;

  private readonly dbPath: string;

  constructor(dbPath: string = DB_FILE) {
    this.dbPath = dbPath;
    this.db = this.loadFromDisk();
  }

  private loadFromDisk(): PersistedDatabase {
    try {
      if (fs.existsSync(this.dbPath)) {
        const raw = fs.readFileSync(this.dbPath, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<PersistedDatabase>;
        if (
          Array.isArray(parsed.listings) &&
          Array.isArray(parsed.records) &&
          Array.isArray(parsed.wasteRequests)
        ) {
          const trackingItems = Array.isArray(parsed.trackingItems)
            ? parsed.trackingItems
            : INITIAL_TRACKING_ITEMS.map((t) => ({
                ...t,
                photos: [...t.photos],
                timeline: t.timeline.map((evt) => ({ ...evt })),
              }));
          return {
            listings: parsed.listings,
            records: parsed.records,
            wasteRequests: parsed.wasteRequests,
            trackingItems,
            users: Array.isArray(parsed.users) ? parsed.users : [],
            passwordResets: Array.isArray(parsed.passwordResets) ? parsed.passwordResets : [],
            auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
          };
        }
      }
    } catch {
      // Fall back to fresh seed data if file is missing or unreadable
    }
    const seed = createFreshSeedDatabase();
    this.saveToDisk(seed);
    return seed;
  }

  private saveToDisk(data: PersistedDatabase = this.db): void {
    const dir = path.dirname(this.dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpPath = `${this.dbPath}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmpPath, this.dbPath);
  }

  private generateTrackingId(): string {
    for (let attempt = 0; attempt < 20; attempt++) {
      const code = `ECO-2026-${Math.floor(1052 + Math.random() * 8900)}`;
      if (!this.db.trackingItems.some((t) => t.trackingId === code)) {
        return code;
      }
    }
    return `ECO-2026-${Date.now().toString().slice(-4)}`;
  }

  computeImpact(): ImpactSummary {
    const totalMealsSaved = this.db.records
      .filter((r) => r.pathway === 'Food Donation')
      .reduce((sum, r) => sum + r.mealsCount, 0);

    const verifiedDonationsCompleted = this.db.records.filter(
      (r) => r.pathway === 'Food Donation'
    ).length;

    const priorMonthsWasteKg = this.monthlyBiogas
      .slice(0, 5)
      .reduce((sum, m) => sum + m.wasteDivertedKg, 0);
    const activeDecWasteKg = this.db.wasteRequests
      .filter((w) => w.status !== 'Collection Scheduled')
      .reduce((sum, w) => sum + w.weightKg, 0);
    const organicWasteDivertedKg = priorMonthsWasteKg + activeDecWasteKg;

    const priorMonthsBiogasM3 = this.monthlyBiogas
      .slice(0, 5)
      .reduce((sum, m) => sum + m.biogasGeneratedM3, 0);
    const activeDecBiogasM3 = this.db.wasteRequests.reduce(
      (sum, w) =>
        sum +
        (w.status === 'Biogas Verified'
          ? w.verifiedBiogasM3
          : w.status !== 'Collection Scheduled'
          ? w.estimatedBiogasM3
          : 0),
      0
    );
    const estimatedBiogasM3 = Math.round(priorMonthsBiogasM3 + activeDecBiogasM3);

    const foodCo2Kg = this.db.records
      .filter((r) => r.pathway === 'Food Donation')
      .reduce((sum, r) => sum + r.co2OffsetKg, 0);
    const priorBiogasCo2Kg = Math.round(priorMonthsWasteKg * 0.35);
    const activeBiogasCo2Kg = this.db.wasteRequests
      .filter((w) => w.status !== 'Collection Scheduled')
      .reduce((sum, w) => sum + w.co2OffsetKg, 0);
    const estimatedCo2AvoidedKg = foodCo2Kg + priorBiogasCo2Kg + activeBiogasCo2Kg;

    return {
      totalMealsSaved,
      verifiedDonationsCompleted,
      organicWasteDivertedKg,
      estimatedBiogasM3,
      estimatedCo2AvoidedKg,
    };
  }

  getState() {
    const nowMs = Date.now();
    const sortedListings = [...this.db.listings]
      .map((l) => withAllocationSummary(l))
      .sort(
        (a, b) =>
          evaluateListingPriority(b, nowMs).priorityScore -
          evaluateListingPriority(a, nowMs).priorityScore
      );

    return {
      listings: sortedListings,
      receivers: this.receivers,
      records: this.db.records,
      forecasts: this.forecasts,
      facilities: this.facilities,
      wasteRequests: this.db.wasteRequests,
      monthlyBiogas: this.monthlyBiogas,
      trackingItems: this.db.trackingItems,
      auditLogs: this.db.auditLogs,
      impact: this.computeImpact(),
      serverTimeMs: nowMs,
    };
  }

  createListing(rawPayload: Record<string, unknown>): FoodListing {
    assertNoTemperaturePayload(rawPayload);

    const title = typeof rawPayload.title === 'string' ? rawPayload.title.trim() : '';
    const donorName =
      typeof rawPayload.donorName === 'string' ? rawPayload.donorName.trim() : '';
    const donorType = rawPayload.donorType as FoodListing['donorType'];
    const category = rawPayload.category as FoodCategory;
    const quantityValue = Number(rawPayload.quantityValue);
    const quantityUnit = rawPayload.quantityUnit as QuantityUnit;
    const location =
      typeof rawPayload.location === 'string' ? rawPayload.location.trim() : '';
    const neighborhood =
      typeof rawPayload.neighborhood === 'string' && rawPayload.neighborhood.trim()
        ? rawPayload.neighborhood.trim()
        : 'Bhimavaram Central';
    const pickupWindow =
      typeof rawPayload.pickupWindow === 'string' ? rawPayload.pickupWindow.trim() : '';
    const preparedHoursAgo = Number(rawPayload.preparedHoursAgo ?? 0.5);
    const checklistVerified = rawPayload.checklistVerified === true;
    const notes =
      typeof rawPayload.notes === 'string' && rawPayload.notes.trim()
        ? rawPayload.notes.trim()
        : undefined;
    const photos = sanitizePhotos(rawPayload.photos);
    const coords = sanitizeCoords(rawPayload.coords, {
      lat: Number((BHIMAVARAM_CENTER.lat + (Math.random() - 0.5) * 0.014).toFixed(6)),
      lng: Number((BHIMAVARAM_CENTER.lng + (Math.random() - 0.5) * 0.016).toFixed(6)),
    });

    if (!title || title.length > 160) {
      throw new ApiValidationError('A valid surplus item title (1-160 chars) is required.');
    }
    if (!donorName) {
      throw new ApiValidationError('Donor business name is required.');
    }
    if (!['Bakery', 'Restaurant', 'Supermarket', 'Catering Kitchen'].includes(donorType)) {
      throw new ApiValidationError('Invalid donor business type.');
    }
    const rule = FOOD_SAFETY_RULES[category];
    if (!rule) {
      throw new ApiValidationError('Invalid food category.');
    }
    if (!checklistVerified) {
      throw new ApiValidationError(
        'All 3 mandatory food safety checklist items must be confirmed before publishing.'
      );
    }
    if (!Number.isFinite(quantityValue) || quantityValue <= 0 || quantityValue > 10000) {
      throw new ApiValidationError('Quantity must be a positive number.');
    }
    if (quantityUnit !== 'meals' && quantityUnit !== 'kg') {
      throw new ApiValidationError('Quantity unit must be meals or kg.');
    }
    if (!location || !pickupWindow) {
      throw new ApiValidationError('Pickup location and pickup window are required.');
    }
    if (
      !Number.isFinite(preparedHoursAgo) ||
      preparedHoursAgo < 0 ||
      preparedHoursAgo >= rule.maxSafeHours
    ) {
      throw new ApiValidationError(
        `Elapsed preparation time must be less than the ${rule.maxSafeHours}-hour safe limit for ${rule.label}.`
      );
    }

    const estimatedMeals =
      quantityUnit === 'meals'
        ? Math.round(quantityValue)
        : Math.max(1, Math.round(quantityValue * rule.mealsPerKg));
    const estimatedWeightKg =
      quantityUnit === 'kg'
        ? Math.round(quantityValue)
        : Math.max(1, Math.round(quantityValue * rule.kgPerMeal));

    const now = Date.now();
    const remainingMs = Math.max(
      30 * 60 * 1000,
      (rule.maxSafeHours - preparedHoursAgo) * 3600 * 1000
    );

    const listingId = `FD-${Math.floor(1052 + Math.random() * 8900)}`;
    const trackingId = this.generateTrackingId();
    const otpCode = String(Math.floor(1000 + Math.random() * 9000));

    const listing: FoodListing = {
      id: listingId,
      trackingId,
      donorName,
      donorType,
      title,
      category,
      quantityValue,
      quantityUnit,
      estimatedMeals,
      estimatedWeightKg,
      allocatedMeals: 0,
      remainingMeals: estimatedMeals,
      allocations: [],
      location,
      neighborhood,
      distanceKm: Number(rawPayload.distanceKm) > 0 ? Number(rawPayload.distanceKm) : 1.5,
      coords,
      preparedHoursAgo,
      maxSafeHours: rule.maxSafeHours,
      createdAtMs: now - preparedHoursAgo * 3600 * 1000,
      expiresAtMs: now + remainingMs,
      pickupWindow,
      checklistVerified: true,
      status: 'Listed',
      otpCode,
      notes,
      photos,
    };

    const recommendedReceiver = this.receivers[0];
    const nowIso = new Date(now).toISOString();
    const priority = evaluateListingPriority(listing, now);

    const trackingItem: TrackingItem = {
      trackingId,
      pathway: 'Food Donation',
      linkedEntityId: listingId,
      title,
      quantityLabel: `${estimatedMeals} meals (${estimatedWeightKg} kg)`,
      donorOrGenerator: donorName,
      destinationName: recommendedReceiver
        ? `${recommendedReceiver.name} (Pending Claim)`
        : 'Verified NGO Network',
      originLabel: location,
      destinationLabel: recommendedReceiver?.neighborhood ?? 'Bhimavaram NGO Sector',
      originCoords: coords,
      destCoords: recommendedReceiver?.coords ?? BHIMAVARAM_CENTER,
      currentCoords: coords,
      status: 'Pending / Logged',
      otpCode,
      urgencyLabel: priority.urgencyBadge,
      urgencyRank: priority.priorityScore,
      estimatedWindow: pickupWindow,
      createdAt: nowIso,
      updatedAt: nowIso,
      photos,
      timeline: [
        {
          id: `evt-${crypto.randomUUID().slice(0, 8)}`,
          status: 'Pending / Logged',
          timestamp: nowIso,
          location,
          note: `Safety-verified ${rule.maxSafeHours}h ${rule.label} listing logged (3/3 hygiene checklist confirmed).`,
          updatedByRole: 'Donor',
          photos,
        },
      ],
    };

    this.db.listings = [listing, ...this.db.listings];
    this.db.trackingItems = [trackingItem, ...this.db.trackingItems];
    this.saveToDisk();
    return listing;
  }

  getListingById(listingId: string): FoodListing | null {
    const found = this.db.listings.find((l) => l.id === listingId);
    return found ? withAllocationSummary(found) : null;
  }

  registerVerifiedNgoReceiver(org: ReceiverOrg): void {
    const idx = this.receivers.findIndex((r) => r.id === org.id);
    if (idx === -1) {
      this.receivers = [...this.receivers, org];
    } else {
      this.receivers = this.receivers.map((r, i) => (i === idx ? org : r));
    }
  }

  getListingAllocations(listingId: string): {
    listingId: string;
    title: string;
    totalMeals: number;
    allocatedMeals: number;
    remainingMeals: number;
    isExpired: boolean;
    checklistVerified: boolean;
    status: DonationStatus;
    allocations: MealAllocation[];
  } {
    const listing = this.db.listings.find((l) => l.id === listingId);
    if (!listing) {
      throw new ApiValidationError(`Food listing ${listingId} not found.`, 404);
    }
    const summary = computeMealAllocationSummary(listing);
    return {
      listingId: listing.id,
      title: listing.title,
      totalMeals: summary.totalMeals,
      allocatedMeals: summary.allocatedMeals,
      remainingMeals: summary.remainingMeals,
      isExpired: listing.expiresAtMs <= Date.now(),
      checklistVerified: listing.checklistVerified === true,
      status: listing.status,
      allocations: summary.allocations,
    };
  }

  private assertListingEligibleForAllocation(listing: FoodListing): void {
    if (listing.status === 'Delivered') {
      throw new ApiValidationError(
        `Listing ${listing.id} has already been delivered and cannot be allocated.`,
        409
      );
    }
    if (!listing.checklistVerified) {
      throw new ApiValidationError(
        `Listing ${listing.id} has not passed the mandatory 3-item food safety checklist and cannot be allocated.`,
        400
      );
    }
    if (listing.expiresAtMs <= Date.now()) {
      throw new ApiValidationError(
        `Listing ${listing.id} has exceeded its safe storage window (${listing.maxSafeHours}h) and must be rerouted to biogas.`,
        400
      );
    }
  }

  private deriveListingStatusFromAllocations(
    listing: FoodListing,
    allocations: MealAllocation[]
  ): {
    status: DonationStatus;
    allocatedMeals: number;
    remainingMeals: number;
    matchedReceiverId?: string;
    matchedReceiverName?: string;
    matchedReceiverType?: FoodListing['matchedReceiverType'];
  } {
    const totalMeals = Math.max(0, Math.round(listing.estimatedMeals));
    const active = allocations.filter((a) => a.status !== 'Cancelled');
    const allocatedMeals = active.reduce((sum, a) => sum + a.allocatedMeals, 0);
    const remainingMeals = Math.max(0, totalMeals - allocatedMeals);

    if (active.length === 0) {
      return {
        status: 'Listed',
        allocatedMeals: 0,
        remainingMeals: totalMeals,
        matchedReceiverId: undefined,
        matchedReceiverName: undefined,
        matchedReceiverType: undefined,
      };
    }

    const uniqueReceiverIds = new Set(active.map((a) => a.receiverId));
    const matchedReceiverId = uniqueReceiverIds.size === 1 ? active[0].receiverId : undefined;
    const matchedReceiverName =
      uniqueReceiverIds.size === 1
        ? active[0].receiverName
        : `${uniqueReceiverIds.size} NGOs (${allocatedMeals}/${totalMeals} meals)`;
    const matchedReceiverType =
      uniqueReceiverIds.size === 1 ? active[0].receiverType : 'NGO';

    let status: DonationStatus = 'Listed';
    if (remainingMeals === 0) {
      const allDelivered = active.every((a) => a.status === 'Delivered');
      const anyInTransitOrDelivered = active.some(
        (a) => a.status === 'Picked Up' || a.status === 'Delivered'
      );
      if (allDelivered) {
        status = 'Delivered';
      } else if (anyInTransitOrDelivered && active.every((a) => a.status !== 'Allocated')) {
        status = 'Picked Up';
      } else {
        status = 'Matched';
      }
    }

    return {
      status,
      allocatedMeals,
      remainingMeals,
      matchedReceiverId,
      matchedReceiverName,
      matchedReceiverType,
    };
  }

  allocateMeals(
    listingId: string,
    rawPayload: {
      receiverId?: unknown;
      requestedMeals?: unknown;
      scheduledPickupTime?: unknown;
      idempotencyKey?: unknown;
      notes?: unknown;
    },
    actorUid?: string
  ): {
    listing: FoodListing;
    allocation: MealAllocation;
    totalMeals: number;
    allocatedMeals: number;
    remainingMeals: number;
  } {
    assertNoTemperaturePayload(rawPayload);

    const listing = this.db.listings.find((l) => l.id === listingId);
    if (!listing) {
      throw new ApiValidationError(`Food listing ${listingId} not found.`, 404);
    }

    this.assertListingEligibleForAllocation(listing);

    const receiverId = typeof rawPayload.receiverId === 'string' ? rawPayload.receiverId.trim() : '';
    const receiver = this.receivers.find((r) => r.id === receiverId);
    if (!receiver) {
      throw new ApiValidationError('Selected verified NGO/receiver was not found.', 400);
    }

    const requestedMeals = Number(rawPayload.requestedMeals);
    if (
      !Number.isFinite(requestedMeals) ||
      !Number.isInteger(requestedMeals) ||
      requestedMeals < 1
    ) {
      throw new ApiValidationError('Requested meal quantity must be a positive whole number.', 400);
    }

    const slot =
      typeof rawPayload.scheduledPickupTime === 'string'
        ? rawPayload.scheduledPickupTime.trim().slice(0, 120)
        : '';
    if (!slot) {
      throw new ApiValidationError('Collection pickup slot is required.', 400);
    }

    const idempotencyKey =
      typeof rawPayload.idempotencyKey === 'string' && rawPayload.idempotencyKey.trim()
        ? rawPayload.idempotencyKey.trim().slice(0, 120)
        : undefined;

    const notes =
      typeof rawPayload.notes === 'string' && rawPayload.notes.trim()
        ? rawPayload.notes.trim().slice(0, 240)
        : undefined;

    const summary = computeMealAllocationSummary(listing);

    // Duplicate booking guard 1: idempotency key
    if (
      idempotencyKey &&
      summary.allocations.some((a) => a.idempotencyKey === idempotencyKey)
    ) {
      throw new ApiValidationError(
        'Duplicate allocation request blocked (this request was already submitted).',
        409
      );
    }

    // Duplicate booking guard 2: same NGO already has an active allocation in this exact slot
    const duplicateSameSlot = summary.allocations.some(
      (a) =>
        a.status !== 'Cancelled' &&
        a.receiverId === receiver.id &&
        a.scheduledPickupTime.toLowerCase() === slot.toLowerCase()
    );
    if (duplicateSameSlot) {
      throw new ApiValidationError(
        `${receiver.name} already has an active allocation for ${listing.id} in slot "${slot}". Choose another slot or manage the existing allocation.`,
        409
      );
    }

    // Over-allocation guard
    if (summary.remainingMeals <= 0) {
      throw new ApiValidationError(
        `Listing ${listing.id} has 0 meals remaining (all ${summary.totalMeals} meals are already allocated).`,
        409
      );
    }
    if (requestedMeals > summary.remainingMeals) {
      throw new ApiValidationError(
        `Over-allocation prevented: only ${summary.remainingMeals} of ${summary.totalMeals} meals remain available on ${listing.id} (requested ${requestedMeals}).`,
        409
      );
    }

    const nowIso = new Date().toISOString();
    const allocation: MealAllocation = {
      id: `MAL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      listingId: listing.id,
      receiverId: receiver.id,
      receiverName: receiver.name,
      receiverType: receiver.type,
      requestedMeals,
      allocatedMeals: requestedMeals,
      scheduledPickupTime: slot,
      idempotencyKey,
      createdByUid: actorUid,
      notes,
      status: 'Allocated',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const nextAllocations = [...summary.allocations, allocation];
    const derived = this.deriveListingStatusFromAllocations(listing, nextAllocations);

    const updated: FoodListing = {
      ...listing,
      status: derived.status,
      allocatedMeals: derived.allocatedMeals,
      remainingMeals: derived.remainingMeals,
      allocations: nextAllocations,
      matchedReceiverId: derived.matchedReceiverId,
      matchedReceiverName: derived.matchedReceiverName,
      matchedReceiverType: derived.matchedReceiverType,
      scheduledPickupTime: slot,
    };

    this.db.listings = this.db.listings.map((l) => (l.id === listingId ? updated : l));
    this.syncTrackingForEntity(listing.id, {
      status: derived.remainingMeals === 0 ? 'Confirmed / Assigned' : 'Pending / Logged',
      location: `${receiver.name} (${receiver.neighborhood})`,
      note: `Allocated ${requestedMeals} meals to ${receiver.name} (${slot}). Remaining available: ${derived.remainingMeals} of ${summary.totalMeals} meals.`,
      updatedByRole: 'NGO Receiver',
      destinationName: derived.matchedReceiverName ?? receiver.name,
      destinationLabel:
        derived.matchedReceiverId ? receiver.neighborhood : 'Multiple Verified NGOs',
      destCoords: receiver.coords ?? BHIMAVARAM_CENTER,
    });
    this.saveToDisk();

    return {
      listing: updated,
      allocation,
      totalMeals: summary.totalMeals,
      allocatedMeals: derived.allocatedMeals,
      remainingMeals: derived.remainingMeals,
    };
  }

  batchAllocateMeals(
    listingId: string,
    rawPayload: {
      requests?: unknown;
      scheduledPickupTime?: unknown;
      idempotencyKey?: unknown;
    },
    actorUid?: string
  ): {
    listing: FoodListing;
    allocations: MealAllocation[];
    totalMeals: number;
    allocatedMeals: number;
    remainingMeals: number;
  } {
    assertNoTemperaturePayload(rawPayload);

    const listing = this.db.listings.find((l) => l.id === listingId);
    if (!listing) {
      throw new ApiValidationError(`Food listing ${listingId} not found.`, 404);
    }

    this.assertListingEligibleForAllocation(listing);

    if (!Array.isArray(rawPayload.requests) || rawPayload.requests.length === 0) {
      throw new ApiValidationError('At least one NGO allocation request is required.', 400);
    }
    if (rawPayload.requests.length > 10) {
      throw new ApiValidationError('A single batch cannot exceed 10 NGO allocation entries.', 400);
    }

    const defaultSlot =
      typeof rawPayload.scheduledPickupTime === 'string' && rawPayload.scheduledPickupTime.trim()
        ? rawPayload.scheduledPickupTime.trim().slice(0, 120)
        : 'Within 45 minutes';

    const batchIdempotencyKey =
      typeof rawPayload.idempotencyKey === 'string' && rawPayload.idempotencyKey.trim()
        ? rawPayload.idempotencyKey.trim().slice(0, 120)
        : undefined;

    const summary = computeMealAllocationSummary(listing);

    if (
      batchIdempotencyKey &&
      summary.allocations.some((a) =>
        a.idempotencyKey?.startsWith(`${batchIdempotencyKey}:`)
      )
    ) {
      throw new ApiValidationError(
        'Duplicate batch allocation request blocked (already processed).',
        409
      );
    }

    // Validate all rows BEFORE mutating state (all-or-nothing)
    const seenReceivers = new Set<string>();
    let totalRequestedInBatch = 0;
    const validatedEntries: {
      receiver: ReceiverOrg;
      requestedMeals: number;
      slot: string;
      notes?: string;
    }[] = [];

    for (const rawRow of rawPayload.requests) {
      if (!rawRow || typeof rawRow !== 'object') {
        throw new ApiValidationError('Each allocation row must be a valid object.', 400);
      }
      const row = rawRow as Record<string, unknown>;
      const receiverId = typeof row.receiverId === 'string' ? row.receiverId.trim() : '';
      const receiver = this.receivers.find((r) => r.id === receiverId);
      if (!receiver) {
        throw new ApiValidationError(`Verified NGO/receiver "${receiverId}" was not found.`, 400);
      }
      if (seenReceivers.has(receiver.id)) {
        throw new ApiValidationError(
          `Duplicate NGO "${receiver.name}" in the same allocation batch.`,
          409
        );
      }
      seenReceivers.add(receiver.id);

      const requestedMeals = Number(row.requestedMeals);
      if (
        !Number.isFinite(requestedMeals) ||
        !Number.isInteger(requestedMeals) ||
        requestedMeals < 1
      ) {
        throw new ApiValidationError(
          `Requested meal quantity for ${receiver.name} must be a positive whole number.`,
          400
        );
      }

      const slot =
        typeof row.scheduledPickupTime === 'string' && row.scheduledPickupTime.trim()
          ? row.scheduledPickupTime.trim().slice(0, 120)
          : defaultSlot;

      const duplicateExisting = summary.allocations.some(
        (a) =>
          a.status !== 'Cancelled' &&
          a.receiverId === receiver.id &&
          a.scheduledPickupTime.toLowerCase() === slot.toLowerCase()
      );
      if (duplicateExisting) {
        throw new ApiValidationError(
          `${receiver.name} already has an active allocation for ${listing.id} in slot "${slot}".`,
          409
        );
      }

      const notes =
        typeof row.notes === 'string' && row.notes.trim()
          ? row.notes.trim().slice(0, 240)
          : undefined;

      totalRequestedInBatch += requestedMeals;
      validatedEntries.push({ receiver, requestedMeals, slot, notes });
    }

    if (totalRequestedInBatch > summary.remainingMeals) {
      throw new ApiValidationError(
        `Over-allocation prevented: batch requests ${totalRequestedInBatch} meals, but only ${summary.remainingMeals} of ${summary.totalMeals} meals remain available.`,
        409
      );
    }

    const nowIso = new Date().toISOString();
    const createdAllocations: MealAllocation[] = validatedEntries.map((entry, idx) => ({
      id: `MAL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      listingId: listing.id,
      receiverId: entry.receiver.id,
      receiverName: entry.receiver.name,
      receiverType: entry.receiver.type,
      requestedMeals: entry.requestedMeals,
      allocatedMeals: entry.requestedMeals,
      scheduledPickupTime: entry.slot,
      idempotencyKey: batchIdempotencyKey ? `${batchIdempotencyKey}:${idx}` : undefined,
      createdByUid: actorUid,
      notes: entry.notes,
      status: 'Allocated',
      createdAt: nowIso,
      updatedAt: nowIso,
    }));

    const nextAllocations = [...summary.allocations, ...createdAllocations];
    const derived = this.deriveListingStatusFromAllocations(listing, nextAllocations);

    const updated: FoodListing = {
      ...listing,
      status: derived.status,
      allocatedMeals: derived.allocatedMeals,
      remainingMeals: derived.remainingMeals,
      allocations: nextAllocations,
      matchedReceiverId: derived.matchedReceiverId,
      matchedReceiverName: derived.matchedReceiverName,
      matchedReceiverType: derived.matchedReceiverType,
      scheduledPickupTime: defaultSlot,
    };

    const breakdownLabel = createdAllocations
      .map((a) => `${a.receiverName}: ${a.allocatedMeals}`)
      .join(', ');

    this.db.listings = this.db.listings.map((l) => (l.id === listingId ? updated : l));
    this.syncTrackingForEntity(listing.id, {
      status: derived.remainingMeals === 0 ? 'Confirmed / Assigned' : 'Pending / Logged',
      location: listing.location,
      note: `Smart multi-NGO allocation saved (${breakdownLabel}). Remaining available: ${derived.remainingMeals} of ${summary.totalMeals} meals.`,
      updatedByRole: 'NGO Receiver',
      destinationName: derived.matchedReceiverName ?? 'Multiple Verified NGOs',
      destinationLabel:
        derived.matchedReceiverId ? validatedEntries[0].receiver.neighborhood : 'Multiple Sectors',
    });
    this.saveToDisk();

    return {
      listing: updated,
      allocations: createdAllocations,
      totalMeals: summary.totalMeals,
      allocatedMeals: derived.allocatedMeals,
      remainingMeals: derived.remainingMeals,
    };
  }

  advanceAllocationStatus(
    listingId: string,
    allocationId: string,
    nextStatus: MealAllocationStatus
  ): {
    listing: FoodListing;
    allocation: MealAllocation;
    createdRecord?: DonationRecord;
    totalMeals: number;
    allocatedMeals: number;
    remainingMeals: number;
  } {
    const listing = this.db.listings.find((l) => l.id === listingId);
    if (!listing) {
      throw new ApiValidationError(`Food listing ${listingId} not found.`, 404);
    }
    const existingAllocations = Array.isArray(listing.allocations) ? listing.allocations : [];
    const target = existingAllocations.find((a) => a.id === allocationId);
    if (!target) {
      throw new ApiValidationError(
        `Meal allocation ${allocationId} was not found on listing ${listingId}.`,
        404
      );
    }

    const allowedNext: Record<MealAllocationStatus, MealAllocationStatus[]> = {
      Allocated: ['Picked Up', 'Cancelled'],
      'Picked Up': ['Delivered'],
      Delivered: [],
      Cancelled: [],
    };
    if (!allowedNext[target.status]?.includes(nextStatus)) {
      throw new ApiValidationError(
        `Invalid allocation transition from "${target.status}" to "${nextStatus}".`,
        400
      );
    }
    if (nextStatus === 'Picked Up' && listing.expiresAtMs <= Date.now()) {
      throw new ApiValidationError(
        `Listing ${listingId} has expired past its safe window and cannot be picked up. Reroute to biogas instead.`,
        400
      );
    }

    const nowIso = new Date().toISOString();
    const updatedAllocation: MealAllocation = {
      ...target,
      status: nextStatus,
      updatedAt: nowIso,
    };

    const nextAllocations = existingAllocations.map((a) =>
      a.id === allocationId ? updatedAllocation : a
    );
    const derived = this.deriveListingStatusFromAllocations(listing, nextAllocations);

    const updatedListing: FoodListing = {
      ...listing,
      status: derived.status,
      allocatedMeals: derived.allocatedMeals,
      remainingMeals: derived.remainingMeals,
      allocations: nextAllocations,
      matchedReceiverId: derived.matchedReceiverId,
      matchedReceiverName: derived.matchedReceiverName,
      matchedReceiverType: derived.matchedReceiverType,
    };

    this.db.listings = this.db.listings.map((l) => (l.id === listingId ? updatedListing : l));

    let createdRecord: DonationRecord | undefined;
    if (nextStatus === 'Delivered') {
      const rule = FOOD_SAFETY_RULES[listing.category];
      createdRecord = {
        id: `REC-${Math.floor(8922 + Math.random() * 900)}`,
        trackingId: listing.trackingId,
        date: nowIso.slice(0, 10),
        pathway: 'Food Donation',
        itemOrWasteType: listing.title,
        quantityLabel: `${updatedAllocation.allocatedMeals} meals (of ${listing.estimatedMeals})`,
        donorOrGenerator: listing.donorName,
        recipientOrFacility: updatedAllocation.receiverName,
        status: 'Delivered',
        mealsCount: updatedAllocation.allocatedMeals,
        wasteKg: 0,
        biogasM3: 0,
        co2OffsetKg: Math.max(4, Math.round(updatedAllocation.allocatedMeals * 0.72)),
        complianceSummary: `${rule.maxSafeHours}h preset window · Allocation ${updatedAllocation.id}`,
        photos: listing.photos,
      };
      this.db.records = [createdRecord, ...this.db.records];
    }

    this.syncTrackingForEntity(listing.id, {
      status:
        derived.status === 'Delivered'
          ? 'Completed / Delivered'
          : nextStatus === 'Picked Up'
          ? 'In Transit / Picked Up'
          : derived.remainingMeals === 0
          ? 'Confirmed / Assigned'
          : 'Pending / Logged',
      location: updatedAllocation.receiverName,
      note:
        nextStatus === 'Cancelled'
          ? `Cancelled ${updatedAllocation.allocatedMeals}-meal allocation for ${updatedAllocation.receiverName}. Remaining available: ${derived.remainingMeals} of ${listing.estimatedMeals} meals.`
          : nextStatus === 'Delivered'
          ? `Delivered ${updatedAllocation.allocatedMeals} meals to ${updatedAllocation.receiverName}.`
          : `Picked up ${updatedAllocation.allocatedMeals} meals for ${updatedAllocation.receiverName}.`,
      updatedByRole: 'NGO Receiver',
      urgencyRank: derived.status === 'Delivered' ? 10 : undefined,
      urgencyLabel: derived.status === 'Delivered' ? 'Delivered' : undefined,
    });

    this.saveToDisk();

    return {
      listing: updatedListing,
      allocation: updatedAllocation,
      createdRecord,
      totalMeals: listing.estimatedMeals,
      allocatedMeals: derived.allocatedMeals,
      remainingMeals: derived.remainingMeals,
    };
  }

  claimListing(
    listingId: string,
    receiverId: string,
    scheduledPickupTime: string
  ): FoodListing {
    const listing = this.db.listings.find((l) => l.id === listingId);
    if (!listing) {
      throw new ApiValidationError(`Food listing ${listingId} not found.`, 404);
    }
    const summary = computeMealAllocationSummary(listing);
    if (listing.status !== 'Listed') {
      throw new ApiValidationError(
        `Listing ${listingId} cannot be claimed in status "${listing.status}".`
      );
    }
    if (summary.remainingMeals <= 0) {
      throw new ApiValidationError(
        `Listing ${listingId} has no remaining meals available to claim.`,
        409
      );
    }
    const res = this.allocateMeals(listingId, {
      receiverId,
      requestedMeals: summary.remainingMeals,
      scheduledPickupTime,
    });
    return res.listing;
  }

  advanceListingStatus(
    listingId: string,
    nextStatus: DonationStatus
  ): { listing: FoodListing; createdRecord?: DonationRecord } {
    const listing = this.db.listings.find((l) => l.id === listingId);
    if (!listing) {
      throw new ApiValidationError(`Food listing ${listingId} not found.`, 404);
    }

    const validNext: Record<DonationStatus, DonationStatus | null> = {
      Listed: 'Matched',
      Matched: 'Picked Up',
      'Picked Up': 'Delivered',
      Delivered: null,
    };

    if (validNext[listing.status] !== nextStatus) {
      throw new ApiValidationError(
        `Invalid status transition from "${listing.status}" to "${nextStatus}".`
      );
    }

    const existingAllocations = Array.isArray(listing.allocations) ? listing.allocations : [];
    const activeAllocations = existingAllocations.filter((a) => a.status !== 'Cancelled');
    const nowIso = new Date().toISOString();

    const syncedAllocations =
      activeAllocations.length > 0 && (nextStatus === 'Picked Up' || nextStatus === 'Delivered')
        ? existingAllocations.map((a) => {
            if (a.status === 'Cancelled') return a;
            if (nextStatus === 'Picked Up' && a.status === 'Allocated') {
              return { ...a, status: 'Picked Up' as const, updatedAt: nowIso };
            }
            if (nextStatus === 'Delivered' && (a.status === 'Allocated' || a.status === 'Picked Up')) {
              return { ...a, status: 'Delivered' as const, updatedAt: nowIso };
            }
            return a;
          })
        : existingAllocations;

    const updated: FoodListing = withAllocationSummary({
      ...listing,
      status: nextStatus,
      allocations: syncedAllocations,
    });
    this.db.listings = this.db.listings.map((l) => (l.id === listingId ? updated : l));

    const receiver = this.receivers.find((r) => r.id === listing.matchedReceiverId);
    const destCoords = receiver?.coords ?? BHIMAVARAM_CENTER;

    if (nextStatus === 'Picked Up') {
      this.syncTrackingForEntity(listing.id, {
        status: 'In Transit / Picked Up',
        location: listing.location,
        note: `Surplus batch picked up from ${listing.donorName} en route to ${
          listing.matchedReceiverName ?? 'assigned NGO'
        }.`,
        updatedByRole: 'NGO Receiver',
        currentCoords: listing.coords ?? BHIMAVARAM_CENTER,
      });
    } else if (nextStatus === 'Delivered') {
      this.syncTrackingForEntity(listing.id, {
        status: 'Completed / Delivered',
        location: listing.matchedReceiverName ?? 'Community Kitchen',
        note: `Verified delivery of ${listing.estimatedMeals} meals completed.`,
        updatedByRole: 'NGO Receiver',
        currentCoords: destCoords,
        urgencyRank: 10,
        urgencyLabel: 'Delivered',
      });
    }

    let createdRecord: DonationRecord | undefined;
    if (nextStatus === 'Delivered') {
      const rule = FOOD_SAFETY_RULES[listing.category];
      const undeliveredMeals =
        activeAllocations.length > 0
          ? activeAllocations
              .filter((a) => a.status !== 'Delivered')
              .reduce((sum, a) => sum + a.allocatedMeals, 0)
          : listing.estimatedMeals;

      if (undeliveredMeals > 0) {
        createdRecord = {
          id: `REC-${Math.floor(8922 + Math.random() * 900)}`,
          trackingId: listing.trackingId,
          date: nowIso.slice(0, 10),
          pathway: 'Food Donation',
          itemOrWasteType: listing.title,
          quantityLabel:
            listing.quantityUnit === 'kg'
              ? `${listing.quantityValue} kg (${undeliveredMeals} meals)`
              : `${undeliveredMeals} meals`,
          donorOrGenerator: listing.donorName,
          recipientOrFacility: listing.matchedReceiverName ?? 'Hope Community Kitchen',
          status: 'Delivered',
          mealsCount: undeliveredMeals,
          wasteKg: 0,
          biogasM3: 0,
          co2OffsetKg: Math.max(12, Math.round(undeliveredMeals * 0.72)),
          complianceSummary: `${rule.maxSafeHours}h preset window · 3/3 checklist verified`,
          photos: listing.photos,
        };
        this.db.records = [createdRecord, ...this.db.records];
      }
    }

    this.saveToDisk();
    return { listing: updated, createdRecord };
  }

  rerouteListingToBiogas(listingId: string): {
    removedListingId: string;
    wasteRequest: WastePickupRequest;
  } {
    const target = this.db.listings.find((l) => l.id === listingId);
    if (!target) {
      throw new ApiValidationError(`Food listing ${listingId} not found.`, 404);
    }
    const isExpired = target.expiresAtMs <= Date.now();
    const activeAllocations = (target.allocations ?? []).filter((a) => a.status !== 'Cancelled');
    if (activeAllocations.length > 0 && !isExpired) {
      throw new ApiValidationError(
        `Listing ${listingId} has active NGO allocations and cannot be rerouted while within its safe window. Cancel active allocations first.`,
        409
      );
    }
    if (target.status === 'Delivered' || (target.status !== 'Listed' && !isExpired)) {
      throw new ApiValidationError(
        `Listing ${listingId} cannot be rerouted in status "${target.status}".`
      );
    }

    const wasteType = mapFoodCategoryToWasteType(target.category);
    const weightKg = Math.max(5, target.estimatedWeightKg);

    const bestFacility =
      this.facilities
        .filter(
          (f) => f.acceptedWasteTypes.includes(wasteType) && f.availableCapacityKg >= weightKg
        )
        .sort((a, b) => a.distanceKm - b.distanceKm)[0] ?? this.facilities[0];

    const yieldSpec = WASTE_TYPE_YIELD_RATES[wasteType];
    const estimatedBiogasM3 = Number(
      (weightKg * yieldSpec.m3PerKg * bestFacility.conversionRateModifier).toFixed(1)
    );
    const electricityKwh = Math.round(estimatedBiogasM3 * 2.1);
    const co2OffsetKg = Math.round(weightKg * yieldSpec.co2FactorPerKg);
    const newTrackingId = this.generateTrackingId();
    const wasteId = `BIO-${Math.floor(410 + Math.random() * 580)}`;
    const originCoords = target.coords ?? BHIMAVARAM_CENTER;

    const wasteRequest: WastePickupRequest = {
      id: wasteId,
      trackingId: newTrackingId,
      businessName: target.donorName,
      businessType: target.donorType,
      wasteType,
      weightKg,
      pickupLocation: target.location,
      coords: originCoords,
      pickupSlot: 'Today, Next Available Organics Dispatch',
      pickupDate: new Date().toISOString().slice(0, 10),
      facilityId: bestFacility.id,
      facilityName: bestFacility.name,
      status: 'Collection Scheduled',
      estimatedBiogasM3,
      verifiedBiogasM3: 0,
      electricityKwh,
      co2OffsetKg,
      sourceListingId: target.id,
      sourceItemTitle: target.title,
      notes: `Auto-rerouted from Pathway 1 listing ${target.id}`,
      photos: target.photos ?? [],
    };

    // Mark original Pathway 1 tracking item as Cancelled / Rerouted
    this.syncTrackingForEntity(target.id, {
      status: 'Cancelled / Rerouted',
      location: target.location,
      note: `Rerouted to Pathway 2 Biogas (${wasteId} / ${newTrackingId}) at ${bestFacility.name}.`,
      updatedByRole: 'Biogas Operator',
      urgencyRank: 20,
      urgencyLabel: 'Rerouted to Biogas',
    });

    // Create new Pathway 2 tracking item
    const nowIso = new Date().toISOString();
    const biogasTracking: TrackingItem = {
      trackingId: newTrackingId,
      pathway: 'Waste-to-Biogas',
      linkedEntityId: wasteId,
      title: `${wasteType} (${weightKg} kg · From ${target.id})`,
      quantityLabel: `${weightKg} kg (~${estimatedBiogasM3} m³ biogas)`,
      donorOrGenerator: target.donorName,
      destinationName: bestFacility.name,
      originLabel: target.location,
      destinationLabel: bestFacility.neighborhood,
      originCoords,
      destCoords: bestFacility.coords ?? BHIMAVARAM_CENTER,
      currentCoords: originCoords,
      status: 'Confirmed / Assigned',
      urgencyLabel: 'Rerouted Priority Dispatch',
      urgencyRank: 85,
      estimatedWindow: wasteRequest.pickupSlot,
      createdAt: nowIso,
      updatedAt: nowIso,
      photos: target.photos ?? [],
      timeline: [
        {
          id: `evt-${crypto.randomUUID().slice(0, 8)}`,
          status: 'Pending / Logged',
          timestamp: nowIso,
          location: target.location,
          note: `Auto-rerouted from Pathway 1 listing ${target.id} (${target.title}).`,
          updatedByRole: 'System Fallback',
        },
        {
          id: `evt-${crypto.randomUUID().slice(0, 8)}`,
          status: 'Confirmed / Assigned',
          timestamp: nowIso,
          location: bestFacility.neighborhood,
          note: `Assigned to ${bestFacility.name} (${bestFacility.authorizationCode}).`,
          updatedByRole: 'Biogas Operator',
        },
      ],
    };

    this.db.listings = this.db.listings.filter((l) => l.id !== listingId);
    this.db.wasteRequests = [wasteRequest, ...this.db.wasteRequests];
    this.db.trackingItems = [biogasTracking, ...this.db.trackingItems];
    this.saveToDisk();

    return { removedListingId: listingId, wasteRequest };
  }

  createWasteRequest(rawPayload: Record<string, unknown>): WastePickupRequest {
    assertNoTemperaturePayload(rawPayload);

    const businessName =
      typeof rawPayload.businessName === 'string' ? rawPayload.businessName.trim() : '';
    const businessType =
      typeof rawPayload.businessType === 'string' && rawPayload.businessType.trim()
        ? rawPayload.businessType.trim()
        : 'Supermarket';
    const wasteType = rawPayload.wasteType as WasteType;
    const weightKg = Number(rawPayload.weightKg);
    const pickupLocation =
      typeof rawPayload.pickupLocation === 'string'
        ? rawPayload.pickupLocation.trim()
        : '';
    const pickupSlot =
      typeof rawPayload.pickupSlot === 'string' ? rawPayload.pickupSlot.trim() : '';
    const facilityId =
      typeof rawPayload.facilityId === 'string' ? rawPayload.facilityId : '';
    const photos = sanitizePhotos(rawPayload.photos);
    const coords = sanitizeCoords(rawPayload.coords, {
      lat: Number((BHIMAVARAM_CENTER.lat + (Math.random() - 0.5) * 0.015).toFixed(6)),
      lng: Number((BHIMAVARAM_CENTER.lng + (Math.random() - 0.5) * 0.015).toFixed(6)),
    });

    if (!businessName || !pickupLocation || !pickupSlot) {
      throw new ApiValidationError(
        'Business name, pickup location, and pickup slot are required.'
      );
    }
    const yieldSpec = WASTE_TYPE_YIELD_RATES[wasteType];
    if (!yieldSpec) {
      throw new ApiValidationError('Invalid organic waste type.');
    }
    if (!Number.isFinite(weightKg) || weightKg < 5 || weightKg > 50000) {
      throw new ApiValidationError('Estimated weight must be between 5 and 50,000 kg.');
    }

    const facility =
      this.facilities.find((f) => f.id === facilityId) ??
      this.facilities
        .filter((f) => f.acceptedWasteTypes.includes(wasteType))
        .sort((a, b) => a.distanceKm - b.distanceKm)[0];

    if (!facility) {
      throw new ApiValidationError('No compatible authorized biogas facility found.');
    }

    const estimatedBiogasM3 = Number(
      (weightKg * yieldSpec.m3PerKg * facility.conversionRateModifier).toFixed(1)
    );
    const electricityKwh = Math.round(estimatedBiogasM3 * 2.1);
    const co2OffsetKg = Math.round(weightKg * yieldSpec.co2FactorPerKg);

    const wasteId = `BIO-${Math.floor(410 + Math.random() * 580)}`;
    const trackingId = this.generateTrackingId();
    const otpCode = String(Math.floor(1000 + Math.random() * 9000));

    const request: WastePickupRequest = {
      id: wasteId,
      trackingId,
      businessName,
      businessType,
      wasteType,
      weightKg,
      pickupLocation,
      coords,
      pickupSlot,
      pickupDate: new Date().toISOString().slice(0, 10),
      facilityId: facility.id,
      facilityName: facility.name,
      status: 'Collection Scheduled',
      estimatedBiogasM3,
      verifiedBiogasM3: 0,
      electricityKwh,
      co2OffsetKg,
      photos,
    };

    const nowIso = new Date().toISOString();
    const trackingItem: TrackingItem = {
      trackingId,
      pathway: 'Waste-to-Biogas',
      linkedEntityId: wasteId,
      title: `${wasteType} (${weightKg} kg)`,
      quantityLabel: `${weightKg} kg (~${estimatedBiogasM3} m³ biogas)`,
      donorOrGenerator: businessName,
      destinationName: facility.name,
      originLabel: pickupLocation,
      destinationLabel: facility.neighborhood,
      originCoords: coords,
      destCoords: facility.coords ?? BHIMAVARAM_CENTER,
      currentCoords: coords,
      status: 'Confirmed / Assigned',
      otpCode,
      urgencyLabel: 'Scheduled Pickup',
      urgencyRank: 65,
      estimatedWindow: pickupSlot,
      createdAt: nowIso,
      updatedAt: nowIso,
      photos,
      timeline: [
        {
          id: `evt-${crypto.randomUUID().slice(0, 8)}`,
          status: 'Pending / Logged',
          timestamp: nowIso,
          location: pickupLocation,
          note: `${weightKg} kg ${wasteType} request submitted by ${businessName}.`,
          updatedByRole: 'Donor',
          photos,
        },
        {
          id: `evt-${crypto.randomUUID().slice(0, 8)}`,
          status: 'Confirmed / Assigned',
          timestamp: nowIso,
          location: facility.neighborhood,
          note: `Matched to ${facility.name} (${facility.authorizationCode}).`,
          updatedByRole: 'Biogas Operator',
        },
      ],
    };

    this.db.wasteRequests = [request, ...this.db.wasteRequests];
    this.db.trackingItems = [trackingItem, ...this.db.trackingItems];
    this.saveToDisk();
    return request;
  }

  advanceWasteStatus(
    requestId: string,
    nextStatus: BiogasStatus
  ): { wasteRequest: WastePickupRequest; createdRecord?: DonationRecord } {
    const req = this.db.wasteRequests.find((w) => w.id === requestId);
    if (!req) {
      throw new ApiValidationError(`Waste pickup request ${requestId} not found.`, 404);
    }

    const validNext: Record<BiogasStatus, BiogasStatus | null> = {
      'Collection Scheduled': 'Collected',
      Collected: 'Processing',
      Processing: 'Biogas Verified',
      'Biogas Verified': null,
    };

    if (validNext[req.status] !== nextStatus) {
      throw new ApiValidationError(
        `Invalid biogas status transition from "${req.status}" to "${nextStatus}".`
      );
    }

    const verifiedBiogasM3 =
      nextStatus === 'Biogas Verified'
        ? Number((req.estimatedBiogasM3 * 1.02).toFixed(1))
        : req.verifiedBiogasM3;
    const electricityKwh =
      nextStatus === 'Biogas Verified'
        ? Math.round(verifiedBiogasM3 * 2.1)
        : req.electricityKwh;

    const updated: WastePickupRequest = {
      ...req,
      status: nextStatus,
      verifiedBiogasM3,
      electricityKwh,
    };

    this.db.wasteRequests = this.db.wasteRequests.map((w) =>
      w.id === requestId ? updated : w
    );

    const facility = this.facilities.find((f) => f.id === req.facilityId);
    const facCoords = facility?.coords ?? BHIMAVARAM_CENTER;

    if (nextStatus === 'Collected') {
      this.syncTrackingForEntity(req.id, {
        status: 'In Transit / Picked Up',
        location: req.pickupLocation,
        note: `Organic waste (${req.weightKg} kg) collected for ${req.facilityName}.`,
        updatedByRole: 'Biogas Operator',
        currentCoords: req.coords ?? BHIMAVARAM_CENTER,
      });
    } else if (nextStatus === 'Processing') {
      this.syncTrackingForEntity(req.id, {
        status: 'In Transit / Picked Up',
        location: req.facilityName,
        note: `Batch arrived at ${req.facilityName} and entered anaerobic digestion.`,
        updatedByRole: 'Biogas Operator',
        currentCoords: facCoords,
      });
    } else if (nextStatus === 'Biogas Verified') {
      this.syncTrackingForEntity(req.id, {
        status: 'Completed / Delivered',
        location: req.facilityName,
        note: `Verified ${verifiedBiogasM3} m³ biogas (${electricityKwh} kWh clean energy).`,
        updatedByRole: 'Biogas Operator',
        currentCoords: facCoords,
        urgencyRank: 10,
        urgencyLabel: 'Biogas Verified',
      });
    }

    let createdRecord: DonationRecord | undefined;
    if (nextStatus === 'Biogas Verified') {
      createdRecord = {
        id: `REC-${Math.floor(8922 + Math.random() * 900)}`,
        trackingId: req.trackingId,
        date: new Date().toISOString().slice(0, 10),
        pathway: 'Waste-to-Biogas',
        itemOrWasteType: req.wasteType,
        quantityLabel: `${req.weightKg} kg (${verifiedBiogasM3} m³)`,
        donorOrGenerator: req.businessName,
        recipientOrFacility: req.facilityName,
        status: 'Biogas Verified',
        mealsCount: 0,
        wasteKg: req.weightKg,
        biogasM3: verifiedBiogasM3,
        co2OffsetKg: req.co2OffsetKg,
        complianceSummary: `Metered anaerobic yield · ${
          facility?.authorizationCode ?? 'AUTH-BIO'
        }`,
        sourceTraceId: req.sourceListingId,
        photos: req.photos,
      };
      this.db.records = [createdRecord, ...this.db.records];
    }

    this.saveToDisk();
    return { wasteRequest: updated, createdRecord };
  }

  private syncTrackingForEntity(
    linkedEntityId: string,
    patch: {
      status: TrackingStatus;
      location: string;
      note: string;
      updatedByRole: string;
      destinationName?: string;
      destinationLabel?: string;
      destCoords?: GeoPoint;
      currentCoords?: GeoPoint;
      urgencyRank?: number;
      urgencyLabel?: string;
      photos?: UploadedPhoto[];
    }
  ): void {
    const idx = this.db.trackingItems.findIndex(
      (t) => t.linkedEntityId === linkedEntityId || t.trackingId === linkedEntityId
    );
    if (idx === -1) return;

    const existing = this.db.trackingItems[idx];
    const nowIso = new Date().toISOString();
    const newEvent: TrackingTimelineEvent = {
      id: `evt-${crypto.randomUUID().slice(0, 8)}`,
      status: patch.status,
      timestamp: nowIso,
      location: patch.location,
      note: patch.note,
      updatedByRole: patch.updatedByRole,
      photos: patch.photos,
    };

    const mergedPhotos =
      patch.photos && patch.photos.length > 0
        ? [...existing.photos, ...patch.photos].slice(0, 8)
        : existing.photos;

    const updated: TrackingItem = {
      ...existing,
      status: patch.status,
      destinationName: patch.destinationName ?? existing.destinationName,
      destinationLabel: patch.destinationLabel ?? existing.destinationLabel,
      destCoords: patch.destCoords ?? existing.destCoords,
      currentCoords: patch.currentCoords ?? existing.currentCoords,
      urgencyRank: patch.urgencyRank ?? existing.urgencyRank,
      urgencyLabel: patch.urgencyLabel ?? existing.urgencyLabel,
      updatedAt: nowIso,
      photos: mergedPhotos,
      timeline: [...existing.timeline, newEvent],
    };

    this.db.trackingItems = this.db.trackingItems.map((t, i) => (i === idx ? updated : t));
  }

  queryTracking(filters: {
    pathway?: string;
    status?: string;
    q?: string;
    sort?: string;
  }): TrackingItem[] {
    const q = filters.q?.trim().toLowerCase() ?? '';
    const list = this.db.trackingItems.filter((item) => {
      if (
        filters.pathway &&
        filters.pathway !== 'all' &&
        item.pathway !== (filters.pathway as PathwayLabel)
      ) {
        return false;
      }
      if (filters.status && filters.status !== 'all' && item.status !== filters.status) {
        return false;
      }
      if (
        q &&
        !item.trackingId.toLowerCase().includes(q) &&
        !item.linkedEntityId.toLowerCase().includes(q) &&
        !item.title.toLowerCase().includes(q) &&
        !item.donorOrGenerator.toLowerCase().includes(q) &&
        !item.destinationName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    if (filters.sort === 'urgency') {
      return [...list].sort((a, b) => b.urgencyRank - a.urgencyRank);
    }
    return [...list].sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  }

  getTrackingById(trackingOrEntityId: string): TrackingItem | null {
    const normalized = trackingOrEntityId.trim().toLowerCase();
    if (!normalized) return null;
    return (
      this.db.trackingItems.find(
        (t) =>
          t.trackingId.toLowerCase() === normalized ||
          t.linkedEntityId.toLowerCase() === normalized
      ) ?? null
    );
  }

  updateTrackingStatus(
    trackingOrEntityId: string,
    rawPayload: Record<string, unknown>
  ): {
    trackingItem: TrackingItem;
    updatedListing?: FoodListing;
    updatedWasteRequest?: WastePickupRequest;
    createdRecord?: DonationRecord;
  } {
    assertNoTemperaturePayload(rawPayload);

    const existing = this.getTrackingById(trackingOrEntityId);
    if (!existing) {
      throw new ApiValidationError(`Tracking ID "${trackingOrEntityId}" was not found.`, 404);
    }

    const nextStatus = rawPayload.nextStatus as TrackingStatus;
    if (!VALID_TRACKING_STATUSES.includes(nextStatus)) {
      throw new ApiValidationError('Invalid tracking status selected.');
    }

    const location =
      typeof rawPayload.location === 'string' && rawPayload.location.trim()
        ? rawPayload.location.trim().slice(0, 140)
        : existing.currentCoords
        ? existing.originLabel
        : 'Bhimavaram Hub';
    const note =
      typeof rawPayload.note === 'string' && rawPayload.note.trim()
        ? rawPayload.note.trim().slice(0, 280)
        : `Status updated to ${nextStatus}`;
    const updatedByRole =
      typeof rawPayload.updatedByRole === 'string' && rawPayload.updatedByRole.trim()
        ? rawPayload.updatedByRole.trim().slice(0, 40)
        : 'Operator';

    const photos = sanitizePhotos(rawPayload.photos);
    const currentCoords = rawPayload.currentCoords
      ? sanitizeCoords(rawPayload.currentCoords, existing.currentCoords)
      : nextStatus === 'Completed / Delivered'
      ? existing.destCoords
      : existing.currentCoords;

    const nowIso = new Date().toISOString();
    const newEvent: TrackingTimelineEvent = {
      id: `evt-${crypto.randomUUID().slice(0, 8)}`,
      status: nextStatus,
      timestamp: nowIso,
      location,
      note,
      updatedByRole,
      photos,
    };

    const mergedPhotos =
      photos.length > 0 ? [...existing.photos, ...photos].slice(0, 8) : existing.photos;

    const updatedItem: TrackingItem = {
      ...existing,
      status: nextStatus,
      currentCoords,
      updatedAt: nowIso,
      urgencyRank:
        nextStatus === 'Completed / Delivered' || nextStatus === 'Cancelled / Rerouted'
          ? 10
          : existing.urgencyRank,
      urgencyLabel:
        nextStatus === 'Completed / Delivered'
          ? 'Completed'
          : nextStatus === 'Cancelled / Rerouted'
          ? 'Cancelled / Rerouted'
          : existing.urgencyLabel,
      photos: mergedPhotos,
      timeline: [...existing.timeline, newEvent],
    };

    this.db.trackingItems = this.db.trackingItems.map((t) =>
      t.trackingId === existing.trackingId ? updatedItem : t
    );

    // Sync linked FoodListing or WastePickupRequest when possible
    let updatedListing: FoodListing | undefined;
    let updatedWasteRequest: WastePickupRequest | undefined;
    let createdRecord: DonationRecord | undefined;

    const linkedListing = this.db.listings.find((l) => l.id === existing.linkedEntityId);
    if (linkedListing) {
      const statusMap: Record<TrackingStatus, DonationStatus | null> = {
        'Pending / Logged': 'Listed',
        'Confirmed / Assigned': 'Matched',
        'In Transit / Picked Up': 'Picked Up',
        'Completed / Delivered': 'Delivered',
        'Cancelled / Rerouted': null,
      };
      const mappedDonationStatus = statusMap[nextStatus];
      if (mappedDonationStatus) {
        const nextListing: FoodListing = {
          ...linkedListing,
          status: mappedDonationStatus,
          matchedReceiverName:
            mappedDonationStatus !== 'Listed' && !linkedListing.matchedReceiverName
              ? this.receivers[0]?.name
              : linkedListing.matchedReceiverName,
          photos: mergedPhotos,
        };
        this.db.listings = this.db.listings.map((l) =>
          l.id === linkedListing.id ? nextListing : l
        );
        updatedListing = nextListing;

        if (mappedDonationStatus === 'Delivered') {
          const rule = FOOD_SAFETY_RULES[linkedListing.category];
          createdRecord = {
            id: `REC-${Math.floor(8922 + Math.random() * 900)}`,
            trackingId: existing.trackingId,
            date: nowIso.slice(0, 10),
            pathway: 'Food Donation',
            itemOrWasteType: linkedListing.title,
            quantityLabel: `${linkedListing.estimatedMeals} meals (${linkedListing.estimatedWeightKg} kg)`,
            donorOrGenerator: linkedListing.donorName,
            recipientOrFacility: nextListing.matchedReceiverName ?? 'Hope Community Kitchen',
            status: 'Delivered',
            mealsCount: linkedListing.estimatedMeals,
            wasteKg: 0,
            biogasM3: 0,
            co2OffsetKg: Math.max(12, Math.round(linkedListing.estimatedMeals * 0.72)),
            complianceSummary: `${rule.maxSafeHours}h preset window · 3/3 checklist verified`,
            photos: mergedPhotos,
          };
          this.db.records = [createdRecord, ...this.db.records];
        }
      }
    }

    const linkedWaste = this.db.wasteRequests.find((w) => w.id === existing.linkedEntityId);
    if (linkedWaste) {
      const bioMap: Record<TrackingStatus, BiogasStatus | null> = {
        'Pending / Logged': 'Collection Scheduled',
        'Confirmed / Assigned': 'Collection Scheduled',
        'In Transit / Picked Up': 'Collected',
        'Completed / Delivered': 'Biogas Verified',
        'Cancelled / Rerouted': null,
      };
      const mappedBio = bioMap[nextStatus];
      if (mappedBio) {
        const verifiedM3 =
          mappedBio === 'Biogas Verified'
            ? Number((linkedWaste.estimatedBiogasM3 * 1.02).toFixed(1))
            : linkedWaste.verifiedBiogasM3;
        const nextWaste: WastePickupRequest = {
          ...linkedWaste,
          status: mappedBio,
          verifiedBiogasM3: verifiedM3,
          electricityKwh:
            mappedBio === 'Biogas Verified'
              ? Math.round(verifiedM3 * 2.1)
              : linkedWaste.electricityKwh,
          photos: mergedPhotos,
        };
        this.db.wasteRequests = this.db.wasteRequests.map((w) =>
          w.id === linkedWaste.id ? nextWaste : w
        );
        updatedWasteRequest = nextWaste;

        if (mappedBio === 'Biogas Verified') {
          const facility = this.facilities.find((f) => f.id === linkedWaste.facilityId);
          createdRecord = {
            id: `REC-${Math.floor(8922 + Math.random() * 900)}`,
            trackingId: existing.trackingId,
            date: nowIso.slice(0, 10),
            pathway: 'Waste-to-Biogas',
            itemOrWasteType: linkedWaste.wasteType,
            quantityLabel: `${linkedWaste.weightKg} kg (${verifiedM3} m³)`,
            donorOrGenerator: linkedWaste.businessName,
            recipientOrFacility: linkedWaste.facilityName,
            status: 'Biogas Verified',
            mealsCount: 0,
            wasteKg: linkedWaste.weightKg,
            biogasM3: verifiedM3,
            co2OffsetKg: linkedWaste.co2OffsetKg,
            complianceSummary: `Metered anaerobic yield · ${
              facility?.authorizationCode ?? 'AUTH-BIO'
            }`,
            sourceTraceId: linkedWaste.sourceListingId,
            photos: mergedPhotos,
          };
          this.db.records = [createdRecord, ...this.db.records];
        }
      }
    }

    this.saveToDisk();
    return {
      trackingItem: updatedItem,
      updatedListing,
      updatedWasteRequest,
      createdRecord,
    };
  }

  trackingToCsv(rows: TrackingItem[]): string {
    const escapeCell = (val: string | number) => {
      const str = String(val ?? '');
      const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
      if (safe.includes(',') || safe.includes('"') || safe.includes('\n')) {
        return `"${safe.replace(/"/g, '""')}"`;
      }
      return safe;
    };

    const headers = [
      'Tracking ID',
      'Linked ID',
      'Pathway',
      'Title',
      'Quantity',
      'Origin',
      'Destination',
      'Status',
      'Urgency',
      'Last Updated',
      'Latest Note',
    ];

    const lines = [
      headers.join(','),
      ...rows.map((r) => {
        const latestEvent = r.timeline[r.timeline.length - 1];
        return [
          r.trackingId,
          r.linkedEntityId,
          r.pathway,
          r.title,
          r.quantityLabel,
          r.donorOrGenerator,
          r.destinationName,
          r.status,
          r.urgencyLabel,
          r.updatedAt,
          latestEvent?.note ?? '',
        ]
          .map(escapeCell)
          .join(',');
      }),
    ];

    return lines.join('\n');
  }

  queryRecords(filters: {
    pathway?: string;
    status?: string;
    date?: string;
    q?: string;
  }): DonationRecord[] {
    const q = filters.q?.trim().toLowerCase() ?? '';
    return this.db.records.filter((rec) => {
      if (
        filters.pathway &&
        filters.pathway !== 'all' &&
        rec.pathway !== (filters.pathway as PathwayLabel)
      ) {
        return false;
      }
      if (filters.status && filters.status !== 'all' && rec.status !== filters.status) {
        return false;
      }
      if (filters.date && rec.date !== filters.date) {
        return false;
      }
      if (
        q &&
        !rec.itemOrWasteType.toLowerCase().includes(q) &&
        !rec.donorOrGenerator.toLowerCase().includes(q) &&
        !rec.recipientOrFacility.toLowerCase().includes(q) &&
        !rec.id.toLowerCase().includes(q) &&
        !rec.date.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }

  recordsToCsv(rows: DonationRecord[]): string {
    const escapeCell = (val: string | number) => {
      const str = String(val ?? '');
      // Neutralize spreadsheet formula triggers on untrusted text
      const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
      if (safe.includes(',') || safe.includes('"') || safe.includes('\n')) {
        return `"${safe.replace(/"/g, '""')}"`;
      }
      return safe;
    };

    const headers = [
      'Date',
      'Record ID',
      'Pathway',
      'Item/Waste Type',
      'Quantity',
      'Donor/Generator',
      'Recipient/Facility',
      'Status',
    ];

    const lines = [
      headers.join(','),
      ...rows.map((r) =>
        [
          r.date,
          r.id,
          r.pathway,
          r.itemOrWasteType,
          r.quantityLabel,
          r.donorOrGenerator,
          r.recipientOrFacility,
          r.status,
        ]
          .map(escapeCell)
          .join(',')
      ),
    ];

    return lines.join('\n');
  }

  sanitizeUser(user: StoredUserRecord): AuthUser {
    return {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      organization: user.organization,
      disabled: Boolean(user.disabled),
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
    };
  }

  hasUsers(): boolean {
    return this.db.users.length > 0;
  }

  findUserByEmail(email: string): StoredUserRecord | undefined {
    const target = email.trim().toLowerCase();
    return this.db.users.find((u) => u.email.toLowerCase() === target);
  }

  findUserById(userId: string): StoredUserRecord | undefined {
    return this.db.users.find((u) => u.id === userId);
  }

  createUser(input: {
    fullName: string;
    email: string;
    passwordHash: string;
    role: UserRole;
    organization?: string;
  }): AuthUser {
    assertNoTemperaturePayload(input);
    const normalizedEmail = input.email.trim().toLowerCase();
    if (this.findUserByEmail(normalizedEmail)) {
      throw new ApiValidationError('An account with this email already exists.', 409);
    }

    const newUser: StoredUserRecord = {
      id: `usr-${crypto.randomUUID().slice(0, 12)}`,
      fullName: input.fullName.trim(),
      email: normalizedEmail,
      passwordHash: input.passwordHash,
      role: input.role,
      organization: input.organization?.trim() || undefined,
      disabled: false,
      createdAt: new Date().toISOString(),
      lastLoginAt: new Date().toISOString(),
    };

    this.db.users = [newUser, ...this.db.users];
    this.saveToDisk();
    return this.sanitizeUser(newUser);
  }

  recordUserLogin(userId: string): AuthUser | undefined {
    const idx = this.db.users.findIndex((u) => u.id === userId);
    if (idx === -1) return undefined;
    const updated: StoredUserRecord = {
      ...this.db.users[idx],
      lastLoginAt: new Date().toISOString(),
    };
    this.db.users[idx] = updated;
    this.saveToDisk();
    return this.sanitizeUser(updated);
  }

  createPasswordReset(userId: string, tokenHash: string, expiresAtMs: number): void {
    const now = Date.now();
    // Prune expired or used tokens and invalidate prior active tokens for this user
    this.db.passwordResets = this.db.passwordResets.filter(
      (r) => !r.used && r.expiresAtMs > now && r.userId !== userId
    );
    this.db.passwordResets.push({
      id: `rst-${crypto.randomUUID().slice(0, 10)}`,
      userId,
      tokenHash,
      expiresAtMs,
      used: false,
      createdAt: new Date().toISOString(),
    });
    this.saveToDisk();
  }

  consumePasswordReset(tokenHash: string, newPasswordHash: string): AuthUser {
    const now = Date.now();
    const record = this.db.passwordResets.find(
      (r) => !r.used && r.tokenHash === tokenHash && r.expiresAtMs > now
    );
    if (!record) {
      throw new ApiValidationError('This reset link or token is invalid or has expired.', 400);
    }

    const userIdx = this.db.users.findIndex((u) => u.id === record.userId);
    if (userIdx === -1) {
      throw new ApiValidationError('Account associated with reset token was not found.', 404);
    }
    if (this.db.users[userIdx].disabled) {
      throw new ApiValidationError(
        'This account is disabled. Please contact an administrator.',
        403
      );
    }

    this.db.users[userIdx] = {
      ...this.db.users[userIdx],
      passwordHash: newPasswordHash,
    };
    record.used = true;
    this.saveToDisk();
    return this.sanitizeUser(this.db.users[userIdx]);
  }

  listUsersSanitized(): AuthUser[] {
    return this.db.users.map((u) => this.sanitizeUser(u));
  }

  setUserDisabled(userId: string, disabled: boolean, actorUserId: string): AuthUser {
    if (userId === actorUserId && disabled) {
      throw new ApiValidationError('Administrators cannot disable their own active account.', 400);
    }
    const idx = this.db.users.findIndex((u) => u.id === userId);
    if (idx === -1) {
      throw new ApiValidationError('User account not found.', 404);
    }
    const updated: StoredUserRecord = {
      ...this.db.users[idx],
      disabled,
    };
    this.db.users[idx] = updated;
    this.saveToDisk();
    return this.sanitizeUser(updated);
  }

  updateUserProfile(
    userId: string,
    patch: { fullName?: string; organization?: string }
  ): AuthUser {
    const idx = this.db.users.findIndex((u) => u.id === userId);
    if (idx === -1) {
      throw new ApiValidationError('User account not found.', 404);
    }
    const curr = this.db.users[idx];
    const nextName =
      typeof patch.fullName === 'string' && patch.fullName.trim().length >= 2
        ? patch.fullName.trim().slice(0, 80)
        : curr.fullName;
    const nextOrg =
      typeof patch.organization === 'string'
        ? patch.organization.trim().slice(0, 100)
        : curr.organization;

    const updated: StoredUserRecord = {
      ...curr,
      fullName: nextName,
      organization: nextOrg || undefined,
    };
    this.db.users[idx] = updated;
    this.saveToDisk();
    return this.sanitizeUser(updated);
  }

  appendAuditLog(entry: {
    actorUid: string;
    actorName: string;
    actorRole: UserRole;
    action: string;
    targetId: string;
    pathway: PathwayLabel | 'System';
    note: string;
    coords?: GeoPoint;
  }): AuditLogEntry {
    assertNoTemperaturePayload(entry);
    const created: AuditLogEntry = {
      id: `AUD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      actorUid: entry.actorUid.trim().slice(0, 128) || 'system',
      actorName: entry.actorName.trim().slice(0, 80) || 'EcoNova User',
      actorRole: entry.actorRole,
      action: entry.action.trim().slice(0, 80) || 'ACTION',
      targetId: entry.targetId.trim().slice(0, 64) || 'N/A',
      pathway: entry.pathway,
      note: entry.note.trim().slice(0, 280),
      coords: entry.coords ? sanitizeCoords(entry.coords) : undefined,
      createdAt: new Date().toISOString(),
    };
    this.db.auditLogs = [created, ...this.db.auditLogs].slice(0, 250);
    this.saveToDisk();
    return created;
  }

  queryAuditLogs(filters: { pathway?: string; q?: string } = {}): AuditLogEntry[] {
    return this.db.auditLogs.filter((item) => {
      if (filters.pathway && filters.pathway !== 'all' && item.pathway !== filters.pathway) {
        return false;
      }
      if (filters.q && filters.q.trim()) {
        const q = filters.q.trim().toLowerCase();
        const matches =
          item.id.toLowerCase().includes(q) ||
          item.actorName.toLowerCase().includes(q) ||
          item.action.toLowerCase().includes(q) ||
          item.targetId.toLowerCase().includes(q) ||
          item.note.toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });
  }

  getSnapshot(): PersistedDatabase {
    return this.db;
  }

  getLatestPasswordResetForUser(userId: string): PasswordResetRecord | undefined {
    const matches = this.db.passwordResets.filter((r) => !r.used && r.userId === userId);
    return matches[matches.length - 1];
  }

  replaceStateFromSql(snapshot: PersistedDatabase): void {
    this.db = {
      listings: [...snapshot.listings],
      records: [...snapshot.records],
      wasteRequests: [...snapshot.wasteRequests],
      trackingItems: [...snapshot.trackingItems],
      users: [...snapshot.users],
      passwordResets: [...snapshot.passwordResets],
      auditLogs: [...snapshot.auditLogs],
    };
  }

  resetDemoData() {
    const existingUsers = this.db.users;
    const existingResets = this.db.passwordResets;
    this.db = {
      ...createFreshSeedDatabase(),
      users: existingUsers,
      passwordResets: existingResets,
    };
    this.saveToDisk();
    return this.getState();
  }
}
