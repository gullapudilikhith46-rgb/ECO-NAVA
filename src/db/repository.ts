import { desc, eq } from 'drizzle-orm';
import type {
  PasswordResetRecord,
  PersistedDatabase,
  StoredUserRecord,
} from '../../server/store.ts';
import type {
  AuditLogEntry,
  BiogasStatus,
  DonationRecord,
  DonationStatus,
  FoodCategory,
  FoodListing,
  PathwayLabel,
  QuantityUnit,
  ReceiverType,
  TrackingItem,
  TrackingStatus,
  UserRole,
  WastePickupRequest,
  WasteType,
} from '../types/econova.ts';
import { BHIMAVARAM_CENTER } from '../utils/distance.ts';
import { db } from './index.ts';
import {
  auditLogs,
  donationRecords,
  foodListings,
  passwordResets,
  trackingItems,
  users,
  wasteRequests,
} from './schema.ts';

function wrapSqlError(context: string, error: unknown): never {
  console.error(`Cloud SQL ${context} failed:`, error);
  throw new Error('Database query failed. Please try again later.', { cause: error });
}

function toListingRow(listing: FoodListing, createdByUserId?: number | null) {
  return {
    id: listing.id,
    trackingId: listing.trackingId ?? null,
    donorName: listing.donorName,
    donorType: listing.donorType,
    title: listing.title,
    category: listing.category,
    quantityValue: Math.round(listing.quantityValue),
    quantityUnit: listing.quantityUnit,
    estimatedMeals: Math.round(listing.estimatedMeals),
    weightKg: Number(listing.estimatedWeightKg),
    location: listing.location,
    neighborhood: listing.neighborhood,
    distanceKm: Number(listing.distanceKm),
    coords: listing.coords ?? null,
    pickupWindow: listing.pickupWindow,
    preparedHoursAgo: Math.round(listing.preparedHoursAgo),
    maxSafeHours: Math.round(listing.maxSafeHours),
    createdAtMs: Number(listing.createdAtMs),
    expiresAtMs: Number(listing.expiresAtMs),
    checklistVerified: Boolean(listing.checklistVerified),
    status: listing.status,
    matchedReceiverId: listing.matchedReceiverId ?? null,
    matchedReceiverName: listing.matchedReceiverName ?? null,
    matchedReceiverType: listing.matchedReceiverType ?? null,
    scheduledPickupTime: listing.scheduledPickupTime ?? null,
    notes: listing.notes ?? null,
    photos: listing.photos ?? [],
    otpCode: listing.otpCode ?? null,
    ...(createdByUserId !== undefined ? { createdByUserId } : {}),
  };
}

function fromListingRow(row: typeof foodListings.$inferSelect): FoodListing {
  return {
    id: row.id,
    trackingId: row.trackingId ?? undefined,
    donorName: row.donorName,
    donorType: row.donorType as FoodListing['donorType'],
    title: row.title,
    category: row.category as FoodCategory,
    quantityValue: row.quantityValue,
    quantityUnit: row.quantityUnit as QuantityUnit,
    estimatedMeals: row.estimatedMeals,
    estimatedWeightKg: row.weightKg,
    location: row.location,
    neighborhood: row.neighborhood,
    distanceKm: row.distanceKm,
    coords: row.coords ?? undefined,
    pickupWindow: row.pickupWindow,
    preparedHoursAgo: row.preparedHoursAgo,
    maxSafeHours: row.maxSafeHours,
    createdAtMs: row.createdAtMs,
    expiresAtMs: row.expiresAtMs,
    checklistVerified: row.checklistVerified,
    status: row.status as DonationStatus,
    matchedReceiverId: row.matchedReceiverId ?? undefined,
    matchedReceiverName: row.matchedReceiverName ?? undefined,
    matchedReceiverType: (row.matchedReceiverType as ReceiverType | null) ?? undefined,
    scheduledPickupTime: row.scheduledPickupTime ?? undefined,
    notes: row.notes ?? undefined,
    photos: row.photos ?? [],
    otpCode: row.otpCode ?? undefined,
  };
}

