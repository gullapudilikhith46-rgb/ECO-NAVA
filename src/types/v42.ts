/**
 * ECONOVA v4.2 Shared Types
 * Strict Zero-Sensor Policy: storage classes are duration-based only (dry, ambient, chilled, frozen).
 */

export type ExtendedLocaleCode = 'en' | 'te' | 'hi' | 'ta' | 'kn';

export type FontSizeOption = 'sm' | 'md' | 'lg' | 'xl';

export type AccountSubtype =
  | 'individual_donor'
  | 'restaurant_hotel'
  | 'supermarket'
  | 'food_business_caterer'
  | 'ngo'
  | 'volunteer_driver'
  | 'biogas_compost_partner'
  | 'animal_feed_partner'
  | 'eco_club'
  | 'corporate_csr_esg'
  | 'admin';

export interface AccountSubtypeMeta {
  id: AccountSubtype;
  label: string;
  baseRole: 'donor' | 'receiver' | 'biogas-operator' | 'admin';
  summary: string;
  requiresVerification?: boolean;
}

export const ACCOUNT_SUBTYPES: AccountSubtypeMeta[] = [
  { id: 'individual_donor', label: 'Individual Donor', baseRole: 'donor', summary: 'Household surplus sharing & streak tracking' },
  { id: 'restaurant_hotel', label: 'Restaurant / Hotel', baseRole: 'donor', summary: 'Shift-end meals, recurring pickups & hygiene pledge' },
  { id: 'supermarket', label: 'Supermarket', baseRole: 'donor', summary: 'Bulk packaged/produce CSV upload & split claims' },
  { id: 'food_business_caterer', label: 'Food Business / Caterer', baseRole: 'donor', summary: 'Event & festival fast-list templates & crate tracking' },
  { id: 'ngo', label: 'NGO Receiver', baseRole: 'receiver', summary: 'Verified rescue claims, Need Requests & handoff OTP', requiresVerification: true },
  { id: 'volunteer_driver', label: 'Volunteer / Driver', baseRole: 'biogas-operator', summary: 'Multi-stop routing & double-blind before/after proof' },
  { id: 'biogas_compost_partner', label: 'Biogas / Compost Partner', baseRole: 'biogas-operator', summary: 'Capacity calendar, methane yields & slurry loop-back' },
  { id: 'animal_feed_partner', label: 'Animal-Feed Partner', baseRole: 'biogas-operator', summary: 'Tier-2 feed diversion intake & yield receipts' },
  { id: 'eco_club', label: 'Eco-Club', baseRole: 'donor', summary: 'Campus drives, utensil exchange & streak digests' },
  { id: 'corporate_csr_esg', label: 'Corporate CSR / ESG', baseRole: 'donor', summary: 'Compliance dossiers, green credits & ESG impact' },
  { id: 'admin', label: 'Administrator', baseRole: 'admin', summary: 'Dual-admin governance, surge mode & Call Center' },
];

export type StorageClass = 'dry' | 'ambient' | 'chilled' | 'frozen';

export interface StorageClassRule {
  id: StorageClass;
  label: string;
  maxDurationHours: number;
  guidance: string;
  autoEscalateAtHoursLeft: number;
}

export const STORAGE_CLASS_RULES: Record<StorageClass, StorageClassRule> = {
  dry: {
    id: 'dry',
    label: 'Dry Goods',
    maxDurationHours: 168,
    guidance: 'Sealed dry packaging, clean moisture-free shelf, intact label & batch date.',
    autoEscalateAtHoursLeft: 12,
  },
  ambient: {
    id: 'ambient',
    label: 'Ambient (Room-Safe)',
    maxDurationHours: 6,
    guidance: 'Covered food-grade container, hygienically handled, FSSAI-style declaration.',
    autoEscalateAtHoursLeft: 1.5,
  },
  chilled: {
    id: 'chilled',
    label: 'Chilled Storage',
    maxDurationHours: 24,
    guidance: 'Kept in dedicated chilled storage cabinet without breakage; duration-tracked only.',
    autoEscalateAtHoursLeft: 3,
  },
  frozen: {
    id: 'frozen',
    label: 'Frozen Storage',
    maxDurationHours: 72,
    guidance: 'Sealed in deep-freeze storage unit; verify pack integrity before handoff.',
    autoEscalateAtHoursLeft: 6,
  },
};

export type RescueState =
  | 'Draft'
  | 'Listed'
  | 'Awaiting Verification'
  | 'Matched'
  | 'Driver Assigned'
  | 'En Route Pickup'
  | 'Picked Up'
  | 'In Transit'
  | 'Delivered'
  | 'Verified'
  | 'Completed'
  | 'Expired'
  | 'Rerouted Animal Feed'
  | 'Rerouted Biogas-Compost'
  | 'Cancelled';

