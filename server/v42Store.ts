import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  STORAGE_CLASS_RULES,
  VALID_RESCUE_TRANSITIONS,
  type AccountSubtype,
  type CircularLedgerEntry,
  type CommunityHubPin,
  type CompostPreOrder,
  type DiversionTier,
  type DualAdminApproval,
  type EventTemplate,
  type ExtendedLocaleCode,
  type GreenCreditEntry,
  type NgoNeedRequest,
  type PackagingExchangeItem,
  type PartnerCapacitySlot,
  type RecurringPickup,
  type RescueState,
  type ReusableCrate,
  type StorageClass,
  type V42Batch,
  type V42HealthReport,
  type V42Snapshot,
  type VoiceCallRecordV42,
  type VoiceCallbackTicket,
  type VoiceDraftListing,
  type VenueStandee,
  type VenueType,
  type ExpressRescueSubmission,
} from '../src/types/v42.ts';

interface StoredExpressOtp {
  submissionId: string;
  otpHash: string;
  expiresAtMs: number;
}

interface V42WorkspaceData {
  surgeMode: {
    active: boolean;
    reason: string;
    radiusMultiplier: number;
    updatedAt: string;
  };
  batches: V42Batch[];
  ledger: CircularLedgerEntry[];
  greenCredits: GreenCreditEntry[];
  crates: ReusableCrate[];
  eventTemplates: EventTemplate[];
  needRequests: NgoNeedRequest[];
  capacitySlots: PartnerCapacitySlot[];
  recurringPickups: RecurringPickup[];
  compostPreOrders: CompostPreOrder[];
  packagingExchange: PackagingExchangeItem[];
  hubPins: CommunityHubPin[];
  dualApprovals: DualAdminApproval[];
  voiceCalls: VoiceCallRecordV42[];
  voiceDrafts: VoiceDraftListing[];
  callbacks: VoiceCallbackTicket[];
  venueStandees: VenueStandee[];
  expressSubmissions: ExpressRescueSubmission[];
  expressOtpHashes: StoredExpressOtp[];
}

interface PersistedV42File {
  activeMode: 'production' | 'sandbox';
  production: V42WorkspaceData;
  sandbox: V42WorkspaceData;
}

const DATA_DIR = path.resolve(process.cwd(), 'server', 'data');
const DATA_FILE = path.join(DATA_DIR, 'v42-state.json');

function genId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
}

function genOtp6(): string {
  return String(100000 + crypto.randomInt(0, 900000));
}

