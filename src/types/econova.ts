export type NavTab =
  | 'overview'
  | 'food-donation'
  | 'demand-forecast'
  | 'waste-to-biogas'
  | 'tracking-map'
  | 'donation-records'
  | 'ai-hub'
  | 'waste-scanner'
  | 'smart-booking'
  | 'ecopoints'
  | 'driver-dashboard'
  | 'admin-dashboard'
  | 'impact-calculator'
  | 'complaints'
  | 'intelligence-center'
  | 'next-gen-hub'
  | 'ngo-portal'
  | 'v42-hub';

export type UserRole = 'donor' | 'receiver' | 'biogas-operator' | 'admin';

export type AuthView = 'login' | 'register' | 'forgot-password' | 'reset-password';

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  organization?: string;
  disabled: boolean;
  createdAt: string;
  lastLoginAt?: string;
}

export type FoodCategory =
  | 'cooked-meals'
  | 'baked-goods'
  | 'fresh-produce'
  | 'packaged-items';

export type DonationStatus = 'Listed' | 'Matched' | 'Picked Up' | 'Delivered';

export type ReceiverType = 'NGO' | 'Orphanage' | 'Community Kitchen';

export type QuantityUnit = 'meals' | 'kg';

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface UploadedPhoto {
  id: string;
  url: string;
  caption?: string;
  uploadedAt: string;
  sizeBytes: number;
  mimeType: string;
}

export interface FoodSafetyRule {
  category: FoodCategory;
  label: string;
  maxSafeHours: number;
  storageRule: string;
  checklist: [string, string, string];
  defaultUnit: QuantityUnit;
  mealsPerKg: number;
  kgPerMeal: number;
}

export type MealAllocationStatus = 'Allocated' | 'Picked Up' | 'Delivered' | 'Cancelled';

export interface MealAllocation {
  id: string;
  listingId: string;
  receiverId: string;
  receiverName: string;
  receiverType: ReceiverType;
  requestedMeals: number;
  allocatedMeals: number;
  scheduledPickupTime: string;
  idempotencyKey?: string;
  createdByUid?: string;
  notes?: string;
  status: MealAllocationStatus;
  createdAt: string;
  updatedAt: string;
}

export interface FoodListing {
  id: string;
  trackingId?: string;
  donorName: string;
  donorType: 'Bakery' | 'Restaurant' | 'Supermarket' | 'Catering Kitchen';
  title: string;
  category: FoodCategory;
  quantityValue: number;
  quantityUnit: QuantityUnit;
  estimatedMeals: number;
  estimatedWeightKg: number;
  allocatedMeals?: number;
  remainingMeals?: number;
  allocations?: MealAllocation[];
  location: string;
  neighborhood: string;
  distanceKm: number;
  coords?: GeoPoint;
  preparedHoursAgo: number;
  maxSafeHours: number;
  createdAtMs: number;
  expiresAtMs: number;
  pickupWindow: string;
  checklistVerified: boolean;
  status: DonationStatus;
  otpCode?: string;
  matchedReceiverId?: string;
  matchedReceiverName?: string;
  matchedReceiverType?: ReceiverType;
  scheduledPickupTime?: string;
  notes?: string;
  photos?: UploadedPhoto[];
}

export interface ReceiverOrg {
  id: string;
  name: string;
  type: ReceiverType;
  neighborhood: string;
  distanceKm: number;
  coords?: GeoPoint;
  dailyCapacityMeals: number;
  verified: boolean;
  preferredCategories: FoodCategory[];
  contactPerson: string;
}

export type PathwayLabel = 'Food Donation' | 'Waste-to-Biogas';

export interface DonationRecord {
  id: string;
  trackingId?: string;
  date: string;
  pathway: PathwayLabel;
  itemOrWasteType: string;
  quantityLabel: string;
  donorOrGenerator: string;
  recipientOrFacility: string;
  status: 'Delivered' | 'Biogas Verified';
  mealsCount: number;
  wasteKg: number;
  biogasM3: number;
  co2OffsetKg: number;
  complianceSummary: string;
  sourceTraceId?: string;
  photos?: UploadedPhoto[];
}

export interface SurplusForecastItem {
  id: string;
  businessName: string;
  itemName: string;
  category: FoodCategory;
  avgDailyPrepared: number;
  avgDailySold: number;
  predictedSurplusQty: number;
  unit: QuantityUnit;
  estimatedMeals: number;
  riskLevel: 'High' | 'Moderate' | 'Low';
  confidencePct: number;
  confidenceNote: string;
  peakLeftoverDays: string;
  suggestedPickupWindow: string;
  weeklyPrepared: number[];
  weeklySold: number[];
}

export type WasteType =
  | 'Vegetable Peels & Trimmings'
  | 'Expired Cooked Food'
  | 'Bakery Waste'
  | 'Mixed Organic';

