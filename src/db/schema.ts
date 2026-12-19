import { relations } from 'drizzle-orm';
import {
  bigint,
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import type { GeoPoint, TrackingTimelineEvent, UploadedPhoto } from '../types/econova.ts';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  externalId: text('external_id').notNull().unique(),
  uid: text('uid').unique(),
  fullName: text('full_name').notNull(),
  email: text('email').notNull().unique(),
  organization: text('organization'),
  role: text('role').notNull().default('donor'),
  passwordHash: text('password_hash').notNull(),
  disabled: boolean('disabled').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  lastLoginAt: timestamp('last_login_at'),
});

export const passwordResets = pgTable('password_resets', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAtMs: bigint('expires_at_ms', { mode: 'number' }).notNull(),
  used: boolean('used').notNull().default(false),
  createdAt: text('created_at').notNull(),
});

export const foodListings = pgTable('food_listings', {
  id: text('id').primaryKey(),
  trackingId: text('tracking_id'),
  donorName: text('donor_name').notNull(),
  donorType: text('donor_type').notNull(),
  title: text('title').notNull(),
  category: text('category').notNull(),
  quantityValue: integer('quantity_value').notNull(),
  quantityUnit: text('quantity_unit').notNull(),
  estimatedMeals: integer('estimated_meals').notNull(),
  weightKg: doublePrecision('weight_kg').notNull(),
  location: text('location').notNull(),
  neighborhood: text('neighborhood').notNull().default('Bhimavaram Central'),
  distanceKm: doublePrecision('distance_km').notNull().default(1.2),
  coords: jsonb('coords').$type<GeoPoint>(),
  pickupWindow: text('pickup_window').notNull(),
  preparedHoursAgo: integer('prepared_hours_ago').notNull(),
  maxSafeHours: integer('max_safe_hours').notNull(),
  createdAtMs: bigint('created_at_ms', { mode: 'number' }).notNull(),
  expiresAtMs: bigint('expires_at_ms', { mode: 'number' }).notNull(),
  checklistVerified: boolean('checklist_verified').notNull().default(true),
  status: text('status').notNull(),
  matchedReceiverId: text('matched_receiver_id'),
  matchedReceiverName: text('matched_receiver_name'),
  matchedReceiverType: text('matched_receiver_type'),
  scheduledPickupTime: text('scheduled_pickup_time'),
  notes: text('notes'),
  photos: jsonb('photos').$type<UploadedPhoto[]>().notNull().default([]),
  otpCode: text('otp_code'),
  createdByUserId: integer('created_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
});

export const wasteRequests = pgTable('waste_requests', {
  id: text('id').primaryKey(),
  trackingId: text('tracking_id'),
  businessName: text('business_name').notNull(),
  businessType: text('business_type').notNull(),
  wasteType: text('waste_type').notNull(),
  weightKg: doublePrecision('weight_kg').notNull(),
  pickupLocation: text('pickup_location').notNull(),
  coords: jsonb('coords').$type<GeoPoint>(),
  pickupSlot: text('pickup_slot').notNull(),
  facilityId: text('facility_id').notNull(),
  facilityName: text('facility_name').notNull(),
  estimatedBiogasM3: doublePrecision('estimated_biogas_m3').notNull(),
  verifiedBiogasM3: doublePrecision('verified_biogas_m3').notNull().default(0),
  electricityKwh: integer('electricity_kwh').notNull().default(0),
  estimatedCo2AvoidedKg: doublePrecision('estimated_co2_avoided_kg').notNull(),
  status: text('status').notNull(),
  createdAt: text('created_at').notNull(),
  notes: text('notes'),
  sourceListingId: text('source_listing_id'),
  sourceItemTitle: text('source_item_title'),
  photos: jsonb('photos').$type<UploadedPhoto[]>().notNull().default([]),
  otpCode: text('otp_code'),
  createdByUserId: integer('created_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
});

export const donationRecords = pgTable('donation_records', {
  id: text('id').primaryKey(),
  trackingId: text('tracking_id'),
  date: text('date').notNull(),
  pathway: text('pathway').notNull(),
  sourceEntity: text('source_entity').notNull(),
  destinationEntity: text('destination_entity').notNull(),
  itemOrWasteType: text('item_or_waste_type').notNull(),
  quantityDisplay: text('quantity_display').notNull(),
  mealsSaved: integer('meals_saved').notNull(),
  wasteDivertedKg: doublePrecision('waste_diverted_kg').notNull(),
  biogasM3: doublePrecision('biogas_m3').notNull(),
  co2AvoidedKg: doublePrecision('co2_avoided_kg').notNull(),
  status: text('status').notNull(),
  location: text('location').notNull(),
  complianceSummary: text('compliance_summary').notNull().default('Verified safety protocol'),
  sourceTraceId: text('source_trace_id'),
  safetyVerified: boolean('safety_verified').notNull().default(true),
  photos: jsonb('photos').$type<UploadedPhoto[]>().default([]).notNull(),
  createdAtTs: bigint('created_at_ts', { mode: 'number' }).notNull(),
});

export const trackingItems = pgTable('tracking_items', {
  trackingId: text('tracking_id').primaryKey(),
  linkedId: text('linked_id').notNull(),
  pathway: text('pathway').notNull(),
  title: text('title').notNull(),
  categoryOrWasteType: text('category_or_waste_type').notNull(),
  donorOrGenerator: text('donor_or_generator').notNull(),
  destinationName: text('destination_name').notNull(),
  originLabel: text('origin_label').notNull(),
  destinationLabel: text('destination_label').notNull().default('Bhimavaram Hub'),
  originCoords: jsonb('origin_coords').$type<GeoPoint>().notNull(),
  destinationCoords: jsonb('destination_coords').$type<GeoPoint>().notNull(),
  currentCoords: jsonb('current_coords').$type<GeoPoint>().notNull(),
  quantityDisplay: text('quantity_display').notNull(),
  urgencyLevel: text('urgency_level').notNull(),
  urgencyRank: integer('urgency_rank').notNull().default(50),
  estimatedWindow: text('estimated_window').notNull().default('Today'),
  status: text('status').notNull(),
  createdAtIso: text('created_at_iso').notNull(),
  updatedAtIso: text('updated_at_iso').notNull(),
  etaMinutes: integer('eta_minutes'),
  distanceKm: doublePrecision('distance_km'),
  otpCode: text('otp_code'),
  timeline: jsonb('timeline').$type<TrackingTimelineEvent[]>().notNull(),
  photos: jsonb('photos').$type<UploadedPhoto[]>().default([]).notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: text('id').primaryKey(),
  actorUid: text('actor_uid').notNull(),
  actorName: text('actor_name').notNull(),
  actorRole: text('actor_role').notNull(),
  action: text('action').notNull(),
  targetId: text('target_id').notNull(),
  pathway: text('pathway').notNull(),
  note: text('note').notNull(),
  timestampIso: text('timestamp_iso').notNull(),
  coords: jsonb('coords').$type<GeoPoint>(),
});

export const usersRelations = relations(users, ({ many }) => ({
  passwordResets: many(passwordResets),
  foodListings: many(foodListings),
  wasteRequests: many(wasteRequests),
}));

export const passwordResetsRelations = relations(passwordResets, ({ one }) => ({
  user: one(users, {
    fields: [passwordResets.userId],
    references: [users.id],
  }),
}));

export const foodListingsRelations = relations(foodListings, ({ one }) => ({
  createdBy: one(users, {
    fields: [foodListings.createdByUserId],
    references: [users.id],
  }),
}));

export const wasteRequestsRelations = relations(wasteRequests, ({ one }) => ({
  createdBy: one(users, {
    fields: [wasteRequests.createdByUserId],
    references: [users.id],
  }),
}));