function buildEmptyOrInitialWorkspace(isSandbox: boolean): V42WorkspaceData {
  const now = new Date().toISOString();
  const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

  if (!isSandbox) {
    return {
      surgeMode: {
        active: false,
        reason: 'Normal operations',
        radiusMultiplier: 1,
        updatedAt: now,
      },
      batches: [],
      ledger: [],
      greenCredits: [],
      crates: [],
      eventTemplates: [
        {
          id: 'tpl-wedding',
          name: 'Wedding Banquet Surplus',
          eventType: 'Wedding / Function',
          defaultMeals: 120,
          storageClass: 'ambient',
          notes: 'Pack sealed trays separately by rice/curry items; assign pickup within 2 hours.',
          createdAt: now,
        },
        {
          id: 'tpl-campus',
          name: 'College Fest Drive',
          eventType: 'Eco-Club / Campus',
          defaultMeals: 60,
          storageClass: 'dry',
          notes: 'Individually sealed bakery & dry snacks with batch date intact.',
          createdAt: now,
        },
        {
          id: 'tpl-annadanam',
          name: 'Temple Annadanam Overflow',
          eventType: 'Community Event',
          defaultMeals: 150,
          storageClass: 'ambient',
          notes: 'Coordinate early vehicle dispatch and reusable steel crate return.',
          createdAt: now,
        },
      ],
      needRequests: [],
      capacitySlots: [
        {
          id: 'cap-biogas-1',
          partnerName: 'Bhimavaram Green Energy Biogas',
          partnerType: 'biogas_compost_partner',
          date: now.slice(0, 10),
          capacityKg: 500,
          bookedKg: 0,
          slotLabel: '09:00 – 13:00 IST',
        },
        {
          id: 'cap-feed-1',
          partnerName: 'West Godavari Dairy Feed Co-op',
          partnerType: 'animal_feed_partner',
          date: now.slice(0, 10),
          capacityKg: 250,
          bookedKg: 0,
          slotLabel: '14:00 – 18:00 IST',
        },
      ],
      recurringPickups: [],
      compostPreOrders: [],
      packagingExchange: [],
      hubPins: [
        {
          id: 'hub-bvm-1',
          name: 'Bhimavaram Central Sharing Hub',
          hubType: 'Community Fridge Cabinet',
          neighborhood: 'Balusumudi',
          hours: '07:00 – 21:00 IST',
          lat: 16.5449,
          lng: 81.5212,
          verified: true,
        },
        {
          id: 'hub-bvm-2',
          name: 'Juvvalapalem Biogas Drop Point',
          hubType: 'Biogas Drop Point',
          neighborhood: 'Juvvalapalem Road',
          hours: '08:00 – 19:00 IST',
          lat: 16.5495,
          lng: 81.5318,
          verified: true,
        },
      ],
      dualApprovals: [],
      voiceCalls: [],
      voiceDrafts: [],
      callbacks: [],
      venueStandees: [],
      expressSubmissions: [],
      expressOtpHashes: [],
    };
  }

  // Isolated resettable Sandbox / Judge Demo workspace
  return {
    surgeMode: {
      active: false,
      reason: 'Sandbox demo mode',
      radiusMultiplier: 1,
      updatedAt: now,
    },
    batches: [
      {
        id: 'SBX-BATCH-101',
        title: 'Packed Veg Meals (Demo Batch)',
        donorName: 'Sri Sai Kitchen (Sandbox)',
        donorSubtype: 'restaurant_hotel',
        storageClass: 'ambient',
        quantityMeals: 40,
        weightKg: 14,
        claimedMeals: 15,
        remainingMeals: 25,
        preparedAt: now,
        expiresAt: inHours(4),
        packagingIntact: true,
        hygieneDeclared: true,
        state: 'Matched',
        tier: 'human_rescue',
        handoffOtp: '482913',
        qrToken: 'ECONOVA-QR-SBX-101',
        assignedDriver: 'Raju (Demo Volunteer)',
        neighborhood: 'Balusumudi',
        lat: 16.5458,
        lng: 81.5229,
        createdAt: now,
        updatedAt: now,
        history: [
          { state: 'Draft', at: now, actor: 'Sandbox Donor', note: 'Batch drafted with hygiene declaration' },
          { state: 'Listed', at: now, actor: 'Sandbox Donor', note: 'Published to rescue queue' },
          { state: 'Matched', at: now, actor: 'Asha Shelter NGO', note: 'Partial claim: 15 meals reserved' },
        ],
      },
      {
        id: 'SBX-BATCH-102',
        title: 'Vegetable Trimmings (Demo Organics)',
        donorName: 'City Fresh Mart (Sandbox)',
        donorSubtype: 'supermarket',
        storageClass: 'dry',
        quantityMeals: 0,
        weightKg: 35,
        claimedMeals: 0,
        remainingMeals: 0,
        preparedAt: now,
        expiresAt: inHours(12),
        packagingIntact: true,
        hygieneDeclared: true,
        state: 'Rerouted Biogas-Compost',
        tier: 'biogas_compost',
        handoffOtp: '917204',
        qrToken: 'ECONOVA-QR-SBX-102',
        neighborhood: 'Undi Road',
        lat: 16.5392,
        lng: 81.5155,
        createdAt: now,
        updatedAt: now,
        history: [
          { state: 'Listed', at: now, actor: 'Sandbox Supermarket', note: 'Logged organic peels' },
          { state: 'Rerouted Biogas-Compost', at: now, actor: 'EcoNova Auto-Router', note: 'Directed to Tier-3 Biogas' },
        ],
      },
    ],
    ledger: [
      {
        id: 'SBX-LED-1',
        batchId: 'SBX-BATCH-101',
        title: 'Sandbox Shelter Rescue',
        tier: 'human_rescue',
        weightKg: 10,
        mealsCount: 30,
        feedKg: 0,
        biogasM3: 0,
        compostKg: 0,
        co2OffsetKg: 25,
        greenCreditsEarned: 60,
        sourceOrg: 'Sri Sai Kitchen (Sandbox)',
        destinationOrg: 'Asha Shelter NGO (Sandbox)',
        recordedAt: now,
      },
      {
        id: 'SBX-LED-2',
        batchId: 'SBX-BATCH-102',
        title: 'Sandbox Biogas Digestion',
        tier: 'biogas_compost',
        weightKg: 35,
        mealsCount: 0,
        feedKg: 0,
        biogasM3: 4.9,
        compostKg: 10.5,
        co2OffsetKg: 12.25,
        greenCreditsEarned: 35,
        sourceOrg: 'City Fresh Mart (Sandbox)',
        destinationOrg: 'Bhimavaram Green Energy Biogas',
        recordedAt: now,
      },
    ],
    greenCredits: [
      {
        id: 'SBX-GC-1',
        orgName: 'Sri Sai Kitchen (Sandbox)',
        reason: 'Completed Tier-1 human rescue handoff',
        deltaCredits: 60,
        tier: 'human_rescue',
        createdAt: now,
      },
      {
        id: 'SBX-GC-2',
        orgName: 'City Fresh Mart (Sandbox)',
        reason: 'Diverted organic waste to biogas digester',
        deltaCredits: 35,
        tier: 'biogas_compost',
        createdAt: now,
      },
    ],
    crates: [
      {
        id: 'SBX-CRATE-1',
        qrCode: 'CRATE-BVM-0042',
        holderName: 'Raju (Demo Volunteer)',
        depositInr: 250,
        status: 'Issued',
        issuedAt: now,
      },
    ],
    eventTemplates: [
      {
        id: 'sbx-tpl-1',
        name: 'Festival Annadanam (Sandbox)',
        eventType: 'Festival',
        defaultMeals: 100,
        storageClass: 'ambient',
        notes: 'Pre-scheduled volunteer pickup & steel crate issuance.',
        createdAt: now,
      },
    ],
    needRequests: [
      {
        id: 'SBX-NEED-1',
        ngoName: 'Asha Shelter NGO (Sandbox)',
        mealsNeeded: 35,
        preferredStorage: 'ambient',
        neighborhood: 'Balusumudi',
        urgency: 'High',
        verified: true,
        status: 'Open',
        createdAt: now,
      },
    ],
    capacitySlots: [
      {
        id: 'sbx-cap-1',
        partnerName: 'Bhimavaram Green Energy Biogas',
        partnerType: 'biogas_compost_partner',
        date: now.slice(0, 10),
        capacityKg: 500,
        bookedKg: 35,
        slotLabel: '09:00 – 13:00 IST',
      },
      {
        id: 'sbx-cap-2',
        partnerName: 'West Godavari Dairy Feed Co-op',
        partnerType: 'animal_feed_partner',
        date: now.slice(0, 10),
        capacityKg: 250,
        bookedKg: 20,
        slotLabel: '14:00 – 18:00 IST',
      },
    ],
    recurringPickups: [
      {
        id: 'SBX-REC-1',
        businessName: 'Hotel Paradise (Sandbox)',
        scheduleLabel: 'Daily · 22:30 IST',
        estimatedKg: 18,
        tier: 'biogas_compost',
        active: true,
        createdAt: now,
      },
    ],
    compostPreOrders: [
      {
        id: 'SBX-ORD-1',
        buyerName: 'Eco-Club Campus Garden',
        productType: 'Compost',
        quantityKg: 25,
        status: 'Pre-Ordered',
        createdAt: now,
      },
    ],
    packagingExchange: [
      {
        id: 'SBX-PKG-1',
        ownerName: 'SRKR Eco-Club (Sandbox)',
        itemName: 'Biodegradable Areca Leaf Plates',
        quantity: 200,
        kind: 'Offer',
        status: 'Open',
        createdAt: now,
      },
    ],
    hubPins: [
      {
        id: 'sbx-hub-1',
        name: 'Bhimavaram Central Sharing Hub',
        hubType: 'Community Fridge Cabinet',
        neighborhood: 'Balusumudi',
        hours: '07:00 – 21:00 IST',
        lat: 16.5449,
        lng: 81.5212,
        verified: true,
      },
    ],
    dualApprovals: [
      {
        id: 'SBX-APR-1',
        actionType: 'surge_override',
        summary: 'Enable 2× Monsoon Surge Pickup Radius in Bhimavaram',
        requestedBy: 'Admin Lead (Sandbox)',
        approvals: [{ adminId: 'sandbox-admin-1', approvedAt: now }],
        status: 'Pending',
        createdAt: now,
      },
    ],
    voiceCalls: [],
    voiceDrafts: [],
    callbacks: [],
    venueStandees: [
      {
        id: 'SBX-STND-1',
        qrToken: 'sbx-srkr-mess-01',
        venueName: 'SRKR Engineering Hostel Mess (Sandbox)',
        venueType: 'College Mess',
        pickupAddress: 'Chinna Amiram Campus, Block B Kitchen Gate, Bhimavaram',
        neighborhood: 'Chinna Amiram',
        managerName: 'Ramesh Rao',
        managerPhoneMasked: '••••••4210',
        managerPhone: '9848014210',
        defaultStorageClass: 'ambient',
        active: true,
        submissionsCount: 0,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'SBX-STND-2',
        qrToken: 'sbx-kalyana-hall-02',
        venueName: 'Sri Lakshmi Kalyana Mandapam (Sandbox)',
        venueType: 'Wedding Hall',
        pickupAddress: 'JP Road, Beside Municipal Park, Bhimavaram',
        neighborhood: 'JP Road',
        managerName: 'Sujatha Devi',
        managerPhoneMasked: '••••••8832',
        managerPhone: '9440028832',
        defaultStorageClass: 'ambient',
        active: true,
        submissionsCount: 0,
        createdAt: now,
        updatedAt: now,
      },
    ],
    expressSubmissions: [],
    expressOtpHashes: [],
  };
}