export type BiogasStatus =
  | 'Collection Scheduled'
  | 'Collected'
  | 'Processing'
  | 'Biogas Verified';

export interface BiogasFacility {
  id: string;
  name: string;
  neighborhood: string;
  distanceKm: number;
  coords?: GeoPoint;
  acceptedWasteTypes: WasteType[];
  dailyCapacityKg: number;
  availableCapacityKg: number;
  conversionRateModifier: number;
  authorizationCode: string;
}

export interface WastePickupRequest {
  id: string;
  trackingId?: string;
  businessName: string;
  businessType: string;
  wasteType: WasteType;
  weightKg: number;
  pickupLocation: string;
  coords?: GeoPoint;
  pickupSlot: string;
  pickupDate: string;
  facilityId: string;
  facilityName: string;
  status: BiogasStatus;
  estimatedBiogasM3: number;
  verifiedBiogasM3: number;
  electricityKwh: number;
  co2OffsetKg: number;
  notes?: string;
  sourceListingId?: string;
  sourceItemTitle?: string;
  photos?: UploadedPhoto[];
}

export interface BiogasMonthlyMetric {
  month: string;
  wasteDivertedKg: number;
  biogasGeneratedM3: number;
  electricityKwhEquiv: number;
}

export type TrackingStatus =
  | 'Pending / Logged'
  | 'Confirmed / Assigned'
  | 'In Transit / Picked Up'
  | 'Completed / Delivered'
  | 'Cancelled / Rerouted';

export interface TrackingTimelineEvent {
  id: string;
  status: TrackingStatus;
  timestamp: string;
  location: string;
  note: string;
  updatedByRole?: string;
  photos?: UploadedPhoto[];
}

export interface TrackingItem {
  trackingId: string;
  pathway: PathwayLabel;
  linkedEntityId: string;
  title: string;
  quantityLabel: string;
  donorOrGenerator: string;
  destinationName: string;
  originLabel: string;
  destinationLabel: string;
  originCoords: GeoPoint;
  destCoords: GeoPoint;
  currentCoords: GeoPoint;
  status: TrackingStatus;
  otpCode?: string;
  urgencyLabel: string;
  urgencyRank: number;
  estimatedWindow: string;
  createdAt: string;
  updatedAt: string;
  photos: UploadedPhoto[];
  timeline: TrackingTimelineEvent[];
}

export type LocaleCode = 'en' | 'te';

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  targetId: string;
  pathway: PathwayLabel | 'System';
  note: string;
  coords?: GeoPoint;
  createdAt: string;
}

