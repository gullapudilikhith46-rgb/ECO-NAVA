import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpDown,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  Flame,
  Leaf,
  MapPin,
  QrCode,
  Route as RouteIcon,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useLocale } from '../contexts/LocaleContext.tsx';
import { econovaApi } from '../services/api.ts';
import type {
  BiogasFacility,
  FoodListing,
  GeoPoint,
  ImpactSummaryResponse,
  PathwayLabel,
  ReceiverOrg,
  TrackingItem,
  TrackingStatus,
  UploadedPhoto,
  UserRole,
} from '../types/econova.ts';
import { formatDistance, haversineDistanceKm } from '../utils/distance.ts';
import { exportRecordsToCsv } from '../utils/safetyAndPriority.ts';
import { buildMultiStopBundles } from '../utils/smartRouting.ts';
import { AIRecommendationCard } from './AIRecommendationCard.tsx';
import { EcoNovaMap } from './EcoNovaMap.tsx';
import { HandoffVerificationModal } from './HandoffVerificationModal.tsx';
import { PhotoUploader } from './PhotoUploader.tsx';

interface TrackingSystemPageProps {
  trackingItems: TrackingItem[];
  listings: FoodListing[];
  receivers: ReceiverOrg[];
  facilities: BiogasFacility[];
  role: UserRole;
  selectedTrackingId: string | null;
  userCoords: GeoPoint;
  liveTrackingCoords: Record<string, GeoPoint>;
  onSelectTrackingId: (trackingId: string | null) => void;
  onUpdateUserCoords: (coords: GeoPoint) => void;
  onUpdateLiveCoords: (trackingId: string, coords: GeoPoint) => void;
  onUpdateTrackingStatus: (
    trackingId: string,
    payload: {
      nextStatus: TrackingStatus;
      location: string;
      note: string;
      updatedByRole: string;
      photos?: UploadedPhoto[];
    }
  ) => Promise<void>;
}

const TRACKING_STAGES: TrackingStatus[] = [
  'Pending / Logged',
  'Confirmed / Assigned',
  'In Transit / Picked Up',
  'Completed / Delivered',
];

const ALL_STATUSES: TrackingStatus[] = [...TRACKING_STAGES, 'Cancelled / Rerouted'];

const ROLE_DISPLAY: Record<UserRole, string> = {
  donor: 'Donor',
  receiver: 'NGO Receiver',
  'biogas-operator': 'Biogas Operator',
  admin: 'Admin',
};

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getStatusBadgeClasses(status: TrackingStatus): string {
  switch (status) {
    case 'Completed / Delivered':
      return 'bg-[#D8F3DC] text-[#1B4332]';
    case 'In Transit / Picked Up':
      return 'bg-blue-50 text-[#1D4ED8] border border-blue-200';
    case 'Confirmed / Assigned':
      return 'bg-[#FEF3C7] text-[#B45309]';
    case 'Cancelled / Rerouted':
      return 'bg-amber-100 text-[#92400E] border border-amber-300';
    default:
      return 'bg-slate-100 text-[#0F172A]';
  }
}