function loadStore(): PersistedV42File {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) as Partial<PersistedV42File>;
      if (parsed.production && parsed.sandbox) {
        const normalizeWs = (ws: V42WorkspaceData, isSandbox: boolean): V42WorkspaceData => ({
          ...ws,
          venueStandees: Array.isArray(ws.venueStandees)
            ? ws.venueStandees
            : isSandbox
            ? buildEmptyOrInitialWorkspace(true).venueStandees
            : [],
          expressSubmissions: Array.isArray(ws.expressSubmissions) ? ws.expressSubmissions : [],
          expressOtpHashes: Array.isArray(ws.expressOtpHashes) ? ws.expressOtpHashes : [],
        });
        const migrated: PersistedV42File = {
          activeMode: parsed.activeMode === 'sandbox' ? 'sandbox' : 'production',
          production: normalizeWs(parsed.production, false),
          sandbox: normalizeWs(parsed.sandbox, true),
        };
        if (!Array.isArray(parsed.sandbox.venueStandees) || !Array.isArray(parsed.production.venueStandees)) {
          saveStore(migrated);
        }
        return migrated;
      }
    }
  } catch {
    // Recreate clean state file below if corrupt
  }
  const initial: PersistedV42File = {
    activeMode: 'production',
    production: buildEmptyOrInitialWorkspace(false),
    sandbox: buildEmptyOrInitialWorkspace(true),
  };
  saveStore(initial);
  return initial;
}

function saveStore(state: PersistedV42File): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(state, null, 2), 'utf8');
  } catch {
    // Graceful write fallback in read-only environments
  }
}

let state: PersistedV42File = loadStore();

function activeWorkspace(): V42WorkspaceData {
  return state.activeMode === 'sandbox' ? state.sandbox : state.production;
}

function persist(): void {
  saveStore(state);
}

/**
 * Simple deterministic yield math per diversion tier.
 */
export function computeTierYields(tier: DiversionTier, weightKg: number, mealsCount: number) {
  const safeKg = Math.max(0, Number(weightKg) || 0);
  const safeMeals = Math.max(0, Number(mealsCount) || 0);
  if (tier === 'human_rescue') {
    return {
      mealsCount: safeMeals || Math.round(safeKg * 3),
      feedKg: 0,
      biogasM3: 0,
      compostKg: 0,
      co2OffsetKg: Number((safeKg * 2.5).toFixed(2)),
      greenCreditsEarned: Math.round(Math.max(10, (safeMeals || safeKg * 3) * 2)),
    };
  }
  if (tier === 'animal_feed') {
    return {
      mealsCount: 0,
      feedKg: Number(safeKg.toFixed(1)),
      biogasM3: 0,
      compostKg: 0,
      co2OffsetKg: Number((safeKg * 1.1).toFixed(2)),
      greenCreditsEarned: Math.round(Math.max(5, safeKg * 1.5)),
    };
  }
  return {
    mealsCount: 0,
    feedKg: 0,
    biogasM3: Number((safeKg * 0.14).toFixed(2)),
    compostKg: Number((safeKg * 0.3).toFixed(1)),
    co2OffsetKg: Number((safeKg * 0.35).toFixed(2)),
    greenCreditsEarned: Math.round(Math.max(5, safeKg * 1)),
  };
}

/**
 * Auto-escalates any Listed/Matched batch whose storage-duration window has elapsed.
 */
function runExpiryEscalations(ws: V42WorkspaceData): void {
  const nowMs = Date.now();
  let changed = false;
  for (const batch of ws.batches) {
    if (batch.state === 'Listed' || batch.state === 'Matched' || batch.state === 'Awaiting Verification') {
      if (new Date(batch.expiresAt).getTime() <= nowMs) {
        batch.state = 'Rerouted Biogas-Compost';
        batch.tier = 'biogas_compost';
        batch.updatedAt = new Date().toISOString();
        batch.history.push({
          state: 'Rerouted Biogas-Compost',
          at: batch.updatedAt,
          actor: 'Duration Escalation Engine',
          note: `Safe ${STORAGE_CLASS_RULES[batch.storageClass].label} duration elapsed — escalated to Tier-3 Biogas.`,
        });
        changed = true;
      }
    }
  }
  if (changed) persist();
}

