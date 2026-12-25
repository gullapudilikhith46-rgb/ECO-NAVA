import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  onSnapshot,
  type Timestamp,
} from 'firebase/firestore';
import type { User as FirebaseUser } from 'firebase/auth';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import type {
  AuditLogEntry,
  BiogasStatus,
  DonationRecord,
  DonationStatus,
  FoodListing,
  TrackingItem,
  TrackingStatus,
  UserRole,
  WastePickupRequest,
} from '../types/econova.ts';

const ADMIN_BOOTSTRAP_EMAIL = 'gullapudilikhith46@gmail.com';

function sanitizeId(raw: string, fallback = 'item'): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return cleaned || fallback;
}

function clampStr(raw: string | undefined, max: number, fallback = 'N/A'): string {
  const v = (raw ?? '').trim().slice(0, max);
  return v || fallback;
}

function normalizeOtp(otp?: string): string {
  const digits = (otp ?? '').replace(/\D/g, '');
  if (/^[0-9]{4}$/.test(digits)) return digits;
  return '4209';
}

function hasVerifiedFirebaseUser(): FirebaseUser | null {
  const u = auth.currentUser;
  if (!u || !u.emailVerified) return null;
  return u;
}

export async function syncFirebaseUserProfile(
  fbUser: FirebaseUser,
  requestedRole?: UserRole
): Promise<{
  uid: string;
  displayName: string;
  role: UserRole;
  organization?: string;
  disabled: boolean;
}> {
  const uid = sanitizeId(fbUser.uid, 'user');
  const userRef = doc(db, 'users', uid);
  const privateRef = doc(db, 'users', uid, 'private', 'info');
  const displayName = clampStr(
    fbUser.displayName || fbUser.email?.split('@')[0],
    80,
    'EcoNova Member'
  );
  const safeDisplayName = displayName.length < 2 ? `${displayName} Eco` : displayName;
  const email = clampStr(fbUser.email ?? undefined, 160, 'member@econova.local');
  const isBootstrapAdmin = email.toLowerCase() === ADMIN_BOOTSTRAP_EMAIL;

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      const safeRole: UserRole = isBootstrapAdmin
        ? 'admin'
        : requestedRole && ['donor', 'receiver', 'biogas-operator'].includes(requestedRole)
        ? requestedRole
        : 'donor';

      await setDoc(userRef, {
        uid,
        displayName: safeDisplayName,
        role: safeRole,
        disabled: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(privateRef, {
        uid,
        email,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (isBootstrapAdmin) {
        await setDoc(doc(db, 'admins', uid), {
          uid,
          createdAt: serverTimestamp(),
        });
      }

      return {
        uid,
        displayName: safeDisplayName,
        role: safeRole,
        disabled: false,
      };
    }

    const existing = snap.data() as {
      displayName?: string;
      role?: UserRole;
      organization?: string;
      disabled?: boolean;
    };

    if (existing.displayName !== safeDisplayName) {
      await updateDoc(userRef, {
        displayName: safeDisplayName,
        updatedAt: serverTimestamp(),
      });
    }

    const privateSnap = await getDoc(privateRef);
    if (!privateSnap.exists()) {
      await setDoc(privateRef, {
        uid,
        email,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    return {
      uid,
      displayName: existing.displayName || safeDisplayName,
      role: existing.role || (isBootstrapAdmin ? 'admin' : 'donor'),
      organization: existing.organization,
      disabled: Boolean(existing.disabled),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }
}

export async function saveListingToFirestore(listing: FoodListing): Promise<void> {
  const fbUser = hasVerifiedFirebaseUser();
  if (!fbUser) return;
  const id = sanitizeId(listing.id);
  const trackingId = sanitizeId(listing.trackingId ?? listing.id);
  const maxSafe = [4, 24, 36, 72].includes(listing.maxSafeHours) ? listing.maxSafeHours : 24;

  try {
    await setDoc(doc(db, 'listings', id), {
      id,
      ownerUid: sanitizeId(fbUser.uid),
      donorName: clampStr(listing.donorName, 120, 'EcoNova Donor'),
      donorType: listing.donorType,
      title: clampStr(listing.title, 160, 'Surplus Food Batch'),
      category: listing.category,
      quantityValue: Math.max(1, Number(listing.quantityValue) || 1),
      quantityUnit: listing.quantityUnit === 'kg' ? 'kg' : 'meals',
      estimatedMeals: Math.max(0, Number(listing.estimatedMeals) || 0),
      estimatedWeightKg: Math.max(0, Number(listing.estimatedWeightKg) || 0),
      location: clampStr(listing.location, 200, 'Bhimavaram'),
      neighborhood: clampStr(listing.neighborhood, 100, 'Bhimavaram Central'),
      maxSafeHours: maxSafe,
      pickupWindow: clampStr(listing.pickupWindow, 100, 'Today 4:00 PM - 7:00 PM'),
      checklistVerified: true,
      status: 'Listed',
      otpCode: normalizeOtp(listing.otpCode),
      trackingId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `listings/${id}`);
  }
}

export async function updateListingInFirestore(
  listingId: string,
  updates: {
    status: DonationStatus;
    matchedReceiverId?: string;
    matchedReceiverName?: string;
    allocatedMeals?: number;
    remainingMeals?: number;
  }
): Promise<void> {
  const fbUser = hasVerifiedFirebaseUser();
  if (!fbUser) return;
  const id = sanitizeId(listingId);
  const ref = doc(db, 'listings', id);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const payload: Record<string, unknown> = {
      status: updates.status,
      updatedAt: serverTimestamp(),
    };
    if (updates.matchedReceiverId) {
      payload.matchedReceiverId = clampStr(updates.matchedReceiverId, 64);
    }
    if (updates.matchedReceiverName) {
      payload.matchedReceiverName = clampStr(updates.matchedReceiverName, 120);
    }
    await updateDoc(ref, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `listings/${id}`);
  }
}

export async function saveWasteRequestToFirestore(req: WastePickupRequest): Promise<void> {
  const fbUser = hasVerifiedFirebaseUser();
  if (!fbUser) return;
  const id = sanitizeId(req.id);
  const trackingId = sanitizeId(req.trackingId ?? req.id);
  try {
    await setDoc(doc(db, 'wasteRequests', id), {
      id,
      ownerUid: sanitizeId(fbUser.uid),
      businessName: clampStr(req.businessName, 120, 'Organic Generator'),
      wasteType: req.wasteType,
      weightKg: Math.max(1, Number(req.weightKg) || 1),
      pickupLocation: clampStr(req.pickupLocation, 200, 'Bhimavaram'),
      pickupSlot: clampStr(req.pickupSlot, 100, 'Evening Slot'),
      facilityId: clampStr(req.facilityId, 64, 'FAC-01'),
      facilityName: clampStr(req.facilityName, 120, 'GreenCycle Biogas'),
      status: 'Collection Scheduled',
      estimatedBiogasM3: Math.max(0, Number(req.estimatedBiogasM3) || 0),
      verifiedBiogasM3: Math.max(0, Number(req.verifiedBiogasM3) || 0),
      electricityKwh: Math.max(0, Number(req.electricityKwh) || 0),
      co2OffsetKg: Math.max(0, Number(req.co2OffsetKg) || 0),
      trackingId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `wasteRequests/${id}`);
  }
}

export async function updateWasteRequestInFirestore(
  requestId: string,
  status: BiogasStatus,
  verifiedBiogasM3: number
): Promise<void> {
  const fbUser = hasVerifiedFirebaseUser();
  if (!fbUser) return;
  const id = sanitizeId(requestId);
  const ref = doc(db, 'wasteRequests', id);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    await updateDoc(ref, {
      status,
      verifiedBiogasM3: Math.max(0, Number(verifiedBiogasM3) || 0),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `wasteRequests/${id}`);
  }
}

export async function saveTrackingToFirestore(item: TrackingItem): Promise<void> {
  const fbUser = hasVerifiedFirebaseUser();
  if (!fbUser) return;
  const trackingId = sanitizeId(item.trackingId);
  const linkedEntityId = sanitizeId(item.linkedEntityId);
  try {
    await setDoc(doc(db, 'trackingItems', trackingId), {
      trackingId,
      linkedEntityId,
      ownerUid: sanitizeId(fbUser.uid),
      pathway: item.pathway,
      title: clampStr(item.title, 160, 'EcoNova Dispatch'),
      status: item.status,
      otpCode: normalizeOtp(item.otpCode),
      donorOrGenerator: clampStr(item.donorOrGenerator, 120, 'Donor'),
      destinationName: clampStr(item.destinationName, 120, 'Verified Partner'),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `trackingItems/${trackingId}`);
  }
}

export async function updateTrackingStatusInFirestore(
  trackingId: string,
  status: TrackingStatus
): Promise<void> {
  const fbUser = hasVerifiedFirebaseUser();
  if (!fbUser) return;
  const id = sanitizeId(trackingId);
  const ref = doc(db, 'trackingItems', id);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    await updateDoc(ref, {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `trackingItems/${id}`);
  }
}

export async function saveRecordToFirestore(record: DonationRecord): Promise<void> {
  const fbUser = hasVerifiedFirebaseUser();
  if (!fbUser) return;
  const id = sanitizeId(record.id);
  try {
    const payload: Record<string, unknown> = {
      id,
      ownerUid: sanitizeId(fbUser.uid),
      pathway: record.pathway,
      date: clampStr(record.date, 20, new Date().toISOString().slice(0, 10)),
      itemOrWasteType: clampStr(record.itemOrWasteType, 160, 'Verified Rescue'),
      quantityLabel: clampStr(record.quantityLabel, 60, '1 unit'),
      donorOrGenerator: clampStr(record.donorOrGenerator, 120, 'Partner'),
      recipientOrFacility: clampStr(record.recipientOrFacility, 120, 'Destination'),
      mealsCount: Math.max(0, Number(record.mealsCount) || 0),
      wasteKg: Math.max(0, Number(record.wasteKg) || 0),
      co2OffsetKg: Math.max(0, Number(record.co2OffsetKg) || 0),
      status: record.status,
      createdAt: serverTimestamp(),
    };
    if (record.trackingId) {
      payload.trackingId = clampStr(record.trackingId, 32);
    }
    await setDoc(doc(db, 'donationRecords', id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `donationRecords/${id}`);
  }
}

export async function appendAuditLogToFirestore(entry: AuditLogEntry): Promise<void> {
  const fbUser = hasVerifiedFirebaseUser();
  if (!fbUser) return;
  const id = sanitizeId(entry.id);
  try {
    const payload: Record<string, unknown> = {
      id,
      actorUid: sanitizeId(fbUser.uid),
      actorName: clampStr(entry.actorName, 80, fbUser.displayName || 'EcoNova User'),
      actorRole: entry.actorRole,
      action: clampStr(entry.action, 80, 'ACTION'),
      targetId: clampStr(entry.targetId, 64, 'Bhimavaram-Hub'),
      pathway: entry.pathway,
      note: clampStr(entry.note, 280, 'Platform activity recorded.'),
      createdAt: serverTimestamp(),
    };
    if (entry.coords) {
      payload.lat = Number(entry.coords.lat);
      payload.lng = Number(entry.coords.lng);
    }
    await setDoc(doc(db, 'auditLogs', id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `auditLogs/${id}`);
  }
}

export async function seedDemoFirestoreBatch(
  listings: FoodListing[],
  wasteRequests: WastePickupRequest[],
  trackingItems: TrackingItem[]
): Promise<number> {
  const fbUser = hasVerifiedFirebaseUser();
  if (!fbUser) {
    throw new Error('Sign in with Google (Firebase Auth) to seed cloud Firestore documents.');
  }

  const uid = sanitizeId(fbUser.uid);
  const existingCheck = await getDocs(
    query(collection(db, 'auditLogs'), where('actorUid', '==', uid), limit(1))
  );
  if (!existingCheck.empty) {
    return 0;
  }

  const batch = writeBatch(db);
  let count = 0;

  for (const item of listings.slice(0, 3)) {
    const id = sanitizeId(`${item.id}-${uid.slice(0, 6)}`);
    const trackingId = sanitizeId(`${item.trackingId ?? item.id}-${uid.slice(0, 6)}`);
    batch.set(doc(db, 'listings', id), {
      id,
      ownerUid: uid,
      donorName: clampStr(item.donorName, 120),
      donorType: item.donorType,
      title: clampStr(item.title, 160),
      category: item.category,
      quantityValue: Math.max(1, Number(item.quantityValue) || 1),
      quantityUnit: item.quantityUnit === 'kg' ? 'kg' : 'meals',
      estimatedMeals: Math.max(0, Number(item.estimatedMeals) || 0),
      estimatedWeightKg: Math.max(0, Number(item.estimatedWeightKg) || 0),
      location: clampStr(item.location, 200),
      neighborhood: clampStr(item.neighborhood, 100),
      maxSafeHours: [4, 24, 36, 72].includes(item.maxSafeHours) ? item.maxSafeHours : 24,
      pickupWindow: clampStr(item.pickupWindow, 100),
      checklistVerified: true,
      status: 'Listed',
      otpCode: normalizeOtp(item.otpCode),
      trackingId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    count++;
  }

  for (const req of wasteRequests.slice(0, 2)) {
    const id = sanitizeId(`${req.id}-${uid.slice(0, 6)}`);
    const trackingId = sanitizeId(`${req.trackingId ?? req.id}-${uid.slice(0, 6)}`);
    batch.set(doc(db, 'wasteRequests', id), {
      id,
      ownerUid: uid,
      businessName: clampStr(req.businessName, 120),
      wasteType: req.wasteType,
      weightKg: Math.max(1, Number(req.weightKg) || 1),
      pickupLocation: clampStr(req.pickupLocation, 200),
      pickupSlot: clampStr(req.pickupSlot, 100),
      facilityId: clampStr(req.facilityId, 64),
      facilityName: clampStr(req.facilityName, 120),
      status: 'Collection Scheduled',
      estimatedBiogasM3: Math.max(0, Number(req.estimatedBiogasM3) || 0),
      verifiedBiogasM3: 0,
      electricityKwh: Math.max(0, Number(req.electricityKwh) || 0),
      co2OffsetKg: Math.max(0, Number(req.co2OffsetKg) || 0),
      trackingId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    count++;
  }

  for (const trk of trackingItems.slice(0, 3)) {
    const id = sanitizeId(`${trk.trackingId}-${uid.slice(0, 6)}`);
    const entityId = sanitizeId(`${trk.linkedEntityId}-${uid.slice(0, 6)}`);
    batch.set(doc(db, 'trackingItems', id), {
      trackingId: id,
      linkedEntityId: entityId,
      ownerUid: uid,
      pathway: trk.pathway,
      title: clampStr(trk.title, 160),
      status: trk.status,
      otpCode: normalizeOtp(trk.otpCode),
      donorOrGenerator: clampStr(trk.donorOrGenerator, 120),
      destinationName: clampStr(trk.destinationName, 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    count++;
  }

  const seedAuditId = sanitizeId(`AUD-SEED-${uid.slice(0, 6)}`);
  batch.set(doc(db, 'auditLogs', seedAuditId), {
    id: seedAuditId,
    actorUid: uid,
    actorName: clampStr(fbUser.displayName || 'EcoNova Admin', 80),
    actorRole: fbUser.email?.toLowerCase() === ADMIN_BOOTSTRAP_EMAIL ? 'admin' : 'donor',
    action: 'CLOUD_SEED_SYNCED',
    targetId: 'Bhimavaram-Hub',
    pathway: 'System',
    note: `Seeded ${count} baseline EcoNova records into Cloud Firestore.`,
    createdAt: serverTimestamp(),
  });
  count++;

  try {
    await batch.commit();
    return count;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'batch/seed');
  }
}

export function subscribeWorkspaceAuditLogs(
  uid: string,
  isAdminUser: boolean,
  onLogs: (logs: AuditLogEntry[]) => void
): () => void {
  const safeUid = sanitizeId(uid);
  const col = collection(db, 'auditLogs');
  const q = isAdminUser
    ? query(col, orderBy('createdAt', 'desc'), limit(25))
    : query(col, where('actorUid', '==', safeUid), limit(25));

  return onSnapshot(
    q,
    (snapshot) => {
      const parsed: AuditLogEntry[] = snapshot.docs
        .map((d) => {
          const raw = d.data() as {
            id?: string;
            actorUid?: string;
            actorName?: string;
            actorRole?: UserRole;
            action?: string;
            targetId?: string;
            pathway?: AuditLogEntry['pathway'];
            note?: string;
            lat?: number;
            lng?: number;
            createdAt?: Timestamp;
          };
          return {
            id: raw.id || d.id,
            actorUid: raw.actorUid || safeUid,
            actorName: raw.actorName || 'EcoNova User',
            actorRole: raw.actorRole || 'donor',
            action: raw.action || 'EVENT',
            targetId: raw.targetId || 'N/A',
            pathway: raw.pathway || 'System',
            note: raw.note || '',
            coords:
              typeof raw.lat === 'number' && typeof raw.lng === 'number'
                ? { lat: raw.lat, lng: raw.lng }
                : undefined,
            createdAt: raw.createdAt?.toDate ? raw.createdAt.toDate().toISOString() : new Date().toISOString(),
          };
        })
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      onLogs(parsed);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'auditLogs');
    }
  );
}

export async function saveVoiceCallV2ToFirestore(call: {
  id: string;
  status: 'Completed' | 'Failed' | 'Escalated' | 'Dropped' | 'Voicemail' | 'Busy' | 'NoAnswer';
  callerName: string;
  matchedProfileId?: string;
  language: 'en' | 'te' | 'hi' | 'ta' | 'kn';
  durationSec: number;
  priority: 'normal' | 'high' | 'critical';
  consentGiven: boolean;
  confirmationStatus: 'pending' | 'confirmed' | 'rejected' | 'not_required';
  callMode: 'live' | 'sandbox_transcript_test';
  summary: string;
  errorCode?: string;
  linkedRecordId?: string;
}): Promise<void> {
  const fbUser = hasVerifiedFirebaseUser();
  if (!fbUser) return;
  const safeId = sanitizeId(call.id, 'vcall');
  const payload: Record<string, unknown> = {
    id: safeId,
    ownerUid: sanitizeId(fbUser.uid, 'user'),
    status: call.status,
    caller: clampStr(call.callerName, 120, 'Voice Caller'),
    language: call.language,
    duration: Math.max(0, Math.min(900, Math.round(call.durationSec || 0))),
    priority: call.priority,
    consent_given: Boolean(call.consentGiven),
    confirmation_status: call.confirmationStatus,
    call_mode: call.callMode,
    summary: clampStr(call.summary, 400, 'Call logged'),
    created_at: serverTimestamp(),
  };
  if (call.matchedProfileId) payload.matched_profile_id = clampStr(call.matchedProfileId, 64);
  if (call.errorCode) payload.error_code = clampStr(call.errorCode, 80);
  if (call.linkedRecordId) payload.linked_record_id = clampStr(call.linkedRecordId, 64);
  try {
    await setDoc(doc(db, 'ai_calls', safeId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `ai_calls/${safeId}`);
  }
}

export async function saveVoiceFeedbackToFirestore(fb: {
  id: string;
  callId: string;
  language: 'en' | 'te' | 'hi' | 'ta' | 'kn';
  understoodBoolean: boolean;
}): Promise<void> {
  const fbUser = hasVerifiedFirebaseUser();
  if (!fbUser) return;
  const safeId = sanitizeId(fb.id, 'vfb');
  try {
    await setDoc(doc(db, 'voice_feedback', safeId), {
      id: safeId,
      call_id: sanitizeId(fb.callId, 'vcall'),
      ownerUid: sanitizeId(fbUser.uid, 'user'),
      language: fb.language,
      understood_boolean: Boolean(fb.understoodBoolean),
      created_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `voice_feedback/${safeId}`);
  }
}

export async function saveVoiceSettingsToFirestore(settings: {
  voiceMaxDurationSec: number;
  voiceDailyOutboundCap: number;
  voiceMonthlyMinuteBudget: number;
  voiceRecordingMode: 'transcript_only' | 'full' | 'off';
  supportPhoneNumber?: string;
}): Promise<void> {
  const fbUser = hasVerifiedFirebaseUser();
  if (!fbUser) return;
  const rawDigits = String(settings.supportPhoneNumber ?? '+91 9059242364').replace(/\D/g, '');
  const safeDigits = rawDigits.length >= 10 && rawDigits.length <= 15 ? rawDigits : '919059242364';
  const normalizedPhone =
    safeDigits.length === 10
      ? `+91 ${safeDigits}`
      : safeDigits.startsWith('91') && safeDigits.length === 12
      ? `+91 ${safeDigits.slice(2)}`
      : `+${safeDigits}`;
  try {
    await setDoc(doc(db, 'system_settings', 'voice-v2'), {
      voice_max_duration_sec: Math.max(30, Math.min(900, Math.round(settings.voiceMaxDurationSec))),
      voice_daily_outbound_cap: Math.max(0, Math.min(5000, Math.round(settings.voiceDailyOutboundCap))),
      voice_monthly_minute_budget: Math.max(10, Math.min(100000, Math.round(settings.voiceMonthlyMinuteBudget))),
      voice_recording_mode: settings.voiceRecordingMode,
      support_phone_number: normalizedPhone,
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'system_settings/voice-v2');
  }
}

