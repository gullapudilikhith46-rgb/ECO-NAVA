import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Flame,
  MapPin,
  PackageCheck,
  Plus,
  QrCode,
  Scale,
  Search,
  ShieldCheck,
  Sparkles,
  Truck,
} from 'lucide-react';
import { econovaApi } from '../services/api';
import {
  DecisionTriageResponse,
  DonationStatus,
  FoodCategory,
  FoodListing,
  MealAllocationStatus,
  QuantityUnit,
  ReceiverOrg,
  UploadedPhoto,
  UserRole,
} from '../types/econova';
import {
  evaluateListingPriority,
  FOOD_SAFETY_RULES,
  MANDATORY_SAFETY_CHECKLIST,
} from '../utils/safetyAndPriority';
import { recommendNearestReceiver } from '../utils/smartRouting';
import { AIRecommendationCard } from './AIRecommendationCard';
import { HandoffVerificationModal } from './HandoffVerificationModal';
import { PhotoUploader } from './PhotoUploader';
import { SmartImageAnalyzer } from './SmartImageAnalyzer';

export interface PrefillListingData {
  donorName: string;
  title: string;
  category: FoodCategory;
  quantityValue: number;
  quantityUnit: QuantityUnit;
  estimatedMeals: number;
  pickupWindow: string;
}

interface FoodDonationPageProps {
  listings: FoodListing[];
  receivers: ReceiverOrg[];
  role: UserRole;
  nowMs: number;
  initialShowForm?: boolean;
  prefillData?: PrefillListingData | null;
  onClearPrefill?: () => void;
  onCreateListing: (
    payload: Omit<
      FoodListing,
      'id' | 'createdAtMs' | 'expiresAtMs' | 'status' | 'maxSafeHours'
    >
  ) => void;
  onClaimListing: (listingId: string, receiver: ReceiverOrg, pickupTime: string) => void;
  onAllocateMeals?: (
    listingId: string,
    payload: {
      receiverId: string;
      requestedMeals: number;
      scheduledPickupTime: string;
      idempotencyKey?: string;
      notes?: string;
    }
  ) => Promise<void>;
  onBatchAllocateMeals?: (
    listingId: string,
    payload: {
      requests: { receiverId: string; requestedMeals: number; scheduledPickupTime?: string; notes?: string }[];
      scheduledPickupTime: string;
      idempotencyKey?: string;
    }
  ) => Promise<void>;
  onUpdateAllocationStatus?: (
    listingId: string,
    allocationId: string,
    nextStatus: MealAllocationStatus
  ) => Promise<void>;
  onAdvanceStatus: (listingId: string, nextStatus: DonationStatus) => void;
  onRerouteToBiogas: (listingId: string) => void;
  onGoToBiogas: () => void;
  onOpenTracking?: (trackingId: string) => void;
}

const DONOR_PRESETS: {
  name: string;
  type: FoodListing['donorType'];
  location: string;
  neighborhood: string;
}[] = [
  {
    name: 'Hearth & Crumb Bakery',
    type: 'Bakery',
    location: '19 Baker Street, Oakwood',
    neighborhood: 'Oakwood District',
  },
  {
    name: 'Saffron Table Bistro',
    type: 'Restaurant',
    location: '412 Elm Avenue, Midtown',
    neighborhood: 'Midtown East',
  },
  {
    name: 'Greenleaf Market',
    type: 'Supermarket',
    location: '750 Market Plaza',
    neighborhood: 'Midtown East',
  },
  {
    name: 'Urban Harvest Catering',
    type: 'Catering Kitchen',
    location: '88 Commerce Way, Suite B',
    neighborhood: 'Downtown South',
  },
];

const DELIVERY_STEPS: DonationStatus[] = ['Listed', 'Matched', 'Picked Up', 'Delivered'];