export const v42Store = {
  getSnapshot(): V42Snapshot {
    const ws = activeWorkspace();
    runExpiryEscalations(ws);

    const mealsRescued = ws.ledger.reduce((sum, e) => sum + e.mealsCount, 0);
    const animalFeedKg = Number(ws.ledger.reduce((sum, e) => sum + e.feedKg, 0).toFixed(1));
    const biogasM3 = Number(ws.ledger.reduce((sum, e) => sum + e.biogasM3, 0).toFixed(2));
    const compostKg = Number(ws.ledger.reduce((sum, e) => sum + e.compostKg, 0).toFixed(1));
    const co2OffsetKg = Number(ws.ledger.reduce((sum, e) => sum + e.co2OffsetKg, 0).toFixed(2));
    const greenCreditsBalance = ws.greenCredits.reduce((sum, e) => sum + e.deltaCredits, 0);

    const uniqueDays = new Set(ws.ledger.map((e) => e.recordedAt.slice(0, 10)));

    return {
      mode: state.activeMode,
      surgeMode: ws.surgeMode,
      batches: [...ws.batches].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      ledger: [...ws.ledger].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
      greenCredits: [...ws.greenCredits].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      crates: [...ws.crates].sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)),
      eventTemplates: ws.eventTemplates,
      needRequests: [...ws.needRequests].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      capacitySlots: ws.capacitySlots,
      recurringPickups: ws.recurringPickups,
      compostPreOrders: ws.compostPreOrders,
      packagingExchange: ws.packagingExchange,
      hubPins: ws.hubPins,
      dualApprovals: [...ws.dualApprovals].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      voiceCalls: [...ws.voiceCalls].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      voiceDrafts: [...ws.voiceDrafts].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      callbacks: [...ws.callbacks].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      venueStandees: [...ws.venueStandees]
        .map(({ managerPhone: _hidden, ...rest }) => rest)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      expressSubmissions: [...ws.expressSubmissions].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      totals: {
        mealsRescued,
        animalFeedKg,
        biogasM3,
        compostKg,
        co2OffsetKg,
        greenCreditsBalance,
        streakDays: uniqueDays.size,
      },
    };
  },

  setMode(mode: 'production' | 'sandbox'): V42Snapshot {
    state.activeMode = mode;
    persist();
    return this.getSnapshot();
  },

  resetSandbox(): V42Snapshot {
    state.sandbox = buildEmptyOrInitialWorkspace(true);
    persist();
    return this.getSnapshot();
  },

  createBatch(input: {
    title: string;
    donorName: string;
    donorSubtype: AccountSubtype;
    storageClass: StorageClass;
    quantityMeals: number;
    weightKg: number;
    packagingIntact: boolean;
    hygieneDeclared: boolean;
    neighborhood: string;
    lat?: number;
    lng?: number;
    tier?: DiversionTier;
    initialState?: RescueState;
    actor: string;
  }): V42Batch {
    const ws = activeWorkspace();
    const rule = STORAGE_CLASS_RULES[input.storageClass];
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + rule.maxDurationHours * 3_600_000).toISOString();
    const meals = Math.max(0, Math.round(input.quantityMeals || input.weightKg * 3));
    const batchId = genId('BATCH').toUpperCase();
    const startState: RescueState =
      input.initialState === 'Draft' || input.initialState === 'Awaiting Verification'
        ? input.initialState
        : 'Listed';

    const batch: V42Batch = {
      id: batchId,
      title: input.title.trim(),
      donorName: input.donorName.trim(),
      donorSubtype: input.donorSubtype,
      storageClass: input.storageClass,
      quantityMeals: meals,
      weightKg: Math.max(0.5, Number(input.weightKg) || Number((meals / 3).toFixed(1))),
      claimedMeals: 0,
      remainingMeals: meals,
      preparedAt: now,
      expiresAt,
      packagingIntact: Boolean(input.packagingIntact),
      hygieneDeclared: Boolean(input.hygieneDeclared),
      state: startState,
      tier: input.tier ?? 'human_rescue',
      handoffOtp: genOtp6(),
      qrToken: `ECONOVA-QR-${batchId}`,
      neighborhood: input.neighborhood.trim() || 'Bhimavaram Central',
      lat: typeof input.lat === 'number' ? input.lat : 16.5449,
      lng: typeof input.lng === 'number' ? input.lng : 81.5212,
      createdAt: now,
      updatedAt: now,
      history: [{ state: startState, at: now, actor: input.actor, note: `Created under ${rule.label} (${rule.maxDurationHours}h limit)` }],
    };
    ws.batches.unshift(batch);
    persist();
    return batch;
  },

  transitionBatch(
    batchId: string,
    targetState: RescueState,
    actor: string,
    note?: string,
    extras?: {
      assignedDriver?: string;
      beforeProofNote?: string;
      afterProofNote?: string;
      claimMeals?: number;
      otpProvided?: string;
    }
  ): { ok: true; batch: V42Batch; ledgerEntry?: CircularLedgerEntry } | { ok: false; error: string } {
    const ws = activeWorkspace();
    const batch = ws.batches.find((b) => b.id === batchId);
    if (!batch) return { ok: false, error: 'Batch not found.' };

    const allowed = VALID_RESCUE_TRANSITIONS[batch.state];
    if (!allowed.includes(targetState)) {
      return {
        ok: false,
        error: `Invalid transition from "${batch.state}" to "${targetState}". Allowed: ${allowed.join(', ') || 'none'}.`,
      };
    }

    if (targetState === 'Delivered' && extras?.otpProvided && extras.otpProvided !== batch.handoffOtp) {
      return { ok: false, error: '6-digit handoff OTP does not match.' };
    }

    if (extras?.claimMeals && extras.claimMeals > 0) {
      if (extras.claimMeals > batch.remainingMeals) {
        return { ok: false, error: `Only ${batch.remainingMeals} meals remaining in this batch.` };
      }
      batch.claimedMeals += extras.claimMeals;
      batch.remainingMeals -= extras.claimMeals;
    }

    if (extras?.assignedDriver) batch.assignedDriver = extras.assignedDriver.trim();
    if (extras?.beforeProofNote) batch.beforeProofNote = extras.beforeProofNote.trim();
    if (extras?.afterProofNote) batch.afterProofNote = extras.afterProofNote.trim();

    if (targetState === 'Rerouted Animal Feed') batch.tier = 'animal_feed';
    if (targetState === 'Rerouted Biogas-Compost') batch.tier = 'biogas_compost';

    const now = new Date().toISOString();
    batch.state = targetState;
    batch.updatedAt = now;
    batch.history.push({
      state: targetState,
      at: now,
      actor,
      note: note?.trim() || `Transitioned to ${targetState}`,
    });

    let ledgerEntry: CircularLedgerEntry | undefined;
    if (targetState === 'Completed' || targetState === 'Rerouted Animal Feed' || targetState === 'Rerouted Biogas-Compost') {
      const existing = ws.ledger.find((e) => e.batchId === batch.id && e.tier === batch.tier);
      if (!existing) {
        const yields = computeTierYields(batch.tier, batch.weightKg, batch.quantityMeals);
        ledgerEntry = {
          id: genId('LED').toUpperCase(),
          batchId: batch.id,
          title: batch.title,
          tier: batch.tier,
          weightKg: batch.weightKg,
          ...yields,
          sourceOrg: batch.donorName,
          destinationOrg:
            batch.tier === 'human_rescue'
              ? batch.assignedDriver || 'Verified NGO Receiver'
              : batch.tier === 'animal_feed'
              ? 'West Godavari Dairy Feed Co-op'
              : 'Bhimavaram Green Energy Biogas',
          recordedAt: now,
        };
        ws.ledger.unshift(ledgerEntry);
        ws.greenCredits.unshift({
          id: genId('GC').toUpperCase(),
          orgName: batch.donorName,
          reason: `Completed ${batch.tier.replace('_', ' ')} (${batch.id})`,
          deltaCredits: yields.greenCreditsEarned,
          tier: batch.tier,
          createdAt: now,
        });
      }
    }

    persist();
    return { ok: true, batch, ledgerEntry };
  },

  addLedgerEntry(input: {
    title: string;
    tier: DiversionTier;
    weightKg: number;
    mealsCount?: number;
    sourceOrg: string;
    destinationOrg: string;
  }): CircularLedgerEntry {
    const ws = activeWorkspace();
    const now = new Date().toISOString();
    const yields = computeTierYields(input.tier, input.weightKg, input.mealsCount ?? 0);
    const entry: CircularLedgerEntry = {
      id: genId('LED').toUpperCase(),
      title: input.title.trim(),
      tier: input.tier,
      weightKg: Number(input.weightKg),
      ...yields,
      sourceOrg: input.sourceOrg.trim(),
      destinationOrg: input.destinationOrg.trim(),
      recordedAt: now,
    };
    ws.ledger.unshift(entry);
    ws.greenCredits.unshift({
      id: genId('GC').toUpperCase(),
      orgName: input.sourceOrg.trim(),
      reason: `Logged ${input.tier.replace('_', ' ')} diversion`,
      deltaCredits: yields.greenCreditsEarned,
      tier: input.tier,
      createdAt: now,
    });
    persist();
    return entry;
  },

  issueCrate(holderName: string, depositInr: number): ReusableCrate {
    const ws = activeWorkspace();
    const crate: ReusableCrate = {
      id: genId('CRATE').toUpperCase(),
      qrCode: `CRATE-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      holderName: holderName.trim(),
      depositInr: Math.max(0, Number(depositInr) || 0),
      status: 'Issued',
      issuedAt: new Date().toISOString(),
    };
    ws.crates.unshift(crate);
    persist();
    return crate;
  },

  updateCrateStatus(id: string, status: ReusableCrate['status']): ReusableCrate | null {
    const ws = activeWorkspace();
    const crate = ws.crates.find((c) => c.id === id);
    if (!crate) return null;
    crate.status = status;
    if (status === 'Returned') crate.returnedAt = new Date().toISOString();
    persist();
    return crate;
  },

  createEventTemplate(input: Omit<EventTemplate, 'id' | 'createdAt'>): EventTemplate {
    const ws = activeWorkspace();
    const tpl: EventTemplate = { ...input, id: genId('tpl'), createdAt: new Date().toISOString() };
    ws.eventTemplates.unshift(tpl);
    persist();
    return tpl;
  },

  createNeedRequest(input: {
    ngoName: string;
    mealsNeeded: number;
    preferredStorage: StorageClass;
    neighborhood: string;
    urgency: NgoNeedRequest['urgency'];
    verified?: boolean;
  }): NgoNeedRequest {
    const ws = activeWorkspace();
    const req: NgoNeedRequest = {
      id: genId('NEED').toUpperCase(),
      ngoName: input.ngoName.trim(),
      mealsNeeded: Math.max(1, Math.round(input.mealsNeeded)),
      preferredStorage: input.preferredStorage,
      neighborhood: input.neighborhood.trim(),
      urgency: input.urgency,
      verified: Boolean(input.verified),
      status: 'Open',
      createdAt: new Date().toISOString(),
    };
    ws.needRequests.unshift(req);
    persist();
    return req;
  },

  updateNeedStatus(id: string, status: NgoNeedRequest['status']): NgoNeedRequest | null {
    const ws = activeWorkspace();
    const req = ws.needRequests.find((n) => n.id === id);
    if (!req) return null;
    req.status = status;
    persist();
    return req;
  },

  addCapacitySlot(input: Omit<PartnerCapacitySlot, 'id'>): PartnerCapacitySlot {
    const ws = activeWorkspace();
    const slot: PartnerCapacitySlot = { ...input, id: genId('cap') };
    ws.capacitySlots.unshift(slot);
    persist();
    return slot;
  },

  addRecurringPickup(input: Omit<RecurringPickup, 'id' | 'createdAt'>): RecurringPickup {
    const ws = activeWorkspace();
    const rec: RecurringPickup = { ...input, id: genId('REC').toUpperCase(), createdAt: new Date().toISOString() };
    ws.recurringPickups.unshift(rec);
    persist();
    return rec;
  },

  addCompostPreOrder(input: Omit<CompostPreOrder, 'id' | 'createdAt'>): CompostPreOrder {
    const ws = activeWorkspace();
    const ord: CompostPreOrder = { ...input, id: genId('ORD').toUpperCase(), createdAt: new Date().toISOString() };
    ws.compostPreOrders.unshift(ord);
    persist();
    return ord;
  },

  addPackagingItem(input: Omit<PackagingExchangeItem, 'id' | 'createdAt'>): PackagingExchangeItem {
    const ws = activeWorkspace();
    const item: PackagingExchangeItem = { ...input, id: genId('PKG').toUpperCase(), createdAt: new Date().toISOString() };
    ws.packagingExchange.unshift(item);
    persist();
    return item;
  },

  claimPackagingItem(id: string): PackagingExchangeItem | null {
    const ws = activeWorkspace();
    const item = ws.packagingExchange.find((i) => i.id === id);
    if (!item) return null;
    item.status = 'Claimed';
    persist();
    return item;
  },

  addHubPin(input: Omit<CommunityHubPin, 'id'>): CommunityHubPin {
    const ws = activeWorkspace();
    const pin: CommunityHubPin = { ...input, id: genId('hub') };
    ws.hubPins.unshift(pin);
    persist();
    return pin;
  },

  setSurgeMode(active: boolean, reason: string, radiusMultiplier: number): V42WorkspaceData['surgeMode'] {
    const ws = activeWorkspace();
    ws.surgeMode = {
      active: Boolean(active),
      reason: reason.trim() || (active ? 'Weather / holiday surge' : 'Normal operations'),
      radiusMultiplier: Math.max(1, Math.min(5, Number(radiusMultiplier) || (active ? 2 : 1))),
      updatedAt: new Date().toISOString(),
    };
    persist();
    return ws.surgeMode;
  },

  requestDualApproval(
    actionType: DualAdminApproval['actionType'],
    summary: string,
    requestedBy: string,
    requesterAdminId: string
  ): DualAdminApproval {
    const ws = activeWorkspace();
    const now = new Date().toISOString();
    const item: DualAdminApproval = {
      id: genId('APR').toUpperCase(),
      actionType,
      summary: summary.trim(),
      requestedBy,
      approvals: [{ adminId: requesterAdminId, approvedAt: now }],
      status: 'Pending',
      createdAt: now,
    };
    ws.dualApprovals.unshift(item);
    persist();
    return item;
  },

  approveDualAction(
    id: string,
    adminId: string
  ): { ok: true; approval: DualAdminApproval } | { ok: false; error: string } {
    const ws = activeWorkspace();
    const item = ws.dualApprovals.find((a) => a.id === id);
    if (!item) return { ok: false, error: 'Approval request not found.' };
    if (item.status !== 'Pending') return { ok: false, error: `Request is already ${item.status}.` };
    if (item.approvals.some((a) => a.adminId === adminId)) {
      return { ok: false, error: 'Dual-Admin rule requires a second distinct administrator to approve.' };
    }
    item.approvals.push({ adminId, approvedAt: new Date().toISOString() });
    if (item.approvals.length >= 2) {
      item.status = 'Approved';
      if (item.actionType === 'surge_override') {
        this.setSurgeMode(true, item.summary, 2);
      }
    }
    persist();
    return { ok: true, approval: item };
  },

  logVoiceCall(input: Omit<VoiceCallRecordV42, 'id' | 'createdAt'>): VoiceCallRecordV42 {
    const ws = activeWorkspace();
    const record: VoiceCallRecordV42 = {
      ...input,
      id: genId('VCALL').toUpperCase(),
      createdAt: new Date().toISOString(),
    };
    ws.voiceCalls.unshift(record);
    if (record.status === 'Dropped') {
      ws.callbacks.unshift({
        id: genId('CB').toUpperCase(),
        callerLabel: `Dropped ${record.language.toUpperCase()} Call (${record.id})`,
        language: record.language,
        reason: 'Dropped Call',
        status: 'Queued',
        createdAt: record.createdAt,
      });
    }
    persist();
    return record;
  },

  rateVoiceCall(id: string, accuracyRating: number): VoiceCallRecordV42 | null {
    const ws = activeWorkspace();
    const call = ws.voiceCalls.find((c) => c.id === id);
    if (!call) return null;
    call.accuracyRating = Math.max(1, Math.min(5, Math.round(accuracyRating)));
    persist();
    return call;
  },

  createVoiceDraft(input: {
    sourceChannel: VoiceDraftListing['sourceChannel'];
    language: ExtendedLocaleCode;
    rawTranscript: string;
    parsedTitle?: string;
    parsedMeals?: number;
    parsedStorageClass?: StorageClass;
    parsedLocation?: string;
  }): VoiceDraftListing {
    const ws = activeWorkspace();
    const transcript = input.rawTranscript.trim();
    const mealsMatch = transcript.match(/\b(\d{1,4})\b/);
    const derivedMeals = mealsMatch ? Math.min(2000, Math.max(1, Number(mealsMatch[1]))) : 25;
    const draft: VoiceDraftListing = {
      id: genId('VDRAFT').toUpperCase(),
      sourceChannel: input.sourceChannel,
      language: input.language,
      rawTranscript: transcript,
      parsedTitle: input.parsedTitle?.trim() || transcript.slice(0, 64) || 'Voice Surplus Draft',
      parsedMeals: input.parsedMeals && input.parsedMeals > 0 ? Math.round(input.parsedMeals) : derivedMeals,
      parsedStorageClass: input.parsedStorageClass ?? 'ambient',
      parsedLocation: input.parsedLocation?.trim() || 'Bhimavaram Central',
      status: 'Needs Human Review',
      createdAt: new Date().toISOString(),
    };
    ws.voiceDrafts.unshift(draft);
    persist();
    return draft;
  },

  reviewVoiceDraft(
    id: string,
    decision: 'approve' | 'reject',
    reviewer: string
  ): { ok: true; draft: VoiceDraftListing; batch?: V42Batch } | { ok: false; error: string } {
    const ws = activeWorkspace();
    const draft = ws.voiceDrafts.find((d) => d.id === id);
    if (!draft) return { ok: false, error: 'Voice draft not found.' };
    if (decision === 'reject') {
      draft.status = 'Rejected';
      persist();
      return { ok: true, draft };
    }
    draft.status = 'Approved to Listed';
    const batch = this.createBatch({
      title: draft.parsedTitle,
      donorName: `Voice Donor (${draft.language.toUpperCase()})`,
      donorSubtype: 'individual_donor',
      storageClass: draft.parsedStorageClass,
      quantityMeals: draft.parsedMeals,
      weightKg: Number((draft.parsedMeals / 3).toFixed(1)),
      packagingIntact: true,
      hygieneDeclared: true,
      neighborhood: draft.parsedLocation,
      actor: reviewer,
      initialState: 'Listed',
    });
    persist();
    return { ok: true, draft, batch };
  },

  createCallback(input: Omit<VoiceCallbackTicket, 'id' | 'createdAt' | 'status'>): VoiceCallbackTicket {
    const ws = activeWorkspace();
    const ticket: VoiceCallbackTicket = {
      ...input,
      id: genId('CB').toUpperCase(),
      status: 'Queued',
      createdAt: new Date().toISOString(),
    };
    ws.callbacks.unshift(ticket);
    persist();
    return ticket;
  },

  resolveCallback(id: string): VoiceCallbackTicket | null {
    const ws = activeWorkspace();
    const ticket = ws.callbacks.find((c) => c.id === id);
    if (!ticket) return null;
    ticket.status = 'Resolved';
    persist();
    return ticket;
  },

  getHealthReport(): V42HealthReport {
    const ws = activeWorkspace();
    const geminiOk = Boolean(process.env.GEMINI_API_KEY?.trim());
    const exotelOk = Boolean(
      process.env.EXOTEL_SID?.trim() &&
        process.env.EXOTEL_API_KEY?.trim() &&
        process.env.EXOTEL_API_TOKEN?.trim() &&
        process.env.EXOTEL_SUBDOMAIN?.trim() &&
        process.env.EXOTEL_CALLER_ID?.trim()
    );
    const mapsOk = Boolean(process.env.VITE_GOOGLE_MAPS_API_KEY?.trim());
    const whatsappOk = Boolean(process.env.WHATSAPP_API_TOKEN?.trim());
    const firebaseCfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');

    return {
      timestamp: new Date().toISOString(),
      mode: state.activeMode,
      storageOk: true,
      firestoreConfigPresent: fs.existsSync(firebaseCfgPath),
      integrations: [
        {
          id: 'gemini',
          name: 'Gemini AI Suite (Drafts, Scan & Voice)',
          configured: geminiOk,
          statusLabel: geminiOk ? 'Configured' : 'Requires API Key — Fallback Active',
          note: geminiOk ? 'Live server-side key detected.' : 'Deterministic rules & manual human review active.',
        },
        {
          id: 'exotel',
          name: 'Exotel PSTN Voice Calling',
          configured: exotelOk,
          statusLabel: exotelOk ? 'Configured' : 'Requires API Key — Fallback Active',
          note: exotelOk ? 'Live telephony credentials detected.' : 'Browser Web Speech & DTMF fallback active (no fake PSTN).',
        },
        {
          id: 'whatsapp',
          name: 'WhatsApp Voice-Note Webhook',
          configured: whatsappOk,
          statusLabel: whatsappOk ? 'Configured' : 'Requires API Key — Fallback Active',
          note: whatsappOk ? 'Webhook token configured.' : 'Manual transcript-to-draft review hook active.',
        },
        {
          id: 'maps',
          name: 'Google Maps Interactive Routing',
          configured: mapsOk,
          statusLabel: mapsOk ? 'Configured' : 'Requires API Key — Fallback Active',
          note: mapsOk ? 'Live Maps SDK key detected.' : 'Haversine proximity calculator & pin list fallback active.',
        },
      ],
      summaryCounts: {
        batches: ws.batches.length,
        ledgerEntries: ws.ledger.length,
        greenCredits: ws.greenCredits.reduce((s, c) => s + c.deltaCredits, 0),
        pendingApprovals: ws.dualApprovals.filter((a) => a.status === 'Pending').length,
        voiceCalls: ws.voiceCalls.length,
        voiceDraftsPending: ws.voiceDrafts.filter((d) => d.status === 'Needs Human Review').length,
        callbacksQueued: ws.callbacks.filter((c) => c.status === 'Queued').length,
      },
    };
  },

  listVenueStandees(): VenueStandee[] {
    const ws = activeWorkspace();
    return [...ws.venueStandees]
      .map(({ managerPhone: _hidden, ...rest }) => rest)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  createVenueStandee(input: {
    venueName: string;
    venueType: VenueType;
    pickupAddress: string;
    neighborhood: string;
    managerName: string;
    managerPhone: string;
    defaultStorageClass: StorageClass;
  }): VenueStandee {
    const ws = activeWorkspace();
    const now = new Date().toISOString();
    const digits = input.managerPhone.replace(/\D/g, '');
    const masked = digits.length >= 4 ? `••••••${digits.slice(-4)}` : '••••••';
    const tokenSlug = input.venueName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 18);
    const qrToken = `${tokenSlug || 'venue'}-${crypto.randomBytes(4).toString('hex')}`;
    const standee: VenueStandee = {
      id: genId('STND').toUpperCase(),
      qrToken,
      venueName: input.venueName.trim(),
      venueType: input.venueType,
      pickupAddress: input.pickupAddress.trim(),
      neighborhood: input.neighborhood.trim() || 'Bhimavaram Central',
      managerName: input.managerName.trim(),
      managerPhoneMasked: masked,
      managerPhone: digits,
      defaultStorageClass: input.defaultStorageClass,
      active: true,
      submissionsCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    ws.venueStandees.unshift(standee);
    persist();
    const { managerPhone: _hidden, ...publicCopy } = standee;
    return publicCopy;
  },

  updateVenueStandee(
    id: string,
    patch: { active?: boolean; regenerateToken?: boolean }
  ): VenueStandee | null {
    const ws = activeWorkspace();
    const found = ws.venueStandees.find((s) => s.id === id);
    if (!found) return null;
    if (typeof patch.active === 'boolean') found.active = patch.active;
    if (patch.regenerateToken) {
      found.qrToken = `${found.qrToken.split('-').slice(0, 2).join('-')}-${crypto.randomBytes(4).toString('hex')}`;
    }
    found.updatedAt = new Date().toISOString();
    persist();
    const { managerPhone: _hidden, ...publicCopy } = found;
    return publicCopy;
  },

  findVenueByToken(qrToken: string): { mode: 'production' | 'sandbox'; standee: VenueStandee } | null {
    const clean = qrToken.trim();
    if (!clean) return null;
    for (const mode of [state.activeMode, state.activeMode === 'production' ? 'sandbox' : 'production'] as const) {
      const ws = mode === 'sandbox' ? state.sandbox : state.production;
      const found = ws.venueStandees.find((s) => s.qrToken === clean);
      if (found) {
        const { managerPhone: _hidden, ...publicCopy } = found;
        return { mode, standee: publicCopy };
      }
    }
    return null;
  },

  findVenueByPhone(digits10: string): VenueStandee | null {
    const clean = digits10.replace(/\D/g, '').slice(-10);
    if (clean.length < 10) return null;
    for (const mode of [state.activeMode, state.activeMode === 'production' ? 'sandbox' : 'production'] as const) {
      const ws = mode === 'sandbox' ? state.sandbox : state.production;
      const found = ws.venueStandees.find((s) => (s.managerPhone ?? '').replace(/\D/g, '').slice(-10) === clean);
      if (found) {
        const { managerPhone: _hidden, ...publicCopy } = found;
        return publicCopy;
      }
    }
    return null;
  },

  createExpressSubmission(
    qrToken: string,
    input: {
      pathway: 'human_rescue' | 'biogas_compost';
      title: string;
      storageClass: StorageClass;
      quantityMeals: number;
      weightKg: number;
      packagingIntact: boolean;
      hygieneDeclared: boolean;
      photoDataUrl?: string;
    }
  ):
    | {
        ok: true;
        submission: ExpressRescueSubmission;
        smsConfigured: boolean;
        /** Returned ONLY when live SMS credentials are absent so testing works honestly without fake SMS claims. */
        fallbackOtpCode?: string;
      }
    | { ok: false; status: number; error: string } {
    const cleanToken = qrToken.trim();
    const targetMode = (['production', 'sandbox'] as const).find((m) =>
      (m === 'sandbox' ? state.sandbox : state.production).venueStandees.some((s) => s.qrToken === cleanToken)
    );
    if (!targetMode) {
      return { ok: false, status: 404, error: 'Venue QR standee not found or token has been regenerated.' };
    }
    const ws = targetMode === 'sandbox' ? state.sandbox : state.production;
    const standee = ws.venueStandees.find((s) => s.qrToken === cleanToken)!;
    if (!standee.active) {
      return { ok: false, status: 403, error: 'This venue QR standee is currently paused by Admin.' };
    }

    const smsConfigured = Boolean(
      process.env.SMS_API_KEY?.trim() ||
        (process.env.EXOTEL_SID?.trim() && process.env.EXOTEL_API_KEY?.trim() && process.env.EXOTEL_API_TOKEN?.trim())
    );
    const otpCode = genOtp6();
    const otpHash = crypto.createHash('sha256').update(otpCode).digest('hex');
    const now = new Date().toISOString();
    const submissionId = genId('EXP').toUpperCase();

    const submission: ExpressRescueSubmission = {
      id: submissionId,
      standeeId: standee.id,
      venueName: standee.venueName,
      venueType: standee.venueType,
      pathway: input.pathway,
      title: input.title.trim(),
      storageClass: input.storageClass,
      quantityMeals: Math.max(0, Math.round(input.quantityMeals)),
      weightKg: Math.max(0.5, Number(input.weightKg) || 1),
      packagingIntact: Boolean(input.packagingIntact),
      hygieneDeclared: Boolean(input.hygieneDeclared),
      photoDataUrl: input.photoDataUrl,
      otpStatus: 'Pending Verification',
      smsDeliveryLabel: smsConfigured
        ? `OTP queued via SMS to ${standee.managerPhoneMasked}`
        : `Requires SMS API Key — Fallback Active (${standee.managerPhoneMasked})`,
      attemptsUsed: 0,
      createdAt: now,
    };

    ws.expressSubmissions.unshift(submission);
    ws.expressOtpHashes.push({
      submissionId,
      otpHash,
      expiresAtMs: Date.now() + 10 * 60_000,
    });
    standee.submissionsCount += 1;
    standee.updatedAt = now;
    persist();

    return {
      ok: true,
      submission,
      smsConfigured,
      ...(smsConfigured ? {} : { fallbackOtpCode: otpCode }),
    };
  },

  verifyExpressOtp(
    qrToken: string,
    submissionId: string,
    otpInput: string
  ):
    | { ok: true; submission: ExpressRescueSubmission; batch: V42Batch }
    | { ok: false; status: number; error: string } {
    const cleanToken = qrToken.trim();
    const targetMode = (['production', 'sandbox'] as const).find((m) =>
      (m === 'sandbox' ? state.sandbox : state.production).venueStandees.some((s) => s.qrToken === cleanToken)
    );
    if (!targetMode) {
      return { ok: false, status: 404, error: 'Venue QR standee not found.' };
    }
    const ws = targetMode === 'sandbox' ? state.sandbox : state.production;
    const standee = ws.venueStandees.find((s) => s.qrToken === cleanToken)!;
    const sub = ws.expressSubmissions.find((e) => e.id === submissionId && e.standeeId === standee.id);
    if (!sub) return { ok: false, status: 404, error: 'Submission not found for this venue.' };
    if (sub.otpStatus === 'Verified') {
      const existing = ws.batches.find((b) => b.id === sub.batchId);
      if (existing) return { ok: true, submission: sub, batch: existing };
    }
    if (sub.otpStatus === 'Locked' || sub.attemptsUsed >= 5) {
      sub.otpStatus = 'Locked';
      persist();
      return { ok: false, status: 429, error: 'Too many invalid OTP attempts. Submit a fresh request.' };
    }

    const stored = ws.expressOtpHashes.find((h) => h.submissionId === submissionId);
    if (!stored || stored.expiresAtMs <= Date.now()) {
      return { ok: false, status: 410, error: 'OTP expired (10-minute limit). Please submit again.' };
    }

    const candidateHash = crypto.createHash('sha256').update(otpInput.replace(/\D/g, '')).digest('hex');
    const match =
      candidateHash.length === stored.otpHash.length &&
      crypto.timingSafeEqual(Buffer.from(candidateHash, 'hex'), Buffer.from(stored.otpHash, 'hex'));

    sub.attemptsUsed += 1;
    if (!match) {
      if (sub.attemptsUsed >= 5) sub.otpStatus = 'Locked';
      persist();
      return { ok: false, status: 400, error: `Invalid 6-digit OTP (${5 - sub.attemptsUsed} attempt(s) left).` };
    }

    const now = new Date().toISOString();
    sub.otpStatus = 'Verified';
    sub.verifiedAt = now;
    ws.expressOtpHashes = ws.expressOtpHashes.filter((h) => h.submissionId !== submissionId);

    // Promote directly into the workspace's live 14-state batch queue
    const prevMode = state.activeMode;
    state.activeMode = targetMode;
    const rule = STORAGE_CLASS_RULES[sub.storageClass];
    const batchId = genId('BATCH').toUpperCase();
    const expiresAt = new Date(Date.now() + rule.maxDurationHours * 3_600_000).toISOString();
    const donorSubtype: AccountSubtype =
      standee.venueType === 'Restaurant'
        ? 'restaurant_hotel'
        : standee.venueType === 'Wedding Hall' || standee.venueType === 'Catering Kitchen'
        ? 'food_business_caterer'
        : 'eco_club';
    const meals = sub.pathway === 'human_rescue' ? Math.max(1, sub.quantityMeals) : 0;
    const batch: V42Batch = {
      id: batchId,
      title: `[Express QR] ${sub.title}`,
      donorName: `${standee.venueName}`,
      donorSubtype,
      storageClass: sub.storageClass,
      quantityMeals: meals,
      weightKg: sub.weightKg,
      claimedMeals: 0,
      remainingMeals: meals,
      preparedAt: now,
      expiresAt,
      packagingIntact: sub.packagingIntact,
      hygieneDeclared: sub.hygieneDeclared,
      state: sub.pathway === 'biogas_compost' ? 'Rerouted Biogas-Compost' : 'Listed',
      tier: sub.pathway,
      handoffOtp: genOtp6(),
      qrToken: `ECONOVA-QR-${batchId}`,
      neighborhood: standee.neighborhood,
      lat: 16.5449,
      lng: 81.5212,
      createdAt: now,
      updatedAt: now,
      history: [
        {
          state: 'Awaiting Verification',
          at: sub.createdAt,
          actor: `Venue QR (${standee.venueType})`,
          note: `Zero-login Express Rescue submitted (${rule.label})`,
        },
        {
          state: sub.pathway === 'biogas_compost' ? 'Rerouted Biogas-Compost' : 'Listed',
          at: now,
          actor: `Venue Manager OTP (${standee.managerPhoneMasked})`,
          note: `Instant OTP verified — dispatched to ${sub.pathway === 'biogas_compost' ? 'Tier-3 Biogas' : 'Tier-1 Human Rescue'}`,
        },
      ],
    };
    ws.batches.unshift(batch);
    sub.batchId = batchId;
    state.activeMode = prevMode;
    persist();
    return { ok: true, submission: sub, batch };
  },
};