function toWasteRow(req: WastePickupRequest, createdByUserId?: number | null) {
  return {
    id: req.id,
    trackingId: req.trackingId ?? null,
    businessName: req.businessName,
    businessType: req.businessType,
    wasteType: req.wasteType,
    weightKg: Number(req.weightKg),
    pickupLocation: req.pickupLocation,
    coords: req.coords ?? null,
    pickupSlot: req.pickupSlot,
    facilityId: req.facilityId,
    facilityName: req.facilityName,
    estimatedBiogasM3: Number(req.estimatedBiogasM3),
    verifiedBiogasM3: Number(req.verifiedBiogasM3),
    electricityKwh: Math.round(req.electricityKwh),
    estimatedCo2AvoidedKg: Number(req.co2OffsetKg),
    status: req.status,
    createdAt: req.pickupDate,
    notes: req.notes ?? null,
    sourceListingId: req.sourceListingId ?? null,
    sourceItemTitle: req.sourceItemTitle ?? null,
    photos: req.photos ?? [],
    otpCode: null,
    ...(createdByUserId !== undefined ? { createdByUserId } : {}),
  };
}

function fromWasteRow(row: typeof wasteRequests.$inferSelect): WastePickupRequest {
  return {
    id: row.id,
    trackingId: row.trackingId ?? undefined,
    businessName: row.businessName,
    businessType: row.businessType,
    wasteType: row.wasteType as WasteType,
    weightKg: row.weightKg,
    pickupLocation: row.pickupLocation,
    coords: row.coords ?? undefined,
    pickupSlot: row.pickupSlot,
    pickupDate: row.createdAt,
    facilityId: row.facilityId,
    facilityName: row.facilityName,
    status: row.status as BiogasStatus,
    estimatedBiogasM3: row.estimatedBiogasM3,
    verifiedBiogasM3: row.verifiedBiogasM3,
    electricityKwh: row.electricityKwh,
    co2OffsetKg: row.estimatedCo2AvoidedKg,
    notes: row.notes ?? undefined,
    sourceListingId: row.sourceListingId ?? undefined,
    sourceItemTitle: row.sourceItemTitle ?? undefined,
    photos: row.photos ?? [],
  };
}

function toRecordRow(rec: DonationRecord, createdAtTs: number) {
  return {
    id: rec.id,
    trackingId: rec.trackingId ?? null,
    date: rec.date,
    pathway: rec.pathway,
    sourceEntity: rec.donorOrGenerator,
    destinationEntity: rec.recipientOrFacility,
    itemOrWasteType: rec.itemOrWasteType,
    quantityDisplay: rec.quantityLabel,
    mealsSaved: Math.round(rec.mealsCount),
    wasteDivertedKg: Number(rec.wasteKg),
    biogasM3: Number(rec.biogasM3),
    co2AvoidedKg: Number(rec.co2OffsetKg),
    status: rec.status,
    location: 'Bhimavaram',
    complianceSummary: rec.complianceSummary,
    sourceTraceId: rec.sourceTraceId ?? null,
    safetyVerified: true,
    photos: rec.photos ?? [],
    createdAtTs,
  };
}

function fromRecordRow(row: typeof donationRecords.$inferSelect): DonationRecord {
  return {
    id: row.id,
    trackingId: row.trackingId ?? undefined,
    date: row.date,
    pathway: row.pathway as PathwayLabel,
    itemOrWasteType: row.itemOrWasteType,
    quantityLabel: row.quantityDisplay,
    donorOrGenerator: row.sourceEntity,
    recipientOrFacility: row.destinationEntity,
    status: row.status as DonationRecord['status'],
    mealsCount: row.mealsSaved,
    wasteKg: row.wasteDivertedKg,
    biogasM3: row.biogasM3,
    co2OffsetKg: row.co2AvoidedKg,
    complianceSummary: row.complianceSummary,
    sourceTraceId: row.sourceTraceId ?? undefined,
    photos: row.photos ?? [],
  };
}