export const RESCUE_STATES: RescueState[] = [
  'Draft',
  'Listed',
  'Awaiting Verification',
  'Matched',
  'Driver Assigned',
  'En Route Pickup',
  'Picked Up',
  'In Transit',
  'Delivered',
  'Verified',
  'Completed',
  'Expired',
  'Rerouted Animal Feed',
  'Rerouted Biogas-Compost',
  'Cancelled',
];

export const VALID_RESCUE_TRANSITIONS: Record<RescueState, RescueState[]> = {
  Draft: ['Listed', 'Awaiting Verification', 'Cancelled'],
  Listed: ['Awaiting Verification', 'Matched', 'Expired', 'Rerouted Animal Feed', 'Rerouted Biogas-Compost', 'Cancelled'],
  'Awaiting Verification': ['Listed', 'Matched', 'Expired', 'Rerouted Biogas-Compost', 'Cancelled'],
  Matched: ['Driver Assigned', 'Expired', 'Rerouted Animal Feed', 'Rerouted Biogas-Compost', 'Cancelled'],
  'Driver Assigned': ['En Route Pickup', 'Matched', 'Cancelled'],
  'En Route Pickup': ['Picked Up', 'Driver Assigned', 'Cancelled'],
  'Picked Up': ['In Transit', 'Rerouted Animal Feed', 'Rerouted Biogas-Compost'],
  'In Transit': ['Delivered', 'Rerouted Animal Feed', 'Rerouted Biogas-Compost'],
  Delivered: ['Verified', 'Completed'],
  Verified: ['Completed'],
  Completed: [],
  Expired: ['Rerouted Animal Feed', 'Rerouted Biogas-Compost', 'Cancelled'],
  'Rerouted Animal Feed': ['Completed'],
  'Rerouted Biogas-Compost': ['Completed'],
  Cancelled: [],
};

export type DiversionTier = 'human_rescue' | 'animal_feed' | 'biogas_compost';

export interface V42Batch {
  id: string;
  title: string;
  donorName: string;
  donorSubtype: AccountSubtype;
  storageClass: StorageClass;
  quantityMeals: number;
  weightKg: number;
  claimedMeals: number;
  remainingMeals: number;
  preparedAt: string;
  expiresAt: string;
  packagingIntact: boolean;
  hygieneDeclared: boolean;
  state: RescueState;
  tier: DiversionTier;
  handoffOtp: string;
  qrToken: string;
  assignedDriver?: string;
  beforeProofNote?: string;
  afterProofNote?: string;
  neighborhood: string;
  lat: number;
  lng: number;
  createdAt: string;
  updatedAt: string;
  history: { state: RescueState; at: string; actor: string; note: string }[];
}

export interface CircularLedgerEntry {
  id: string;
  batchId?: string;
  title: string;
  tier: DiversionTier;
  weightKg: number;
  mealsCount: number;
  feedKg: number;
  biogasM3: number;
  compostKg: number;
  co2OffsetKg: number;
  greenCreditsEarned: number;
  sourceOrg: string;
  destinationOrg: string;
  recordedAt: string;
}

export interface GreenCreditEntry {
  id: string;
  orgName: string;
  reason: string;
  deltaCredits: number;
  tier: DiversionTier;
  createdAt: string;
}

export interface ReusableCrate {
  id: string;
  qrCode: string;
  holderName: string;
  depositInr: number;
  status: 'Issued' | 'Returned' | 'Damaged';
  issuedAt: string;
  returnedAt?: string;
}

export interface EventTemplate {
  id: string;
  name: string;
  eventType: string;
  defaultMeals: number;
  storageClass: StorageClass;
  notes: string;
  createdAt: string;
}

export interface NgoNeedRequest {
  id: string;
  ngoName: string;
  mealsNeeded: number;
  preferredStorage: StorageClass;
  neighborhood: string;
  urgency: 'Normal' | 'High' | 'Urgent';
  verified: boolean;
  status: 'Open' | 'Matched' | 'Fulfilled';
  createdAt: string;
}

export interface PartnerCapacitySlot {
  id: string;
  partnerName: string;
  partnerType: 'biogas_compost_partner' | 'animal_feed_partner';
  date: string;
  capacityKg: number;
  bookedKg: number;
  slotLabel: string;
}