export const TrackingSystemPage: React.FC<TrackingSystemPageProps> = ({
  trackingItems,
  listings,
  receivers,
  facilities,
  role,
  selectedTrackingId,
  userCoords,
  liveTrackingCoords,
  onSelectTrackingId,
  onUpdateUserCoords,
  onUpdateLiveCoords,
  onUpdateTrackingStatus,
}) => {
  const [lookupInput, setLookupInput] = useState(selectedTrackingId ?? '');
  const [lookupNotFound, setLookupNotFound] = useState<string | null>(null);
  const [drawerItem, setDrawerItem] = useState<TrackingItem | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [showHandoffModal, setShowHandoffModal] = useState(false);

  // Admin / Operator Status Updater State
  const [nextStatus, setNextStatus] = useState<TrackingStatus>('In Transit / Picked Up');
  const [updateLocation, setUpdateLocation] = useState('');
  const [updateNote, setUpdateNote] = useState('');
  const [updatePhotos, setUpdatePhotos] = useState<UploadedPhoto[]>([]);
  const [isUpdating, setIsUpdating] = useState(false);
  const [updateFeedback, setUpdateFeedback] = useState<string | null>(null);

  const canOperateStatusUpdater =
    role === 'receiver' || role === 'biogas-operator' || role === 'admin';

  const routeBundle = useMemo(
    () => buildMultiStopBundles(trackingItems, userCoords),
    [trackingItems, userCoords]
  );

  const { locale } = useLocale();

  // History Table Filters
  const [tableSearch, setTableSearch] = useState('');
  const [pathwayFilter, setPathwayFilter] = useState<PathwayLabel | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<TrackingStatus | 'all'>('all');
  const [maxDistanceKm, setMaxDistanceKm] = useState<number | null>(null);
  const [sortBy, setSortBy] = useState<'newest' | 'urgency'>('urgency');

  // ECO NOVA Smart Search & Summary State
  const [smartSearchInput, setSmartSearchInput] = useState('');
  const [smartSearchLoading, setSmartSearchLoading] = useState(false);
  const [smartSearchNote, setSmartSearchNote] = useState<string | null>(null);
  const [smartSearchError, setSmartSearchError] = useState<string | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryData, setSummaryData] = useState<ImpactSummaryResponse | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const activeItem = useMemo(() => {
    if (selectedTrackingId) {
      const found = trackingItems.find(
        (t) =>
          t.trackingId.toLowerCase() === selectedTrackingId.toLowerCase() ||
          t.linkedEntityId.toLowerCase() === selectedTrackingId.toLowerCase()
      );
      if (found) return found;
    }
    return trackingItems[0] ?? null;
  }, [trackingItems, selectedTrackingId]);

  useEffect(() => {
    if (selectedTrackingId) {
      setLookupInput(selectedTrackingId);
      setLookupNotFound(null);
    }
  }, [selectedTrackingId]);

  useEffect(() => {
    if (!activeItem) return;
    const idx = TRACKING_STAGES.indexOf(activeItem.status);
    if (idx >= 0 && idx < TRACKING_STAGES.length - 1) {
      setNextStatus(TRACKING_STAGES[idx + 1]);
    } else {
      setNextStatus(activeItem.status);
    }
    setUpdateLocation(activeItem.destinationLabel || activeItem.originLabel);
  }, [activeItem?.trackingId, activeItem?.status]);

  const handleLookupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = lookupInput.trim();
    if (!q) return;

    const localMatch = trackingItems.find(
      (t) =>
        t.trackingId.toLowerCase() === q.toLowerCase() ||
        t.linkedEntityId.toLowerCase() === q.toLowerCase()
    );

    if (localMatch) {
      setLookupNotFound(null);
      onSelectTrackingId(localMatch.trackingId);
      return;
    }

    try {
      const { trackingItem } = await econovaApi.fetchTrackingById(q);
      setLookupNotFound(null);
      onSelectTrackingId(trackingItem.trackingId);
    } catch {
      setLookupNotFound(`No tracking ID found for "${q}".`);
    }
  };

  const handleStatusUpdateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeItem) return;
    setIsUpdating(true);
    setUpdateFeedback(null);
    try {
      await onUpdateTrackingStatus(activeItem.trackingId, {
        nextStatus,
        location: updateLocation.trim() || activeItem.destinationLabel,
        note: updateNote.trim() || `Stage advanced to ${nextStatus}`,
        updatedByRole: ROLE_DISPLAY[role],
        photos: updatePhotos,
      });
      setUpdateNote('');
      setUpdatePhotos([]);
      setUpdateFeedback(`Recorded "${nextStatus}" for ${activeItem.trackingId}.`);
    } finally {
      setIsUpdating(false);
    }
  };

  const filteredTableItems = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    const filtered = trackingItems.filter((item) => {
      if (pathwayFilter !== 'all' && item.pathway !== pathwayFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (maxDistanceKm !== null) {
        const dist = haversineDistanceKm(userCoords, item.originCoords);
        if (dist > maxDistanceKm) return false;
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

    if (sortBy === 'urgency') {
      return [...filtered].sort((a, b) => b.urgencyRank - a.urgencyRank);
    }
    return [...filtered].sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  }, [trackingItems, tableSearch, pathwayFilter, statusFilter, maxDistanceKm, userCoords, sortBy]);

  const handleSmartSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = smartSearchInput.trim();
    if (!q) return;
    setSmartSearchLoading(true);
    setSmartSearchError(null);
    setSmartSearchNote(null);
    try {
      const parsed = await econovaApi.ai.smartSearch(q);
      setPathwayFilter(parsed.pathway);
      setStatusFilter(parsed.status);
      setMaxDistanceKm(parsed.maxDistanceKm);
      setTableSearch(parsed.searchQuery);
      setSortBy(parsed.sortBy);
      setSmartSearchNote(parsed.interpretation);
    } catch (err) {
      setSmartSearchError(
        err instanceof Error ? err.message : 'ECO NOVA Smart Search failed.'
      );
    } finally {
      setSmartSearchLoading(false);
    }
  };

  const handleSummarizeTracking = async () => {
    setSummaryLoading(true);
    setSummaryError(null);
    try {
      const byStatus = trackingItems.reduce<Record<string, number>>((acc, item) => {
        acc[item.status] = (acc[item.status] ?? 0) + 1;
        return acc;
      }, {});
      const res = await econovaApi.ai.summarize({
        scope: 'tracking',
        locale,
        metricsSnapshot: {
          totalTrackedCount: trackingItems.length,
          filteredCount: filteredTableItems.length,
          foodDonationCount: trackingItems.filter((t) => t.pathway === 'Food Donation').length,
          biogasCount: trackingItems.filter((t) => t.pathway === 'Waste-to-Biogas').length,
          statusBreakdown: byStatus,
          urgentPending: trackingItems
            .filter(
              (t) =>
                t.status !== 'Completed / Delivered' &&
                t.status !== 'Cancelled / Rerouted'
            )
            .slice(0, 6)
            .map((t) => ({
              trackingId: t.trackingId,
              pathway: t.pathway,
              status: t.status,
              urgencyLabel: t.urgencyLabel,
              distanceKm: Number(haversineDistanceKm(userCoords, t.originCoords).toFixed(2)),
            })),
        },
      });
      setSummaryData(res);
    } catch (err) {
      setSummaryData(null);
      setSummaryError(
        err instanceof Error ? err.message : 'Unable to summarize tracking logs.'
      );
    } finally {
      setSummaryLoading(false);
    }
  };

  const handleExportTrackingCsv = async () => {
    try {
      await econovaApi.downloadTrackingCsv({
        pathway: pathwayFilter,
        status: statusFilter,
        q: tableSearch,
        sort: sortBy,
      });
    } catch {
      exportRecordsToCsv(
        filteredTableItems.map((t) => ({
          trackingId: t.trackingId,
          linkedId: t.linkedEntityId,
          pathway: t.pathway,
          title: t.title,
          quantity: t.quantityLabel,
          origin: t.donorOrGenerator,
          destination: t.destinationName,
          status: t.status,
          updatedAt: t.updatedAt,
        })),
        [
          { key: 'trackingId', label: 'Tracking ID' },
          { key: 'linkedId', label: 'Linked ID' },
          { key: 'pathway', label: 'Pathway' },
          { key: 'title', label: 'Title' },
          { key: 'quantity', label: 'Quantity' },
          { key: 'origin', label: 'Origin' },
          { key: 'destination', label: 'Destination' },
          { key: 'status', label: 'Status' },
          { key: 'updatedAt', label: 'Last Updated' },
        ],
        'econova-tracking-logs.csv'
      );
    }
  };

  const activeStageIdx = activeItem ? TRACKING_STAGES.indexOf(activeItem.status) : -1;
  const activeDriverCoords = activeItem
    ? liveTrackingCoords[activeItem.trackingId] ?? activeItem.currentCoords
    : userCoords;
  const activeDistKm = activeItem
    ? haversineDistanceKm(activeDriverCoords, activeItem.destCoords)
    : 0;

  return (
    <div className="space-y-8">
      {/* Header + Search Lookup Bar */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 border-b border-[#E2E8F0] pb-6">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-[#2D6A4F]">
            Real-Time Logistics &amp; Verification · Two-Pathway Chain of Custody
          </p>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#0F172A]">
            Live Tracking &amp; Sustainability Map
          </h1>
          <p className="text-sm text-[#475569] max-w-2xl">
            Look up any <span className="font-mono font-semibold">ECO-2026-XXXX</span> tracking
            code, follow live courier routes around Bhimavaram, update handoff milestones with
            photo proof, or export full logs to CSV.
          </p>
        </div>

        <form onSubmit={handleLookupSubmit} className="w-full lg:w-[440px] space-y-2">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="Search by Tracking ID"
                value={lookupInput}
                onChange={(e) => {
                  setLookupInput(e.target.value);
                  if (lookupNotFound) setLookupNotFound(null);
                }}
                placeholder="Paste Tracking ID (e.g., ECO-2026-1044)"
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-[#E2E8F0] bg-white font-mono text-sm text-[#0F172A] placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2.5 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] text-white text-sm font-medium whitespace-nowrap cursor-pointer"
            >
              Track ID
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#475569]">
            <span>Quick lookup:</span>
            {trackingItems.slice(0, 4).map((t) => (
              <button
                key={t.trackingId}
                type="button"
                onClick={() => {
                  setLookupInput(t.trackingId);
                  setLookupNotFound(null);
                  onSelectTrackingId(t.trackingId);
                }}
                className={`font-mono px-2 py-0.5 rounded-md border cursor-pointer ${
                  activeItem?.trackingId === t.trackingId
                    ? 'bg-[#D8F3DC] border-[#2D6A4F]/40 text-[#1B4332] font-semibold'
                    : 'bg-white border-[#E2E8F0] hover:bg-slate-50'
                }`}
              >
                {t.trackingId}
              </button>
            ))}
          </div>
        </form>
      </div>

      {lookupNotFound && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl bg-[#FEF3C7] border border-amber-300 px-4 py-3 text-sm text-[#B45309]"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {lookupNotFound}
          </span>
          <button
            type="button"
            onClick={() => setLookupNotFound(null)}
            className="text-xs underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Active Tracking Visual Stepper + Admin/Operator Updater */}
      {activeItem && (
        <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left: Stepper & Chronological Timeline */}
          <div className="xl:col-span-7 bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-6 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-bold text-[#0F172A] bg-slate-100 px-2.5 py-1 rounded-lg">
                    {activeItem.trackingId}
                  </span>
                  <span className="font-mono text-xs text-[#475569]">
                    Ref: {activeItem.linkedEntityId}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-xs font-semibold ${
                      activeItem.pathway === 'Food Donation'
                        ? 'bg-[#D8F3DC] text-[#1B4332]'
                        : 'bg-[#FEF3C7] text-[#B45309]'
                    }`}
                  >
                    {activeItem.pathway === 'Food Donation' ? (
                      <Leaf className="w-3 h-3" />
                    ) : (
                      <Flame className="w-3 h-3" />
                    )}
                    {activeItem.pathway}
                  </span>
                </div>
                <h2 className="font-display text-xl font-bold text-[#0F172A]">
                  {activeItem.title}
                </h2>
                <p className="text-xs text-[#475569]">
                  {activeItem.donorOrGenerator} →{' '}
                  <strong className="text-[#0F172A]">{activeItem.destinationName}</strong> ·{' '}
                  {activeItem.quantityLabel}
                </p>
              </div>

              <div className="text-left sm:text-right space-y-1.5 shrink-0">
                <div className="flex flex-wrap sm:justify-end items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-semibold ${getStatusBadgeClasses(
                      activeItem.status
                    )}`}
                  >
                    {activeItem.status}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowHandoffModal(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-[#2D6A4F]/40 bg-[#D8F3DC]/40 hover:bg-[#D8F3DC] text-[#1B4332] text-xs font-semibold cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>QR / OTP</span>
                  </button>
                </div>
                <p className="font-mono text-xs text-[#475569] tabular-nums">
                  {formatDistance(activeDistKm)} to destination
                </p>
              </div>
            </div>

            {/* 4-Stage Visual Stepper UI */}
            {activeItem.status === 'Cancelled / Rerouted' ? (
              <div className="rounded-xl bg-[#FEF3C7] border border-amber-300 p-4 flex items-center gap-3 text-sm text-[#B45309]">
                <Flame className="w-5 h-5 shrink-0" />
                <div>
                  <p className="font-semibold">Cancelled / Rerouted to Biogas Recovery</p>
                  <p className="text-xs mt-0.5">
                    This batch exited Pathway 1 and was diverted to anaerobic biogas conversion.
                  </p>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                {TRACKING_STAGES.map((stage, i) => {
                  const completed = activeStageIdx >= i;
                  const isCurrent = activeStageIdx === i;
                  const matchingEvt = activeItem.timeline.find((e) => e.status === stage);
                  return (
                    <div
                      key={stage}
                      className={`rounded-xl border p-3 space-y-1.5 transition-colors ${
                        isCurrent
                          ? 'border-[#1B4332] bg-[#D8F3DC]/35'
                          : completed
                          ? 'border-[#2D6A4F]/30 bg-slate-50/70'
                          : 'border-[#E2E8F0] bg-white opacity-65'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-mono ${
                            completed
                              ? 'bg-[#1B4332] text-white'
                              : 'bg-slate-100 text-slate-500 border border-[#E2E8F0]'
                          }`}
                        >
                          {completed ? <Check className="w-3 h-3" /> : i + 1}
                        </span>
                        {matchingEvt && (
                          <span className="font-mono text-[10px] text-[#475569]">
                            {formatDateTime(matchingEvt.timestamp)}
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-semibold text-[#0F172A] leading-tight">
                        {stage}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Detailed Audit Stage Timeline */}
            <div className="border-t border-slate-100 pt-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#0F172A]">
                  Stage History &amp; Proof Timeline
                </h3>
                <span className="font-mono text-xs text-[#475569]">
                  {activeItem.timeline.length} events
                </span>
              </div>

              <ol className="relative border-l-2 border-slate-200 ml-2.5 space-y-5">
                {[...activeItem.timeline].reverse().map((evt, idx) => (
                  <li key={evt.id} className="pl-5 relative">
                    <span
                      className={`absolute -left-[9px] top-1 w-4 h-4 rounded-full border-2 border-white ${
                        idx === 0 ? 'bg-[#1B4332]' : 'bg-slate-300'
                      }`}
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#0F172A]">{evt.status}</span>
                      <span className="font-mono text-[11px] text-[#475569] tabular-nums">
                        {formatDateTime(evt.timestamp)}
                      </span>
                    </div>
                    <p className="text-xs text-[#475569] mt-1 leading-relaxed">{evt.note}</p>
                    <p className="text-[11px] text-slate-500 mt-1 flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3 h-3" />
                        {evt.location}
                      </span>
                      {evt.updatedByRole && (
                        <>
                          <span>·</span>
                          <span>Updated by {evt.updatedByRole}</span>
                        </>
                      )}
                    </p>
                    {evt.photos && evt.photos.length > 0 && (
                      <div className="flex flex-wrap gap-2 mt-2">
                        {evt.photos.map((ph) => (
                          <button
                            key={ph.id}
                            type="button"
                            onClick={() => setLightboxUrl(ph.url)}
                            className="w-14 h-14 rounded-lg overflow-hidden border border-[#E2E8F0] cursor-pointer"
                          >
                            <img
                              src={ph.url}
                              alt={ph.caption || 'Stage proof photo'}
                              className="w-full h-full object-cover"
                            />
                          </button>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ol>

              {activeItem.photos.length > 0 && (
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <p className="text-xs font-semibold text-[#0F172A]">
                    Attached Batch Photos ({activeItem.photos.length})
                  </p>
                  <div className="flex flex-wrap gap-2.5">
                    {activeItem.photos.map((ph) => (
                      <button
                        key={ph.id}
                        type="button"
                        onClick={() => setLightboxUrl(ph.url)}
                        className="group relative w-20 h-20 rounded-xl overflow-hidden border border-[#E2E8F0] cursor-pointer"
                      >
                        <img
                          src={ph.url}
                          alt={ph.caption || 'Verification photo'}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right: Admin / Operator Status Updater Panel (Role-Gated) */}
          {canOperateStatusUpdater ? (
            <form
              onSubmit={handleStatusUpdateSubmit}
              className="xl:col-span-5 bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-5 shadow-xs"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-bold text-[#0F172A]">
                    Operator Status Updater
                  </h3>
                  <p className="text-xs text-[#475569] mt-0.5">
                    Advance milestone for <span className="font-mono">{activeItem.trackingId}</span>{' '}
                    as <strong className="text-[#0F172A]">{ROLE_DISPLAY[role]}</strong>
                  </p>
                </div>
                <ShieldCheck className="w-5 h-5 text-[#1B4332] shrink-0" />
              </div>

              {updateFeedback && (
                <div
                  role="status"
                  className="rounded-xl bg-[#D8F3DC] border border-[#2D6A4F]/30 px-3.5 py-2.5 text-xs font-medium text-[#1B4332] flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{updateFeedback}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="tracking-next-status"
                  className="block text-xs font-medium text-[#0F172A] mb-1.5"
                >
                  Next Tracking Stage
                </label>
                <select
                  id="tracking-next-status"
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value as TrackingStatus)}
                  className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 text-sm text-[#0F172A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
                >
                  {ALL_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="tracking-location-note"
                  className="block text-xs font-medium text-[#0F172A] mb-1.5"
                >
                  Checkpoint Location
                </label>
                <input
                  id="tracking-location-note"
                  type="text"
                  required
                  value={updateLocation}
                  onChange={(e) => setUpdateLocation(e.target.value)}
                  placeholder="e.g., JP Road Sector Handover Gate"
                  className="w-full rounded-xl border border-[#E2E8F0] px-3.5 py-2 text-sm text-[#0F172A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
                />
              </div>

              <div>
                <label
                  htmlFor="tracking-stage-note"
                  className="block text-xs font-medium text-[#0F172A] mb-1.5"
                >
                  Handoff / Verification Note
                </label>
                <textarea
                  id="tracking-stage-note"
                  rows={2}
                  value={updateNote}
                  onChange={(e) => setUpdateNote(e.target.value)}
                  placeholder="e.g., Sealed trays verified by NGO coordinator; zero spillage."
                  className="w-full rounded-xl border border-[#E2E8F0] px-3.5 py-2 text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
                />
              </div>

              <PhotoUploader
                photos={updatePhotos}
                onChange={setUpdatePhotos}
                maxPhotos={3}
                label="Attach Milestone Instant Photo (Optional)"
                helperText="Live camera capture only · Pre-taken gallery uploads are disabled"
              />

              <button
                type="submit"
                disabled={isUpdating}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>{isUpdating ? 'Recording Timestamp...' : 'Update Status & Record Timestamp'}</span>
              </button>
            </form>
          ) : (
            <div className="xl:col-span-5 bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-4 shadow-xs">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#FEF3C7] text-[#B45309] flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display text-base font-bold text-[#0F172A]">
                    Read-Only Chain-of-Custody View
                  </h3>
                  <p className="text-xs text-[#475569] mt-1 leading-relaxed">
                    Direct stage advances are restricted to{' '}
                    <strong className="text-[#0F172A]">NGO Receiver</strong>,{' '}
                    <strong className="text-[#0F172A]">Biogas Operator</strong>, and{' '}
                    <strong className="text-[#0F172A]">Admin</strong> accounts. Donors can share
                    the QR / 4-digit OTP code at pickup.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowHandoffModal(true)}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] text-white text-xs font-semibold cursor-pointer"
              >
                <QrCode className="w-4 h-4" />
                <span>Open QR &amp; 4-Digit Handoff Pass</span>
              </button>
            </div>
          )}
        </section>
      )}

      {activeItem && (
        <section aria-label="ECO NOVA Dispatch Recommendation">
          <AIRecommendationCard
            accent={activeItem.pathway === 'Waste-to-Biogas' ? 'amber' : 'green'}
            autoLoad={false}
            title={`ECO NOVA Routing Advice · ${activeItem.trackingId}`}
            entry={{
              trackingId: activeItem.trackingId,
              pathway: activeItem.pathway,
              title: activeItem.title,
              quantityLabel: activeItem.quantityLabel,
              status: activeItem.status,
              urgencyLabel: activeItem.urgencyLabel,
              urgencyRank: activeItem.urgencyRank,
              estimatedWindow: activeItem.estimatedWindow,
              distanceKm: Number(activeDistKm.toFixed(2)),
            }}
            candidates={{
              receivers: receivers.slice(0, 4).map((r) => ({
                name: r.name,
                type: r.type,
                distanceKm: r.coords
                  ? Number(haversineDistanceKm(activeItem.originCoords, r.coords).toFixed(2))
                  : r.distanceKm,
                capacityMeals: r.dailyCapacityMeals,
              })),
              biogasFacilities: facilities.slice(0, 4).map((f) => ({
                name: f.name,
                distanceKm: f.coords
                  ? Number(haversineDistanceKm(activeItem.originCoords, f.coords).toFixed(2))
                  : f.distanceKm,
                availableCapacityKg: f.availableCapacityKg,
              })),
            }}
          />
        </section>
      )}

      {/* Smart Multi-Stop Route Bundling */}
      {routeBundle.stops.length > 0 && (
        <section className="bg-white border border-[#E2E8F0] rounded-2xl p-5 sm:p-6 space-y-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#D8F3DC] text-[#1B4332] flex items-center justify-center">
                <RouteIcon className="w-4 h-4" />
              </div>
              <div>
                <h2 className="font-display text-base font-bold text-[#0F172A]">
                  Smart Multi-Stop Bhimavaram Collection Bundle
                </h2>
                <p className="text-xs text-[#475569]">{routeBundle.savingsNote}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 text-xs font-mono">
              <span className="px-2.5 py-1 rounded-lg bg-[#D8F3DC]/60 text-[#1B4332] font-semibold">
                {routeBundle.stops.length} stops · {routeBundle.totalDistanceKm} km
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-[#0F172A] font-semibold">
                ~{routeBundle.estimatedTotalMinutes} min total
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {routeBundle.stops.slice(0, 3).map((stop, idx) => (
              <button
                key={stop.trackingId}
                type="button"
                onClick={() => onSelectTrackingId(stop.trackingId)}
                className="text-left p-3.5 rounded-xl border border-[#E2E8F0] hover:border-[#1B4332]/50 hover:bg-slate-50/70 transition-colors space-y-1 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                  <span className="font-bold text-[#1B4332]">
                    Stop #{idx + 1} · {stop.trackingId}
                  </span>
                  <span className="text-[#475569]">+{stop.legDistanceKm} km</span>
                </div>
                <p className="text-xs font-semibold text-[#0F172A] truncate">{stop.title}</p>
                <p className="text-[11px] text-[#475569] truncate">
                  {stop.originLabel} → {stop.destinationName}
                </p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Interactive Google Maps Integration */}
      <section aria-label="Interactive Google Map and Live Route Tracking">
        <EcoNovaMap
          listings={listings}
          receivers={receivers}
          facilities={facilities}
          trackingItems={trackingItems}
          selectedTrackingId={activeItem?.trackingId ?? null}
          userCoords={userCoords}
          liveTrackingCoords={liveTrackingCoords}
          onUpdateUserCoords={onUpdateUserCoords}
          onUpdateLiveCoords={onUpdateLiveCoords}
          onSelectTrackingId={(id) => onSelectTrackingId(id)}
          onUsePickedAddress={(address) => setUpdateLocation(address)}
        />
      </section>

      {/* Searchable, Filterable History Table + CSV Export */}
      <section className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden shadow-xs">
        <div className="px-6 py-4 border-b border-[#E2E8F0] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-[#0F172A]">
              All Tracked Pickups &amp; Deliveries ({filteredTableItems.length})
            </h2>
            <p className="text-xs text-[#475569]">
              Click any entry to inspect its full stage timeline or open the quick-view drawer
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
            <button
              type="button"
              onClick={() => void handleSummarizeTracking()}
              disabled={summaryLoading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[#1B4332] text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <Sparkles className={`w-3.5 h-3.5 ${summaryLoading ? 'animate-pulse' : ''}`} />
              <span>{summaryLoading ? 'Summarizing…' : 'Summarize with ECO NOVA'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportTrackingCsv}
              disabled={filteredTableItems.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-medium whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Tracking CSV ({filteredTableItems.length})</span>
            </button>
          </div>
        </div>

        {(summaryLoading || summaryError || summaryData) && (
          <div className="mx-4 mt-4 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5 text-xs space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-[#1B4332]">
                <Sparkles className="w-3.5 h-3.5" />
                <span>{summaryData?.headline || 'ECO NOVA Tracking Summary'}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSummaryData(null);
                  setSummaryError(null);
                }}
                aria-label="Close tracking summary"
                className="text-[#475569] hover:text-[#0F172A] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {summaryLoading && (
              <div className="space-y-1.5 animate-pulse">
                <div className="h-3 bg-emerald-200/60 rounded w-3/4" />
                <div className="h-3 bg-emerald-200/60 rounded w-1/2" />
              </div>
            )}
            {!summaryLoading && summaryError && (
              <div role="alert" className="flex items-start justify-between gap-2 bg-red-50 border border-red-200 text-red-800 rounded-lg p-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{summaryError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSummarizeTracking()}
                  className="underline font-semibold cursor-pointer"
                >
                  Retry
                </button>
              </div>
            )}
            {!summaryLoading && summaryData && (
              <div className="space-y-1.5 text-[#334155]">
                <p className="text-[#0F172A]">{summaryData.summary}</p>
                {summaryData.suggestedActions.length > 0 && (
                  <p className="text-[11px]">
                    <strong className="text-[#1B4332]">Next actions:</strong>{' '}
                    {summaryData.suggestedActions.join(' · ')}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* ECO NOVA Smart Search Bar */}
        <form
          onSubmit={handleSmartSearchSubmit}
          className="px-4 pt-4 pb-2 bg-slate-50/50 space-y-2"
        >
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative flex-1">
              <Sparkles className="w-4 h-4 text-[#1B4332] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                maxLength={240}
                value={smartSearchInput}
                onChange={(e) => setSmartSearchInput(e.target.value)}
                placeholder='Smart Search: e.g., "show pending food pickups within 5 km"'
                className="w-full pl-10 pr-3.5 py-2 rounded-xl border border-emerald-200 bg-white text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B4332]/25"
              />
            </div>
            <button
              type="submit"
              disabled={smartSearchLoading || !smartSearchInput.trim()}
              className="px-4 py-2 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              {smartSearchLoading ? 'Parsing…' : 'Apply Smart Filter'}
            </button>
          </div>
          {smartSearchNote && (
            <p className="text-[11px] text-[#1B4332] font-medium px-1">
              ECO NOVA filter applied: {smartSearchNote}
            </p>
          )}
          {smartSearchError && (
            <p role="alert" className="text-[11px] text-red-700 font-medium px-1">
              {smartSearchError}
            </p>
          )}
        </form>

        <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={tableSearch}
              onChange={(e) => setTableSearch(e.target.value)}
              placeholder="Filter by tracking ID, donor, NGO, or item..."
              className="w-full pl-10 pr-3.5 py-2 rounded-xl border border-[#E2E8F0] bg-white text-sm text-[#0F172A]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {maxDistanceKm !== null && (
              <button
                type="button"
                onClick={() => setMaxDistanceKm(null)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-100 text-[#1B4332] text-xs font-semibold cursor-pointer"
              >
                <span>Within {maxDistanceKm} km</span>
                <X className="w-3 h-3" />
              </button>
            )}

            <select
              aria-label="Filter tracking by pathway"
              value={pathwayFilter}
              onChange={(e) => setPathwayFilter(e.target.value as PathwayLabel | 'all')}
              className="text-xs font-medium text-[#0F172A] bg-white border border-[#E2E8F0] rounded-xl px-3 py-2"
            >
              <option value="all">All Pathways</option>
              <option value="Food Donation">Food Donation</option>
              <option value="Waste-to-Biogas">Waste-to-Biogas</option>
            </select>

            <select
              aria-label="Filter tracking by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as TrackingStatus | 'all')}
              className="text-xs font-medium text-[#0F172A] bg-white border border-[#E2E8F0] rounded-xl px-3 py-2"
            >
              <option value="all">All Stages</option>
              {ALL_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setSortBy((prev) => (prev === 'urgency' ? 'newest' : 'urgency'))}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-xs font-medium text-[#0F172A] cursor-pointer"
            >
              <ArrowUpDown className="w-3.5 h-3.5 text-[#475569]" />
              <span>Sort: {sortBy === 'urgency' ? 'Highest Urgency' : 'Newest'}</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-slate-50/75 text-xs font-medium text-[#475569]">
                <th className="py-3 px-5">Tracking ID</th>
                <th className="py-3 px-4">Pathway</th>
                <th className="py-3 px-4">Item / Batch</th>
                <th className="py-3 px-4">Route (Origin → Dest)</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Updated</th>
                <th className="py-3 px-5 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredTableItems.map((item) => (
                <tr
                  key={item.trackingId}
                  onClick={() => onSelectTrackingId(item.trackingId)}
                  className={`hover:bg-slate-50/80 transition-colors cursor-pointer ${
                    activeItem?.trackingId === item.trackingId ? 'bg-[#D8F3DC]/20' : ''
                  }`}
                >
                  <td className="py-3.5 px-5 font-mono text-xs font-bold text-[#0F172A] whitespace-nowrap">
                    {item.trackingId}
                  </td>
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-xs font-semibold ${
                        item.pathway === 'Food Donation'
                          ? 'bg-[#D8F3DC] text-[#1B4332]'
                          : 'bg-[#FEF3C7] text-[#B45309]'
                      }`}
                    >
                      {item.pathway}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 font-medium text-[#0F172A]">
                    <p className="truncate max-w-[220px]">{item.title}</p>
                    <p className="text-[11px] text-[#475569]">{item.urgencyLabel}</p>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-[#475569]">
                    {item.donorOrGenerator} → {item.destinationName}
                  </td>
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold ${getStatusBadgeClasses(
                        item.status
                      )}`}
                    >
                      {item.status}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 font-mono text-xs text-[#475569] whitespace-nowrap">
                    {formatDateTime(item.updatedAt)}
                  </td>
                  <td className="py-3.5 px-5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDrawerItem(item);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#1B4332] hover:underline cursor-pointer"
                    >
                      <span>Quick View</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Quick-View Slide-Over Drawer */}
      {drawerItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex justify-end"
          onClick={() => setDrawerItem(null)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={`Tracking details ${drawerItem.trackingId}`}
            className="w-full max-w-md bg-white h-full border-l border-[#E2E8F0] shadow-2xl p-6 overflow-y-auto space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono text-xs font-bold text-[#1B4332]">
                  {drawerItem.trackingId} · {drawerItem.linkedEntityId}
                </p>
                <h3 className="font-display text-lg font-bold text-[#0F172A] mt-1">
                  {drawerItem.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDrawerItem(null)}
                aria-label="Close quick view"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 border border-[#E2E8F0] p-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-[#475569]">Current Stage</span>
                <span className="font-semibold text-[#0F172A]">{drawerItem.status}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#475569]">Origin</span>
                <span className="font-medium text-[#0F172A] text-right">
                  {drawerItem.originLabel}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#475569]">Destination</span>
                <span className="font-medium text-[#0F172A] text-right">
                  {drawerItem.destinationName}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#475569]">Window</span>
                <span className="font-mono text-[#0F172A]">{drawerItem.estimatedWindow}</span>
              </div>
            </div>

            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-[#0F172A]">Recorded Milestones</h4>
              {drawerItem.timeline.map((ev) => (
                <div
                  key={ev.id}
                  className="p-3 rounded-xl border border-[#E2E8F0] space-y-1 text-xs"
                >
                  <div className="flex items-center justify-between font-semibold text-[#0F172A]">
                    <span>{ev.status}</span>
                    <span className="font-mono text-[11px] text-[#475569]">
                      {formatDateTime(ev.timestamp)}
                    </span>
                  </div>
                  <p className="text-[#475569]">{ev.note}</p>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                onSelectTrackingId(drawerItem.trackingId);
                setDrawerItem(null);
              }}
              className="w-full py-2.5 rounded-xl bg-[#1B4332] text-white text-xs font-semibold cursor-pointer"
            >
              Load in Live Tracker &amp; Map
            </button>
          </aside>
        </div>
      )}

      {/* Photo Lightbox */}
      {lightboxUrl && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/75 flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <img
            src={lightboxUrl}
            alt="Full size proof"
            className="max-h-[80vh] max-w-full rounded-2xl border border-white/20"
          />
        </div>
      )}

      {showHandoffModal && activeItem && (
        <HandoffVerificationModal
          trackingId={activeItem.trackingId}
          title={activeItem.title}
          otpCode={activeItem.otpCode}
          donorOrGenerator={activeItem.donorOrGenerator}
          destinationName={activeItem.destinationName}
          currentLocation={updateLocation || activeItem.destinationLabel || activeItem.originLabel}
          coords={activeItem.currentCoords}
          onVerifiedHandoff={
            canOperateStatusUpdater
              ? async ({ nextStatus: targetStatus, location: loc, note }) => {
                  await onUpdateTrackingStatus(activeItem.trackingId, {
                    nextStatus: targetStatus,
                    location: loc,
                    note,
                    updatedByRole: ROLE_DISPLAY[role],
                  });
                }
              : undefined
          }
          onClose={() => setShowHandoffModal(false)}
        />
      )}
    </div>
  );
};