function toTrackingRow(item: TrackingItem) {
  return {
    trackingId: item.trackingId,
    linkedId: item.linkedEntityId,
    pathway: item.pathway,
    title: item.title,
    categoryOrWasteType: item.pathway,
    donorOrGenerator: item.donorOrGenerator,
    destinationName: item.destinationName,
    originLabel: item.originLabel,
    destinationLabel: item.destinationLabel,
    originCoords: item.originCoords ?? BHIMAVARAM_CENTER,
    destinationCoords: item.destCoords ?? BHIMAVARAM_CENTER,
    currentCoords: item.currentCoords ?? BHIMAVARAM_CENTER,
    quantityDisplay: item.quantityLabel,
    urgencyLevel: item.urgencyLabel,
    urgencyRank: Math.round(item.urgencyRank),
    estimatedWindow: item.estimatedWindow,
    status: item.status,
    createdAtIso: item.createdAt,
    updatedAtIso: item.updatedAt,
    etaMinutes: null,
    distanceKm: null,
    otpCode: item.otpCode ?? null,
    timeline: item.timeline ?? [],
    photos: item.photos ?? [],
  };
}

function fromTrackingRow(row: typeof trackingItems.$inferSelect): TrackingItem {
  return {
    trackingId: row.trackingId,
    pathway: row.pathway as PathwayLabel,
    linkedEntityId: row.linkedId,
    title: row.title,
    quantityLabel: row.quantityDisplay,
    donorOrGenerator: row.donorOrGenerator,
    destinationName: row.destinationName,
    originLabel: row.originLabel,
    destinationLabel: row.destinationLabel,
    originCoords: row.originCoords,
    destCoords: row.destinationCoords,
    currentCoords: row.currentCoords,
    status: row.status as TrackingStatus,
    otpCode: row.otpCode ?? undefined,
    urgencyLabel: row.urgencyLevel,
    urgencyRank: row.urgencyRank,
    estimatedWindow: row.estimatedWindow,
    createdAt: row.createdAtIso,
    updatedAt: row.updatedAtIso,
    photos: row.photos ?? [],
    timeline: row.timeline ?? [],
  };
}

function toAuditRow(entry: AuditLogEntry) {
  return {
    id: entry.id,
    actorUid: entry.actorUid,
    actorName: entry.actorName,
    actorRole: entry.actorRole,
    action: entry.action,
    targetId: entry.targetId,
    pathway: entry.pathway,
    note: entry.note,
    timestampIso: entry.createdAt,
    coords: entry.coords ?? null,
  };
}

function fromAuditRow(row: typeof auditLogs.$inferSelect): AuditLogEntry {
  return {
    id: row.id,
    actorUid: row.actorUid,
    actorName: row.actorName,
    actorRole: row.actorRole as UserRole,
    action: row.action,
    targetId: row.targetId,
    pathway: row.pathway as AuditLogEntry['pathway'],
    note: row.note,
    createdAt: row.timestampIso,
    coords: row.coords ?? undefined,
  };
}

function fromUserRow(row: typeof users.$inferSelect): StoredUserRecord {
  return {
    id: row.externalId,
    fullName: row.fullName,
    email: row.email,
    role: row.role as UserRole,
    organization: row.organization ?? undefined,
    disabled: row.disabled,
    passwordHash: row.passwordHash,
    createdAt: row.createdAt.toISOString(),
    lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : undefined,
  };
}