export const FoodDonationPage: React.FC<FoodDonationPageProps> = ({
  listings,
  receivers,
  role,
  nowMs,
  initialShowForm = false,
  prefillData,
  onClearPrefill,
  onCreateListing,
  onClaimListing,
  onAllocateMeals,
  onBatchAllocateMeals,
  onUpdateAllocationStatus,
  onAdvanceStatus,
  onRerouteToBiogas,
  onGoToBiogas,
  onOpenTracking,
}) => {
  const [viewMode, setViewMode] = useState<'feed' | 'create'>(
    initialShowForm || prefillData ? 'create' : 'feed'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<FoodCategory | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<DonationStatus | 'active' | 'all'>('active');

  // Claim / Smart Allocation Modal State
  const [claimingListing, setClaimingListing] = useState<FoodListing | null>(null);
  const [allocationMode, setAllocationMode] = useState<'single' | 'split'>('single');
  const [selectedReceiverId, setSelectedReceiverId] = useState<string>('');
  const [requestedMeals, setRequestedMeals] = useState<number>(1);
  const [allocationNotes, setAllocationNotes] = useState<string>('');
  const [splitRows, setSplitRows] = useState<{ receiverId: string; requestedMeals: number }[]>([]);
  const [modalIdempotencyKey, setModalIdempotencyKey] = useState<string>('');
  const [claimError, setClaimError] = useState<string | null>(null);
  const [claimSubmitting, setClaimSubmitting] = useState(false);
  const [pickupSlot, setPickupSlot] = useState('Within 45 minutes');
  const [autoMatchReason, setAutoMatchReason] = useState<string | null>(null);
  const [handoffListing, setHandoffListing] = useState<FoodListing | null>(null);

  // Donor Smart Form State
  const [donorName, setDonorName] = useState(DONOR_PRESETS[0].name);
  const [donorType, setDonorType] = useState<FoodListing['donorType']>(DONOR_PRESETS[0].type);
  const [location, setLocation] = useState(DONOR_PRESETS[0].location);
  const [neighborhood, setNeighborhood] = useState(DONOR_PRESETS[0].neighborhood);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<FoodCategory>('cooked-meals');
  const [quantityValue, setQuantityValue] = useState<number>(36);
  const [quantityUnit, setQuantityUnit] = useState<QuantityUnit>('meals');
  const [preparedHoursAgo, setPreparedHoursAgo] = useState<number>(0.5);
  const [pickupWindow, setPickupWindow] = useState('2026-12-18, 16:00 – 18:00');
  const [notes, setNotes] = useState('');
  const [photos, setPhotos] = useState<UploadedPhoto[]>([]);
  const [checklistState, setChecklistState] = useState<[boolean, boolean, boolean]>([
    false,
    false,
    false,
  ]);
  const [bannerMessage, setBannerMessage] = useState<{
    text: string;
    type: 'donation' | 'biogas';
  } | null>(null);
  const [draftTriage, setDraftTriage] = useState<DecisionTriageResponse | null>(null);
  const [draftTriageError, setDraftTriageError] = useState<string | null>(null);
  const [draftTriageLoading, setDraftTriageLoading] = useState(false);

  useEffect(() => {
    if (prefillData) {
      setViewMode('create');
      const matchedPreset = DONOR_PRESETS.find((d) => d.name === prefillData.donorName);
      if (matchedPreset) {
        setDonorName(matchedPreset.name);
        setDonorType(matchedPreset.type);
        setLocation(matchedPreset.location);
        setNeighborhood(matchedPreset.neighborhood);
      } else {
        setDonorName(prefillData.donorName);
      }
      setTitle(prefillData.title);
      setCategory(prefillData.category);
      setQuantityValue(prefillData.quantityValue);
      setQuantityUnit(prefillData.quantityUnit);
      setPickupWindow(prefillData.pickupWindow);
      setPreparedHoursAgo(0.5);
      setChecklistState([false, false, false]);
      onClearPrefill?.();
    }
  }, [prefillData, onClearPrefill]);

  useEffect(() => {
    if (initialShowForm) {
      setViewMode('create');
    }
  }, [initialShowForm]);

  const activeSafetyRule = FOOD_SAFETY_RULES[category];
  const remainingSafeHours = Math.max(0.5, activeSafetyRule.maxSafeHours - preparedHoursAgo);
  const allChecklistChecked = checklistState.every(Boolean);

  const computedMeals =
    quantityUnit === 'meals'
      ? quantityValue
      : Math.max(1, Math.round(quantityValue * activeSafetyRule.mealsPerKg));

  const computedWeightKg =
    quantityUnit === 'kg'
      ? quantityValue
      : Math.max(1, Math.round(quantityValue * activeSafetyRule.kgPerMeal));

  const handleCategoryChange = (nextCat: FoodCategory) => {
    setCategory(nextCat);
    const rule = FOOD_SAFETY_RULES[nextCat];
    setQuantityUnit(rule.defaultUnit);
    setPreparedHoursAgo((prev) => Math.min(prev, rule.maxSafeHours - 0.5));
    setChecklistState([false, false, false]);
  };

  const handleDonorPresetSelect = (name: string) => {
    setDonorName(name);
    const found = DONOR_PRESETS.find((d) => d.name === name);
    if (found) {
      setDonorType(found.type);
      setLocation(found.location);
      setNeighborhood(found.neighborhood);
    }
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !allChecklistChecked || quantityValue <= 0) return;

    onCreateListing({
      donorName,
      donorType,
      title: title.trim(),
      category,
      quantityValue,
      quantityUnit,
      estimatedMeals: computedMeals,
      estimatedWeightKg: computedWeightKg,
      location,
      neighborhood,
      distanceKm: 1.5,
      preparedHoursAgo,
      pickupWindow,
      checklistVerified: true,
      notes: notes.trim() || undefined,
      photos,
    });

    setTitle('');
    setNotes('');
    setPhotos([]);
    setChecklistState([false, false, false]);
    setBannerMessage({
      text: 'Safety-verified surplus listing published and ranked automatically in the queue.',
      type: 'donation',
    });
    setViewMode('feed');
  };

  const handleReroute = (listing: FoodListing) => {
    onRerouteToBiogas(listing.id);
    setBannerMessage({
      text: `"${listing.title}" (${listing.id}) removed from Pathway 1 and linked as an organic waste pickup in Pathway 2.`,
      type: 'biogas',
    });
  };

  const prioritizedListings = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return listings
      .map((l) => ({
        listing: l,
        priority: evaluateListingPriority(l, nowMs),
      }))
      .filter(({ listing }) => {
        if (categoryFilter !== 'all' && listing.category !== categoryFilter) return false;
        if (statusFilter === 'active' && listing.status === 'Delivered') return false;
        if (statusFilter !== 'all' && statusFilter !== 'active' && listing.status !== statusFilter)
          return false;
        if (
          query &&
          !listing.title.toLowerCase().includes(query) &&
          !listing.donorName.toLowerCase().includes(query) &&
          !listing.neighborhood.toLowerCase().includes(query)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.priority.priorityScore - a.priority.priorityScore);
  }, [listings, nowMs, searchQuery, categoryFilter, statusFilter]);

  const getRecommendedReceivers = (listing: FoodListing) => {
    return [...receivers].sort((a, b) => {
      const aPref = a.preferredCategories.includes(listing.category) ? 0 : 1;
      const bPref = b.preferredCategories.includes(listing.category) ? 0 : 1;
      if (aPref !== bPref) return aPref - bPref;
      return a.distanceKm - b.distanceKm;
    });
  };

  const getMealCounts = (listing: FoodListing) => {
    const total = Math.max(0, Math.round(listing.estimatedMeals));
    const list = Array.isArray(listing.allocations) ? listing.allocations : [];
    const activeSum = list
      .filter((a) => a.status !== 'Cancelled')
      .reduce((sum, a) => sum + Math.max(0, Math.round(a.allocatedMeals)), 0);
    const allocated =
      typeof listing.allocatedMeals === 'number'
        ? listing.allocatedMeals
        : list.length > 0
        ? Math.min(total, activeSum)
        : listing.status === 'Matched' ||
          listing.status === 'Picked Up' ||
          listing.status === 'Delivered'
        ? total
        : 0;
    const remaining =
      typeof listing.remainingMeals === 'number'
        ? listing.remainingMeals
        : Math.max(0, total - allocated);
    return { total, allocated, remaining, allocations: list };
  };

  const openClaimModal = (listing: FoodListing, mode: 'single' | 'split' = 'single') => {
    const sorted = getRecommendedReceivers(listing);
    const { remaining } = getMealCounts(listing);
    setClaimingListing(listing);
    setAllocationMode(mode);
    setSelectedReceiverId(sorted[0]?.id ?? '');
    setRequestedMeals(Math.max(1, remaining > 0 ? remaining : listing.estimatedMeals));
    setAllocationNotes('');
    setSplitRows([
      {
        receiverId: sorted[0]?.id ?? '',
        requestedMeals: Math.max(1, Math.min(remaining, Math.floor(remaining * 0.45) || 1)),
      },
      ...(sorted[1]
        ? [
            {
              receiverId: sorted[1].id,
              requestedMeals: Math.max(1, Math.min(remaining, Math.floor(remaining * 0.25) || 1)),
            },
          ]
        : []),
    ]);
    setModalIdempotencyKey(`alloc-${listing.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    setClaimError(null);
    setClaimSubmitting(false);
    setPickupSlot('Within 45 minutes');
    setAutoMatchReason(null);
  };

  const confirmClaim = async () => {
    if (!claimingListing || claimSubmitting) return;
    setClaimError(null);
    const { remaining, total } = getMealCounts(claimingListing);

    if (!claimingListing.checklistVerified) {
      setClaimError('Food safety checklist is incomplete. Allocation is blocked.');
      return;
    }
    if (claimingListing.expiresAtMs <= nowMs) {
      setClaimError('This listing has passed its safe window. Reroute to biogas instead.');
      return;
    }

    if (allocationMode === 'single') {
      const rec = receivers.find((r) => r.id === selectedReceiverId);
      if (!rec) {
        setClaimError('Please select a verified NGO receiver.');
        return;
      }
      if (!Number.isInteger(requestedMeals) || requestedMeals < 1) {
        setClaimError('Meal quantity must be a positive whole number.');
        return;
      }
      if (requestedMeals > remaining) {
        setClaimError(`Over-allocation blocked: only ${remaining} of ${total} meals remain available.`);
        return;
      }

      if (onAllocateMeals) {
        setClaimSubmitting(true);
        try {
          await onAllocateMeals(claimingListing.id, {
            receiverId: rec.id,
            requestedMeals,
            scheduledPickupTime: pickupSlot,
            idempotencyKey: modalIdempotencyKey,
            notes: allocationNotes.trim() || undefined,
          });
          setBannerMessage({
            text: `Allocated ${requestedMeals} meals to ${rec.name}. ${remaining - requestedMeals} of ${total} meals remain available.`,
            type: 'donation',
          });
          setClaimingListing(null);
        } catch (err) {
          setClaimError(err instanceof Error ? err.message : 'Unable to allocate meals.');
        } finally {
          setClaimSubmitting(false);
        }
      } else {
        onClaimListing(claimingListing.id, rec, pickupSlot);
        setClaimingListing(null);
      }
      return;
    }

    // Split multi-NGO batch allocation
    const cleanedRows = splitRows.filter((r) => r.receiverId);
    if (cleanedRows.length === 0) {
      setClaimError('Add at least one NGO allocation row.');
      return;
    }
    const seen = new Set<string>();
    let sum = 0;
    for (const row of cleanedRows) {
      if (seen.has(row.receiverId)) {
        setClaimError('Duplicate NGO selected. Each NGO should appear once in a split batch.');
        return;
      }
      seen.add(row.receiverId);
      if (!Number.isInteger(row.requestedMeals) || row.requestedMeals < 1) {
        setClaimError('Every NGO row must request a positive whole number of meals.');
        return;
      }
      sum += row.requestedMeals;
    }
    if (sum > remaining) {
      setClaimError(`Over-allocation blocked: batch requests ${sum} meals, but only ${remaining} remain available.`);
      return;
    }

    if (onBatchAllocateMeals) {
      setClaimSubmitting(true);
      try {
        await onBatchAllocateMeals(claimingListing.id, {
          requests: cleanedRows.map((r) => ({
            receiverId: r.receiverId,
            requestedMeals: r.requestedMeals,
          })),
          scheduledPickupTime: pickupSlot,
          idempotencyKey: modalIdempotencyKey,
        });
        setBannerMessage({
          text: `Smart split saved: ${sum} meals allocated across ${cleanedRows.length} NGOs. ${remaining - sum} of ${total} meals remain available.`,
          type: 'donation',
        });
        setClaimingListing(null);
      } catch (err) {
        setClaimError(err instanceof Error ? err.message : 'Unable to save split allocation.');
      } finally {
        setClaimSubmitting(false);
      }
    }
  };

  const urgentOrExpiredCount = listings.filter((l) => {
    if (l.status === 'Delivered') return false;
    const p = evaluateListingPriority(l, nowMs);
    return p.tier === 'urgent' || p.tier === 'expired';
  }).length;

  const isDonorFocused = role === 'donor' || role === 'admin';
  const isReceiverFocused = role === 'receiver' || role === 'admin';

  return (
    <div className="space-y-8">
      {/* Header & View Mode Switcher */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#E2E8F0] pb-6">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-[#2D6A4F]">
            Pathway 01 ·{' '}
            {role === 'donor'
              ? 'Donor Focus: Publish Surplus & Manage Fallback'
              : role === 'receiver'
              ? 'NGO Receiver Focus: Claim Urgent Food & Confirm Delivery'
              : role === 'biogas-operator'
              ? 'Biogas Operator Focus: Monitor Fallback Reroutes'
              : 'Admin Oversight: All Donation & Fallback Controls Active'}
          </p>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#0F172A]">
            Food Donation Hub
          </h1>
          <p className="text-sm text-[#475569] max-w-2xl">
            Category-based storage-duration limits and a mandatory 3-item hygiene checklist govern
            every listing. Unclaimed or expired items reroute to biogas in one click.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 border border-[#E2E8F0] rounded-xl self-start md:self-auto shrink-0">
          <button
            type="button"
            onClick={() => setViewMode('feed')}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              viewMode === 'feed'
                ? 'bg-white text-[#0F172A] shadow-xs'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            Priority Queue ({listings.filter((l) => l.status !== 'Delivered').length})
          </button>
          <button
            type="button"
            onClick={() => setViewMode('create')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              viewMode === 'create'
                ? 'bg-[#1B4332] text-white shadow-xs'
                : isDonorFocused
                ? 'bg-[#D8F3DC] text-[#1B4332] hover:bg-[#1B4332] hover:text-white'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>List Surplus Food</span>
          </button>
        </div>
      </div>

      {bannerMessage && (
        <div
          role="status"
          className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-medium border ${
            bannerMessage.type === 'biogas'
              ? 'bg-[#FEF3C7] border-amber-300 text-[#B45309]'
              : 'bg-[#D8F3DC] border-[#2D6A4F]/30 text-[#1B4332]'
          }`}
        >
          <div className="flex items-center gap-2">
            {bannerMessage.type === 'biogas' ? (
              <Flame className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span>{bannerMessage.text}</span>
          </div>
          <div className="flex items-center gap-3 text-xs">
            {bannerMessage.type === 'biogas' && (
              <button
                type="button"
                onClick={onGoToBiogas}
                className="inline-flex items-center gap-1 font-semibold underline cursor-pointer"
              >
                <span>Open Waste-to-Biogas</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setBannerMessage(null)}
              className="underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {viewMode === 'create' ? (
        /* SMART DONOR LISTING FORM */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <form
            onSubmit={handleSubmitForm}
            className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-2xl p-6 sm:p-8 space-y-6 shadow-xs"
          >
            <div>
              <h2 className="font-display text-xl font-bold text-[#0F172A]">
                Smart Surplus Listing Form
              </h2>
              <p className="text-xs text-[#475569] mt-1">
                Category selection automatically enforces the safe storage-duration limit and
                countdown timer.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="donor-business"
                  className="block text-xs font-medium text-[#0F172A] mb-1.5"
                >
                  Food Business (Donor)
                </label>
                <select
                  id="donor-business"
                  value={donorName}
                  onChange={(e) => handleDonorPresetSelect(e.target.value)}
                  className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 text-sm text-[#0F172A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
                >
                  {DONOR_PRESETS.map((d) => (
                    <option key={d.name} value={d.name}>
                      {d.name} ({d.type})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="food-category"
                  className="block text-xs font-medium text-[#0F172A] mb-1.5"
                >
                  Category (Auto-Assigns Safe Window)
                </label>
                <select
                  id="food-category"
                  value={category}
                  onChange={(e) => handleCategoryChange(e.target.value as FoodCategory)}
                  className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 text-sm text-[#0F172A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
                >
                  {Object.values(FOOD_SAFETY_RULES).map((rule) => (
                    <option key={rule.category} value={rule.category}>
                      {rule.label} ({rule.maxSafeHours}-hour safe window)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="surplus-title"
                className="block text-xs font-medium text-[#0F172A] mb-1.5"
              >
                Item Title
              </label>
              <input
                id="surplus-title"
                type="text"
                required
                placeholder="e.g., Wholegrain Baguettes & Olive Focaccia Loaves"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-xl border border-[#E2E8F0] px-3.5 py-2.5 text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="quantity-val"
                  className="block text-xs font-medium text-[#0F172A] mb-1.5"
                >
                  Quantity
                </label>
                <input
                  id="quantity-val"
                  type="number"
                  min={1}
                  required
                  value={quantityValue}
                  onChange={(e) => setQuantityValue(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full font-mono rounded-xl border border-[#E2E8F0] px-3.5 py-2.5 text-sm text-[#0F172A] tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
                />
              </div>

              <div>
                <label
                  htmlFor="quantity-unit"
                  className="block text-xs font-medium text-[#0F172A] mb-1.5"
                >
                  Unit (meals or kg)
                </label>
                <select
                  id="quantity-unit"
                  value={quantityUnit}
                  onChange={(e) => setQuantityUnit(e.target.value as QuantityUnit)}
                  className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 text-sm text-[#0F172A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
                >
                  <option value="meals">meals</option>
                  <option value="kg">kg</option>
                </select>
              </div>

              <div>
                <span className="block text-xs font-medium text-[#475569] mb-1.5">
                  Computed Equivalence
                </span>
                <div className="rounded-xl bg-[#D8F3DC]/40 border border-[#2D6A4F]/20 px-3.5 py-2.5 font-mono text-xs font-semibold text-[#1B4332] tabular-nums">
                  {computedMeals} meals · {computedWeightKg} kg
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="pickup-location"
                  className="block text-xs font-medium text-[#0F172A] mb-1.5"
                >
                  Location
                </label>
                <input
                  id="pickup-location"
                  type="text"
                  required
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full rounded-xl border border-[#E2E8F0] px-3.5 py-2.5 text-sm text-[#0F172A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
                />
              </div>

              <div>
                <label
                  htmlFor="pickup-window"
                  className="block text-xs font-medium text-[#0F172A] mb-1.5"
                >
                  Pickup Window (Date / Time)
                </label>
                <input
                  id="pickup-window"
                  type="text"
                  required
                  value={pickupWindow}
                  onChange={(e) => setPickupWindow(e.target.value)}
                  className="w-full rounded-xl border border-[#E2E8F0] px-3.5 py-2.5 text-sm text-[#0F172A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="hours-ago"
                className="flex items-center justify-between text-xs font-medium text-[#0F172A] mb-1.5"
              >
                <span>Time Elapsed Since Preparation / Packing</span>
                <span className="font-mono text-[#1B4332] tabular-nums">
                  {preparedHoursAgo}h elapsed → {remainingSafeHours.toFixed(1)}h live countdown
                </span>
              </label>
              <input
                id="hours-ago"
                type="range"
                min={0.5}
                max={Math.max(0.5, activeSafetyRule.maxSafeHours - 0.5)}
                step={0.5}
                value={preparedHoursAgo}
                onChange={(e) => setPreparedHoursAgo(Number(e.target.value))}
                className="w-full accent-[#1B4332]"
              />
              <div className="flex justify-between text-[11px] text-[#475569] font-mono mt-1">
                <span>0.5h (Fresh batch)</span>
                <span>Preset Limit: {activeSafetyRule.maxSafeHours}h safe window</span>
              </div>
            </div>

            <div>
              <label
                htmlFor="donor-notes"
                className="block text-xs font-medium text-[#0F172A] mb-1.5"
              >
                Notes (Packaging / Allergens)
              </label>
              <input
                id="donor-notes"
                type="text"
                placeholder="e.g., Nut-free, packed in 4 sealed compostable boxes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-xl border border-[#E2E8F0] px-3.5 py-2.5 text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
              />
            </div>

            <PhotoUploader
              photos={photos}
              onChange={setPhotos}
              maxPhotos={5}
              accent="green"
              label="Surplus Packaging & Freshness Photos (Optional)"
            />

            <SmartImageAnalyzer
              photos={photos}
              hintText={notes || title}
              onApplyFoodSuggestion={(suggested) => {
                setTitle(suggested.title);
                handleCategoryChange(suggested.category);
                setNotes(suggested.notes);
              }}
              onSwitchToBiogas={onGoToBiogas}
            />

            {/* Mandatory 3-Item Safety Checklist */}
            <div className="border-t border-[#E2E8F0] pt-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#0F172A]">
                  Mandatory 3-Item Safety Checklist
                </h3>
                <span className="font-mono text-xs font-medium text-[#2D6A4F]">
                  {checklistState.filter(Boolean).length}/3 confirmed
                </span>
              </div>
              <div className="space-y-2.5">
                {MANDATORY_SAFETY_CHECKLIST.map((item, idx) => (
                  <label
                    key={item}
                    className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                      checklistState[idx]
                        ? 'border-[#2D6A4F]/40 bg-[#D8F3DC]/35'
                        : 'border-[#E2E8F0] hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checklistState[idx]}
                      onChange={(e) => {
                        const next: [boolean, boolean, boolean] = [...checklistState];
                        next[idx] = e.target.checked;
                        setChecklistState(next);
                      }}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#1B4332] focus:ring-[#1B4332]"
                    />
                    <span className="text-sm text-[#0F172A]">{item}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => setViewMode('feed')}
                className="px-4 py-2.5 rounded-xl border border-[#E2E8F0] text-sm font-medium text-[#475569] hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!allChecklistChecked || !title.trim()}
                className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                  allChecklistChecked && title.trim()
                    ? 'bg-[#1B4332] hover:bg-[#2D6A4F] text-white cursor-pointer'
                    : 'bg-slate-200 text-slate-500 cursor-not-allowed'
                }`}
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Publish Verified Listing</span>
              </button>
            </div>
          </form>

          {/* Automated Storage-Duration Rules Sidebar */}
          <aside className="lg:col-span-5 space-y-6">
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-4 shadow-xs">
              <div className="flex items-center gap-2 text-[#1B4332]">
                <ShieldCheck className="w-5 h-5" />
                <h3 className="font-display text-base font-semibold text-[#0F172A]">
                  Automatic Storage-Duration Rule
                </h3>
              </div>
              <p className="text-sm text-[#475569] leading-relaxed">
                {activeSafetyRule.storageRule}
              </p>

              <div className="border-t border-slate-100 pt-4 space-y-2.5">
                <div className="flex justify-between text-xs">
                  <span className="text-[#475569]">Selected Category</span>
                  <span className="font-semibold text-[#0F172A]">{activeSafetyRule.label}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-[#475569]">Preset Safe Window</span>
                  <span className="font-mono font-semibold text-[#1B4332] tabular-nums">
                    {activeSafetyRule.maxSafeHours} hours
                  </span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-[#475569]">Live Countdown at Publish</span>
                  <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                    {remainingSafeHours.toFixed(1)} hours left
                  </span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-[#475569]">Auto-Priority Badge</span>
                  <span className="font-semibold text-[#1B4332]">
                    {remainingSafeHours <= 2
                      ? 'Urgent – < 2 hrs left'
                      : computedMeals >= 40
                      ? 'High Quantity'
                      : 'Safe Window Active'}
                  </span>
                </div>
              </div>
            </div>

            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-3 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-display text-sm font-semibold text-[#0F172A]">
                  <Scale className="w-4 h-4 text-[#1B4332]" />
                  <span>AI Decisions Pre-Check</span>
                </span>
                <button
                  type="button"
                  disabled={!title.trim() || draftTriageLoading}
                  onClick={async () => {
                    if (!title.trim()) return;
                    setDraftTriageLoading(true);
                    setDraftTriageError(null);
                    try {
                      const res = await econovaApi.ai.decisionTriage({
                        title: title.trim(),
                        category: activeSafetyRule.label,
                        donorName,
                        quantityLabel: `${quantityValue} ${quantityUnit}`,
                        preparedHoursAgo,
                        maxSafeHours: activeSafetyRule.maxSafeHours,
                        checklistVerified: allChecklistChecked,
                        notes,
                        photoUrl: photos[0]?.url,
                      });
                      setDraftTriage(res);
                    } catch (err) {
                      setDraftTriageError(
                        err instanceof Error ? err.message : 'Unable to score listing draft.'
                      );
                    } finally {
                      setDraftTriageLoading(false);
                    }
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-[#1B4332] hover:bg-[#2D6A4F] disabled:opacity-50 text-white text-[11px] font-semibold cursor-pointer"
                >
                  {draftTriageLoading ? 'Scoring...' : 'Calibrate Draft'}
                </button>
              </div>

              {draftTriageError && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {draftTriageError}
                </p>
              )}

              {draftTriage ? (
                <div className="space-y-2 text-xs pt-1">
                  <div className="flex justify-between">
                    <span className="text-[#475569]">Donation Eligibility</span>
                    <span className="font-mono font-semibold text-[#1B4332]">
                      {(draftTriage.eligibleForHumanConsumption.probabilityYes * 100).toFixed(0)}% Yes
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#475569]">Urgency Score</span>
                    <span className="font-mono font-semibold text-[#D97706]">
                      {draftTriage.urgencyScore.score.toFixed(2)} / 3.00
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[#475569]">
                  Enter a dish title above and run calibrated Decisions API scoring before publishing.
                </p>
              )}
            </div>

            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-3 shadow-xs">
              <h3 className="font-display text-sm font-semibold text-[#0F172A]">
                Category Safe Window Schedule
              </h3>
              <div className="divide-y divide-slate-100 text-xs">
                {Object.values(FOOD_SAFETY_RULES).map((r) => (
                  <div key={r.category} className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-[#0F172A] font-medium">{r.label}</span>
                    <span className="font-mono text-[#2D6A4F] font-semibold tabular-nums">
                      {r.maxSafeHours}-hour safe window
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </aside>
        </div>
      ) : (
        /* URGENCY-RANKED PRIORITIZED FEED + BIOGAS FALLBACK ROUTING */
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-xs">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search surplus food, donor, or neighborhood..."
                className="w-full pl-10 pr-3.5 py-2 rounded-xl border border-[#E2E8F0] text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <select
                aria-label="Filter by food category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as FoodCategory | 'all')}
                className="text-xs font-medium text-[#0F172A] bg-slate-50 border border-[#E2E8F0] rounded-xl px-3 py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
              >
                <option value="all">All Categories</option>
                {Object.values(FOOD_SAFETY_RULES).map((r) => (
                  <option key={r.category} value={r.category}>
                    {r.label}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
                {(
                  [
                    { id: 'active', label: 'Active Queue' },
                    { id: 'Listed', label: 'Unclaimed' },
                    { id: 'Matched', label: 'Matched' },
                    { id: 'Delivered', label: 'Delivered' },
                    { id: 'all', label: 'All' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                      statusFilter === tab.id
                        ? 'bg-white text-[#0F172A] shadow-xs'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {urgentOrExpiredCount > 0 && statusFilter !== 'Delivered' && (
            <div className="flex items-center justify-between gap-4 bg-[#FEF3C7]/70 border border-amber-300 rounded-2xl px-4 py-3">
              <div className="flex items-center gap-2.5 text-sm text-[#B45309]">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  <strong className="font-semibold">{urgentOrExpiredCount}</strong> priority{' '}
                  {urgentOrExpiredCount === 1 ? 'listing requires' : 'listings require'} immediate
                  NGO claim or one-click Biogas fallback rerouting.
                </span>
              </div>
            </div>
          )}

          {prioritizedListings.length === 0 ? (
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-12 text-center space-y-3">
              <p className="font-display text-base font-semibold text-[#0F172A]">
                No surplus listings match the current filter
              </p>
              <p className="text-sm text-[#475569]">
                Adjust your search or publish a new safety-verified surplus food listing.
              </p>
              <button
                type="button"
                onClick={() => setViewMode('create')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1B4332] text-white text-sm font-medium cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>List Surplus Food</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {prioritizedListings.map(({ listing, priority }) => {
                const rule = FOOD_SAFETY_RULES[listing.category];
                const bestReceiver = getRecommendedReceivers(listing)[0];
                const stepIdx = DELIVERY_STEPS.indexOf(listing.status);
                const safePct = priority.isExpired
                  ? 0
                  : Math.min(
                      100,
                      Math.max(
                        5,
                        Math.round((priority.remainingMinutes / (listing.maxSafeHours * 60)) * 100)
                      )
                    );

                const canRerouteToBiogas =
                  listing.status === 'Listed' || priority.isExpired;

                return (
                  <article
                    key={listing.id}
                    className="bg-white border border-[#E2E8F0] rounded-2xl p-5 sm:p-6 space-y-5 shadow-xs hover:shadow-sm transition-shadow"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#475569]">
                          <span className="font-mono font-semibold text-[#0F172A]">
                            {listing.id}
                          </span>
                          {listing.trackingId && onOpenTracking && (
                            <button
                              type="button"
                              onClick={() => onOpenTracking(listing.trackingId!)}
                              className="font-mono text-[11px] font-semibold text-[#1B4332] bg-[#D8F3DC]/60 hover:bg-[#D8F3DC] px-2 py-0.5 rounded-md cursor-pointer"
                            >
                              Track: {listing.trackingId}
                            </button>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{rule.label}</span>
                          <span aria-hidden="true">·</span>
                          <span>{listing.donorName}</span>
                          <span aria-hidden="true">·</span>
                          <span>{listing.neighborhood}</span>
                        </div>
                        <h3 className="font-display text-lg sm:text-xl font-bold text-[#0F172A]">
                          {listing.title}
                        </h3>
                        <p className="text-xs text-[#475569] flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-slate-400" />
                            {listing.location} ({listing.distanceKm} km)
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Pickup: {listing.pickupWindow}</span>
                        </p>
                        {listing.photos && listing.photos.length > 0 && (
                          <div className="flex flex-wrap gap-2 pt-1.5">
                            {listing.photos.map((ph) => (
                              <div
                                key={ph.id}
                                className="w-12 h-12 rounded-lg overflow-hidden border border-[#E2E8F0]"
                                title={ph.caption || 'Surplus batch photo'}
                              >
                                <img
                                  src={ph.url}
                                  alt={ph.caption || 'Surplus batch photo'}
                                  className="w-full h-full object-cover"
                                />
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Urgency Ranking Engine Badges */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <span
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap ${
                            priority.tier === 'expired'
                              ? 'bg-[#FEF3C7] text-[#B45309] border border-amber-300'
                              : priority.tier === 'urgent'
                              ? 'bg-red-50 text-red-700 border border-red-200'
                              : 'bg-[#D8F3DC] text-[#1B4332]'
                          }`}
                        >
                          <Clock className="w-3.5 h-3.5" />
                          <span>{priority.urgencyBadge}</span>
                        </span>

                        {priority.quantityBadge && (
                          <span className="inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-semibold bg-[#1B4332] text-white whitespace-nowrap">
                            {priority.quantityBadge}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Metrics & Live Countdown */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 py-3.5 border-y border-slate-100">
                      <div>
                        <p className="text-xs text-[#475569]">Surplus Quantity</p>
                        <p className="font-mono text-base font-semibold text-[#0F172A] tabular-nums mt-0.5">
                          {listing.quantityValue} {listing.quantityUnit}{' '}
                          <span className="text-xs font-sans font-normal text-[#475569]">
                            (~{listing.estimatedMeals} meals · {listing.estimatedWeightKg} kg)
                          </span>
                        </p>
                      </div>

                      <div>
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <span className="text-[#475569]">
                            Safe Window ({listing.maxSafeHours}h preset)
                          </span>
                          <span
                            className={`font-mono font-semibold tabular-nums ${
                              priority.isExpired
                                ? 'text-[#B45309]'
                                : priority.tier === 'urgent'
                                ? 'text-red-700'
                                : 'text-[#1B4332]'
                            }`}
                          >
                            {priority.remainingLabel}
                          </span>
                        </div>
                        <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              priority.isExpired
                                ? 'bg-[#D97706]'
                                : priority.tier === 'urgent'
                                ? 'bg-red-600'
                                : 'bg-[#2D6A4F]'
                            }`}
                            style={{ width: `${safePct}%` }}
                          />
                        </div>
                      </div>

                      <div>
                        <p className="text-xs text-[#475569]">
                          {listing.matchedReceiverName
                            ? 'Assigned Receiver'
                            : 'Top Verified NGO Match'}
                        </p>
                        {listing.matchedReceiverName ? (
                          <p className="text-sm font-semibold text-[#1B4332] mt-0.5">
                            {listing.matchedReceiverName}{' '}
                            {listing.matchedReceiverId && (
                              <span className="text-xs font-normal text-[#475569]">
                                ({listing.matchedReceiverType})
                              </span>
                            )}
                          </p>
                        ) : bestReceiver ? (
                          <p className="text-sm font-medium text-[#0F172A] mt-0.5">
                            {bestReceiver.name}{' '}
                            <span className="text-xs font-normal text-[#475569]">
                              · {bestReceiver.distanceKm} km away
                            </span>
                          </p>
                        ) : null}
                      </div>
                    </div>

                    {/* Smart Meal Allocation Meter & Multi-NGO Ledger */}
                    {(() => {
                      const mealStats = getMealCounts(listing);
                      const allocPct =
                        mealStats.total > 0
                          ? Math.min(100, Math.round((mealStats.allocated / mealStats.total) * 100))
                          : 0;
                      const showLedger = mealStats.allocations.length > 0 || mealStats.allocated > 0;
                      return (
                        <div className="rounded-xl bg-slate-50 border border-[#E2E8F0] p-3.5 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-[#0F172A]">
                              Smart Meal Allocation
                            </span>
                            <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
                              <span className="text-[#475569]">
                                Total: <strong className="text-[#0F172A]">{mealStats.total}</strong>
                              </span>
                              <span className="text-[#1B4332]">
                                Allocated: <strong>{mealStats.allocated}</strong>
                              </span>
                              <span
                                className={
                                  mealStats.remaining > 0
                                    ? 'text-[#0F172A] font-semibold'
                                    : 'text-[#2D6A4F]'
                                }
                              >
                                Remaining: <strong>{mealStats.remaining}</strong> meals
                              </span>
                            </div>
                          </div>
                          <div className="h-2 w-full bg-slate-200 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#1B4332] rounded-full transition-all duration-300"
                              style={{ width: `${allocPct}%` }}
                            />
                          </div>

                          {showLedger && mealStats.allocations.length > 0 && (
                            <div className="divide-y divide-slate-200/80 border-t border-slate-200/80 pt-1">
                              {mealStats.allocations.map((alloc) => (
                                <div
                                  key={alloc.id}
                                  className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                                >
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-semibold text-[#0F172A]">
                                      {alloc.receiverName}
                                    </span>
                                    <span className="font-mono px-2 py-0.5 rounded bg-white border border-[#E2E8F0] text-[#1B4332] font-semibold tabular-nums">
                                      {alloc.allocatedMeals} meals
                                    </span>
                                    <span className="text-[#475569]">{alloc.scheduledPickupTime}</span>
                                    <span
                                      className={`px-2 py-0.5 rounded font-semibold ${
                                        alloc.status === 'Delivered'
                                          ? 'bg-[#D8F3DC] text-[#1B4332]'
                                          : alloc.status === 'Picked Up'
                                          ? 'bg-sky-50 text-sky-700 border border-sky-200'
                                          : alloc.status === 'Cancelled'
                                          ? 'bg-slate-200 text-slate-600 line-through'
                                          : 'bg-amber-50 text-[#B45309] border border-amber-200'
                                      }`}
                                    >
                                      {alloc.status}
                                    </span>
                                  </div>
                                  {onUpdateAllocationStatus &&
                                    alloc.status !== 'Delivered' &&
                                    alloc.status !== 'Cancelled' && (
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        {alloc.status === 'Allocated' && (
                                          <>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                void onUpdateAllocationStatus(
                                                  listing.id,
                                                  alloc.id,
                                                  'Picked Up'
                                                )
                                              }
                                              className="px-2.5 py-1 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white font-medium cursor-pointer"
                                            >
                                              Picked Up
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                void onUpdateAllocationStatus(
                                                  listing.id,
                                                  alloc.id,
                                                  'Cancelled'
                                                )
                                              }
                                              className="px-2.5 py-1 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 font-medium cursor-pointer"
                                            >
                                              Release
                                            </button>
                                          </>
                                        )}
                                        {alloc.status === 'Picked Up' && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              void onUpdateAllocationStatus(
                                                listing.id,
                                                alloc.id,
                                                'Delivered'
                                              )
                                            }
                                            className="px-2.5 py-1 rounded-lg bg-[#1B4332] hover:bg-[#2D6A4F] text-white font-medium cursor-pointer"
                                          >
                                            Delivered
                                          </button>
                                        )}
                                      </div>
                                    )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* 4-Stage Tracking Pipeline + Role-Aware Actions + Auto-Fallback Biogas Routing */}
                    <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                        {DELIVERY_STEPS.map((step, i) => {
                          const completed = i <= stepIdx;
                          const isCurrent = i === stepIdx;
                          return (
                            <React.Fragment key={step}>
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-mono ${
                                    completed
                                      ? 'bg-[#1B4332] text-white'
                                      : 'bg-slate-100 text-slate-400 border border-[#E2E8F0]'
                                  }`}
                                >
                                  {completed ? <Check className="w-3 h-3" /> : i + 1}
                                </span>
                                <span
                                  className={`text-xs whitespace-nowrap ${
                                    isCurrent
                                      ? 'font-semibold text-[#0F172A]'
                                      : completed
                                      ? 'font-medium text-[#475569]'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  {step}
                                </span>
                              </div>
                              {i < DELIVERY_STEPS.length - 1 && (
                                <span
                                  aria-hidden="true"
                                  className={`hidden sm:inline-block w-5 h-px ${
                                    i < stepIdx ? 'bg-[#1B4332]' : 'bg-slate-200'
                                  }`}
                                />
                              )}
                            </React.Fragment>
                          );
                        })}
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                        {listing.scheduledPickupTime && (
                          <span className="text-xs text-[#475569] mr-1">
                            Slot: {listing.scheduledPickupTime}
                          </span>
                        )}

                        {canRerouteToBiogas && listing.status !== 'Delivered' && (
                          <button
                            type="button"
                            onClick={() => handleReroute(listing)}
                            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                              priority.isExpired || role === 'biogas-operator' || role === 'donor'
                                ? 'bg-[#FEF3C7] text-[#B45309] border border-amber-300 hover:bg-[#D97706] hover:text-white'
                                : 'border border-[#E2E8F0] text-[#B45309] hover:bg-[#FEF3C7]'
                            }`}
                          >
                            <Flame className="w-3.5 h-3.5" />
                            <span>Reroute to Biogas</span>
                          </button>
                        )}

                        {listing.status === 'Listed' && !priority.isExpired && getMealCounts(listing).remaining > 0 && (
                          <>
                            <button
                              type="button"
                              onClick={() => openClaimModal(listing, 'single')}
                              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                                isReceiverFocused
                                  ? 'bg-[#1B4332] hover:bg-[#2D6A4F] text-white'
                                  : 'border border-[#1B4332] text-[#1B4332] hover:bg-[#D8F3DC]'
                              }`}
                            >
                              <Building2 className="w-3.5 h-3.5" />
                              <span>
                                {getMealCounts(listing).allocated > 0
                                  ? `Allocate Remaining (${getMealCounts(listing).remaining})`
                                  : 'Claim & Assign NGO'}
                              </span>
                            </button>
                            {onBatchAllocateMeals && getMealCounts(listing).remaining >= 2 && (
                              <button
                                type="button"
                                onClick={() => openClaimModal(listing, 'split')}
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#2D6A4F]/40 text-[#1B4332] hover:bg-[#D8F3DC]/60 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                              >
                                <Sparkles className="w-3.5 h-3.5" />
                                <span>Split NGOs</span>
                              </button>
                            )}
                          </>
                        )}

                        {(listing.status === 'Matched' || listing.status === 'Picked Up') && (
                          <button
                            type="button"
                            onClick={() => setHandoffListing(listing)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#2D6A4F]/40 bg-[#D8F3DC]/40 hover:bg-[#D8F3DC] text-[#1B4332] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                            <span>QR / OTP Handoff</span>
                          </button>
                        )}

                        {listing.status === 'Matched' && (
                          <button
                            type="button"
                            onClick={() => onAdvanceStatus(listing.id, 'Picked Up')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <Truck className="w-3.5 h-3.5" />
                            <span>Mark Picked Up</span>
                          </button>
                        )}

                        {listing.status === 'Picked Up' && (
                          <button
                            type="button"
                            onClick={() => onAdvanceStatus(listing.id, 'Delivered')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] text-white text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <PackageCheck className="w-3.5 h-3.5" />
                            <span>Confirm Delivered</span>
                          </button>
                        )}

                        {listing.status === 'Delivered' && (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#D8F3DC] text-[#1B4332] text-xs font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Logged in Donation Records</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {listing.status !== 'Delivered' && (
                      <AIRecommendationCard
                        accent={priority.isExpired ? 'amber' : 'green'}
                        autoLoad={false}
                        title={`ECO NOVA Smart Match · ${listing.id}`}
                        entry={{
                          id: listing.id,
                          title: listing.title,
                          category: rule.label,
                          estimatedMeals: listing.estimatedMeals,
                          estimatedWeightKg: listing.estimatedWeightKg,
                          distanceKm: listing.distanceKm,
                          remainingMinutes: priority.remainingMinutes,
                          isExpired: priority.isExpired,
                          priorityLabel: priority.urgencyBadge,
                          status: listing.status,
                        }}
                        candidates={{
                          verifiedReceivers: getRecommendedReceivers(listing)
                            .slice(0, 4)
                            .map((r) => ({
                              name: r.name,
                              type: r.type,
                              distanceKm: r.distanceKm,
                              dailyCapacityMeals: r.dailyCapacityMeals,
                            })),
                          biogasFallbackNote:
                            'Reroute directly to the nearest authorized Bhimavaram biogas plant if expired or unclaimed.',
                        }}
                      />
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Claim / Smart Multi-NGO Meal Allocation Modal */}
      {claimingListing && (() => {
        const counts = getMealCounts(claimingListing);
        const batchSum = splitRows.reduce(
          (sum, r) => sum + (Number.isFinite(r.requestedMeals) ? Math.max(0, Math.round(r.requestedMeals)) : 0),
          0
        );
        const projectedRemaining =
          allocationMode === 'single'
            ? counts.remaining - (Number.isFinite(requestedMeals) ? requestedMeals : 0)
            : counts.remaining - batchSum;
        const isOverAllocated = projectedRemaining < 0;

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="claim-modal-title"
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <div className="bg-white border border-[#E2E8F0] rounded-2xl max-w-xl w-full p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-[#2D6A4F]">
                  Smart Meal Allocation · {claimingListing.id}
                </p>
                <h3 id="claim-modal-title" className="font-display text-xl font-bold text-[#0F172A]">
                  Allocate Meals &amp; Schedule Pickup
                </h3>
                <p className="text-xs text-[#475569]">
                  {claimingListing.title} · Available{' '}
                  <strong className="text-[#0F172A]">{counts.remaining}</strong> of {counts.total}{' '}
                  meals from {claimingListing.donorName}
                </p>
              </div>

              {onBatchAllocateMeals && (
                <div className="flex items-center gap-1 p-1 bg-slate-100 border border-[#E2E8F0] rounded-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setAllocationMode('single');
                      setClaimError(null);
                    }}
                    className={`flex-1 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                      allocationMode === 'single'
                        ? 'bg-white text-[#0F172A] shadow-xs'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    Single NGO Allocation
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAllocationMode('split');
                      setClaimError(null);
                    }}
                    className={`flex-1 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                      allocationMode === 'split'
                        ? 'bg-white text-[#0F172A] shadow-xs'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    Split Across Multiple NGOs
                  </button>
                </div>
              )}

              {claimError && (
                <div
                  role="alert"
                  className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5 font-medium"
                >
                  {claimError}
                </div>
              )}

              {allocationMode === 'single' ? (
                <div className="space-y-4">
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-medium text-[#0F172A]">
                        Select Verified NGO, Orphanage, or Community Kitchen
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          const best = recommendNearestReceiver(claimingListing, receivers);
                          if (best) {
                            setSelectedReceiverId(best.receiver.id);
                            setAutoMatchReason(best.reason);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#D8F3DC] text-[#1B4332] hover:bg-[#1B4332] hover:text-white text-[11px] font-semibold transition-colors cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>Auto-Match Nearest NGO</span>
                      </button>
                    </div>
                    {autoMatchReason && (
                      <p className="text-[11px] font-medium text-[#1B4332] bg-[#D8F3DC]/40 border border-[#2D6A4F]/25 rounded-lg px-3 py-1.5">
                        {autoMatchReason}
                      </p>
                    )}
                    <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                      {getRecommendedReceivers(claimingListing).map((rec, index) => (
                        <label
                          key={rec.id}
                          className={`flex items-start justify-between gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                            selectedReceiverId === rec.id
                              ? 'border-[#1B4332] bg-[#D8F3DC]/35'
                              : 'border-[#E2E8F0] hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-start gap-2.5">
                            <input
                              type="radio"
                              name="receiver-choice"
                              checked={selectedReceiverId === rec.id}
                              onChange={() => setSelectedReceiverId(rec.id)}
                              className="mt-1 accent-[#1B4332]"
                            />
                            <div>
                              <p className="text-sm font-semibold text-[#0F172A]">
                                {rec.name}{' '}
                                {index === 0 && (
                                  <span className="ml-1 text-[11px] font-semibold text-[#2D6A4F]">
                                    (Best Match)
                                  </span>
                                )}
                              </p>
                              <p className="text-xs text-[#475569]">
                                {rec.type} · {rec.neighborhood} · Capacity {rec.dailyCapacityMeals}{' '}
                                meals/day
                              </p>
                            </div>
                          </div>
                          <span className="font-mono text-xs text-[#475569] whitespace-nowrap tabular-nums">
                            {rec.distanceKm} km
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="requested-meals-input"
                        className="block text-xs font-medium text-[#0F172A] mb-1.5"
                      >
                        Meals to Allocate (max {counts.remaining})
                      </label>
                      <input
                        id="requested-meals-input"
                        type="number"
                        min={1}
                        max={counts.remaining}
                        step={1}
                        value={requestedMeals}
                        onChange={(e) =>
                          setRequestedMeals(Math.max(0, Math.floor(Number(e.target.value) || 0)))
                        }
                        className="w-full font-mono rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm text-[#0F172A] tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
                      />
                    </div>
                    <div className="flex flex-col justify-end">
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { label: '25%', val: Math.max(1, Math.floor(counts.remaining * 0.25)) },
                          { label: '50%', val: Math.max(1, Math.floor(counts.remaining * 0.5)) },
                          { label: `All (${counts.remaining})`, val: counts.remaining },
                        ].map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => setRequestedMeals(preset.val)}
                            className="px-2.5 py-2 rounded-lg border border-[#E2E8F0] bg-slate-50 hover:bg-[#D8F3DC] text-xs font-medium text-[#0F172A] cursor-pointer"
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-[#475569]">
                    Assign partial quantities to multiple NGOs in a single atomic transaction.
                  </p>
                  {splitRows.map((row, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <select
                        value={row.receiverId}
                        onChange={(e) => {
                          const next = [...splitRows];
                          next[idx] = { ...next[idx], receiverId: e.target.value };
                          setSplitRows(next);
                        }}
                        className="flex-1 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-[#0F172A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
                      >
                        <option value="">Select NGO...</option>
                        {receivers.map((rec) => (
                          <option key={rec.id} value={rec.id}>
                            {rec.name} ({rec.distanceKm} km)
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min={1}
                        max={counts.remaining}
                        step={1}
                        aria-label={`Meals for NGO ${idx + 1}`}
                        value={row.requestedMeals}
                        onChange={(e) => {
                          const next = [...splitRows];
                          next[idx] = {
                            ...next[idx],
                            requestedMeals: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                          };
                          setSplitRows(next);
                        }}
                        className="w-24 font-mono rounded-xl border border-[#E2E8F0] px-2.5 py-2 text-xs text-[#0F172A] tabular-nums"
                      />
                      {splitRows.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setSplitRows(splitRows.filter((_, i) => i !== idx))}
                          className="px-2 py-2 rounded-lg text-xs text-red-700 hover:bg-red-50 cursor-pointer"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  ))}
                  {splitRows.length < receivers.length && (
                    <button
                      type="button"
                      onClick={() => {
                        const used = new Set(splitRows.map((r) => r.receiverId));
                        const nextRec = receivers.find((r) => !used.has(r.id));
                        setSplitRows([
                          ...splitRows,
                          { receiverId: nextRec?.id ?? '', requestedMeals: Math.max(1, Math.min(10, Math.max(1, projectedRemaining))) },
                        ]);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#1B4332] hover:underline cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Another NGO</span>
                    </button>
                  )}
                </div>
              )}

              {/* Live Remaining Quantity Summary */}
              <div
                className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between text-xs font-mono tabular-nums ${
                  isOverAllocated
                    ? 'bg-red-50 border-red-200 text-red-700'
                    : 'bg-[#D8F3DC]/40 border-[#2D6A4F]/25 text-[#1B4332]'
                }`}
              >
                <span>
                  Currently available: <strong>{counts.remaining}</strong> / {counts.total}
                </span>
                <span>
                  {isOverAllocated
                    ? `Over-allocated by ${Math.abs(projectedRemaining)} meals`
                    : `Remaining after save: ${projectedRemaining} meals`}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="pickup-slot"
                    className="block text-xs font-medium text-[#0F172A] mb-1.5"
                  >
                    Collection Pickup Slot
                  </label>
                  <select
                    id="pickup-slot"
                    value={pickupSlot}
                    onChange={(e) => setPickupSlot(e.target.value)}
                    className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm text-[#0F172A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
                  >
                    <option value="Within 45 minutes">Immediate dispatch (within 45 mins)</option>
                    <option value="Today, 15:30 – 16:30">Today, 15:30 – 16:30</option>
                    <option value="Today, 17:30 – 19:00">Today, 17:30 – 19:00</option>
                    <option value="Tomorrow, 09:00 – 10:30">Tomorrow, 09:00 – 10:30</option>
                  </select>
                </div>
                {allocationMode === 'single' && (
                  <div>
                    <label
                      htmlFor="allocation-note"
                      className="block text-xs font-medium text-[#0F172A] mb-1.5"
                    >
                      Allocation Note (Optional)
                    </label>
                    <input
                      id="allocation-note"
                      type="text"
                      placeholder="e.g., Insulated pickup crate"
                      value={allocationNotes}
                      onChange={(e) => setAllocationNotes(e.target.value)}
                      className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm text-[#0F172A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setClaimingListing(null)}
                  className="px-4 py-2 rounded-xl border border-[#E2E8F0] text-sm font-medium text-[#475569] hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={claimSubmitting || isOverAllocated}
                  onClick={() => void confirmClaim()}
                  className="px-4 py-2 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] disabled:opacity-50 text-white text-sm font-medium cursor-pointer"
                >
                  {claimSubmitting
                    ? 'Saving...'
                    : allocationMode === 'split'
                    ? `Confirm Split (${batchSum} meals)`
                    : `Allocate ${requestedMeals} Meals`}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {handoffListing && (
        <HandoffVerificationModal
          trackingId={handoffListing.trackingId ?? handoffListing.id}
          title={handoffListing.title}
          otpCode={handoffListing.otpCode}
          donorOrGenerator={handoffListing.donorName}
          destinationName={handoffListing.matchedReceiverName ?? 'Verified NGO Partner'}
          currentLocation={handoffListing.location}
          coords={handoffListing.coords}
          onVerifiedHandoff={async ({ nextStatus }) => {
            if (nextStatus === 'Completed / Delivered') {
              if (handoffListing.status === 'Matched') {
                onAdvanceStatus(handoffListing.id, 'Picked Up');
              } else if (handoffListing.status === 'Picked Up') {
                onAdvanceStatus(handoffListing.id, 'Delivered');
              }
            } else if (nextStatus === 'Cancelled / Rerouted') {
              onRerouteToBiogas(handoffListing.id);
            }
          }}
          onClose={() => setHandoffListing(null)}
        />
      )}
    </div>
  );
};
