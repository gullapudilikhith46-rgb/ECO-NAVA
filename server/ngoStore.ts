import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  FoodListing,
  GeoPoint,
  NgoActivityLog,
  NgoAnalyticsSummary,
  NgoDeliveryConfirmation,
  NgoDiscrepancyRecord,
  NgoDistributionRecord,
  NgoDocument,
  NgoDocumentType,
  NgoDonationRequest,
  NgoFoodSafetyAssessment,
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
  ReceiverType,
  UploadedPhoto,
} from '../src/types/econova.ts';
import {
  evaluateListingPriority,
  FOOD_SAFETY_RULES,
} from '../src/utils/safetyAndPriority.ts';
import {
  ApiValidationError,
  assertNoTemperaturePayload,
  computeMealAllocationSummary,
} from './store.ts';

export interface NgoDatabase {
  ngoProfiles: NgoProfile[];
  ngoDocuments: NgoDocument[];
  ngoStaff: NgoStaffMember[];
  ngoServiceAreas: NgoServiceAreaRecord[];
  donationRequests: NgoDonationRequest[];
  pickupSchedules: NgoPickupRecord[];
  deliveryConfirmations: NgoDeliveryConfirmation[];
  distributionRecords: NgoDistributionRecord[];
  foodSafetyRecords: { id: string; listingId: string; assessedAt: string; assessment: NgoFoodSafetyAssessment }[];
  discrepancies: NgoDiscrepancyRecord[];
  notifications: NgoNotification[];
  notificationPrefs: NgoNotificationPrefs[];
  activityLogs: NgoActivityLog[];
}

const VALID_NGO_STAFF_ROLES: NgoStaffRole[] = [
  'NGO Owner',
  'NGO Administrator',
  'Donation Coordinator',
  'Pickup Coordinator',
  'Distribution Manager',
  'Read-only Staff',
];

const VALID_DOC_TYPES: NgoDocumentType[] = [
  'registration-certificate',
  'identity-authorization',
  'food-safety-license',
  'address-proof',
  'additional',
];

const ALLOWED_PICKUP_TRANSITIONS: Record<NgoPickupStatus, NgoPickupStatus[]> = {
  'Awaiting approval': ['Confirmed', 'Cancelled'],
  Confirmed: ['Awaiting pickup', 'Driver assigned', 'Cancelled'],
  'Awaiting pickup': ['Driver assigned', 'Driver en route', 'Arrived', 'Cancelled'],
  'Driver assigned': ['Driver en route', 'Arrived', 'Cancelled'],
  'Driver en route': ['Arrived', 'Pickup completed', 'Cancelled'],
  Arrived: ['Pickup completed', 'Delivery confirmed', 'Cancelled'],
  'Pickup completed': ['Delivery confirmed'],
  'Delivery confirmed': [],
  Cancelled: [],
};

export function computeProfileCompletionPct(
  profile: Pick<
    NgoProfile,
    | 'organizationName'
    | 'registrationNumber'
    | 'contactPerson'
    | 'officialEmail'
    | 'phone'
    | 'address'
    | 'city'
    | 'district'
    | 'state'
    | 'postalCode'
    | 'description'
    | 'dailyMealCapacity'
    | 'storageFacilities'
    | 'transportationFacilities'
    | 'authorizedRepresentative'
    | 'operatingAreas'
  >,
  docCount: number
): number {
  const checks = [
    Boolean(profile.organizationName?.trim()),
    Boolean(profile.registrationNumber?.trim()),
    Boolean(profile.contactPerson?.trim()),
    Boolean(profile.officialEmail?.trim()),
    Boolean(profile.phone?.trim()),
    Boolean(profile.address?.trim()),
    Boolean(profile.city?.trim() && profile.district?.trim() && profile.state?.trim()),
    Boolean(profile.postalCode?.trim()),
    Boolean(profile.description?.trim()),
    profile.dailyMealCapacity > 0,
    Boolean(profile.storageFacilities?.trim()),
    Boolean(profile.transportationFacilities?.trim()),
    Boolean(profile.authorizedRepresentative?.trim()),
    Array.isArray(profile.operatingAreas) && profile.operatingAreas.length > 0,
    docCount > 0,
  ];
  const done = checks.filter(Boolean).length;
  return Math.round((done / checks.length) * 100);
}

export function evaluateFoodSafetyForNgo(
  listing: FoodListing,
  nowMs: number = Date.now()
): NgoFoodSafetyAssessment {
  const rule = FOOD_SAFETY_RULES[listing.category];
  const priority = evaluateListingPriority(listing, nowMs);
  const flags: string[] = [];

  const isExpired = priority.isExpired;
  const hasPrepTime = Number.isFinite(listing.createdAtMs) && listing.createdAtMs > 0;
  const checklistOk = listing.checklistVerified === true;
  const notesLower = (listing.notes ?? '').toLowerCase();
  const hasPackagingWarning = /damaged|torn|broken|leaking|open pack|unsealed/.test(notesLower);
  const hasAllergenNote = /nut|dairy|gluten|soy|egg|shellfish|allergen|vegan|vegetarian/.test(notesLower);
  const urgentWindow = !isExpired && priority.remainingMinutes <= 120;

  if (isExpired) {
    flags.push(`Expired past ${listing.maxSafeHours}-hour safe storage window`);
  }
  if (!checklistOk) {
    flags.push('Missing mandatory 3-item hygiene & safety checklist');
  }
  if (!hasPrepTime) {
    flags.push('Unknown preparation date or time');
  }
  if (hasPackagingWarning) {
    flags.push('Possible packaging or handling issue mentioned in donor notes');
  }
  if (urgentWindow) {
    flags.push(`Urgent deadline: ${priority.remainingMinutes} min remaining`);
  }
  if (!listing.notes || !listing.notes.trim()) {
    flags.push('Donor allergen/packaging notes not supplied — verify on pickup');
  }

  const requiresManualReview = !checklistOk || !hasPrepTime || hasPackagingWarning;
  const safeToAccept = !isExpired && checklistOk && hasPrepTime && !hasPackagingWarning;

  return {
    listingId: listing.id,
    safeToAccept,
    requiresManualReview,
    isExpired,
    remainingMinutes: priority.remainingMinutes,
    flags,
    checks: [
      {
        id: 'expiry',
        label: 'Safe Use-By Window',
        passed: !isExpired,
        detail: isExpired
          ? `Elapsed ${listing.maxSafeHours}h preset limit — route to biogas`
          : `${priority.remainingLabel} of ${listing.maxSafeHours}h preset limit`,
      },
      {
        id: 'checklist',
        label: '3-Item Hygiene Checklist',
        passed: checklistOk,
        detail: checklistOk
          ? 'Sealed containers, no visible spoilage, within safe window'
          : 'Incomplete safety verification — manual review required',
      },
      {
        id: 'prep-time',
        label: 'Preparation / Packing Time',
        passed: hasPrepTime,
        detail: hasPrepTime
          ? `Logged ${new Date(listing.createdAtMs).toISOString().slice(0, 16).replace('T', ' ')} UTC`
          : 'Preparation timestamp missing',
      },
      {
        id: 'packaging',
        label: 'Packaging Condition',
        passed: !hasPackagingWarning,
        detail: hasPackagingWarning
          ? 'Donor notes mention potential packaging issue'
          : 'No packaging damage reported',
      },
      {
        id: 'allergens',
        label: 'Allergen & Dietary Declaration',
        passed: hasAllergenNote,
        detail: hasAllergenNote
          ? listing.notes ?? 'Declared in donor notes'
          : 'Not explicitly declared — confirm at handover',
      },
    ],
    storageInstruction: rule.storageRule,
    allergenInfo: listing.notes?.trim() || 'Not supplied — inspect and verify at pickup.',
  };
}

function emptyNgoDatabase(): NgoDatabase {
  return {
    ngoProfiles: [],
    ngoDocuments: [],
    ngoStaff: [],
    ngoServiceAreas: [],
    donationRequests: [],
    pickupSchedules: [],
    deliveryConfirmations: [],
    distributionRecords: [],
    foodSafetyRecords: [],
    discrepancies: [],
    notifications: [],
    notificationPrefs: [],
    activityLogs: [],
  };
}

function sanitizePhotos(raw: unknown): UploadedPhoto[] {
  if (!Array.isArray(raw)) return [];
  const out: UploadedPhoto[] = [];
  for (const item of raw.slice(0, 5)) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Partial<UploadedPhoto>;
    const url = typeof p.url === 'string' ? p.url.trim() : '';
    if (!url) continue;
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

function sanitizeDocUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const url = raw.trim();
  if (
    url.startsWith('/api/uploads/') ||
    /^data:(image\/(jpeg|png|webp)|application\/pdf);base64,/i.test(url)
  ) {
    return url;
  }
  return '';
}