export async function loadOrSeedSqlDatabase(
  createSeed: () => PersistedDatabase
): Promise<PersistedDatabase> {
  try {
    const [
      listingRows,
      wasteRows,
      recordRows,
      trackingRows,
      auditRows,
      userRows,
      resetRows,
    ] = await Promise.all([
      db.select().from(foodListings),
      db.select().from(wasteRequests),
      db.select().from(donationRecords).orderBy(desc(donationRecords.createdAtTs)),
      db.select().from(trackingItems),
      db.select().from(auditLogs).orderBy(desc(auditLogs.timestampIso)),
      db.select().from(users),
      db.select().from(passwordResets),
    ]);

    const userIdMap = new Map<number, string>();
    userRows.forEach((u) => userIdMap.set(u.id, u.externalId));

    const mappedUsers = userRows.map(fromUserRow);
    const mappedResets: PasswordResetRecord[] = resetRows
      .filter((r) => userIdMap.has(r.userId))
      .map((r) => ({
        id: r.id,
        userId: userIdMap.get(r.userId)!,
        tokenHash: r.tokenHash,
        expiresAtMs: r.expiresAtMs,
        used: r.used,
        createdAt: r.createdAt,
      }));

    const isDomainEmpty =
      listingRows.length === 0 &&
      wasteRows.length === 0 &&
      recordRows.length === 0 &&
      trackingRows.length === 0;

    if (isDomainEmpty) {
      const seed = createSeed();
      await db.transaction(async (tx) => {
        if (seed.listings.length > 0) {
          await tx
            .insert(foodListings)
            .values(seed.listings.map((l) => toListingRow(l)))
            .onConflictDoNothing();
        }
        if (seed.wasteRequests.length > 0) {
          await tx
            .insert(wasteRequests)
            .values(seed.wasteRequests.map((w) => toWasteRow(w)))
            .onConflictDoNothing();
        }
        if (seed.records.length > 0) {
          const baseTs = Date.now();
          await tx
            .insert(donationRecords)
            .values(seed.records.map((r, idx) => toRecordRow(r, baseTs - idx * 1000)))
            .onConflictDoNothing();
        }
        if (seed.trackingItems.length > 0) {
          await tx
            .insert(trackingItems)
            .values(seed.trackingItems.map(toTrackingRow))
            .onConflictDoNothing();
        }
        if (seed.auditLogs.length > 0) {
          await tx
            .insert(auditLogs)
            .values(seed.auditLogs.map(toAuditRow))
            .onConflictDoNothing();
        }
      });
      return {
        ...seed,
        users: mappedUsers,
        passwordResets: mappedResets,
      };
    }

    return {
      listings: listingRows.map(fromListingRow),
      wasteRequests: wasteRows.map(fromWasteRow),
      records: recordRows.map(fromRecordRow),
      trackingItems: trackingRows.map(fromTrackingRow),
      auditLogs: auditRows.map(fromAuditRow),
      users: mappedUsers,
      passwordResets: mappedResets,
    };
  } catch (error) {
    wrapSqlError('loadOrSeedSqlDatabase', error);
  }
}

export async function upsertSqlUser(
  user: StoredUserRecord,
  firebaseUid?: string
): Promise<number> {
  try {
    const existingByEmail = await db
      .select({ id: users.id, uid: users.uid })
      .from(users)
      .where(eq(users.email, user.email.toLowerCase()))
      .limit(1);

    const resolvedUid = firebaseUid ?? existingByEmail[0]?.uid ?? null;
    const rows = await db
      .insert(users)
      .values({
        externalId: user.id,
        uid: resolvedUid,
        fullName: user.fullName,
        email: user.email.toLowerCase(),
        organization: user.organization ?? null,
        role: user.role,
        passwordHash: user.passwordHash,
        disabled: Boolean(user.disabled),
        createdAt: new Date(user.createdAt),
        lastLoginAt: user.lastLoginAt ? new Date(user.lastLoginAt) : new Date(),
      })
      .onConflictDoUpdate({
        target: users.email,
        set: {
          ...(resolvedUid ? { uid: resolvedUid } : {}),
          fullName: user.fullName,
          organization: user.organization ?? null,
          role: user.role,
          passwordHash: user.passwordHash,
          disabled: Boolean(user.disabled),
          lastLoginAt: user.lastLoginAt ? new Date(user.lastLoginAt) : new Date(),
        },
      })
      .returning({ id: users.id });

    return rows[0].id;
  } catch (error) {
    wrapSqlError('upsertSqlUser', error);
  }
}

export async function setSqlUserDisabled(externalId: string, disabled: boolean): Promise<void> {
  try {
    await db
      .update(users)
      .set({ disabled })
      .where(eq(users.externalId, externalId));
  } catch (error) {
    wrapSqlError('setSqlUserDisabled', error);
  }
}

export async function updateSqlUserPassword(externalId: string, passwordHash: string): Promise<void> {
  try {
    await db
      .update(users)
      .set({ passwordHash })
      .where(eq(users.externalId, externalId));
  } catch (error) {
    wrapSqlError('updateSqlUserPassword', error);
  }
}

export async function insertSqlPasswordReset(
  externalUserId: string,
  reset: PasswordResetRecord
): Promise<void> {
  try {
    const matched = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.externalId, externalUserId))
      .limit(1);
    if (!matched[0]) return;
    await db
      .insert(passwordResets)
      .values({
        id: reset.id,
        userId: matched[0].id,
        tokenHash: reset.tokenHash,
        expiresAtMs: reset.expiresAtMs,
        used: reset.used,
        createdAt: reset.createdAt,
      })
      .onConflictDoNothing();
  } catch (error) {
    wrapSqlError('insertSqlPasswordReset', error);
  }
}

