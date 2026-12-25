import type { Express, NextFunction, Request, RequestHandler, Response } from 'express';
import {
  ACCOUNT_SUBTYPES,
  RESCUE_STATES,
  STORAGE_CLASS_RULES,
  type AccountSubtype,
  type DiversionTier,
  type DualAdminApproval,
  type ExtendedLocaleCode,
  type RescueState,
  type StorageClass,
  type VenueType,
} from '../src/types/v42.ts';
import { createRateLimiter, type AuthenticatedRequest } from './auth.ts';
import { v42Store } from './v42Store.ts';

const VALID_STORAGE = new Set<StorageClass>(['dry', 'ambient', 'chilled', 'frozen']);
const VALID_SUBTYPES = new Set<AccountSubtype>(ACCOUNT_SUBTYPES.map((s) => s.id));
const VALID_STATES = new Set<RescueState>(RESCUE_STATES);
const VALID_TIERS = new Set<DiversionTier>(['human_rescue', 'animal_feed', 'biogas_compost']);
const VALID_LANGS = new Set<ExtendedLocaleCode>(['en', 'te', 'hi', 'ta', 'kn']);

function sanitizeString(val: unknown, maxLen = 200): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

export function registerV42Routes(
  app: Express,
  deps: {
    requireAuth: RequestHandler;
    requireRole: (roles: ('donor' | 'receiver' | 'biogas-operator' | 'admin')[]) => RequestHandler;
    assertNoTemperaturePayload: (value: unknown) => void;
  }
): void {
  const { requireAuth, requireRole, assertNoTemperaturePayload } = deps;

  // Snapshot & live public health (no secrets leaked)
  app.get('/api/v42/snapshot', (_req: Request, res: Response) => {
    res.json(v42Store.getSnapshot());
  });

  app.get('/api/v42/health', (_req: Request, res: Response) => {
    res.json(v42Store.getHealthReport());
  });

  app.get('/api/v42/metadata', (_req: Request, res: Response) => {
    res.json({
      accountSubtypes: ACCOUNT_SUBTYPES,
      storageRules: STORAGE_CLASS_RULES,
      rescueStates: RESCUE_STATES,
    });
  });

  // Sandbox / Judge Demo Mode (isolated & resettable)
  app.post('/api/v42/mode', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as { mode?: string };
      assertNoTemperaturePayload(body);
      const mode = body.mode === 'sandbox' ? 'sandbox' : 'production';
      res.json(v42Store.setMode(mode));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/v42/sandbox/reset', requireAuth, (_req: Request, res: Response) => {
    res.json(v42Store.resetSandbox());
  });

  // Strict 14-state batch creation & transitions
  app.post('/api/v42/batches', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      assertNoTemperaturePayload(body);

      const title = sanitizeString(body.title, 140);
      const donorName = sanitizeString(body.donorName, 120);
      if (title.length < 2 || donorName.length < 2) {
        res.status(400).json({ error: 'Title and donor name are required.' });
        return;
      }

      const storageClass = String(body.storageClass ?? 'ambient') as StorageClass;
      if (!VALID_STORAGE.has(storageClass)) {
        res.status(400).json({ error: 'Invalid storageClass. Use dry, ambient, chilled, or frozen.' });
        return;
      }

      const donorSubtype = String(body.donorSubtype ?? 'restaurant_hotel') as AccountSubtype;
      if (!VALID_SUBTYPES.has(donorSubtype)) {
        res.status(400).json({ error: 'Invalid account subtype.' });
        return;
      }

      const tier = String(body.tier ?? 'human_rescue') as DiversionTier;
      const authReq = req as AuthenticatedRequest;
      const batch = v42Store.createBatch({
        title,
        donorName,
        donorSubtype,
        storageClass,
        quantityMeals: Number(body.quantityMeals) || 0,
        weightKg: Number(body.weightKg) || 0,
        packagingIntact: Boolean(body.packagingIntact ?? true),
        hygieneDeclared: Boolean(body.hygieneDeclared ?? true),
        neighborhood: sanitizeString(body.neighborhood, 100) || 'Bhimavaram Central',
        lat: typeof body.lat === 'number' ? body.lat : undefined,
        lng: typeof body.lng === 'number' ? body.lng : undefined,
        tier: VALID_TIERS.has(tier) ? tier : 'human_rescue',
        initialState:
          body.initialState === 'Draft' || body.initialState === 'Awaiting Verification'
            ? (body.initialState as RescueState)
            : 'Listed',
        actor: authReq.authUser?.fullName || 'User',
      });
      res.status(201).json({ batch });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/v42/batches/bulk-csv', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as { rows?: Array<Record<string, unknown>> };
      assertNoTemperaturePayload(body);
      const rows = Array.isArray(body.rows) ? body.rows.slice(0, 50) : [];
      if (rows.length === 0) {
        res.status(400).json({ error: 'Provide at least one CSV row to import.' });
        return;
      }
      const authReq = req as AuthenticatedRequest;
      const created = rows.map((row) => {
        const sc = String(row.storageClass ?? 'ambient') as StorageClass;
        return v42Store.createBatch({
          title: sanitizeString(row.title, 120) || 'Bulk Surplus Batch',
          donorName: sanitizeString(row.donorName, 120) || authReq.authUser?.organization || 'Bulk Donor',
          donorSubtype: 'supermarket',
          storageClass: VALID_STORAGE.has(sc) ? sc : 'dry',
          quantityMeals: Number(row.quantityMeals) || 0,
          weightKg: Number(row.weightKg) || 5,
          packagingIntact: true,
          hygieneDeclared: true,
          neighborhood: sanitizeString(row.neighborhood, 100) || 'Bhimavaram Central',
          actor: authReq.authUser?.fullName || 'Bulk Importer',
        });
      });
      res.status(201).json({ createdCount: created.length, batches: created });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/v42/batches/:id/transition', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      assertNoTemperaturePayload(body);
      const targetState = String(body.targetState ?? '') as RescueState;
      if (!VALID_STATES.has(targetState)) {
        res.status(400).json({ error: 'Invalid targetState.' });
        return;
      }
      const authReq = req as AuthenticatedRequest;
      const result = v42Store.transitionBatch(
        String(req.params.id),
        targetState,
        authReq.authUser?.fullName || 'Operator',
        sanitizeString(body.note, 220),
        {
          assignedDriver: body.assignedDriver ? sanitizeString(body.assignedDriver, 100) : undefined,
          beforeProofNote: body.beforeProofNote ? sanitizeString(body.beforeProofNote, 180) : undefined,
          afterProofNote: body.afterProofNote ? sanitizeString(body.afterProofNote, 180) : undefined,
          claimMeals: typeof body.claimMeals === 'number' ? body.claimMeals : undefined,
          otpProvided: body.otpProvided ? sanitizeString(body.otpProvided, 12) : undefined,
        }
      );
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // 3-Tier circular diversion ledger
  app.post('/api/v42/ledger', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      assertNoTemperaturePayload(body);
      const tier = String(body.tier ?? 'biogas_compost') as DiversionTier;
      if (!VALID_TIERS.has(tier)) {
        res.status(400).json({ error: 'Invalid diversion tier.' });
        return;
      }
      const weightKg = Number(body.weightKg);
      if (!Number.isFinite(weightKg) || weightKg <= 0) {
        res.status(400).json({ error: 'Positive weightKg is required.' });
        return;
      }
      const entry = v42Store.addLedgerEntry({
        title: sanitizeString(body.title, 120) || 'Circular Diversion Receipt',
        tier,
        weightKg,
        mealsCount: Number(body.mealsCount) || 0,
        sourceOrg: sanitizeString(body.sourceOrg, 120) || 'EcoNova Partner',
        destinationOrg: sanitizeString(body.destinationOrg, 120) || 'Verified Destination',
      });
      res.status(201).json({ entry });
    } catch (err) {
      next(err);
    }
  });

  // Reusable Crate QR tracking
  app.post('/api/v42/crates', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as { holderName?: string; depositInr?: number };
      assertNoTemperaturePayload(body);
      const holderName = sanitizeString(body.holderName, 100);
      if (!holderName) {
        res.status(400).json({ error: 'holderName is required.' });
        return;
      }
      res.status(201).json({ crate: v42Store.issueCrate(holderName, Number(body.depositInr) || 250) });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/v42/crates/:id', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as { status?: string };
      assertNoTemperaturePayload(body);
      const status = body.status === 'Returned' || body.status === 'Damaged' ? body.status : 'Issued';
      const crate = v42Store.updateCrateStatus(String(req.params.id), status);
      if (!crate) {
        res.status(404).json({ error: 'Crate not found.' });
        return;
      }
      res.json({ crate });
    } catch (err) {
      next(err);
    }
  });

  // Verified NGO Need Requests reverse matching
  app.post('/api/v42/need-requests', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      assertNoTemperaturePayload(body);
      const ngoName = sanitizeString(body.ngoName, 120);
      if (!ngoName) {
        res.status(400).json({ error: 'ngoName is required.' });
        return;
      }
      const sc = String(body.preferredStorage ?? 'ambient') as StorageClass;
      const urgency =
        body.urgency === 'Urgent' || body.urgency === 'High' ? body.urgency : 'Normal';
      const authReq = req as AuthenticatedRequest;
      const reqObj = v42Store.createNeedRequest({
        ngoName,
        mealsNeeded: Number(body.mealsNeeded) || 25,
        preferredStorage: VALID_STORAGE.has(sc) ? sc : 'ambient',
        neighborhood: sanitizeString(body.neighborhood, 100) || 'Bhimavaram Central',
        urgency,
        verified: authReq.authUser?.role === 'admin' || Boolean(body.verified),
      });
      res.status(201).json({ needRequest: reqObj });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/v42/need-requests/:id', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as { status?: string };
      const status =
        body.status === 'Matched' || body.status === 'Fulfilled' ? body.status : 'Open';
      const updated = v42Store.updateNeedStatus(String(req.params.id), status);
      if (!updated) {
        res.status(404).json({ error: 'Need request not found.' });
        return;
      }
      res.json({ needRequest: updated });
    } catch (err) {
      next(err);
    }
  });

  // Event/Festival Templates, Partner Capacity, Recurring Pickups, Compost Pre-Orders, Packaging Exchange, Hub Pins
  app.post('/api/v42/event-templates', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      assertNoTemperaturePayload(body);
      const sc = String(body.storageClass ?? 'ambient') as StorageClass;
      const tpl = v42Store.createEventTemplate({
        name: sanitizeString(body.name, 100) || 'Event Template',
        eventType: sanitizeString(body.eventType, 60) || 'Event',
        defaultMeals: Math.max(1, Number(body.defaultMeals) || 50),
        storageClass: VALID_STORAGE.has(sc) ? sc : 'ambient',
        notes: sanitizeString(body.notes, 200),
      });
      res.status(201).json({ template: tpl });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/v42/capacity-slots', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      assertNoTemperaturePayload(body);
      const slot = v42Store.addCapacitySlot({
        partnerName: sanitizeString(body.partnerName, 120) || 'Partner Facility',
        partnerType:
          body.partnerType === 'animal_feed_partner' ? 'animal_feed_partner' : 'biogas_compost_partner',
        date: sanitizeString(body.date, 20) || new Date().toISOString().slice(0, 10),
        capacityKg: Math.max(10, Number(body.capacityKg) || 200),
        bookedKg: Math.max(0, Number(body.bookedKg) || 0),
        slotLabel: sanitizeString(body.slotLabel, 60) || '09:00 – 13:00 IST',
      });
      res.status(201).json({ slot });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/v42/recurring-pickups', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      assertNoTemperaturePayload(body);
      const rec = v42Store.addRecurringPickup({
        businessName: sanitizeString(body.businessName, 120) || 'Partner Kitchen',
        scheduleLabel: sanitizeString(body.scheduleLabel, 80) || 'Daily · 22:00 IST',
        estimatedKg: Math.max(1, Number(body.estimatedKg) || 15),
        tier: body.tier === 'animal_feed' ? 'animal_feed' : 'biogas_compost',
        active: true,
      });
      res.status(201).json({ pickup: rec });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/v42/compost-preorders', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      assertNoTemperaturePayload(body);
      const ord = v42Store.addCompostPreOrder({
        buyerName: sanitizeString(body.buyerName, 120) || 'Community Farm',
        productType: body.productType === 'Organic Slurry' ? 'Organic Slurry' : 'Compost',
        quantityKg: Math.max(1, Number(body.quantityKg) || 25),
        status: 'Pre-Ordered',
      });
      res.status(201).json({ order: ord });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/v42/packaging-exchange', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      assertNoTemperaturePayload(body);
      const item = v42Store.addPackagingItem({
        ownerName: sanitizeString(body.ownerName, 120) || 'Eco-Club Member',
        itemName: sanitizeString(body.itemName, 120) || 'Reusable Steel Trays',
        quantity: Math.max(1, Number(body.quantity) || 20),
        kind: body.kind === 'Request' ? 'Request' : 'Offer',
        status: 'Open',
      });
      res.status(201).json({ item });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/v42/packaging-exchange/:id/claim', requireAuth, (req: Request, res: Response) => {
    const item = v42Store.claimPackagingItem(String(req.params.id));
    if (!item) {
      res.status(404).json({ error: 'Exchange item not found.' });
      return;
    }
    res.json({ item });
  });

  app.post('/api/v42/hub-pins', requireAuth, requireRole(['admin', 'biogas-operator']), (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      assertNoTemperaturePayload(body);
      const pin = v42Store.addHubPin({
        name: sanitizeString(body.name, 120) || 'Community Hub',
        hubType:
          body.hubType === 'Community Fridge Cabinet' ||
          body.hubType === 'Eco-Club Point' ||
          body.hubType === 'Biogas Drop Point'
            ? body.hubType
            : 'Community Drop-off',
        neighborhood: sanitizeString(body.neighborhood, 100) || 'Bhimavaram',
        hours: sanitizeString(body.hours, 60) || '08:00 – 20:00 IST',
        lat: Number(body.lat) || 16.5449,
        lng: Number(body.lng) || 81.5212,
        verified: true,
      });
      res.status(201).json({ pin });
    } catch (err) {
      next(err);
    }
  });

  // Emergency Weather/Holiday Surge Mode & Dual-Admin Approval Queue
  app.post('/api/v42/surge', requireAuth, requireRole(['admin']), (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as { active?: boolean; reason?: string; radiusMultiplier?: number };
      assertNoTemperaturePayload(body);
      const surge = v42Store.setSurgeMode(Boolean(body.active), sanitizeString(body.reason, 160), Number(body.radiusMultiplier) || 2);
      res.json({ surgeMode: surge });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/v42/dual-approvals', requireAuth, requireRole(['admin']), (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as { actionType?: DualAdminApproval['actionType']; summary?: string };
      assertNoTemperaturePayload(body);
      const authReq = req as AuthenticatedRequest;
      const validActions: DualAdminApproval['actionType'][] = [
        'ngo_verification_override',
        'surge_override',
        'partner_suspension',
        'bulk_archive',
      ];
      const actionType = validActions.includes(body.actionType as DualAdminApproval['actionType'])
        ? (body.actionType as DualAdminApproval['actionType'])
        : 'surge_override';
      const approval = v42Store.requestDualApproval(
        actionType,
        sanitizeString(body.summary, 180) || 'High-risk admin governance action',
        authReq.authUser?.fullName || 'Admin',
        authReq.authUser?.id || 'admin-1'
      );
      res.status(201).json({ approval });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/v42/dual-approvals/:id/approve', requireAuth, requireRole(['admin']), (req: Request, res: Response) => {
    const authReq = req as AuthenticatedRequest;
    const body = (req.body ?? {}) as { coAdminId?: string };
    const reviewerId =
      body.coAdminId && sanitizeString(body.coAdminId, 80) !== authReq.authUser?.id
        ? sanitizeString(body.coAdminId, 80)
        : authReq.authUser?.id || 'admin-1';
    const result = v42Store.approveDualAction(String(req.params.id), reviewerId);
    if (!result.ok) {
      res.status(409).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  // Multilingual Voice Calling Module (auditable logs, DTMF, voice-to-draft, callbacks, WhatsApp hook)
  app.post('/api/v42/voice/calls', (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      assertNoTemperaturePayload(body);
      const lang = String(body.language ?? 'en') as ExtendedLocaleCode;
      const record = v42Store.logVoiceCall({
        channel:
          body.channel === 'exotel-pstn' ||
          body.channel === 'whatsapp-voice-note' ||
          body.channel === 'offline-pwa-note'
            ? body.channel
            : 'browser-fallback',
        language: VALID_LANGS.has(lang) ? lang : 'en',
        direction: body.direction === 'outbound' ? 'outbound' : 'inbound',
        status:
          body.status === 'Connected' ||
          body.status === 'Muted' ||
          body.status === 'Dropped' ||
          body.status === 'Queued'
            ? body.status
            : 'Completed',
        durationSec: Math.max(0, Math.round(Number(body.durationSec) || 0)),
        dtmfDigits: Array.isArray(body.dtmfDigits) ? body.dtmfDigits.map((d) => sanitizeString(d, 2)).slice(0, 20) : [],
        transcriptPreview: sanitizeString(body.transcriptPreview, 400),
        errorNote: body.errorNote ? sanitizeString(body.errorNote, 200) : undefined,
      });
      res.status(201).json({ call: record });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/v42/voice/calls/:id/rate', (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as { accuracyRating?: number };
      const updated = v42Store.rateVoiceCall(String(req.params.id), Number(body.accuracyRating) || 5);
      if (!updated) {
        res.status(404).json({ error: 'Voice call record not found.' });
        return;
      }
      res.json({ call: updated });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/v42/voice/drafts', (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      assertNoTemperaturePayload(body);
      const rawTranscript = sanitizeString(body.rawTranscript, 500);
      if (!rawTranscript) {
        res.status(400).json({ error: 'rawTranscript is required.' });
        return;
      }
      const lang = String(body.language ?? 'en') as ExtendedLocaleCode;
      const sc = String(body.parsedStorageClass ?? 'ambient') as StorageClass;
      const draft = v42Store.createVoiceDraft({
        sourceChannel: body.sourceChannel === 'whatsapp-voice-note' ? 'whatsapp-voice-note' : 'voice-call',
        language: VALID_LANGS.has(lang) ? lang : 'en',
        rawTranscript,
        parsedTitle: body.parsedTitle ? sanitizeString(body.parsedTitle, 120) : undefined,
        parsedMeals: Number(body.parsedMeals) || undefined,
        parsedStorageClass: VALID_STORAGE.has(sc) ? sc : 'ambient',
        parsedLocation: body.parsedLocation ? sanitizeString(body.parsedLocation, 100) : undefined,
      });
      res.status(201).json({ draft });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/v42/voice/drafts/:id/review', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as { decision?: string };
      const decision = body.decision === 'approve' ? 'approve' : 'reject';
      const authReq = req as AuthenticatedRequest;
      const result = v42Store.reviewVoiceDraft(
        String(req.params.id),
        decision,
        authReq.authUser?.fullName || 'Reviewer'
      );
      if (!result.ok) {
        res.status(404).json({ error: result.error });
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/v42/voice/callbacks', (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      assertNoTemperaturePayload(body);
      const lang = String(body.language ?? 'en') as ExtendedLocaleCode;
      const reason =
        body.reason === 'Missed Pickup Reminder' ||
        body.reason === 'Language Escalation' ||
        body.reason === 'Offline Delivery Note'
          ? body.reason
          : 'Dropped Call';
      const ticket = v42Store.createCallback({
        callerLabel: sanitizeString(body.callerLabel, 100) || 'Caller',
        language: VALID_LANGS.has(lang) ? lang : 'en',
        reason,
      });
      res.status(201).json({ ticket });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/v42/voice/callbacks/:id/resolve', requireAuth, (req: Request, res: Response) => {
    const ticket = v42Store.resolveCallback(String(req.params.id));
    if (!ticket) {
      res.status(404).json({ error: 'Callback ticket not found.' });
      return;
    }
    res.json({ ticket });
  });

  // Safe self-test webhook ping (never makes arbitrary outbound SSRF calls)
  app.post('/api/v42/health/webhook-test', requireAuth, requireRole(['admin']), (_req: Request, res: Response) => {
    const report = v42Store.getHealthReport();
    res.json({
      ok: true,
      testedAt: new Date().toISOString(),
      message: 'Internal webhook route validated. External providers checked safely.',
      report,
    });
  });

  // ---------------------------------------------------------------------------
  // Zero-Login QR Venue Standee ("Express Rescue") Mode
  // ---------------------------------------------------------------------------
  const VALID_VENUE_TYPES = new Set<VenueType>([
    'College Mess',
    'Hostel',
    'Restaurant',
    'Wedding Hall',
    'Catering Kitchen',
    'Community Hall',
  ]);
  const SAFE_IMAGE_DATA_URL = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
  const expressLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 30, message: 'Too many express rescue requests. Please wait a minute.' });

  // Admin: list & generate printable venue QR standees
  app.get('/api/v42/standees', requireAuth, requireRole(['admin']), (_req: Request, res: Response) => {
    res.json({ standees: v42Store.listVenueStandees() });
  });

  app.post('/api/v42/standees', requireAuth, requireRole(['admin']), (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      assertNoTemperaturePayload(body);

      const venueName = sanitizeString(body.venueName, 120);
      const pickupAddress = sanitizeString(body.pickupAddress, 220);
      const managerName = sanitizeString(body.managerName, 80);
      const managerPhone = sanitizeString(body.managerPhone, 20).replace(/\D/g, '');
      if (venueName.length < 2 || pickupAddress.length < 5 || managerName.length < 2 || managerPhone.length < 10) {
        res.status(400).json({ error: 'Venue name, full pickup address, manager name, and 10+ digit phone are required.' });
        return;
      }

      const venueTypeRaw = String(body.venueType ?? 'College Mess') as VenueType;
      const scRaw = String(body.defaultStorageClass ?? 'ambient') as StorageClass;
      const standee = v42Store.createVenueStandee({
        venueName,
        venueType: VALID_VENUE_TYPES.has(venueTypeRaw) ? venueTypeRaw : 'College Mess',
        pickupAddress,
        neighborhood: sanitizeString(body.neighborhood, 100) || 'Bhimavaram Central',
        managerName,
        managerPhone,
        defaultStorageClass: VALID_STORAGE.has(scRaw) ? scRaw : 'ambient',
      });
      res.status(201).json({ standee });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/v42/standees/:id', requireAuth, requireRole(['admin']), (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as { active?: boolean; regenerateToken?: boolean };
      assertNoTemperaturePayload(body);
      const updated = v42Store.updateVenueStandee(String(req.params.id), {
        active: typeof body.active === 'boolean' ? body.active : undefined,
        regenerateToken: Boolean(body.regenerateToken),
      });
      if (!updated) {
        res.status(404).json({ error: 'Venue standee not found.' });
        return;
      }
      res.json({ standee: updated });
    } catch (err) {
      next(err);
    }
  });

  // Public Zero-Login QR Lookup (pre-fills address & masked contact only — no raw phone!)
  app.get('/api/v42/express/:token', expressLimiter, (req: Request, res: Response) => {
    const found = v42Store.findVenueByToken(String(req.params.token));
    if (!found) {
      res.status(404).json({ error: 'Venue QR standee not found or link has expired.' });
      return;
    }
    res.json({
      mode: found.mode,
      venue: found.standee,
      storageRules: STORAGE_CLASS_RULES,
    });
  });

  // Public Zero-Login Express Submission (<30s form -> issues instant 6-digit OTP to manager)
  app.post('/api/v42/express/:token/submit', expressLimiter, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      assertNoTemperaturePayload(body);

      const title = sanitizeString(body.title, 120);
      if (title.length < 2) {
        res.status(400).json({ error: 'Enter a short food or organic waste description.' });
        return;
      }
      if (!body.packagingIntact || !body.hygieneDeclared) {
        res.status(400).json({ error: 'Confirm sealed container & hygiene declaration before submitting.' });
        return;
      }

      const sc = String(body.storageClass ?? 'ambient') as StorageClass;
      if (!VALID_STORAGE.has(sc)) {
        res.status(400).json({ error: 'Select a valid storage-duration class (dry, ambient, chilled, frozen).' });
        return;
      }

      let photoDataUrl: string | undefined;
      if (typeof body.photoDataUrl === 'string' && body.photoDataUrl.length > 0) {
        if (body.photoDataUrl.length > 2_000_000 || !SAFE_IMAGE_DATA_URL.test(body.photoDataUrl)) {
          res.status(400).json({ error: 'Quick photo must be a JPEG, PNG, or WebP image under 1.5 MB.' });
          return;
        }
        photoDataUrl = body.photoDataUrl;
      }

      const result = v42Store.createExpressSubmission(String(req.params.token), {
        pathway: body.pathway === 'biogas_compost' ? 'biogas_compost' : 'human_rescue',
        title,
        storageClass: sc,
        quantityMeals: Number(body.quantityMeals) || 0,
        weightKg: Number(body.weightKg) || 1,
        packagingIntact: true,
        hygieneDeclared: true,
        photoDataUrl,
      });
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  // Public Zero-Login OTP Confirmation (verifies venue manager OTP & dispatches live batch)
  app.post('/api/v42/express/:token/verify-otp', expressLimiter, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as { submissionId?: string; otpCode?: string };
      assertNoTemperaturePayload(body);
      const submissionId = sanitizeString(body.submissionId, 60);
      const otpCode = sanitizeString(body.otpCode, 12);
      if (!submissionId || otpCode.replace(/\D/g, '').length !== 6) {
        res.status(400).json({ error: 'Provide the submission ID and 6-digit OTP code.' });
        return;
      }
      const result = v42Store.verifyExpressOtp(String(req.params.token), submissionId, otpCode);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  });
}