export interface PendingOfflineAction {
  id: string;
  kind: 'create-listing' | 'claim-listing' | 'advance-listing' | 'create-waste' | 'advance-waste' | 'update-tracking';
  label: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export type DistanceRadiusKm = 5 | 2 | 0.5 | 0.2;

export interface DistanceNotification {
  id: string;
  trackingId: string;
  linkedEntityId: string;
  pathway: PathwayLabel;
  title: string;
  message: string;
  distanceKm: number;
  thresholdKm: DistanceRadiusKm;
  severity: 'info' | 'proximity' | 'arrived' | 'urgent';
  createdAt: string;
  read: boolean;
  dismissed: boolean;
  snoozedUntilMs?: number;
  coords: GeoPoint;
}

export interface NotificationPreferences {
  radiusKm: DistanceRadiusKm;
  soundEnabled: boolean;
  browserAlertsEnabled: boolean;
  quietHoursEnabled: boolean;
  quietStartHour: number;
  quietEndHour: number;
}

export interface GroundedSourceLink {
  url: string;
  title?: string;
}

export interface GroundedPlaceCitation {
  name?: string;
  url: string;
  reviewSnippets?: string[];
}

export interface GroundedAdvisorResponse {
  mode: 'search' | 'maps';
  answerText: string;
  sources: GroundedSourceLink[];
  places: GroundedPlaceCitation[];
  model: string;
}

export interface DecisionTriageResponse {
  model: string;
  eligibleForHumanConsumption: {
    probabilityYes: number;
    confidence: number;
    passed: boolean;
  };
  recommendedPathway: {
    choice: string;
    confidence: number;
    probabilities: Record<string, number>;
  };
  urgencyScore: {
    score: number;
    normalized: number;
    confidence: number;
    topLabel: string;
    legend: Record<string, string>;
    probabilities: Record<string, number>;
  };
  totalOutputTokens: number;
}

export interface LiveVoicePreset {
  id: string;
  displayName: string;
  gender?: string;
  languageCode?: string;
  description?: string;
}

export interface EcoNovaChatMessage {
  id?: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt?: string;
}

export interface PhotoAnalysisResponse {
  suggestedCategory: FoodCategory | 'organic-waste';
  suggestedWasteType?: WasteType;
  suggestedTitle: string;
  recommendedPathway: PathwayLabel;
  conditionNotes: string;
  packagingObserved: string;
  estimatedQuantityHint: string;
  confidencePct: number;
  disclaimer: string;
  model: string;
}

export interface SmartRecommendationResponse {
  headline: string;
  recommendation: string;
  bestMatchName: string;
  bestMatchType: 'NGO / Receiver' | 'Biogas Facility' | 'Volunteer Pickup';
  pickupOrderAdvice: string;
  fallbackEscalation: string;
  urgencyLevel: 'Critical' | 'High' | 'Moderate' | 'Low';
  disclaimer: string;
  model: string;
}

export interface ImpactSummaryResponse {
  scope: 'dashboard' | 'tracking';
  headline: string;
  summary: string;
  highlights: string[];
  delaysOrRisks: string[];
  suggestedActions: string[];
  model: string;
}

export interface SmartSearchFilterResponse {
  pathway: 'all' | PathwayLabel;
  status: 'all' | TrackingStatus;
  maxDistanceKm: number | null;
  searchQuery: string;
  sortBy: 'urgency' | 'newest';
  interpretation: string;
  model: string;
}

export type WasteRecognitionCategory =
  | 'Biodegradable'
  | 'Non-biodegradable'
  | 'Recyclable'
  | 'Plastic'
  | 'Paper'
  | 'Glass'
  | 'Metal'
  | 'Food waste'
  | 'Hazardous waste';

export interface WasteScanRecord {
  id: string;
  userId: string;
  userName: string;
  photoUrl?: string;
  detectedCategory: WasteRecognitionCategory;
  secondaryCategories: WasteRecognitionCategory[];
  confidenceScore: number;
  isUnclearImage: boolean;
  unclearReason?: string;
  itemName: string;
  collectionCategory: string;
  handlingType: 'Recyclable' | 'Compostable' | 'Special Handling' | 'Biogas / Organic';
  disposalInstructions: string[];
  segregationTip: string;
  suggestedEcoNovaPathway: 'Food Donation' | 'Waste-to-Biogas' | 'Recycling Pickup' | 'Hazardous Disposal';
  disclaimer: string;
  model: string;
  createdAt: string;
}

export type WasteBookingStatus =
  | 'Pending'
  | 'Confirmed'
  | 'Assigned'
  | 'In Progress'
  | 'Completed'
  | 'Cancelled';

export type CollectionTrackingStage =
  | 'Request received'
  | 'Driver assigned'
  | 'Driver on the way'
  | 'Driver arrived'
  | 'Waste collected'
  | 'Collection completed';

export interface BookingStatusEvent {
  stage: CollectionTrackingStage;
  status: WasteBookingStatus;
  timestamp: string;
  note: string;
}

export interface WasteBooking {
  id: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  wasteCategory: WasteRecognitionCategory;
  estimatedQtyKg: number;
  actualQuantityKg?: number;
  segregated: boolean;
  pickupAddress: string;
  serviceArea: string;
  pickupCoords?: GeoPoint;
  pickupDate: string; // YYYY-MM-DD
  timeSlot: string;
  notes?: string;
  scanId?: string;
  photos: UploadedPhoto[];
  beforePhotos: UploadedPhoto[];
  afterPhotos: UploadedPhoto[];
  status: WasteBookingStatus;
  trackingStage: CollectionTrackingStage;
  assignedDriverId?: string;
  assignedDriverName?: string;
  assignedDriverPhone?: string;
  assignedVehicleNumber?: string;
  driverLiveCoords?: GeoPoint;
  driverLocationUpdatedAt?: string;
  driverLocationSharing: boolean;
  pointsAwarded: boolean;
  pointsAmount: number;
  voiceConfirmationStatus?: 'not-called' | 'queued' | 'confirmed' | 'reschedule-requested' | 'declined' | 'opted-out' | 'provider-unconfigured';
  lastVoiceCallId?: string;
  statusHistory: BookingStatusEvent[];
  createdAt: string;
  updatedAt: string;
}

export type DriverStatus =
  | 'Available'
  | 'Assigned'
  | 'On the way'
  | 'Collecting'
  | 'Completed'
  | 'Offline';

export interface DriverProfile {
  id: string;
  userId?: string;
  fullName: string;
  phone: string;
  email?: string;
  vehicleNumber: string;
  vehicleType: string;
  zone: string;
  active: boolean;
  status: DriverStatus;
  lastLocation?: GeoPoint;
  lastLocationAt?: string;
  lastAccuracyMeters?: number;
  locationSharingActive: boolean;
  totalCompleted: number;
  createdAt: string;
}

export interface PointTransaction {
  id: string;
  userId: string;
  userName: string;
  bookingId: string;
  wasteCategory: WasteRecognitionCategory;
  verifiedKg: number;
  points: number;
  reason: string;
  flaggedSuspicious: boolean;
  createdAt: string;
}

export interface BadgeThreshold {
  id: string;
  label: string;
  minPoints: number;
  description: string;
  unlocked?: boolean;
}

export interface RewardRules {
  pointsPerKg: number;
  segregationBonusPoints: number;
  recyclableBonusPoints: number;
  minKgForBonus: number;
  maxDailyBookingsPerUser: number;
  badgeThresholds: BadgeThreshold[];
}

export type ComplaintStatus =
  | 'Submitted'
  | 'Under Review'
  | 'In Progress'
  | 'Resolved'
  | 'Closed';

export type ComplaintPriority = 'Low' | 'Normal' | 'High' | 'Urgent';

export interface ComplaintRecord {
  id: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  bookingId?: string;
  category: string;
  description: string;
  photos: UploadedPhoto[];
  priority: ComplaintPriority;
  status: ComplaintStatus;
  assignedStaff?: string;
  adminResponse?: string;
  rating?: number;
  ratingFeedback?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformNotification {
  id: string;
  userId: string;
  type: 'booking' | 'tracking' | 'driver' | 'points' | 'complaint' | 'announcement' | 'admin';
  title: string;
  message: string;
  referenceId?: string;
  read: boolean;
  createdAt: string;
}

export interface NotificationPreferencesServer {
  inApp: boolean;
  email: boolean;
  sms: boolean;
  announcements: boolean;
  phone: string;
}

export interface ServiceArea {
  id: string;
  name: string;
  pincode: string;
  active: boolean;
  dailySlotCapacity: number;
}

export interface PlatformAnnouncement {
  id: string;
  title: string;
  message: string;
  authorName: string;
  createdAt: string;
}

export interface ImpactAnalyticsResponse {
  measured: {
    totalCollections: number;
    completedCollections: number;
    pendingCollections: number;
    cancelledCollections: number;
    totalWasteKg: number;
    totalWasteTonnes: number;
    recyclableKg: number;
    biodegradableKg: number;
    foodWasteKg: number;
    hazardousKg: number;
    divertedFromLandfillKg: number;
    recyclingPct: number;
    participantsCount: number;
  };
  estimated: {
    estimatedCo2eSavedKg: number;
    note: string;
  };
  byCategory: { category: string; kg: number }[];
  monthlyTrends: { month: string; measuredKg: number; collections: number }[];
}

export type VoiceLanguage = 'en' | 'te' | 'hi' | 'ta' | 'kn';

export type VoiceCallType =
  | 'booking-confirmation'
  | 'appointment-reminder'
  | 'driver-approaching'
  | 'missed-pickup'
  | 'satisfaction-survey'
  | 'reschedule-followup'
  | 'admin-test';

export type VoiceCallStatus =
  | 'queued'
  | 'ringing'
  | 'in-progress'
  | 'completed'
  | 'missed'
  | 'failed'
  | 'cancelled'
  | 'opted-out'
  | 'blocked-unconfigured';

export interface VoiceCallingScheduleConfig {
  enabled: boolean;
  allowedWindowStartIst: string;
  allowedWindowEndIst: string;
  reminderLeadMinutes: number;
  missedPickupGraceMinutes: number;
  surveyDelayMinutes: number;
  rescheduleFollowupDelayMinutes: number;
  pollIntervalSeconds: number;
  maxRetries: number;
  retryDelayMinutes: number;
  updatedAt?: string;
}

export interface VoiceSchedulerRunSummary {
  dispatched: number;
  deferred: number;
  remindersScheduled: number;
  missedScheduled: number;
  cancelledStale: number;
  skippedUnconfigured: number;
  skippedOptedOut: number;
  retried: number;
  failed: number;
}

export interface VoiceSchedulerStatus {
  running: boolean;
  currentlyWithinAllowedWindow: boolean;
  currentIstTime: string;
  nextAllowedWindowStartIso: string;
  pendingDueCount: number;
  scheduledFutureCount: number;
  lastRunAt?: string;
  lastRunSummary?: VoiceSchedulerRunSummary;
}

export type VoiceCustomerIntent =
  | 'confirm'
  | 'reschedule'
  | 'cancel'
  | 'inquiry'
  | 'opt-out'
  | 'human-handoff'
  | 'survey-response'
  | 'language-switch'
  | 'unclear'
  | 'other';

export interface VoiceConsentPreferences {
  userId: string;
  preferredLanguage: VoiceLanguage;
  phone: string;
  voiceCallConsent: boolean;
  consentUpdatedAt?: string;
  optedOut: boolean;
  optedOutAt?: string;
  allowBookingConfirmation: boolean;
  allowReminders: boolean;
  allowDriverAlerts: boolean;
  allowSurveys: boolean;
  allowCallRecording: boolean;
}

export interface VoiceTranscriptTurn {
  id: string;
  speaker: 'ai' | 'customer' | 'system';
  text: string;
  language: VoiceLanguage;
  detectedLanguage?: VoiceLanguage;
  switchedLanguage?: boolean;
  unclearSpeech?: boolean;
  intent?: VoiceCustomerIntent;
  intentConfirmed?: boolean;
  timestamp: string;
}

export interface VoiceCallRecord {
  id: string;
  provider: 'exotel';
  providerCallSid?: string;
  userId: string;
  customerName: string;
  phoneMasked: string;
  phoneLast4: string;
  bookingId?: string;
  callType: VoiceCallType;
  language: VoiceLanguage;
  languageHistory?: VoiceLanguage[];
  status: VoiceCallStatus;
  statusDetail?: string;
  scheduledFor?: string;
  autoScheduled?: boolean;
  scheduleReason?: string;
  retryCount?: number;
  cancelledAt?: string;
  startedAt?: string;
  endedAt?: string;
  durationSec: number;
  customerResponse?: string;
  originalCustomerResponses?: string[];
  detectedIntent?: VoiceCustomerIntent;
  intentConfirmed?: boolean;
  consecutiveUnclearCount?: number;
  surveyRating?: number;
  escalatedToHuman: boolean;
  recordingAllowed: boolean;
  recordingUrl?: string;
  transcript: VoiceTranscriptTurn[];
  aiSummary?: string;
  aiSummaryEnglish?: string;
  aiSummaryOriginal?: string;
  aiActionItems?: string[];
  disclosurePlayed: boolean;
  dltEntityIdConfigured: boolean;
  isTestCall: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface VoiceCallStats {
  totalCalls: number;
  successfulCalls: number;
  missedCalls: number;
  failedCalls: number;
  scheduledCalls: number;
  optedOutOrBlockedCalls: number;
  escalatedCalls: number;
  totalDurationSec: number;
  avgDurationSec: number;
}

export interface VoiceProviderStatus {
  exotelConfigured: boolean;
  geminiVoiceConfigured: boolean;
  webhookSecretConfigured: boolean;
  dltEntityIdConfigured: boolean;
  recordingEnabled: boolean;
  allowedCallingWindowIst: string;
  supportedLanguages: { code: VoiceLanguage; label: string; nativeLabel: string }[];
  complianceNotice: string;
  scheduleConfig?: VoiceCallingScheduleConfig;
  scheduler?: VoiceSchedulerStatus;
}

// =========================================================================
// EcoNova AI Intelligence Center (Reasoning, Math Lab, Tests & Decisions)
// =========================================================================

export type ReasoningCategory =
  | 'arithmetic'
  | 'percentage-ratio'
  | 'average-finance'
  | 'time-work-speed'
  | 'geometry-statistics'
  | 'probability'
  | 'number-series'
  | 'logical-reasoning'
  | 'puzzle-riddle'
  | 'coding-logic'
  | 'visual-problem'
  | 'general-problem';

export type ReasoningDifficulty = 'Beginner' | 'Intermediate' | 'Advanced' | 'Expert';

export type PracticeQuestionType =
  | 'mcq'
  | 'true-false'
  | 'fill-blank'
  | 'short-answer'
  | 'puzzle'
  | 'math-problem';

export interface StructuredSolution {
  question: string;
  category: ReasoningCategory;
  given: string[];
  required: string;
  method: string;
  steps: string[];
  finalAnswer: string;
  verification: string;
  learningTip: string;
  ambiguityNote?: string;
  alternativeAnswer?: string;
  engine: 'deterministic' | 'gemini-ai' | 'hybrid-verified';
  model?: string;
  language: VoiceLanguage;
  codeBlock?: {
    language: string;
    code: string;
    complexity?: string;
    sampleInput?: string;
    sampleOutput?: string;
  };
}

export interface SolvedQuestionRecord {
  id: string;
  userId: string;
  userName: string;
  question: string;
  category: ReasoningCategory;
  language: VoiceLanguage;
  hasImage: boolean;
  solution: StructuredSolution;
  saved: boolean;
  createdAt: string;
}

export interface GeneratedQuestionItem {
  id: string;
  subject: string;
  topic: string;
  difficulty: ReasoningDifficulty;
  type: PracticeQuestionType;
  prompt: string;
  options?: string[];
  correctAnswer: string;
  explanation: string;
  hint?: string;
  createdByUserId: string;
  createdAt: string;
}

export interface PublicMockTestQuestion {
  id: string;
  subject: string;
  topic: string;
  difficulty: ReasoningDifficulty;
  type: PracticeQuestionType;
  prompt: string;
  options?: string[];
  hint?: string;
}

export interface MockTest {
  id: string;
  title: string;
  subject: string;
  topic: string;
  difficulty: ReasoningDifficulty;
  durationMinutes: number;
  questionIds: string[];
  createdByUserId: string;
  createdAt: string;
}

export interface TestAnswerSubmission {
  questionId: string;
  answer: string;
  markedForReview?: boolean;
}

export interface TestAttemptQuestionResult {
  questionId: string;
  topic: string;
  prompt: string;
  type: PracticeQuestionType;
  userAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  explanation: string;
}

export interface TestAttempt {
  id: string;
  testId: string;
  testTitle: string;
  userId: string;
  userName: string;
  totalQuestions: number;
  correctCount: number;
  scorePct: number;
  timeTakenSec: number;
  results: TestAttemptQuestionResult[];
  topicAccuracy: { topic: string; correct: number; total: number; accuracyPct: number }[];
  improvementTips: string[];
  submittedAt: string;
}

export interface ReasoningFeedbackRecord {
  id: string;
  userId: string;
  userName: string;
  solvedQuestionId?: string;
  questionText: string;
  reportedIssue: string;
  status: 'open' | 'reviewed' | 'resolved';
  adminNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReasoningDashboardStats {
  totalSolved: number;
  savedCount: number;
  testsTaken: number;
  averageAccuracyPct: number;
  recentQuestions: SolvedQuestionRecord[];
  savedQuestions: SolvedQuestionRecord[];
  weakTopics: { topic: string; accuracyPct: number; attempts: number }[];
  categoryBreakdown: { category: ReasoningCategory; count: number }[];
  testHistory: TestAttempt[];
}

export type OperationalDecisionType =
  | 'slot-availability'
  | 'driver-assignment'
  | 'route-optimization'
  | 'missed-pickups'
  | 'suspicious-activity'
  | 'complaint-analysis';

export interface OperationalDecisionResult {
  type: OperationalDecisionType;
  generatedAt: string;
  summary: string;
  dataSource: string;
  items: Record<string, unknown>[];
  recommendations: string[];
}

// =========================================================================
// EcoNova Next-Generation Smart Ecosystem
// =========================================================================

export type SmartBinStatus = 'awaiting-data' | 'normal' | 'warning' | 'overflow';

export interface SmartBinTelemetry {
  timestamp: string;
  fillPct: number;
  weightKg?: number;
  batteryPct?: number;
  sourceDeviceId: string;
}

export interface SmartBin {
  id: string;
  label: string;
  locationName: string;
  serviceArea: string;
  coords?: GeoPoint;
  wasteStream: WasteRecognitionCategory;
  capacityLiters: number;
  overflowThresholdPct: number;
  status: SmartBinStatus;
  lastTelemetry?: SmartBinTelemetry;
  recentReadings: SmartBinTelemetry[];
  createdAt: string;
  updatedAt: string;
}

export interface CorporateLocation {
  id: string;
  name: string;
  address: string;
  serviceArea: string;
  contactName: string;
  contactPhone: string;
}

export interface CorporateAccount {
  id: string;
  companyName: string;
  industry: string;
  contactEmail: string;
  contactPhone: string;
  ownerUserId: string;
  estimatedMonthlyKg: number;
  locations: CorporateLocation[];
  verified: boolean;
  createdAt: string;
}

export interface RecyclingPartner {
  id: string;
  name: string;
  acceptedCategories: WasteRecognitionCategory[];
  serviceArea: string;
  contactEmail: string;
  contactPhone: string;
  authorizationRef: string;
  verified: boolean;
  createdAt: string;
}

export interface DigitalCertificate {
  id: string;
  certificateNumber: string;
  bookingId: string;
  issuedToName: string;
  issuedToUserId: string;
  partnerName: string;
  wasteCategory: WasteRecognitionCategory;
  verifiedKg: number;
  pickupDate: string;
  serviceArea: string;
  issuedAt: string;
  verificationHash: string;
}

export type DumpingReportStatus = 'Reported' | 'Under Investigation' | 'Cleaned Up';

export interface IllegalDumpingReport {
  id: string;
  reporterUserId: string;
  reporterName: string;
  title: string;
  description: string;
  locationLabel: string;
  serviceArea: string;
  coords?: GeoPoint;
  severity: 'Low' | 'Medium' | 'High';
  photos: UploadedPhoto[];
  status: DumpingReportStatus;
  adminNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StaffAttendanceLog {
  id: string;
  userId: string;
  staffName: string;
  role: string;
  action: 'clock-in' | 'clock-out';
  note?: string;
  coords?: GeoPoint;
  timestamp: string;
}

export interface VehicleMaintenanceLog {
  id: string;
  vehicleNumber: string;
  driverName: string;
  loggedByUserId: string;
  odometerKm: number;
  serviceType: string;
  notes?: string;
  nextServiceKm: number;
  nextServiceDate: string;
  predictiveFlag: 'ok' | 'due-soon' | 'overdue';
  predictiveMessage: string;
  createdAt: string;
}

export interface ServicePricingPlan {
  id: string;
  name: string;
  audience: 'household' | 'business' | 'bulk-corporate';
  priceInrMonthly: number;
  includedPickupsPerMonth: number;
  features: string[];
  active: boolean;
  updatedAt: string;
}

export interface CustomerSubscription {
  id: string;
  userId: string;
  userName: string;
  planId: string;
  planName: string;
  priceInrMonthly: number;
  paymentStatus: 'pending-gateway-config' | 'requested';
  note: string;
  createdAt: string;
}

export interface ReferralRecord {
  userId: string;
  referralCode: string;
  referredUserIds: string[];
  bonusPointsEarned: number;
  createdAt: string;
}

export interface CommunityCampaign {
  id: string;
  title: string;
  description: string;
  serviceArea: string;
  targetKg: number;
  startDate: string;
  endDate: string;
  rewardPoints: number;
  participantIds: string[];
  createdByUserId: string;
  createdAt: string;
}

export interface NextGenDashboardSnapshot {
  bins: SmartBin[];
  iotKeyConfigured: boolean;
  corporateAccounts: CorporateAccount[];
  recyclingPartners: RecyclingPartner[];
  certificates: DigitalCertificate[];
  dumpingReports: IllegalDumpingReport[];
  attendanceLogs: StaffAttendanceLog[];
  maintenanceLogs: VehicleMaintenanceLog[];
  pricingPlans: ServicePricingPlan[];
  subscriptions: CustomerSubscription[];
  paymentGatewayConfigured: boolean;
  referral: ReferralRecord | null;
  campaigns: CommunityCampaign[];
}

// =========================================================================
// EcoNova NGO Receiver Portal
// =========================================================================

export type NgoVerificationStatus =
  | 'Pending verification'
  | 'Under review'
  | 'Verified'
  | 'Rejected'
  | 'Suspended';

export type NgoStaffRole =
  | 'NGO Owner'
  | 'NGO Administrator'
  | 'Donation Coordinator'
  | 'Pickup Coordinator'
  | 'Distribution Manager'
  | 'Read-only Staff';

export type NgoDocumentType =
  | 'registration-certificate'
  | 'identity-authorization'
  | 'food-safety-license'
  | 'address-proof'
  | 'additional';

export interface NgoDocument {
  id: string;
  ngoId: string;
  type: NgoDocumentType;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  status: 'Submitted' | 'Verified' | 'Rejected';
  reviewNote?: string;
  uploadedAt: string;
}

export interface NgoServiceAreaRecord {
  id: string;
  ngoId: string;
  areaName: string;
  postalCode?: string;
  city: string;
  active: boolean;
  createdAt: string;
}

export interface NgoProfile {
  id: string;
  ownerUserId: string;
  organizationName: string;
  registrationNumber: string;
  organizationType: ReceiverType;
  contactPerson: string;
  officialEmail: string;
  phone: string;
  address: string;
  city: string;
  district: string;
  state: string;
  postalCode: string;
  operatingAreas: string[];
  description: string;
  dailyMealCapacity: number;
  storageFacilities: string;
  transportationFacilities: string;
  authorizedRepresentative: string;
  emailVerified: boolean;
  verificationStatus: NgoVerificationStatus;
  rejectionReason?: string;
  verifiedAt?: string;
  verifiedByAdminId?: string;
  profileCompletionPct: number;
  createdAt: string;
  updatedAt: string;
}

export interface NgoStaffMember {
  id: string;
  ngoId: string;
  userId?: string;
  fullName: string;
  email: string;
  phone: string;
  role: NgoStaffRole;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export type NgoDonationRequestStatus =
  | 'Pending'
  | 'Approved'
  | 'Partially Approved'
  | 'Rejected'
  | 'Cancelled';

export interface NgoDonationRequest {
  id: string;
  listingId: string;
  listingTitle: string;
  donorName: string;
  foodCategory: FoodCategory;
  ngoId: string;
  ngoName: string;
  requestedByUserId: string;
  requestedMeals: number;
  approvedMeals?: number;
  requiredPickupDate: string;
  preferredPickupTime: string;
  pickupMethod: 'NGO Self-Pickup' | 'EcoNova Volunteer' | 'Shared Dispatch';
  transportationAvailable: boolean;
  beneficiariesCount: number;
  specialRequirements?: string;
  notes?: string;
  safetyAcknowledged: boolean;
  safetyFlagged: boolean;
  safetyFlags: string[];
  status: NgoDonationRequestStatus;
  reviewNote?: string;
  reviewedByUid?: string;
  reviewedAt?: string;
  allocationId?: string;
  pickupId?: string;
  createdAt: string;
  updatedAt: string;
}

export type NgoPickupStatus =
  | 'Awaiting approval'
  | 'Confirmed'
  | 'Awaiting pickup'
  | 'Driver assigned'
  | 'Driver en route'
  | 'Arrived'
  | 'Pickup completed'
  | 'Delivery confirmed'
  | 'Cancelled';

export interface NgoPickupRecord {
  id: string;
  pickupRef: string;
  requestId: string;
  listingId: string;
  listingTitle: string;
  allocationId?: string;
  donorName: string;
  donorLocation: string;
  ngoId: string;
  ngoName: string;
  scheduledDate: string;
  scheduledTime: string;
  expectedMeals: number;
  assignedDriverName?: string;
  assignedDriverPhone?: string;
  assignedVehicleNumber?: string;
  trackingCoords?: GeoPoint;
  handoverOtp: string;
  status: NgoPickupStatus;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface NgoDeliveryConfirmation {
  id: string;
  confirmationRef: string;
  pickupId: string;
  listingId: string;
  ngoId: string;
  ngoName: string;
  expectedMeals: number;
  actualReceivedMeals: number;
  discrepancyMeals: number;
  conditionStatus: 'Good / Intact' | 'Partial Damage' | 'Unsafe - Rejected';
  authorizedReceiverName: string;
  notes?: string;
  photos: UploadedPhoto[];
  handoverTimestamp: string;
  confirmedByUid: string;
}

export interface NgoDistributionRecord {
  id: string;
  ngoId: string;
  ngoName: string;
  deliveryConfirmationId: string;
  listingId: string;
  listingTitle: string;
  distributionDate: string;
  quantityReceivedMeals: number;
  quantityDistributedMeals: number;
  quantityRemainingAfterMeals: number;
  estimatedMealPortions: number;
  distributionLocation: string;
  beneficiaryGroup: string;
  staffMemberName: string;
  notes?: string;
  photos: UploadedPhoto[];
  recordedByUid: string;
  createdAt: string;
}

export interface NgoDiscrepancyRecord {
  id: string;
  ngoId: string;
  ngoName: string;
  pickupId: string;
  listingId: string;
  type: 'quantity-mismatch' | 'missing-item' | 'damaged-packaging' | 'safety-concern';
  expectedMeals: number;
  actualMeals: number;
  description: string;
  status: 'Open' | 'Under Investigation' | 'Resolved';
  adminNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface NgoFoodSafetyAssessment {
  listingId: string;
  safeToAccept: boolean;
  requiresManualReview: boolean;
  isExpired: boolean;
  remainingMinutes: number;
  flags: string[];
  checks: {
    id: string;
    label: string;
    passed: boolean;
    detail: string;
  }[];
  storageInstruction: string;
  allergenInfo: string;
}

export interface NgoMarketplaceListing extends FoodListing {
  remainingMeals: number;
  allocatedMeals: number;
  safety: NgoFoodSafetyAssessment;
  dietaryInfo: string;
  allergenInfo: string;
}

export interface NgoNotification {
  id: string;
  ngoId: string;
  type:
    | 'verification'
    | 'nearby-donation'
    | 'request'
    | 'allocation'
    | 'pickup'
    | 'delivery'
    | 'distribution'
    | 'discrepancy';
  title: string;
  message: string;
  referenceId?: string;
  read: boolean;
  createdAt: string;
}

export interface NgoNotificationPrefs {
  ngoId: string;
  inApp: boolean;
  email: boolean;
  sms: boolean;
  whatsapp: boolean;
  nearbyAlerts: boolean;
  distributionReminders: boolean;
}

export interface NgoActivityLog {
  id: string;
  ngoId?: string;
  actorUid: string;
  actorName: string;
  action: string;
  targetId: string;
  note: string;
  createdAt: string;
}

export interface NgoAnalyticsSummary {
  totalDonationsReceived: number;
  availableDonationsNearby: number;
  pendingRequests: number;
  approvedRequests: number;
  activePickups: number;
  completedPickups: number;
  totalMealsReceivedActual: number;
  totalMealsDistributedActual: number;
  totalMealsRemainingToDistribute: number;
  estimatedMealPortionsServed: number;
  pendingDistributionCount: number;
  completionRatePct: number;
  monthlyTrends: { month: string; receivedMeals: number; distributedMeals: number }[];
  byCategory: { category: string; meals: number }[];
  byLocation: { location: string; meals: number }[];
}