export async function markSqlPasswordResetUsed(tokenHash: string): Promise<void> {
  try {
    await db
      .update(passwordResets)
      .set({ used: true })
      .where(eq(passwordResets.tokenHash, tokenHash));
  } catch (error) {
    wrapSqlError('markSqlPasswordResetUsed', error);
  }
}

async function resolveSqlUserId(externalUserId?: string): Promise<number | null> {
  if (!externalUserId) return null;
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.externalId, externalUserId))
    .limit(1);
  return rows[0]?.id ?? null;
}

export async function upsertSqlListing(
  listing: FoodListing,
  actorExternalId?: string
): Promise<void> {
  try {
    const createdByUserId = await resolveSqlUserId(actorExternalId);
    const values = toListingRow(listing, createdByUserId ?? undefined);
    await db
      .insert(foodListings)
      .values(values)
      .onConflictDoUpdate({
        target: foodListings.id,
        set: values,
      });
  } catch (error) {
    wrapSqlError('upsertSqlListing', error);
  }
}

export async function deleteSqlListing(id: string): Promise<void> {
  try {
    await db.delete(foodListings).where(eq(foodListings.id, id));
  } catch (error) {
    wrapSqlError('deleteSqlListing', error);
  }
}

export async function upsertSqlWasteRequest(
  req: WastePickupRequest,
  actorExternalId?: string
): Promise<void> {
  try {
    const createdByUserId = await resolveSqlUserId(actorExternalId);
    const values = toWasteRow(req, createdByUserId ?? undefined);
    await db
      .insert(wasteRequests)
      .values(values)
      .onConflictDoUpdate({
        target: wasteRequests.id,
        set: values,
      });
  } catch (error) {
    wrapSqlError('upsertSqlWasteRequest', error);
  }
}

export async function upsertSqlDonationRecord(rec: DonationRecord): Promise<void> {
  try {
    const values = toRecordRow(rec, Date.now());
    await db
      .insert(donationRecords)
      .values(values)
      .onConflictDoUpdate({
        target: donationRecords.id,
        set: values,
      });
  } catch (error) {
    wrapSqlError('upsertSqlDonationRecord', error);
  }
}

export async function upsertSqlTrackingItem(item: TrackingItem): Promise<void> {
  try {
    const values = toTrackingRow(item);
    await db
      .insert(trackingItems)
      .values(values)
      .onConflictDoUpdate({
        target: trackingItems.trackingId,
        set: values,
      });
  } catch (error) {
    wrapSqlError('upsertSqlTrackingItem', error);
  }
}

export async function insertSqlAuditLog(entry: AuditLogEntry): Promise<void> {
  try {
    await db
      .insert(auditLogs)
      .values(toAuditRow(entry))
      .onConflictDoNothing();
  } catch (error) {
    wrapSqlError('insertSqlAuditLog', error);
  }
}

export async function resetSqlDomainTables(fresh: PersistedDatabase): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      await tx.delete(foodListings);
      await tx.delete(wasteRequests);
      await tx.delete(donationRecords);
      await tx.delete(trackingItems);
      await tx.delete(auditLogs);

      if (fresh.listings.length > 0) {
        await tx.insert(foodListings).values(fresh.listings.map((l) => toListingRow(l)));
      }
      if (fresh.wasteRequests.length > 0) {
        await tx.insert(wasteRequests).values(fresh.wasteRequests.map((w) => toWasteRow(w)));
      }
      if (fresh.records.length > 0) {
        const baseTs = Date.now();
        await tx
          .insert(donationRecords)
          .values(fresh.records.map((r, idx) => toRecordRow(r, baseTs - idx * 1000)));
      }
      if (fresh.trackingItems.length > 0) {
        await tx.insert(trackingItems).values(fresh.trackingItems.map(toTrackingRow));
      }
      if (fresh.auditLogs.length > 0) {
        await tx.insert(auditLogs).values(fresh.auditLogs.map(toAuditRow));
      }
    });
  } catch (error) {
    wrapSqlError('resetSqlDomainTables', error);
  }
}