export interface RecurringPickup {
  id: string;
  businessName: string;
  scheduleLabel: string;
  estimatedKg: number;
  tier: 'animal_feed' | 'biogas_compost';
  active: boolean;
  createdAt: string;
}

export interface CompostPreOrder {
  id: string;
  buyerName: string;
  productType: 'Compost' | 'Organic Slurry';
  quantityKg: number;
  status: 'Pre-Ordered' | 'Ready' | 'Delivered';
  createdAt: string;
}

export interface PackagingExchangeItem {
  id: string;
  ownerName: string;
  itemName: string;
  quantity: number;
  kind: 'Offer' | 'Request';
  status: 'Open' | 'Claimed';
  createdAt: string;
}

export interface CommunityHubPin {
  id: string;
  name: string;
  hubType: 'Community Drop-off' | 'Community Fridge Cabinet' | 'Eco-Club Point' | 'Biogas Drop Point';
  neighborhood: string;
  hours: string;
  lat: number;
  lng: number;
  verified: boolean;
}

export interface DualAdminApproval {
  id: string;
  actionType: 'ngo_verification_override' | 'surge_override' | 'partner_suspension' | 'bulk_archive';
  summary: string;
  requestedBy: string;
  approvals: { adminId: string; approvedAt: string }[];
  status: 'Pending' | 'Approved' | 'Rejected';
  createdAt: string;
}

export interface VoiceCallRecordV42 {
  id: string;
  channel: 'browser-fallback' | 'exotel-pstn' | 'whatsapp-voice-note' | 'offline-pwa-note';
  language: ExtendedLocaleCode;
  direction: 'inbound' | 'outbound';
  status: 'Connected' | 'Muted' | 'Completed' | 'Dropped' | 'Queued';
  durationSec: number;
  dtmfDigits: string[];
  transcriptPreview: string;
  accuracyRating?: number;
  errorNote?: string;
  createdAt: string;
}

export interface VoiceDraftListing {
  id: string;
  sourceChannel: 'voice-call' | 'whatsapp-voice-note';
  language: ExtendedLocaleCode;
  rawTranscript: string;
  parsedTitle: string;
  parsedMeals: number;
  parsedStorageClass: StorageClass;
  parsedLocation: string;
  status: 'Needs Human Review' | 'Approved to Listed' | 'Rejected';
  createdAt: string;
}

export interface VoiceCallbackTicket {
  id: string;
  callerLabel: string;
  language: ExtendedLocaleCode;
  reason: 'Dropped Call' | 'Missed Pickup Reminder' | 'Language Escalation' | 'Offline Delivery Note';
  status: 'Queued' | 'Resolved';
  createdAt: string;
}

export interface V42HealthReport {
  timestamp: string;
  mode: 'production' | 'sandbox';
  storageOk: boolean;
  firestoreConfigPresent: boolean;
  integrations: {
    id: string;
    name: string;
    configured: boolean;
    statusLabel: string;
    note: string;
  }[];
  summaryCounts: {
    batches: number;
    ledgerEntries: number;
    greenCredits: number;
    pendingApprovals: number;
    voiceCalls: number;
    voiceDraftsPending: number;
    callbacksQueued: number;
  };
}

export type VenueType =
  | 'College Mess'
  | 'Hostel'
  | 'Restaurant'
  | 'Wedding Hall'
  | 'Catering Kitchen'
  | 'Community Hall';

export interface VenueStandee {
  id: string;
  qrToken: string;
  venueName: string;
  venueType: VenueType;
  pickupAddress: string;
  neighborhood: string;
  managerName: string;
  managerPhoneMasked: string;
  /** Stored only server-side on disk; omitted from public GET /api/v42/express/:token */
  managerPhone?: string;
  defaultStorageClass: StorageClass;
  active: boolean;
  submissionsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ExpressRescueSubmission {
  id: string;
  standeeId: string;
  venueName: string;
  venueType: VenueType;
  pathway: 'human_rescue' | 'biogas_compost';
  title: string;
  storageClass: StorageClass;
  quantityMeals: number;
  weightKg: number;
  packagingIntact: boolean;
  hygieneDeclared: boolean;
  photoDataUrl?: string;
  otpStatus: 'Pending Verification' | 'Verified' | 'Locked';
  smsDeliveryLabel: string;
  attemptsUsed: number;
  batchId?: string;
  createdAt: string;
  verifiedAt?: string;
}

export interface V42Snapshot {
  mode: 'production' | 'sandbox';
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
  totals: {
    mealsRescued: number;
    animalFeedKg: number;
    biogasM3: number;
    compostKg: number;
    co2OffsetKg: number;
    greenCreditsBalance: number;
    streakDays: number;
  };
}