function escapeCsvCell(val: string | number | undefined | null): string {
  const str = String(val ?? '');
  const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  if (safe.includes(',') || safe.includes('"') || safe.includes('\n')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export class NgoStore {
  private db: NgoDatabase;
  private readonly dbPath: string;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    this.db = this.loadFromDisk();
  }

  private loadFromDisk(): NgoDatabase {
    try {
      if (fs.existsSync(this.dbPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.dbPath, 'utf-8')) as Partial<NgoDatabase>;
        return {
          ngoProfiles: Array.isArray(parsed.ngoProfiles) ? parsed.ngoProfiles : [],
          ngoDocuments: Array.isArray(parsed.ngoDocuments) ? parsed.ngoDocuments : [],
          ngoStaff: Array.isArray(parsed.ngoStaff) ? parsed.ngoStaff : [],
          ngoServiceAreas: Array.isArray(parsed.ngoServiceAreas) ? parsed.ngoServiceAreas : [],
          donationRequests: Array.isArray(parsed.donationRequests) ? parsed.donationRequests : [],
          pickupSchedules: Array.isArray(parsed.pickupSchedules) ? parsed.pickupSchedules : [],
          deliveryConfirmations: Array.isArray(parsed.deliveryConfirmations) ? parsed.deliveryConfirmations : [],
          distributionRecords: Array.isArray(parsed.distributionRecords) ? parsed.distributionRecords : [],
          foodSafetyRecords: Array.isArray(parsed.foodSafetyRecords) ? parsed.foodSafetyRecords : [],
          discrepancies: Array.isArray(parsed.discrepancies) ? parsed.discrepancies : [],
          notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
          notificationPrefs: Array.isArray(parsed.notificationPrefs) ? parsed.notificationPrefs : [],
          activityLogs: Array.isArray(parsed.activityLogs) ? parsed.activityLogs : [],
        };
      }
    } catch {
      // fall back to fresh DB
    }
    const fresh = emptyNgoDatabase();
    this.saveToDisk(fresh);
    return fresh;
  }

  private saveToDisk(data: NgoDatabase = this.db): void {
    const dir = path.dirname(this.dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${this.dbPath}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmp, this.dbPath);
  }

  private addActivity(entry: Omit<NgoActivityLog, 'id' | 'createdAt'>): NgoActivityLog {
    const log: NgoActivityLog = {
      id: `NAC-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      ...entry,
      createdAt: new Date().toISOString(),
    };
    this.db.activityLogs = [log, ...this.db.activityLogs].slice(0, 500);
    return log;
  }

  private addNotification(
    ngoId: string,
    type: NgoNotification['type'],
    title: string,
    message: string,
    referenceId?: string
  ): NgoNotification {
    const n: NgoNotification = {
      id: `NN-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      ngoId,
      type,
      title,
      message,
      referenceId,
      read: false,
      createdAt: new Date().toISOString(),
    };
    this.db.notifications = [n, ...this.db.notifications].slice(0, 500);
    return n;
  }

  // ---- Profiles & Registration ----

  createNgoProfile(
    ownerUserId: string,
    raw: Record<string, unknown>
  ): NgoProfile {
    assertNoTemperaturePayload(raw);

    const organizationName = String(raw.organizationName ?? '').trim();
    const registrationNumber = String(raw.registrationNumber ?? '').trim().toUpperCase();
    const organizationTypeRaw = String(raw.organizationType ?? 'NGO').trim();
    const organizationType: ReceiverType = ['NGO', 'Orphanage', 'Community Kitchen'].includes(
      organizationTypeRaw
    )
      ? (organizationTypeRaw as ReceiverType)
      : 'NGO';
    const contactPerson = String(raw.contactPerson ?? '').trim();
    const officialEmail = String(raw.officialEmail ?? '').trim().toLowerCase();
    const phone = String(raw.phone ?? '').trim();
    const address = String(raw.address ?? '').trim();
    const city = String(raw.city ?? '').trim();
    const district = String(raw.district ?? '').trim();
    const state = String(raw.state ?? '').trim();
    const postalCode = String(raw.postalCode ?? '').trim();
    const operatingAreas = Array.isArray(raw.operatingAreas)
      ? raw.operatingAreas.map((a) => String(a).trim()).filter(Boolean).slice(0, 20)
      : typeof raw.operatingAreas === 'string'
      ? raw.operatingAreas
          .split(',')
          .map((a) => a.trim())
          .filter(Boolean)
          .slice(0, 20)
      : [];
    const description = String(raw.description ?? '').trim();
    const dailyMealCapacity = Math.max(0, Math.floor(Number(raw.dailyMealCapacity) || 0));
    const storageFacilities = String(raw.storageFacilities ?? '').trim();
    const transportationFacilities = String(raw.transportationFacilities ?? '').trim();
    const authorizedRepresentative = String(raw.authorizedRepresentative ?? contactPerson).trim();

    if (!organizationName || organizationName.length < 3) {
      throw new ApiValidationError('Organization name must be at least 3 characters.', 400);
    }
    if (!registrationNumber || registrationNumber.length < 4) {
      throw new ApiValidationError('A valid NGO registration number is required.', 400);
    }
    if (!contactPerson) {
      throw new ApiValidationError('Contact person name is required.', 400);
    }
    if (!officialEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(officialEmail)) {
      throw new ApiValidationError('A valid official email address is required.', 400);
    }
    if (!phone || phone.replace(/\D/g, '').length < 10) {
      throw new ApiValidationError('A valid phone number (at least 10 digits) is required.', 400);
    }
    if (!address || !city || !state || !postalCode) {
      throw new ApiValidationError('Full address, city, state, and postal code are required.', 400);
    }

    const dupReg = this.db.ngoProfiles.some(
      (p) => p.registrationNumber.toLowerCase() === registrationNumber.toLowerCase()
    );
    if (dupReg) {
      throw new ApiValidationError(
        `An NGO with registration number "${registrationNumber}" is already registered.`,
        409
      );
    }
    const dupEmail = this.db.ngoProfiles.some((p) => p.officialEmail === officialEmail);
    if (dupEmail) {
      throw new ApiValidationError(
        `An NGO with email "${officialEmail}" is already registered.`,
        409
      );
    }

    const nowIso = new Date().toISOString();
    const profileBase = {
      id: `NGO-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
      ownerUserId,
      organizationName,
      registrationNumber,
      organizationType,
      contactPerson,
      officialEmail,
      phone,
      address,
      city,
      district: district || city,
      state,
      postalCode,
      operatingAreas,
      description,
      dailyMealCapacity,
      storageFacilities,
      transportationFacilities,
      authorizedRepresentative,
      emailVerified: false,
      verificationStatus: 'Pending verification' as NgoVerificationStatus,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const profile: NgoProfile = {
      ...profileBase,
      profileCompletionPct: computeProfileCompletionPct(profileBase, 0),
    };

    this.db.ngoProfiles = [profile, ...this.db.ngoProfiles];

    // Add owner as NGO Owner staff record
    this.db.ngoStaff.push({
      id: `NST-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      ngoId: profile.id,
      userId: ownerUserId,
      fullName: contactPerson,
      email: officialEmail,
      phone,
      role: 'NGO Owner',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    // Seed operating service areas
    for (const area of operatingAreas) {
      this.db.ngoServiceAreas.push({
        id: `NSA-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        ngoId: profile.id,
        areaName: area,
        postalCode,
        city,
        active: true,
        createdAt: nowIso,
      });
    }

    // Default notification prefs
    this.db.notificationPrefs.push({
      ngoId: profile.id,
      inApp: true,
      email: true,
      sms: false,
      whatsapp: false,
      nearbyAlerts: true,
      distributionReminders: true,
    });

    this.addNotification(
      profile.id,
      'verification',
      'Application Submitted',
      `Your NGO application (${registrationNumber}) is Pending verification. Upload required documents to speed up admin review.`
    );
    this.addActivity({
      ngoId: profile.id,
      actorUid: ownerUserId,
      actorName: contactPerson,
      action: 'NGO_REGISTERED',
      targetId: profile.id,
      note: `${organizationName} registered (${registrationNumber}) — status Pending verification.`,
    });

    this.saveToDisk();
    return profile;
  }

  getNgoByUserId(userId: string): NgoProfile | null {
    const owned = this.db.ngoProfiles.find((p) => p.ownerUserId === userId);
    if (owned) return owned;
    const membership = this.db.ngoStaff.find((s) => s.userId === userId && s.active);
    if (!membership) return null;
    return this.db.ngoProfiles.find((p) => p.id === membership.ngoId) ?? null;
  }

  getNgoById(ngoId: string): NgoProfile | null {
    return this.db.ngoProfiles.find((p) => p.id === ngoId) ?? null;
  }

  getStaffRoleForUser(ngoId: string, userId: string): NgoStaffRole | null {
    const profile = this.getNgoById(ngoId);
    if (profile?.ownerUserId === userId) return 'NGO Owner';
    const member = this.db.ngoStaff.find(
      (s) => s.ngoId === ngoId && s.userId === userId && s.active
    );
    return member?.role ?? null;
  }

  listAllNgos(): NgoProfile[] {
    return [...this.db.ngoProfiles];
  }

  updateNgoProfile(ngoId: string, actorUid: string, actorName: string, patch: Record<string, unknown>): NgoProfile {
    assertNoTemperaturePayload(patch);
    const idx = this.db.ngoProfiles.findIndex((p) => p.id === ngoId);
    if (idx === -1) throw new ApiValidationError('NGO profile not found.', 404);
    const curr = this.db.ngoProfiles[idx];

    const operatingAreas = Array.isArray(patch.operatingAreas)
      ? patch.operatingAreas.map((a) => String(a).trim()).filter(Boolean).slice(0, 20)
      : typeof patch.operatingAreas === 'string'
      ? patch.operatingAreas
          .split(',')
          .map((a) => a.trim())
          .filter(Boolean)
          .slice(0, 20)
      : curr.operatingAreas;

    const updatedBase: NgoProfile = {
      ...curr,
      organizationName:
        typeof patch.organizationName === 'string' && patch.organizationName.trim()
          ? patch.organizationName.trim().slice(0, 120)
          : curr.organizationName,
      contactPerson:
        typeof patch.contactPerson === 'string' && patch.contactPerson.trim()
          ? patch.contactPerson.trim().slice(0, 80)
          : curr.contactPerson,
      phone:
        typeof patch.phone === 'string' && patch.phone.trim()
          ? patch.phone.trim().slice(0, 30)
          : curr.phone,
      address:
        typeof patch.address === 'string' && patch.address.trim()
          ? patch.address.trim().slice(0, 200)
          : curr.address,
      city:
        typeof patch.city === 'string' && patch.city.trim()
          ? patch.city.trim().slice(0, 80)
          : curr.city,
      district:
        typeof patch.district === 'string' && patch.district.trim()
          ? patch.district.trim().slice(0, 80)
          : curr.district,
      state:
        typeof patch.state === 'string' && patch.state.trim()
          ? patch.state.trim().slice(0, 80)
          : curr.state,
      postalCode:
        typeof patch.postalCode === 'string' && patch.postalCode.trim()
          ? patch.postalCode.trim().slice(0, 20)
          : curr.postalCode,
      description:
        typeof patch.description === 'string'
          ? patch.description.trim().slice(0, 600)
          : curr.description,
      dailyMealCapacity:
        patch.dailyMealCapacity !== undefined
          ? Math.max(0, Math.floor(Number(patch.dailyMealCapacity) || 0))
          : curr.dailyMealCapacity,
      storageFacilities:
        typeof patch.storageFacilities === 'string'
          ? patch.storageFacilities.trim().slice(0, 240)
          : curr.storageFacilities,
      transportationFacilities:
        typeof patch.transportationFacilities === 'string'
          ? patch.transportationFacilities.trim().slice(0, 240)
          : curr.transportationFacilities,
      authorizedRepresentative:
        typeof patch.authorizedRepresentative === 'string' && patch.authorizedRepresentative.trim()
          ? patch.authorizedRepresentative.trim().slice(0, 80)
          : curr.authorizedRepresentative,
      operatingAreas,
      updatedAt: new Date().toISOString(),
    };

    const docCount = this.db.ngoDocuments.filter((d) => d.ngoId === ngoId).length;
    updatedBase.profileCompletionPct = computeProfileCompletionPct(updatedBase, docCount);

    this.db.ngoProfiles[idx] = updatedBase;
    this.addActivity({
      ngoId,
      actorUid,
      actorName,
      action: 'NGO_PROFILE_UPDATED',
      targetId: ngoId,
      note: 'Updated organization profile details.',
    });
    this.saveToDisk();
    return updatedBase;
  }

  adminUpdateNgoStatus(
    ngoId: string,
    adminUid: string,
    adminName: string,
    status: NgoVerificationStatus,
    reason?: string
  ): NgoProfile {
    const allowed: NgoVerificationStatus[] = [
      'Pending verification',
      'Under review',
      'Verified',
      'Rejected',
      'Suspended',
    ];
    if (!allowed.includes(status)) {
      throw new ApiValidationError('Invalid verification status.', 400);
    }
    if ((status === 'Rejected' || status === 'Suspended') && (!reason || !reason.trim())) {
      throw new ApiValidationError(
        `A reason is required when setting status to "${status}".`,
        400
      );
    }
    const idx = this.db.ngoProfiles.findIndex((p) => p.id === ngoId);
    if (idx === -1) throw new ApiValidationError('NGO profile not found.', 404);

    const curr = this.db.ngoProfiles[idx];
    const nowIso = new Date().toISOString();
    const updated: NgoProfile = {
      ...curr,
      verificationStatus: status,
      rejectionReason: status === 'Rejected' || status === 'Suspended' ? reason?.trim() : undefined,
      verifiedAt: status === 'Verified' ? nowIso : curr.verifiedAt,
      verifiedByAdminId: status === 'Verified' ? adminUid : curr.verifiedByAdminId,
      updatedAt: nowIso,
    };

    this.db.ngoProfiles[idx] = updated;
    this.addNotification(
      ngoId,
      'verification',
      `Verification Status: ${status}`,
      status === 'Verified'
        ? `${curr.organizationName} is now verified and can accept food donations on the marketplace.`
        : status === 'Rejected' || status === 'Suspended'
        ? `Status changed to ${status}. Reason: ${reason?.trim()}`
        : `Your application status has been updated to ${status}.`,
      ngoId
    );
    this.addActivity({
      ngoId,
      actorUid: adminUid,
      actorName: adminName,
      action: 'NGO_VERIFICATION_UPDATED',
      targetId: ngoId,
      note: `Admin set verification status to ${status}${reason ? ` (${reason.trim()})` : ''}.`,
    });
    this.saveToDisk();
    return updated;
  }

  // ---- Documents ----

  getDocuments(ngoId: string): NgoDocument[] {
    return this.db.ngoDocuments.filter((d) => d.ngoId === ngoId);
  }

  addDocument(
    ngoId: string,
    actorUid: string,
    actorName: string,
    raw: {
      type?: unknown;
      fileName?: unknown;
      mimeType?: unknown;
      sizeBytes?: unknown;
      url?: unknown;
    }
  ): NgoDocument {
    assertNoTemperaturePayload(raw);
    const profileIdx = this.db.ngoProfiles.findIndex((p) => p.id === ngoId);
    if (profileIdx === -1) throw new ApiValidationError('NGO profile not found.', 404);

    const type = String(raw.type ?? 'additional') as NgoDocumentType;
    if (!VALID_DOC_TYPES.includes(type)) {
      throw new ApiValidationError('Invalid document type.', 400);
    }
    const fileName = String(raw.fileName ?? '').trim().slice(0, 120);
    if (!fileName) {
      throw new ApiValidationError('Document file name is required.', 400);
    }
    const url = sanitizeDocUrl(raw.url);
    if (!url) {
      throw new ApiValidationError(
        'A valid uploaded PDF, JPEG, PNG, or WebP document URL is required.',
        400
      );
    }
    const sizeBytes = Number(raw.sizeBytes) || 0;
    if (sizeBytes > 5 * 1024 * 1024) {
      throw new ApiValidationError('Document exceeds 5 MB maximum limit.', 400);
    }

    const doc: NgoDocument = {
      id: `NDOC-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      ngoId,
      type,
      fileName,
      mimeType: String(raw.mimeType ?? 'application/pdf').slice(0, 80),
      sizeBytes,
      url,
      status: 'Submitted',
      uploadedAt: new Date().toISOString(),
    };

    this.db.ngoDocuments = [doc, ...this.db.ngoDocuments];

    // Advance Pending -> Under review automatically on document upload
    const curr = this.db.ngoProfiles[profileIdx];
    const docCount = this.getDocuments(ngoId).length;
    this.db.ngoProfiles[profileIdx] = {
      ...curr,
      verificationStatus:
        curr.verificationStatus === 'Pending verification' ? 'Under review' : curr.verificationStatus,
      profileCompletionPct: computeProfileCompletionPct(curr, docCount),
      updatedAt: new Date().toISOString(),
    };

    this.addActivity({
      ngoId,
      actorUid,
      actorName,
      action: 'NGO_DOCUMENT_UPLOADED',
      targetId: doc.id,
      note: `Uploaded ${type}: ${fileName}.`,
    });
    this.saveToDisk();
    return doc;
  }

  deleteDocument(ngoId: string, docId: string, actorUid: string, actorName: string): void {
    const target = this.db.ngoDocuments.find((d) => d.id === docId && d.ngoId === ngoId);
    if (!target) throw new ApiValidationError('Document not found.', 404);
    this.db.ngoDocuments = this.db.ngoDocuments.filter((d) => d.id !== docId);
    const idx = this.db.ngoProfiles.findIndex((p) => p.id === ngoId);
    if (idx !== -1) {
      const curr = this.db.ngoProfiles[idx];
      this.db.ngoProfiles[idx] = {
        ...curr,
        profileCompletionPct: computeProfileCompletionPct(curr, this.getDocuments(ngoId).length),
        updatedAt: new Date().toISOString(),
      };
    }
    this.addActivity({
      ngoId,
      actorUid,
      actorName,
      action: 'NGO_DOCUMENT_REMOVED',
      targetId: docId,
      note: `Removed document ${target.fileName}.`,
    });
    this.saveToDisk();
  }

  // ---- Service Areas ----

  getServiceAreas(ngoId: string): NgoServiceAreaRecord[] {
    return this.db.ngoServiceAreas.filter((a) => a.ngoId === ngoId);
  }

  addServiceArea(ngoId: string, raw: { areaName?: unknown; city?: unknown; postalCode?: unknown }): NgoServiceAreaRecord {
    const areaName = String(raw.areaName ?? '').trim();
    const city = String(raw.city ?? '').trim();
    if (!areaName || !city) {
      throw new ApiValidationError('Area name and city are required.', 400);
    }
    const rec: NgoServiceAreaRecord = {
      id: `NSA-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      ngoId,
      areaName,
      city,
      postalCode: typeof raw.postalCode === 'string' ? raw.postalCode.trim() : undefined,
      active: true,
      createdAt: new Date().toISOString(),
    };
    this.db.ngoServiceAreas.push(rec);
    this.saveToDisk();
    return rec;
  }

  removeServiceArea(ngoId: string, id: string): void {
    const exists = this.db.ngoServiceAreas.some((a) => a.id === id && a.ngoId === ngoId);
    if (!exists) throw new ApiValidationError('Service area not found.', 404);
    this.db.ngoServiceAreas = this.db.ngoServiceAreas.filter((a) => a.id !== id);
    this.saveToDisk();
  }

  // ---- Marketplace Projection ----

  buildMarketplace(
    listings: FoodListing[],
    filters: {
      q?: string;
      category?: string;
      minMeals?: number;
      maxDistanceKm?: number;
      deadlineHours?: number;
      sort?: string;
      page?: number;
      pageSize?: number;
    } = {}
  ): { items: NgoMarketplaceListing[]; total: number; page: number; pageSize: number } {
    const nowMs = Date.now();
    const q = (filters.q ?? '').trim().toLowerCase();
    const enriched: NgoMarketplaceListing[] = [];

    for (const listing of listings) {
      if (listing.status === 'Delivered') continue;
      const summary = computeMealAllocationSummary(listing);
      if (summary.remainingMeals <= 0) continue;
      const safety = evaluateFoodSafetyForNgo(listing, nowMs);
      // Do not expose expired items as available on the marketplace
      if (safety.isExpired) continue;

      if (filters.category && filters.category !== 'all' && listing.category !== filters.category) {
        continue;
      }
      if (filters.minMeals && summary.remainingMeals < filters.minMeals) {
        continue;
      }
      if (filters.maxDistanceKm && listing.distanceKm > filters.maxDistanceKm) {
        continue;
      }
      if (
        filters.deadlineHours &&
        safety.remainingMinutes > filters.deadlineHours * 60
      ) {
        continue;
      }
      if (
        q &&
        !listing.title.toLowerCase().includes(q) &&
        !listing.donorName.toLowerCase().includes(q) &&
        !listing.neighborhood.toLowerCase().includes(q) &&
        !listing.location.toLowerCase().includes(q)
      ) {
        continue;
      }

      const notesText = listing.notes ?? '';
      const dietaryInfo = /vegan/i.test(notesText)
        ? 'Vegan'
        : /vegetarian|veg\b/i.test(notesText)
        ? 'Vegetarian'
        : 'Standard — confirm with donor';

      enriched.push({
        ...listing,
        allocatedMeals: summary.allocatedMeals,
        remainingMeals: summary.remainingMeals,
        safety,
        dietaryInfo,
        allergenInfo: safety.allergenInfo,
      });
    }

    const sort = filters.sort ?? 'urgency';
    enriched.sort((a, b) => {
      if (sort === 'distance') return a.distanceKm - b.distanceKm;
      if (sort === 'quantity') return b.remainingMeals - a.remainingMeals;
      return a.safety.remainingMinutes - b.safety.remainingMinutes;
    });

    const pageSize = Math.max(1, Math.min(50, Math.floor(filters.pageSize ?? 12)));
    const page = Math.max(1, Math.floor(filters.page ?? 1));
    const start = (page - 1) * pageSize;
    return {
      items: enriched.slice(start, start + pageSize),
      total: enriched.length,
      page,
      pageSize,
    };
  }

  // ---- Donation Requests ----

  createDonationRequest(
    ngoId: string,
    actorUid: string,
    actorName: string,
    listing: FoodListing,
    raw: Record<string, unknown>
  ): NgoDonationRequest {
    assertNoTemperaturePayload(raw);

    const ngo = this.getNgoById(ngoId);
    if (!ngo) throw new ApiValidationError('NGO profile not found.', 404);
    if (ngo.verificationStatus !== 'Verified') {
      throw new ApiValidationError(
        `Only Verified NGOs can request donations. Your current status is "${ngo.verificationStatus}".`,
        403
      );
    }

    if (raw.safetyAcknowledged !== true) {
      throw new ApiValidationError(
        'You must complete the mandatory food safety acknowledgement before requesting a donation.',
        400
      );
    }

    const safety = evaluateFoodSafetyForNgo(listing);
    if (safety.isExpired) {
      throw new ApiValidationError(
        `Listing ${listing.id} has expired past its safe window and cannot be requested.`,
        400
      );
    }
    if (!listing.checklistVerified) {
      throw new ApiValidationError(
        `Listing ${listing.id} has incomplete food safety verification and is flagged for manual review.`,
        400
      );
    }

    const summary = computeMealAllocationSummary(listing);
    const requestedMeals = Number(raw.requestedMeals);
    if (!Number.isInteger(requestedMeals) || requestedMeals < 1) {
      throw new ApiValidationError('Requested meal quantity must be a positive whole number.', 400);
    }
    if (requestedMeals > summary.remainingMeals) {
      throw new ApiValidationError(
        `Over-allocation prevented: only ${summary.remainingMeals} of ${summary.totalMeals} meals remain available.`,
        409
      );
    }

    const duplicate = this.db.donationRequests.some(
      (r) =>
        r.ngoId === ngoId &&
        r.listingId === listing.id &&
        (r.status === 'Pending' || r.status === 'Approved' || r.status === 'Partially Approved')
    );
    if (duplicate) {
      throw new ApiValidationError(
        `Your organization already has an active donation request for listing ${listing.id}.`,
        409
      );
    }

    const requiredPickupDate =
      typeof raw.requiredPickupDate === 'string' && raw.requiredPickupDate.trim()
        ? raw.requiredPickupDate.trim()
        : new Date().toISOString().slice(0, 10);
    const preferredPickupTime =
      typeof raw.preferredPickupTime === 'string' && raw.preferredPickupTime.trim()
        ? raw.preferredPickupTime.trim().slice(0, 80)
        : listing.pickupWindow;
    const pickupMethodRaw = String(raw.pickupMethod ?? 'NGO Self-Pickup');
    const pickupMethod: NgoDonationRequest['pickupMethod'] = [
      'NGO Self-Pickup',
      'EcoNova Volunteer',
      'Shared Dispatch',
    ].includes(pickupMethodRaw)
      ? (pickupMethodRaw as NgoDonationRequest['pickupMethod'])
      : 'NGO Self-Pickup';

    const nowIso = new Date().toISOString();
    const request: NgoDonationRequest = {
      id: `DRQ-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      listingId: listing.id,
      listingTitle: listing.title,
      donorName: listing.donorName,
      foodCategory: listing.category,
      ngoId: ngo.id,
      ngoName: ngo.organizationName,
      requestedByUserId: actorUid,
      requestedMeals,
      requiredPickupDate,
      preferredPickupTime,
      pickupMethod,
      transportationAvailable: Boolean(raw.transportationAvailable),
      beneficiariesCount: Math.max(1, Math.floor(Number(raw.beneficiariesCount) || requestedMeals)),
      specialRequirements:
        typeof raw.specialRequirements === 'string' ? raw.specialRequirements.trim().slice(0, 240) : undefined,
      notes: typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 300) : undefined,
      safetyAcknowledged: true,
      safetyFlagged: safety.requiresManualReview || safety.flags.length > 0,
      safetyFlags: safety.flags,
      status: 'Pending',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    // Persist food safety assessment snapshot
    this.db.foodSafetyRecords = [
      {
        id: `FSR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        listingId: listing.id,
        assessedAt: nowIso,
        assessment: safety,
      },
      ...this.db.foodSafetyRecords,
    ].slice(0, 500);

    this.db.donationRequests = [request, ...this.db.donationRequests];
    this.addNotification(
      ngoId,
      'request',
      'Donation Request Submitted',
      `Requested ${requestedMeals} meals from ${listing.donorName} (${listing.id}). Awaiting donor/admin approval.`,
      request.id
    );
    this.addActivity({
      ngoId,
      actorUid,
      actorName,
      action: 'DONATION_REQUEST_CREATED',
      targetId: request.id,
      note: `Requested ${requestedMeals} meals from listing ${listing.id}.`,
    });
    this.saveToDisk();
    return request;
  }

  listRequests(ngoId?: string): NgoDonationRequest[] {
    return ngoId
      ? this.db.donationRequests.filter((r) => r.ngoId === ngoId)
      : [...this.db.donationRequests];
  }

  cancelRequest(requestId: string, ngoId: string, actorUid: string, actorName: string): NgoDonationRequest {
    const idx = this.db.donationRequests.findIndex((r) => r.id === requestId && r.ngoId === ngoId);
    if (idx === -1) throw new ApiValidationError('Donation request not found.', 404);
    const curr = this.db.donationRequests[idx];
    if (curr.status !== 'Pending') {
      throw new ApiValidationError(
        `Cannot cancel request in status "${curr.status}". Only Pending requests can be cancelled.`,
        400
      );
    }
    const updated: NgoDonationRequest = {
      ...curr,
      status: 'Cancelled',
      updatedAt: new Date().toISOString(),
    };
    this.db.donationRequests[idx] = updated;
    this.addActivity({
      ngoId,
      actorUid,
      actorName,
      action: 'DONATION_REQUEST_CANCELLED',
      targetId: requestId,
      note: `Cancelled request for ${curr.requestedMeals} meals (${curr.listingId}).`,
    });
    this.saveToDisk();
    return updated;
  }

  finalizeRequestReview(
    requestId: string,
    actorUid: string,
    actorName: string,
    decision: 'approve' | 'partial' | 'reject',
    options: {
      approvedMeals?: number;
      reviewNote?: string;
      allocationId?: string;
      listingLocation?: string;
      listingCoords?: GeoPoint;
    }
  ): { request: NgoDonationRequest; pickup?: NgoPickupRecord } {
    const idx = this.db.donationRequests.findIndex((r) => r.id === requestId);
    if (idx === -1) throw new ApiValidationError('Donation request not found.', 404);
    const curr = this.db.donationRequests[idx];
    if (curr.status !== 'Pending') {
      throw new ApiValidationError(`Request ${requestId} has already been reviewed (${curr.status}).`, 409);
    }

    const nowIso = new Date().toISOString();
    if (decision === 'reject') {
      const updated: NgoDonationRequest = {
        ...curr,
        status: 'Rejected',
        reviewNote: options.reviewNote?.trim() || 'Declined by coordinator.',
        reviewedByUid: actorUid,
        reviewedAt: nowIso,
        updatedAt: nowIso,
      };
      this.db.donationRequests[idx] = updated;
      this.addNotification(
        curr.ngoId,
        'request',
        'Donation Request Declined',
        `Request ${requestId} for ${curr.listingTitle} was declined. ${updated.reviewNote ?? ''}`,
        requestId
      );
      this.addActivity({
        ngoId: curr.ngoId,
        actorUid,
        actorName,
        action: 'DONATION_REQUEST_REJECTED',
        targetId: requestId,
        note: `Declined request (${updated.reviewNote}).`,
      });
      this.saveToDisk();
      return { request: updated };
    }

    const approvedMeals = options.approvedMeals ?? curr.requestedMeals;
    const isPartial = approvedMeals < curr.requestedMeals;
    const handoverOtp = String(Math.floor(1000 + Math.random() * 9000));
    const pickupRef = `PU-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;

    const pickup: NgoPickupRecord = {
      id: `PKP-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      pickupRef,
      requestId: curr.id,
      listingId: curr.listingId,
      listingTitle: curr.listingTitle,
      allocationId: options.allocationId,
      donorName: curr.donorName,
      donorLocation: options.listingLocation ?? 'Verified Donor Pickup Point',
      ngoId: curr.ngoId,
      ngoName: curr.ngoName,
      scheduledDate: curr.requiredPickupDate,
      scheduledTime: curr.preferredPickupTime,
      expectedMeals: approvedMeals,
      trackingCoords: options.listingCoords,
      handoverOtp,
      status: 'Confirmed',
      notes: options.reviewNote,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const updated: NgoDonationRequest = {
      ...curr,
      status: isPartial ? 'Partially Approved' : 'Approved',
      approvedMeals,
      reviewNote: options.reviewNote?.trim(),
      reviewedByUid: actorUid,
      reviewedAt: nowIso,
      allocationId: options.allocationId,
      pickupId: pickup.id,
      updatedAt: nowIso,
    };

    this.db.donationRequests[idx] = updated;
    this.db.pickupSchedules = [pickup, ...this.db.pickupSchedules];
    this.addNotification(
      curr.ngoId,
      isPartial ? 'allocation' : 'pickup',
      isPartial ? 'Partial Allocation Approved' : 'Donation Request Approved',
      `${approvedMeals} of ${curr.requestedMeals} requested meals approved for ${curr.listingTitle}. Pickup Ref: ${pickupRef} (OTP generated).`,
      pickup.id
    );
    this.addActivity({
      ngoId: curr.ngoId,
      actorUid,
      actorName,
      action: isPartial ? 'DONATION_REQUEST_PARTIAL_APPROVED' : 'DONATION_REQUEST_APPROVED',
      targetId: requestId,
      note: `Approved ${approvedMeals} meals -> created pickup ${pickupRef}.`,
    });
    this.saveToDisk();
    return { request: updated, pickup };
  }

  // ---- Pickup Management ----

  listPickups(ngoId?: string): NgoPickupRecord[] {
    return ngoId
      ? this.db.pickupSchedules.filter((p) => p.ngoId === ngoId)
      : [...this.db.pickupSchedules];
  }

  getPickupById(pickupId: string): NgoPickupRecord | null {
    return this.db.pickupSchedules.find((p) => p.id === pickupId) ?? null;
  }

  updatePickupStatus(
    pickupId: string,
    actorUid: string,
    actorName: string,
    raw: {
      status?: unknown;
      assignedDriverName?: unknown;
      assignedDriverPhone?: unknown;
      assignedVehicleNumber?: unknown;
      scheduledDate?: unknown;
      scheduledTime?: unknown;
      notes?: unknown;
    }
  ): NgoPickupRecord {
    assertNoTemperaturePayload(raw);
    const idx = this.db.pickupSchedules.findIndex((p) => p.id === pickupId);
    if (idx === -1) throw new ApiValidationError('Pickup record not found.', 404);
    const curr = this.db.pickupSchedules[idx];

    let nextStatus = curr.status;
    if (typeof raw.status === 'string' && raw.status.trim() && raw.status !== curr.status) {
      const candidate = raw.status.trim() as NgoPickupStatus;
      if (!ALLOWED_PICKUP_TRANSITIONS[curr.status]?.includes(candidate)) {
        throw new ApiValidationError(
          `Invalid pickup transition from "${curr.status}" to "${candidate}".`,
          400
        );
      }
      nextStatus = candidate;
    }

    const updated: NgoPickupRecord = {
      ...curr,
      status: nextStatus,
      assignedDriverName:
        typeof raw.assignedDriverName === 'string'
          ? raw.assignedDriverName.trim() || undefined
          : curr.assignedDriverName,
      assignedDriverPhone:
        typeof raw.assignedDriverPhone === 'string'
          ? raw.assignedDriverPhone.trim() || undefined
          : curr.assignedDriverPhone,
      assignedVehicleNumber:
        typeof raw.assignedVehicleNumber === 'string'
          ? raw.assignedVehicleNumber.trim() || undefined
          : curr.assignedVehicleNumber,
      scheduledDate:
        typeof raw.scheduledDate === 'string' && raw.scheduledDate.trim()
          ? raw.scheduledDate.trim()
          : curr.scheduledDate,
      scheduledTime:
        typeof raw.scheduledTime === 'string' && raw.scheduledTime.trim()
          ? raw.scheduledTime.trim()
          : curr.scheduledTime,
      notes: typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 280) : curr.notes,
      updatedAt: new Date().toISOString(),
    };

    this.db.pickupSchedules[idx] = updated;
    if (nextStatus !== curr.status || raw.assignedDriverName) {
      this.addNotification(
        curr.ngoId,
        'pickup',
        `Pickup ${curr.pickupRef}: ${nextStatus}`,
        updated.assignedDriverName
          ? `Driver ${updated.assignedDriverName} (${updated.assignedVehicleNumber ?? 'Vehicle TBD'}) — status ${nextStatus}.`
          : `Pickup status updated to ${nextStatus}.`,
        curr.id
      );
    }
    this.addActivity({
      ngoId: curr.ngoId,
      actorUid,
      actorName,
      action: 'PICKUP_UPDATED',
      targetId: curr.pickupRef,
      note: `Status: ${nextStatus}${updated.assignedDriverName ? ` · Driver: ${updated.assignedDriverName}` : ''}.`,
    });
    this.saveToDisk();
    return updated;
  }

  // ---- Delivery Confirmation & Discrepancies ----

  confirmDelivery(
    pickupId: string,
    ngoId: string,
    actorUid: string,
    actorName: string,
    raw: Record<string, unknown>
  ): {
    confirmation: NgoDeliveryConfirmation;
    pickup: NgoPickupRecord;
    discrepancy?: NgoDiscrepancyRecord;
  } {
    assertNoTemperaturePayload(raw);
    const idx = this.db.pickupSchedules.findIndex((p) => p.id === pickupId && p.ngoId === ngoId);
    if (idx === -1) throw new ApiValidationError('Pickup record not found for your NGO.', 404);
    const pickup = this.db.pickupSchedules[idx];

    if (pickup.status === 'Delivery confirmed') {
      throw new ApiValidationError('Delivery for this pickup has already been confirmed.', 409);
    }
    if (pickup.status === 'Cancelled') {
      throw new ApiValidationError('Cannot confirm delivery on a cancelled pickup.', 400);
    }

    const suppliedOtp = String(raw.otpCode ?? '').trim();
    if (suppliedOtp !== pickup.handoverOtp) {
      throw new ApiValidationError(
        'Invalid 4-digit handover OTP. Check the pickup card or donor handover code.',
        400
      );
    }

    const actualReceivedMeals = Number(raw.actualReceivedMeals);
    if (!Number.isInteger(actualReceivedMeals) || actualReceivedMeals < 0) {
      throw new ApiValidationError('Actual received quantity must be a whole number >= 0.', 400);
    }
    const conditionRaw = String(raw.conditionStatus ?? 'Good / Intact');
    const conditionStatus: NgoDeliveryConfirmation['conditionStatus'] = [
      'Good / Intact',
      'Partial Damage',
      'Unsafe - Rejected',
    ].includes(conditionRaw)
      ? (conditionRaw as NgoDeliveryConfirmation['conditionStatus'])
      : 'Good / Intact';

    const authorizedReceiverName = String(raw.authorizedReceiverName ?? actorName).trim();
    if (!authorizedReceiverName) {
      throw new ApiValidationError('Authorized receiver name is required.', 400);
    }

    const nowIso = new Date().toISOString();
    const discrepancyMeals = actualReceivedMeals - pickup.expectedMeals;
    const confirmationRef = `DCN-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;

    const confirmation: NgoDeliveryConfirmation = {
      id: `DCF-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      confirmationRef,
      pickupId: pickup.id,
      listingId: pickup.listingId,
      ngoId: pickup.ngoId,
      ngoName: pickup.ngoName,
      expectedMeals: pickup.expectedMeals,
      actualReceivedMeals,
      discrepancyMeals,
      conditionStatus,
      authorizedReceiverName,
      notes: typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 300) : undefined,
      photos: sanitizePhotos(raw.photos),
      handoverTimestamp: nowIso,
      confirmedByUid: actorUid,
    };

    const updatedPickup: NgoPickupRecord = {
      ...pickup,
      status: 'Delivery confirmed',
      updatedAt: nowIso,
    };
    this.db.pickupSchedules[idx] = updatedPickup;
    this.db.deliveryConfirmations = [confirmation, ...this.db.deliveryConfirmations];

    let discrepancy: NgoDiscrepancyRecord | undefined;
    if (discrepancyMeals !== 0 || conditionStatus !== 'Good / Intact') {
      discrepancy = {
        id: `DSC-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        ngoId: pickup.ngoId,
        ngoName: pickup.ngoName,
        pickupId: pickup.id,
        listingId: pickup.listingId,
        type:
          conditionStatus === 'Unsafe - Rejected'
            ? 'safety-concern'
            : conditionStatus === 'Partial Damage'
            ? 'damaged-packaging'
            : 'quantity-mismatch',
        expectedMeals: pickup.expectedMeals,
        actualMeals: actualReceivedMeals,
        description:
          confirmation.notes ||
          `Expected ${pickup.expectedMeals} meals, received ${actualReceivedMeals} (${conditionStatus}).`,
        status: 'Open',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      this.db.discrepancies = [discrepancy, ...this.db.discrepancies];
      this.addNotification(
        pickup.ngoId,
        'discrepancy',
        'Quantity / Condition Discrepancy Logged',
        `Discrepancy ${discrepancy.id} flagged for admin review (${pickup.expectedMeals} expected vs ${actualReceivedMeals} received).`,
        discrepancy.id
      );
    }

    this.addNotification(
      pickup.ngoId,
      'delivery',
      'Delivery Confirmed',
      `Ref ${confirmationRef}: ${actualReceivedMeals} meals received for ${pickup.listingTitle}.`,
      confirmation.id
    );
    this.addActivity({
      ngoId: pickup.ngoId,
      actorUid,
      actorName,
      action: 'DELIVERY_CONFIRMED',
      targetId: confirmationRef,
      note: `Received ${actualReceivedMeals}/${pickup.expectedMeals} meals (${conditionStatus}).`,
    });
    this.saveToDisk();
    return { confirmation, pickup: updatedPickup, discrepancy };
  }

  reportPickupIssue(
    pickupId: string,
    ngoId: string,
    actorUid: string,
    actorName: string,
    raw: { type?: unknown; description?: unknown; actualMeals?: unknown }
  ): NgoDiscrepancyRecord {
    assertNoTemperaturePayload(raw);
    const pickup = this.db.pickupSchedules.find((p) => p.id === pickupId && p.ngoId === ngoId);
    if (!pickup) throw new ApiValidationError('Pickup not found for your NGO.', 404);
    const description = String(raw.description ?? '').trim();
    if (!description) throw new ApiValidationError('Issue description is required.', 400);

    const typeRaw = String(raw.type ?? 'missing-item');
    const type: NgoDiscrepancyRecord['type'] = [
      'quantity-mismatch',
      'missing-item',
      'damaged-packaging',
      'safety-concern',
    ].includes(typeRaw)
      ? (typeRaw as NgoDiscrepancyRecord['type'])
      : 'missing-item';

    const nowIso = new Date().toISOString();
    const rec: NgoDiscrepancyRecord = {
      id: `DSC-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      ngoId,
      ngoName: pickup.ngoName,
      pickupId,
      listingId: pickup.listingId,
      type,
      expectedMeals: pickup.expectedMeals,
      actualMeals:
        raw.actualMeals !== undefined && Number.isFinite(Number(raw.actualMeals))
          ? Math.max(0, Math.floor(Number(raw.actualMeals)))
          : pickup.expectedMeals,
      description: description.slice(0, 400),
      status: 'Open',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.db.discrepancies = [rec, ...this.db.discrepancies];
    this.addActivity({
      ngoId,
      actorUid,
      actorName,
      action: 'DISCREPANCY_REPORTED',
      targetId: rec.id,
      note: `Reported ${type} on pickup ${pickup.pickupRef}.`,
    });
    this.saveToDisk();
    return rec;
  }

  listDeliveries(ngoId?: string): NgoDeliveryConfirmation[] {
    return ngoId
      ? this.db.deliveryConfirmations.filter((d) => d.ngoId === ngoId)
      : [...this.db.deliveryConfirmations];
  }

  listDiscrepancies(ngoId?: string): NgoDiscrepancyRecord[] {
    return ngoId
      ? this.db.discrepancies.filter((d) => d.ngoId === ngoId)
      : [...this.db.discrepancies];
  }

  adminUpdateDiscrepancy(
    discrepancyId: string,
    adminUid: string,
    adminName: string,
    status: NgoDiscrepancyRecord['status'],
    adminNote?: string
  ): NgoDiscrepancyRecord {
    const idx = this.db.discrepancies.findIndex((d) => d.id === discrepancyId);
    if (idx === -1) throw new ApiValidationError('Discrepancy record not found.', 404);
    if (!['Open', 'Under Investigation', 'Resolved'].includes(status)) {
      throw new ApiValidationError('Invalid discrepancy status.', 400);
    }
    const curr = this.db.discrepancies[idx];
    const updated: NgoDiscrepancyRecord = {
      ...curr,
      status,
      adminNote: adminNote?.trim().slice(0, 400) || curr.adminNote,
      updatedAt: new Date().toISOString(),
    };
    this.db.discrepancies[idx] = updated;
    this.addActivity({
      ngoId: curr.ngoId,
      actorUid: adminUid,
      actorName: adminName,
      action: 'DISCREPANCY_UPDATED',
      targetId: discrepancyId,
      note: `Admin set discrepancy to ${status}.`,
    });
    this.saveToDisk();
    return updated;
  }

  // ---- Food Distribution Records ----

  recordDistribution(
    ngoId: string,
    actorUid: string,
    actorName: string,
    raw: Record<string, unknown>
  ): NgoDistributionRecord {
    assertNoTemperaturePayload(raw);
    const ngo = this.getNgoById(ngoId);
    if (!ngo) throw new ApiValidationError('NGO profile not found.', 404);

    const deliveryId = String(raw.deliveryConfirmationId ?? '').trim();
    const delivery = this.db.deliveryConfirmations.find(
      (d) => d.id === deliveryId && d.ngoId === ngoId
    );
    if (!delivery) {
      throw new ApiValidationError(
        'A confirmed delivery belonging to your NGO is required to record distribution.',
        404
      );
    }

    const alreadyDistributed = this.db.distributionRecords
      .filter((r) => r.deliveryConfirmationId === delivery.id)
      .reduce((sum, r) => sum + r.quantityDistributedMeals, 0);
    const remainingToDistribute = Math.max(0, delivery.actualReceivedMeals - alreadyDistributed);

    const quantityDistributedMeals = Number(raw.quantityDistributedMeals);
    if (!Number.isInteger(quantityDistributedMeals) || quantityDistributedMeals < 1) {
      throw new ApiValidationError('Distributed meal quantity must be a positive whole number.', 400);
    }
    if (quantityDistributedMeals > remainingToDistribute) {
      throw new ApiValidationError(
        `Cannot distribute ${quantityDistributedMeals} meals — only ${remainingToDistribute} confirmed received meals remain undistributed for ${delivery.confirmationRef}.`,
        400
      );
    }

    const distributionLocation = String(raw.distributionLocation ?? '').trim();
    const beneficiaryGroup = String(raw.beneficiaryGroup ?? '').trim();
    const staffMemberName = String(raw.staffMemberName ?? actorName).trim();
    if (!distributionLocation || !beneficiaryGroup) {
      throw new ApiValidationError('Distribution location and beneficiary group are required.', 400);
    }

    const pickup = this.getPickupById(delivery.pickupId);
    const estimatedMealPortions = Math.max(
      quantityDistributedMeals,
      Math.floor(Number(raw.estimatedMealPortions) || quantityDistributedMeals)
    );

    const rec: NgoDistributionRecord = {
      id: `DST-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      ngoId,
      ngoName: ngo.organizationName,
      deliveryConfirmationId: delivery.id,
      listingId: delivery.listingId,
      listingTitle: pickup?.listingTitle ?? delivery.listingId,
      distributionDate:
        typeof raw.distributionDate === 'string' && raw.distributionDate.trim()
          ? raw.distributionDate.trim()
          : new Date().toISOString().slice(0, 10),
      quantityReceivedMeals: delivery.actualReceivedMeals,
      quantityDistributedMeals,
      quantityRemainingAfterMeals: remainingToDistribute - quantityDistributedMeals,
      estimatedMealPortions,
      distributionLocation: distributionLocation.slice(0, 160),
      beneficiaryGroup: beneficiaryGroup.slice(0, 120),
      staffMemberName: staffMemberName.slice(0, 80),
      notes: typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 300) : undefined,
      photos: sanitizePhotos(raw.photos),
      recordedByUid: actorUid,
      createdAt: new Date().toISOString(),
    };

    this.db.distributionRecords = [rec, ...this.db.distributionRecords];
    this.addNotification(
      ngoId,
      'distribution',
      'Distribution Logged',
      `Distributed ${quantityDistributedMeals} meals at ${distributionLocation} (${rec.quantityRemainingAfterMeals} remaining).`,
      rec.id
    );
    this.addActivity({
      ngoId,
      actorUid,
      actorName,
      action: 'DISTRIBUTION_RECORDED',
      targetId: rec.id,
      note: `Distributed ${quantityDistributedMeals} meals to ${beneficiaryGroup} at ${distributionLocation}.`,
    });
    this.saveToDisk();
    return rec;
  }

  listDistributions(ngoId?: string): NgoDistributionRecord[] {
    return ngoId
      ? this.db.distributionRecords.filter((d) => d.ngoId === ngoId)
      : [...this.db.distributionRecords];
  }

  // ---- Staff / Team Management ----

  listStaff(ngoId: string): NgoStaffMember[] {
    return this.db.ngoStaff.filter((s) => s.ngoId === ngoId);
  }

  addStaffMember(
    ngoId: string,
    actorUid: string,
    actorName: string,
    raw: { fullName?: unknown; email?: unknown; phone?: unknown; role?: unknown }
  ): NgoStaffMember {
    const fullName = String(raw.fullName ?? '').trim();
    const email = String(raw.email ?? '').trim().toLowerCase();
    const phone = String(raw.phone ?? '').trim();
    const role = String(raw.role ?? 'Read-only Staff') as NgoStaffRole;

    if (!fullName || !email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      throw new ApiValidationError('Valid staff name and email address are required.', 400);
    }
    if (!VALID_NGO_STAFF_ROLES.includes(role)) {
      throw new ApiValidationError('Invalid NGO staff role.', 400);
    }
    if (this.db.ngoStaff.some((s) => s.ngoId === ngoId && s.email === email && s.active)) {
      throw new ApiValidationError(`Staff member with email "${email}" already exists.`, 409);
    }

    const nowIso = new Date().toISOString();
    const member: NgoStaffMember = {
      id: `NST-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      ngoId,
      fullName,
      email,
      phone,
      role,
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.db.ngoStaff.push(member);
    this.addActivity({
      ngoId,
      actorUid,
      actorName,
      action: 'NGO_STAFF_ADDED',
      targetId: member.id,
      note: `Added ${fullName} as ${role}.`,
    });
    this.saveToDisk();
    return member;
  }

  updateStaffMember(
    ngoId: string,
    staffId: string,
    actorUid: string,
    actorName: string,
    patch: { role?: unknown; active?: unknown }
  ): NgoStaffMember {
    const idx = this.db.ngoStaff.findIndex((s) => s.id === staffId && s.ngoId === ngoId);
    if (idx === -1) throw new ApiValidationError('Staff member not found.', 404);
    const curr = this.db.ngoStaff[idx];
    if (curr.role === 'NGO Owner' && patch.active === false) {
      throw new ApiValidationError('Cannot deactivate the primary NGO Owner.', 400);
    }
    const nextRole =
      typeof patch.role === 'string' && VALID_NGO_STAFF_ROLES.includes(patch.role as NgoStaffRole)
        ? (patch.role as NgoStaffRole)
        : curr.role;
    const updated: NgoStaffMember = {
      ...curr,
      role: nextRole,
      active: typeof patch.active === 'boolean' ? patch.active : curr.active,
      updatedAt: new Date().toISOString(),
    };
    this.db.ngoStaff[idx] = updated;
    this.addActivity({
      ngoId,
      actorUid,
      actorName,
      action: 'NGO_STAFF_UPDATED',
      targetId: staffId,
      note: `Updated ${curr.fullName} (role: ${updated.role}, active: ${updated.active}).`,
    });
    this.saveToDisk();
    return updated;
  }

  // ---- Notifications & Preferences ----

  listNotifications(ngoId: string): NgoNotification[] {
    return this.db.notifications.filter((n) => n.ngoId === ngoId);
  }

  markNotificationRead(ngoId: string, id: string): void {
    this.db.notifications = this.db.notifications.map((n) =>
      n.ngoId === ngoId && n.id === id ? { ...n, read: true } : n
    );
    this.saveToDisk();
  }

  markAllNotificationsRead(ngoId: string): void {
    this.db.notifications = this.db.notifications.map((n) =>
      n.ngoId === ngoId ? { ...n, read: true } : n
    );
    this.saveToDisk();
  }

  getNotificationPrefs(ngoId: string): NgoNotificationPrefs {
    return (
      this.db.notificationPrefs.find((p) => p.ngoId === ngoId) ?? {
        ngoId,
        inApp: true,
        email: true,
        sms: false,
        whatsapp: false,
        nearbyAlerts: true,
        distributionReminders: true,
      }
    );
  }

  updateNotificationPrefs(ngoId: string, patch: Partial<NgoNotificationPrefs>): NgoNotificationPrefs {
    const curr = this.getNotificationPrefs(ngoId);
    const updated: NgoNotificationPrefs = {
      ngoId,
      inApp: typeof patch.inApp === 'boolean' ? patch.inApp : curr.inApp,
      email: typeof patch.email === 'boolean' ? patch.email : curr.email,
      sms: typeof patch.sms === 'boolean' ? patch.sms : curr.sms,
      whatsapp: typeof patch.whatsapp === 'boolean' ? patch.whatsapp : curr.whatsapp,
      nearbyAlerts: typeof patch.nearbyAlerts === 'boolean' ? patch.nearbyAlerts : curr.nearbyAlerts,
      distributionReminders:
        typeof patch.distributionReminders === 'boolean'
          ? patch.distributionReminders
          : curr.distributionReminders,
    };
    const idx = this.db.notificationPrefs.findIndex((p) => p.ngoId === ngoId);
    if (idx === -1) this.db.notificationPrefs.push(updated);
    else this.db.notificationPrefs[idx] = updated;
    this.saveToDisk();
    return updated;
  }

  listActivityLogs(ngoId?: string): NgoActivityLog[] {
    return ngoId
      ? this.db.activityLogs.filter((l) => l.ngoId === ngoId)
      : [...this.db.activityLogs];
  }

  // ---- Analytics & CSV Export ----

  computeAnalytics(ngoId: string, listings: FoodListing[]): NgoAnalyticsSummary {
    const reqs = this.listRequests(ngoId);
    const pickups = this.listPickups(ngoId);
    const deliveries = this.listDeliveries(ngoId);
    const dists = this.listDistributions(ngoId);

    const availableNearby = this.buildMarketplace(listings, { pageSize: 500 }).total;
    const totalMealsReceivedActual = deliveries.reduce((s, d) => s + d.actualReceivedMeals, 0);
    const totalMealsDistributedActual = dists.reduce((s, d) => s + d.quantityDistributedMeals, 0);
    const estimatedMealPortionsServed = dists.reduce((s, d) => s + d.estimatedMealPortions, 0);

    const distributedByDelivery = new Map<string, number>();
    for (const d of dists) {
      distributedByDelivery.set(
        d.deliveryConfirmationId,
        (distributedByDelivery.get(d.deliveryConfirmationId) ?? 0) + d.quantityDistributedMeals
      );
    }
    const pendingDistributionCount = deliveries.filter(
      (del) => (distributedByDelivery.get(del.id) ?? 0) < del.actualReceivedMeals
    ).length;

    const totalPickups = pickups.filter((p) => p.status !== 'Cancelled').length;
    const completedPickups = pickups.filter((p) => p.status === 'Delivery confirmed').length;
    const completionRatePct =
      totalPickups > 0 ? Math.round((completedPickups / totalPickups) * 100) : 0;

    // Monthly trend aggregation
    const monthMap = new Map<string, { receivedMeals: number; distributedMeals: number }>();
    for (const del of deliveries) {
      const m = del.handoverTimestamp.slice(0, 7);
      const curr = monthMap.get(m) ?? { receivedMeals: 0, distributedMeals: 0 };
      curr.receivedMeals += del.actualReceivedMeals;
      monthMap.set(m, curr);
    }
    for (const d of dists) {
      const m = d.distributionDate.slice(0, 7);
      const curr = monthMap.get(m) ?? { receivedMeals: 0, distributedMeals: 0 };
      curr.distributedMeals += d.quantityDistributedMeals;
      monthMap.set(m, curr);
    }
    const monthlyTrends = [...monthMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, v]) => ({ month, ...v }));

    // By category (from approved requests)
    const catMap = new Map<string, number>();
    for (const r of reqs) {
      if (r.status === 'Approved' || r.status === 'Partially Approved') {
        const label = FOOD_SAFETY_RULES[r.foodCategory]?.label ?? r.foodCategory;
        catMap.set(label, (catMap.get(label) ?? 0) + (r.approvedMeals ?? r.requestedMeals));
      }
    }
    const byCategory = [...catMap.entries()].map(([category, meals]) => ({ category, meals }));

    // By distribution location
    const locMap = new Map<string, number>();
    for (const d of dists) {
      locMap.set(
        d.distributionLocation,
        (locMap.get(d.distributionLocation) ?? 0) + d.quantityDistributedMeals
      );
    }
    const byLocation = [...locMap.entries()].map(([location, meals]) => ({ location, meals }));

    return {
      totalDonationsReceived: deliveries.length,
      availableDonationsNearby: availableNearby,
      pendingRequests: reqs.filter((r) => r.status === 'Pending').length,
      approvedRequests: reqs.filter(
        (r) => r.status === 'Approved' || r.status === 'Partially Approved'
      ).length,
      activePickups: pickups.filter(
        (p) => p.status !== 'Delivery confirmed' && p.status !== 'Cancelled'
      ).length,
      completedPickups,
      totalMealsReceivedActual,
      totalMealsDistributedActual,
      totalMealsRemainingToDistribute: Math.max(0, totalMealsReceivedActual - totalMealsDistributedActual),
      estimatedMealPortionsServed,
      pendingDistributionCount,
      completionRatePct,
      monthlyTrends,
      byCategory,
      byLocation,
    };
  }

  exportNgoReportCsv(ngoId: string): string {
    const header = [
      'Record Type',
      'Reference ID',
      'Date',
      'Listing ID',
      'Food Item',
      'Actual Meals',
      'Estimated Portions',
      'Location / Group',
      'Status / Notes',
    ].join(',');

    const lines: string[] = [header];
    for (const del of this.listDeliveries(ngoId)) {
      lines.push(
        [
          'Delivery Confirmed',
          del.confirmationRef,
          del.handoverTimestamp.slice(0, 10),
          del.listingId,
          del.ngoName,
          del.actualReceivedMeals,
          del.actualReceivedMeals,
          del.authorizedReceiverName,
          del.conditionStatus,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
    for (const dst of this.listDistributions(ngoId)) {
      lines.push(
        [
          'Distribution',
          dst.id,
          dst.distributionDate,
          dst.listingId,
          dst.listingTitle,
          dst.quantityDistributedMeals,
          dst.estimatedMealPortions,
          `${dst.distributionLocation} (${dst.beneficiaryGroup})`,
          `Remaining: ${dst.quantityRemainingAfterMeals}`,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
    return lines.join('\n');
  }

  exportAdminNgosCsv(): string {
    const header = [
      'NGO ID',
      'Organization Name',
      'Registration Number',
      'Type',
      'City',
      'State',
      'Contact Person',
      'Email',
      'Phone',
      'Daily Capacity',
      'Verification Status',
      'Documents Count',
      'Profile Completion %',
      'Created At',
    ].join(',');

    const lines = [header];
    for (const p of this.db.ngoProfiles) {
      lines.push(
        [
          p.id,
          p.organizationName,
          p.registrationNumber,
          p.organizationType,
          p.city,
          p.state,
          p.contactPerson,
          p.officialEmail,
          p.phone,
          p.dailyMealCapacity,
          p.verificationStatus,
          this.getDocuments(p.id).length,
          p.profileCompletionPct,
          p.createdAt.slice(0, 10),
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
    return lines.join('\n');
  }
}
