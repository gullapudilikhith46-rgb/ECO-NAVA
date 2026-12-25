/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, RotateCcw, WifiOff } from 'lucide-react';
import { BiogasPortalPage } from './components/BiogasPortalPage';
import { DemandForecastPage } from './components/DemandForecastPage';
import { DonationRecordsPage } from './components/DonationRecordsPage';
import {
  FoodDonationPage,
  PrefillListingData,
} from './components/FoodDonationPage';
import { Navbar } from './components/Navbar';
import { NotificationBell } from './components/NotificationBell';
import { NotificationDrawer } from './components/NotificationDrawer';
import { NotificationSettingsModal } from './components/NotificationSettingsModal';
import { NotificationToast } from './components/NotificationToast';
import { OverviewPage } from './components/OverviewPage';
import { TrackingSystemPage } from './components/TrackingSystemPage';
import { AiDispatchHubPage } from './components/AiDispatchHubPage';
import { AIAssistantDrawer } from './components/AIAssistantDrawer';
import { WasteScannerPage } from './components/WasteScannerPage';
import { SmartBookingPage } from './components/SmartBookingPage';
import { EcoPointsPage } from './components/EcoPointsPage';
import { DriverDashboardPage } from './components/DriverDashboardPage';
import { AdminDashboardPage } from './components/AdminDashboardPage';
import { ImpactCalculatorPage } from './components/ImpactCalculatorPage';
import { ComplaintsPage } from './components/ComplaintsPage';
import { IntelligenceCenterPage } from './components/IntelligenceCenterPage';
import { NextGenHubPage } from './components/NextGenHubPage';
import { NgoReceiverPortalPage } from './components/NgoReceiverPortalPage';
import { V42PlatformHubPage } from './components/V42PlatformHubPage';
import { ExpressRescuePage } from './components/ExpressRescuePage';
import { AccessibilityToolbarModal } from './components/AccessibilityToolbarModal';
import { VoiceStudioModal } from './components/VoiceStudioModal';
import { ProfileModal } from './components/ProfileModal';
import { AuthPortalPage } from './components/auth/AuthPortalPage';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { useAuth } from './contexts/AuthContext';
import { useLocale } from './contexts/LocaleContext';
import { useNotifications } from './context/NotificationContext';
import {
  INITIAL_BIOGAS_FACILITIES,
  INITIAL_BIOGAS_MONTHLY,
  INITIAL_DONATION_RECORDS,
  INITIAL_FOOD_LISTINGS,
  INITIAL_FORECAST_ITEMS,
  INITIAL_RECEIVERS,
  INITIAL_TRACKING_ITEMS,
  INITIAL_WASTE_REQUESTS,
} from './data/mockData';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { evaluateNewListingNotification } from './utils/notificationEngine';
import { econovaApi } from './services/api';
import {
  appendAuditLogToFirestore,
  saveListingToFirestore,
  saveRecordToFirestore,
  saveTrackingToFirestore,
  saveWasteRequestToFirestore,
  seedDemoFirestoreBatch,
  subscribeWorkspaceAuditLogs,
  updateListingInFirestore,
  updateTrackingStatusInFirestore,
  updateWasteRequestInFirestore,
} from './services/firestoreSync';
import {
  AuditLogEntry,
  BiogasFacility,
  BiogasMonthlyMetric,
  BiogasStatus,
  DonationRecord,
  DonationStatus,
  FoodListing,
  GeoPoint,
  MealAllocationStatus,
  NavTab,
  PendingOfflineAction,
  ReceiverOrg,
  SurplusForecastItem,
  TrackingItem,
  TrackingStatus,
  UploadedPhoto,
  UserRole,
  WastePickupRequest,
  WasteScanRecord,
} from './types/econova';
import { BHIMAVARAM_CENTER } from './utils/distance';
import {
  enqueueOfflineAction,
  loadOfflineQueue,
  saveOfflineQueue,
} from './utils/offlineQueue';

const PATH_TO_TAB: Record<string, NavTab> = {
  '/': 'overview',
  '/overview': 'overview',
  '/food-donation': 'food-donation',
  '/demand-forecast': 'demand-forecast',
  '/waste-to-biogas': 'waste-to-biogas',
  '/tracking-map': 'tracking-map',
  '/donation-records': 'donation-records',
  '/ai-dispatch': 'ai-hub',
  '/waste-scanner': 'waste-scanner',
  '/smart-booking': 'smart-booking',
  '/ecopoints': 'ecopoints',
  '/driver-dashboard': 'driver-dashboard',
  '/admin-dashboard': 'admin-dashboard',
  '/impact-calculator': 'impact-calculator',
  '/complaints': 'complaints',
  '/intelligence': 'intelligence-center',
  '/next-gen': 'next-gen-hub',
  '/ngo-portal': 'ngo-portal',
  '/v42': 'v42-hub',
};

const TAB_TO_PATH: Record<NavTab, string> = {
  overview: '/',
  'food-donation': '/food-donation',
  'demand-forecast': '/demand-forecast',
  'waste-to-biogas': '/waste-to-biogas',
  'tracking-map': '/tracking-map',
  'donation-records': '/donation-records',
  'ai-hub': '/ai-dispatch',
  'waste-scanner': '/waste-scanner',
  'smart-booking': '/smart-booking',
  ecopoints: '/ecopoints',
  'driver-dashboard': '/driver-dashboard',
  'admin-dashboard': '/admin-dashboard',
  'impact-calculator': '/impact-calculator',
  complaints: '/complaints',
  'intelligence-center': '/intelligence',
  'next-gen-hub': '/next-gen',
  'ngo-portal': '/ngo-portal',
  'v42-hub': '/v42',
};

function resolveInitialTab(): NavTab {
  if (typeof window === 'undefined') return 'overview';
  return PATH_TO_TAB[window.location.pathname] ?? 'overview';
}

function resolveExpressToken(pathname: string): string | null {
  const match = pathname.match(/^\/express\/([a-zA-Z0-9_-]+)/);
  return match ? match[1] : null;
}

export default function App() {
  const {
    user,
    firebaseUser,
    isAuthenticated,
    authView,
    openAuthView,
    closeAuthView,
  } = useAuth();
  const { t } = useLocale();
  const {
    notify,
    preferences: notifPrefs,
    userLocation: notifUserLocation,
    setMonitoredListings,
    registerActionHandler,
  } = useNotifications();
  const isOnline = useOnlineStatus();

  const [activeTab, setActiveTab] = useState<NavTab>(resolveInitialTab);
  const [expressToken, setExpressToken] = useState<string | null>(() =>
    typeof window === 'undefined' ? null : resolveExpressToken(window.location.pathname)
  );
  const [adminRolePreview, setAdminRolePreview] = useState<UserRole>('admin');
  const [openCreateFormOnDonation, setOpenCreateFormOnDonation] = useState(false);

  const [listings, setListings] = useState<FoodListing[]>(INITIAL_FOOD_LISTINGS);
  const [receivers, setReceivers] = useState<ReceiverOrg[]>(INITIAL_RECEIVERS);
  const [records, setRecords] = useState<DonationRecord[]>(INITIAL_DONATION_RECORDS);
  const [forecasts, setForecasts] = useState<SurplusForecastItem[]>(INITIAL_FORECAST_ITEMS);
  const [facilities, setFacilities] = useState<BiogasFacility[]>(INITIAL_BIOGAS_FACILITIES);
  const [wasteRequests, setWasteRequests] = useState<WastePickupRequest[]>(
    INITIAL_WASTE_REQUESTS
  );
  const [monthlyBiogas, setMonthlyBiogas] = useState<BiogasMonthlyMetric[]>(
    INITIAL_BIOGAS_MONTHLY
  );
  const [trackingItems, setTrackingItems] = useState<TrackingItem[]>(INITIAL_TRACKING_ITEMS);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [selectedTrackingId, setSelectedTrackingId] = useState<string | null>(
    INITIAL_TRACKING_ITEMS[0]?.trackingId ?? null
  );

  const [userCoords, setUserCoords] = useState<GeoPoint>(BHIMAVARAM_CENTER);
  const [liveTrackingCoords, setLiveTrackingCoords] = useState<Record<string, GeoPoint>>({});
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);
  const [queuedActions, setQueuedActions] = useState<PendingOfflineAction[]>(() =>
    loadOfflineQueue()
  );

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [apiError, setApiError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [prefillListing, setPrefillListing] = useState<PrefillListingData | null>(null);
  const [prefillScan, setPrefillScan] = useState<WasteScanRecord | null>(null);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showAccessibilityModal, setShowAccessibilityModal] = useState(false);
  const [showVoiceStudio, setShowVoiceStudio] = useState(false);

  const effectiveRole: UserRole =
    user?.role === 'admin' ? adminRolePreview : user?.role ?? 'donor';

  useEffect(() => {
    if (user?.role === 'admin') {
      setAdminRolePreview('admin');
    }
  }, [user?.id, user?.role]);

  // Listen for browser back/forward history changes
  useEffect(() => {
    const onPopState = () => {
      const p = window.location.pathname;
      const nextExpress = resolveExpressToken(p);
      setExpressToken(nextExpress);
      if (nextExpress) {
        closeAuthView();
        return;
      }
      if (p === '/login') openAuthView('login');
      else if (p === '/register') openAuthView('register');
      else if (p === '/forgot-password') openAuthView('forgot-password');
      else if (p === '/reset-password') openAuthView('reset-password');
      else {
        closeAuthView();
        setActiveTab(PATH_TO_TAB[p] ?? 'overview');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [openAuthView, closeAuthView]);

  // Listen for Google Maps Platform quota events
  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  const hydrateBackendState = useCallback(async () => {
    try {
      const data = await econovaApi.fetchState();
      setListings(data.listings);
      setReceivers(data.receivers);
      setRecords(data.records);
      setForecasts(data.forecasts);
      setFacilities(data.facilities);
      setWasteRequests(data.wasteRequests);
      setMonthlyBiogas(data.monthlyBiogas);
      if (Array.isArray(data.trackingItems)) {
        setTrackingItems(data.trackingItems);
      }
      if (Array.isArray(data.auditLogs)) {
        setAuditLogs(data.auditLogs);
      }
      setNowMs(data.serverTimeMs);
      setApiError(null);
    } catch (err) {
      setApiError(
        err instanceof Error ? err.message : 'Unable to reach EcoNova backend API.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void hydrateBackendState();
  }, [hydrateBackendState]);

  // Subscribe to Cloud Firestore audit logs when signed in with verified Firebase Google Auth
  useEffect(() => {
    if (!firebaseUser?.emailVerified) return;
    let unsub: (() => void) | undefined;
    try {
      unsub = subscribeWorkspaceAuditLogs(
        firebaseUser.uid,
        user?.role === 'admin',
        (cloudLogs) => {
          if (cloudLogs.length > 0) {
            setAuditLogs((prev) => {
              const merged = [...cloudLogs, ...prev];
              const seen = new Set<string>();
              return merged.filter((item) => {
                if (seen.has(item.id)) return false;
                seen.add(item.id);
                return true;
              });
            });
          }
        }
      );
    } catch {
      // Fall back cleanly to Express audit log list if offline
    }
    return () => unsub?.();
  }, [firebaseUser, user?.role]);

  // Auto-sync queued offline mutations when connection resumes & user is authenticated
  useEffect(() => {
    if (!isOnline || !isAuthenticated || queuedActions.length === 0) return;
    let active = true;

    const flushQueue = async () => {
      const remaining: PendingOfflineAction[] = [];
      for (const act of queuedActions) {
        if (!active) break;
        try {
          if (act.kind === 'create-listing') {
            await econovaApi.createListing(
              act.payload as Omit<
                FoodListing,
                'id' | 'createdAtMs' | 'expiresAtMs' | 'status' | 'maxSafeHours'
              >
            );
          } else if (act.kind === 'create-waste') {
            await econovaApi.createWasteRequest(
              act.payload as Parameters<typeof econovaApi.createWasteRequest>[0]
            );
          } else if (act.kind === 'update-tracking') {
            const p = act.payload as {
              trackingId: string;
              body: Parameters<typeof econovaApi.updateTrackingStatus>[1];
            };
            await econovaApi.updateTrackingStatus(p.trackingId, p.body);
          }
        } catch {
          remaining.push(act);
        }
      }
      if (!active) return;
      saveOfflineQueue(remaining);
      setQueuedActions(remaining);
      await hydrateBackendState();
    };

    void flushQueue();
    return () => {
      active = false;
    };
  }, [isOnline, isAuthenticated, queuedActions, hydrateBackendState]);

  // Live 15s countdown update tick
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  // Sync active food listings into NotificationContext for 60s background expiry scanning
  useEffect(() => {
    setMonitoredListings(listings);
  }, [listings, setMonitoredListings]);

  const handleNavigate = useCallback((tab: NavTab, openCreateForm = false) => {
    closeAuthView();
    setActiveTab(tab);
    setOpenCreateFormOnDonation(openCreateForm);
    if (typeof window !== 'undefined') {
      const targetPath = TAB_TO_PATH[tab] ?? '/';
      if (window.location.pathname !== targetPath) {
        window.history.pushState({}, '', targetPath);
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [closeAuthView]);

  const handleOpenTracking = useCallback((trackingId: string) => {
    closeAuthView();
    setSelectedTrackingId(trackingId);
    handleNavigate('tracking-map', false);
  }, [closeAuthView, handleNavigate]);

  // Register deep-link action handler for notification drawer & toast "Open" buttons
  useEffect(() => {
    registerActionHandler((actionUrl) => {
      try {
        const parsed = new URL(actionUrl, window.location.origin);
        const trackingParam = parsed.searchParams.get('trackingId');
        if (trackingParam) {
          handleOpenTracking(trackingParam);
          return;
        }
        const matchedTab = PATH_TO_TAB[parsed.pathname];
        if (matchedTab) {
          handleNavigate(matchedTab, false);
          return;
        }
      } catch {
        // Fallback to overview on malformed URL
      }
      handleNavigate('overview', false);
    });
  }, [handleNavigate, handleOpenTracking, registerActionHandler]);

  const handleRoleChange = (nextRole: UserRole) => {
    if (user?.role === 'admin') {
      setAdminRolePreview(nextRole);
    }
  };

  const syncAuditList = (res: { auditLogs?: AuditLogEntry[]; auditLog?: AuditLogEntry }) => {
    if (Array.isArray(res.auditLogs)) {
      setAuditLogs(res.auditLogs);
    }
    if (res.auditLog) {
      void appendAuditLogToFirestore(res.auditLog).catch(() => {});
    }
  };

  const handleCreateListing = async (
    payload: Omit<
      FoodListing,
      'id' | 'createdAtMs' | 'expiresAtMs' | 'status' | 'maxSafeHours'
    >
  ) => {
    if (!isOnline) {
      const updatedQueue = enqueueOfflineAction(
        'create-listing',
        `Food Listing: ${payload.title}`,
        payload as unknown as Record<string, unknown>
      );
      setQueuedActions(updatedQueue);
      setOpenCreateFormOnDonation(false);
      return;
    }

    try {
      setApiError(null);
      const res = (await econovaApi.createListing(payload)) as {
        listing: FoodListing;
        trackingItems?: TrackingItem[];
        auditLog?: AuditLogEntry;
        auditLogs?: AuditLogEntry[];
      };
      setListings((prev) => [res.listing, ...prev]);
      if (res.trackingItems) {
        setTrackingItems(res.trackingItems);
        const createdTrk = res.trackingItems.find(
          (t) => t.linkedEntityId === res.listing.id
        );
        if (createdTrk) void saveTrackingToFirestore(createdTrk).catch(() => {});
      }
      void saveListingToFirestore(res.listing).catch(() => {});
      const listingAlert = evaluateNewListingNotification(
        res.listing,
        notifUserLocation,
        notifPrefs
      );
      if (listingAlert) {
        notify(listingAlert);
      }
      syncAuditList(res);
      setOpenCreateFormOnDonation(false);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to create food listing.');
    }
  };

  const handleClaimListing = async (
    listingId: string,
    receiver: ReceiverOrg,
    pickupTime: string
  ) => {
    try {
      setApiError(null);
      const res = (await econovaApi.claimListing(
        listingId,
        receiver.id,
        pickupTime
      )) as {
        listing: FoodListing;
        trackingItems?: TrackingItem[];
        auditLog?: AuditLogEntry;
        auditLogs?: AuditLogEntry[];
      };
      setListings((prev) => prev.map((l) => (l.id === listingId ? res.listing : l)));
      if (res.trackingItems) setTrackingItems(res.trackingItems);
      void updateListingInFirestore(listingId, {
        status: res.listing.status,
        matchedReceiverId: receiver.id,
        matchedReceiverName: receiver.name,
      }).catch(() => {});
      if (res.listing.trackingId) {
        void updateTrackingStatusInFirestore(
          res.listing.trackingId,
          'Confirmed / Assigned'
        ).catch(() => {});
      }
      notify({
        title: `Listing Claimed: ${res.listing.title}`,
        message: `${receiver.name} claimed pickup for ${pickupTime}.`,
        type: 'pickup_status',
        priority: 'medium',
        actionUrl: res.listing.trackingId
          ? `/tracking-map?trackingId=${encodeURIComponent(res.listing.trackingId)}`
          : '/food-donation',
        metadata: {
          listingId: res.listing.id,
          trackingId: res.listing.trackingId,
          status: res.listing.status,
          distanceKm: res.listing.distanceKm,
        },
      });
      syncAuditList(res);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to claim listing.');
    }
  };

  const handleAllocateMeals = async (
    listingId: string,
    payload: {
      receiverId: string;
      requestedMeals: number;
      scheduledPickupTime: string;
      idempotencyKey?: string;
      notes?: string;
    }
  ) => {
    setApiError(null);
    const res = await econovaApi.allocateMeals(listingId, payload);
    setListings((prev) => prev.map((l) => (l.id === listingId ? res.listing : l)));
    if (res.trackingItems) setTrackingItems(res.trackingItems);
    void updateListingInFirestore(listingId, {
      status: res.listing.status,
      allocatedMeals: res.allocatedMeals,
      remainingMeals: res.remainingMeals,
      matchedReceiverName: res.listing.matchedReceiverName,
    }).catch(() => {});
    syncAuditList(res);
  };

  const handleBatchAllocateMeals = async (
    listingId: string,
    payload: {
      requests: { receiverId: string; requestedMeals: number; scheduledPickupTime?: string; notes?: string }[];
      scheduledPickupTime: string;
      idempotencyKey?: string;
    }
  ) => {
    setApiError(null);
    const res = await econovaApi.batchAllocateMeals(listingId, payload);
    setListings((prev) => prev.map((l) => (l.id === listingId ? res.listing : l)));
    if (res.trackingItems) setTrackingItems(res.trackingItems);
    void updateListingInFirestore(listingId, {
      status: res.listing.status,
      allocatedMeals: res.allocatedMeals,
      remainingMeals: res.remainingMeals,
      matchedReceiverName: res.listing.matchedReceiverName,
    }).catch(() => {});
    syncAuditList(res);
  };

  const handleUpdateAllocationStatus = async (
    listingId: string,
    allocationId: string,
    nextStatus: MealAllocationStatus
  ) => {
    try {
      setApiError(null);
      const res = await econovaApi.updateAllocationStatus(listingId, allocationId, nextStatus);
      setListings((prev) => prev.map((l) => (l.id === listingId ? res.listing : l)));
      if (res.createdRecord) {
        setRecords((prev) => [res.createdRecord!, ...prev]);
        void saveRecordToFirestore(res.createdRecord).catch(() => {});
      }
      if (res.trackingItems) setTrackingItems(res.trackingItems);
      void updateListingInFirestore(listingId, {
        status: res.listing.status,
        allocatedMeals: res.allocatedMeals,
        remainingMeals: res.remainingMeals,
        matchedReceiverName: res.listing.matchedReceiverName,
      }).catch(() => {});
      syncAuditList(res);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to update allocation status.');
    }
  };

  const handleAdvanceListingStatus = async (
    listingId: string,
    nextStatus: DonationStatus
  ) => {
    try {
      setApiError(null);
      const res = (await econovaApi.advanceListingStatus(listingId, nextStatus)) as {
        listing: FoodListing;
        createdRecord?: DonationRecord;
        trackingItems?: TrackingItem[];
        auditLog?: AuditLogEntry;
        auditLogs?: AuditLogEntry[];
      };
      setListings((prev) => prev.map((l) => (l.id === listingId ? res.listing : l)));
      if (res.createdRecord) {
        setRecords((prev) => [res.createdRecord!, ...prev]);
        void saveRecordToFirestore(res.createdRecord).catch(() => {});
      }
      if (res.trackingItems) setTrackingItems(res.trackingItems);
      void updateListingInFirestore(listingId, { status: nextStatus }).catch(() => {});
      if (res.listing.trackingId) {
        void updateTrackingStatusInFirestore(
          res.listing.trackingId,
          nextStatus === 'Delivered' ? 'Completed / Delivered' : 'In Transit / Picked Up'
        ).catch(() => {});
      }
      notify({
        title: `Status Updated: ${res.listing.title}`,
        message: `Donation status moved to ${nextStatus}.`,
        type: 'pickup_status',
        priority: nextStatus === 'Delivered' ? 'low' : 'medium',
        actionUrl: res.listing.trackingId
          ? `/tracking-map?trackingId=${encodeURIComponent(res.listing.trackingId)}`
          : '/donation-records',
        metadata: {
          listingId: res.listing.id,
          trackingId: res.listing.trackingId,
          status: nextStatus,
        },
      });
      syncAuditList(res);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to update donation status.');
    }
  };

  const handleRerouteToBiogas = async (listingId: string) => {
    try {
      setApiError(null);
      const res = (await econovaApi.rerouteListingToBiogas(listingId)) as {
        removedListingId: string;
        wasteRequest: WastePickupRequest;
        trackingItems?: TrackingItem[];
        auditLog?: AuditLogEntry;
        auditLogs?: AuditLogEntry[];
      };
      setListings((prev) => prev.filter((l) => l.id !== res.removedListingId));
      setWasteRequests((prev) => [res.wasteRequest, ...prev]);
      if (res.trackingItems) setTrackingItems(res.trackingItems);
      void saveWasteRequestToFirestore(res.wasteRequest).catch(() => {});
      notify({
        title: 'Routed to Biogas Recovery',
        message: `Batch ${res.wasteRequest.id} (${res.wasteRequest.weightKg} kg) diverted to biogas conversion.`,
        type: 'biogas_route',
        priority: 'high',
        actionUrl: '/waste-to-biogas',
        metadata: { listingId: res.removedListingId, status: 'Routed to Biogas' },
      });
      syncAuditList(res);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to reroute listing to biogas.');
    }
  };

  const handlePreScheduleFromForecast = (item: SurplusForecastItem) => {
    setPrefillListing({
      donorName: item.businessName,
      title: item.itemName,
      category: item.category,
      quantityValue: item.predictedSurplusQty,
      quantityUnit: item.unit,
      estimatedMeals: item.estimatedMeals,
      pickupWindow: item.suggestedPickupWindow,
    });
    handleNavigate('food-donation', true);
  };

  const handleCreateWasteRequest = async (
    payload: Omit<
      WastePickupRequest,
      | 'id'
      | 'status'
      | 'verifiedBiogasM3'
      | 'estimatedBiogasM3'
      | 'electricityKwh'
      | 'co2OffsetKg'
    > & {
      estimatedBiogasM3: number;
      electricityKwh: number;
      co2OffsetKg: number;
    }
  ) => {
    const apiPayload = {
      businessName: payload.businessName,
      businessType: payload.businessType,
      wasteType: payload.wasteType,
      weightKg: payload.weightKg,
      pickupLocation: payload.pickupLocation,
      pickupSlot: payload.pickupSlot,
      facilityId: payload.facilityId,
      coords: payload.coords,
      photos: payload.photos,
    };

    if (!isOnline) {
      const updatedQueue = enqueueOfflineAction(
        'create-waste',
        `Biogas Pickup: ${payload.wasteType}`,
        apiPayload as unknown as Record<string, unknown>
      );
      setQueuedActions(updatedQueue);
      return;
    }

    try {
      setApiError(null);
      const res = (await econovaApi.createWasteRequest(apiPayload)) as {
        wasteRequest: WastePickupRequest;
        trackingItems?: TrackingItem[];
        auditLog?: AuditLogEntry;
        auditLogs?: AuditLogEntry[];
      };
      setWasteRequests((prev) => [res.wasteRequest, ...prev]);
      if (res.trackingItems) {
        setTrackingItems(res.trackingItems);
        const createdTrk = res.trackingItems.find(
          (t) => t.linkedEntityId === res.wasteRequest.id
        );
        if (createdTrk) void saveTrackingToFirestore(createdTrk).catch(() => {});
      }
      void saveWasteRequestToFirestore(res.wasteRequest).catch(() => {});
      syncAuditList(res);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to schedule biogas pickup.');
    }
  };

  const handleAdvanceWasteStatus = async (
    requestId: string,
    nextStatus: BiogasStatus
  ) => {
    try {
      setApiError(null);
      const res = (await econovaApi.advanceWasteStatus(requestId, nextStatus)) as {
        wasteRequest: WastePickupRequest;
        createdRecord?: DonationRecord;
        trackingItems?: TrackingItem[];
        auditLog?: AuditLogEntry;
        auditLogs?: AuditLogEntry[];
      };
      setWasteRequests((prev) =>
        prev.map((req) => (req.id === requestId ? res.wasteRequest : req))
      );
      if (res.createdRecord) {
        setRecords((prev) => [res.createdRecord!, ...prev]);
        void saveRecordToFirestore(res.createdRecord).catch(() => {});
      }
      if (res.trackingItems) setTrackingItems(res.trackingItems);
      void updateWasteRequestInFirestore(
        requestId,
        nextStatus,
        res.wasteRequest.verifiedBiogasM3
      ).catch(() => {});
      syncAuditList(res);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to update biogas batch status.');
    }
  };

  const handleUpdateTrackingStatus = async (
    trackingId: string,
    payload: {
      nextStatus: TrackingStatus;
      location: string;
      note: string;
      updatedByRole: string;
      photos?: UploadedPhoto[];
    }
  ) => {
    if (!isOnline) {
      const updatedQueue = enqueueOfflineAction(
        'update-tracking',
        `Tracking ${trackingId}: ${payload.nextStatus}`,
        { trackingId, body: payload } as unknown as Record<string, unknown>
      );
      setQueuedActions(updatedQueue);
      return;
    }

    try {
      setApiError(null);
      const res = (await econovaApi.updateTrackingStatus(trackingId, payload)) as {
        trackingItem: TrackingItem;
        updatedListing?: FoodListing;
        updatedWasteRequest?: WastePickupRequest;
        createdRecord?: DonationRecord;
        trackingItems?: TrackingItem[];
        auditLog?: AuditLogEntry;
        auditLogs?: AuditLogEntry[];
      };

      if (res.trackingItems) setTrackingItems(res.trackingItems);
      if (res.updatedListing) {
        setListings((prev) =>
          prev.map((l) => (l.id === res.updatedListing!.id ? res.updatedListing! : l))
        );
      }
      if (res.updatedWasteRequest) {
        setWasteRequests((prev) =>
          prev.map((w) =>
            w.id === res.updatedWasteRequest!.id ? res.updatedWasteRequest! : w
          )
        );
      }
      if (res.createdRecord) {
        setRecords((prev) => [res.createdRecord!, ...prev]);
        void saveRecordToFirestore(res.createdRecord).catch(() => {});
      }
      void updateTrackingStatusInFirestore(trackingId, payload.nextStatus).catch(() => {});
      syncAuditList(res);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to update tracking milestone.');
    }
  };

  const handleResetDemo = async () => {
    try {
      setApiError(null);
      const data = await econovaApi.resetDemoData();
      setListings(data.listings);
      setReceivers(data.receivers);
      setRecords(data.records);
      setForecasts(data.forecasts);
      setFacilities(data.facilities);
      setWasteRequests(data.wasteRequests);
      setMonthlyBiogas(data.monthlyBiogas);
      if (Array.isArray(data.trackingItems)) {
        setTrackingItems(data.trackingItems);
        setSelectedTrackingId(data.trackingItems[0]?.trackingId ?? null);
      }
      if (Array.isArray(data.auditLogs)) {
        setAuditLogs(data.auditLogs);
      }
      setLiveTrackingCoords({});
      setNowMs(data.serverTimeMs);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to reset demo data.');
    }
  };

  if (expressToken) {
    return (
      <ExpressRescuePage
        qrToken={expressToken}
        onExitToHome={() => {
          window.history.pushState({}, '', '/');
          setExpressToken(null);
          setActiveTab('overview');
        }}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm no-print">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {!isOnline && (
        <div
          role="status"
          className="bg-amber-50 border-b border-amber-300 text-[#B45309] px-4 py-2 text-xs font-medium text-center flex items-center justify-center gap-2 no-print"
        >
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>{t('offlineBanner')}</span>
        </div>
      )}

      <Navbar
        activeTab={activeTab}
        onSelectTab={(tab) => handleNavigate(tab, false)}
        role={effectiveRole}
        onChangeRole={handleRoleChange}
        onOpenProfile={() => setShowProfileModal(true)}
        onOpenAccessibility={() => setShowAccessibilityModal(true)}
        onOpenVoiceStudio={() => setShowVoiceStudio(true)}
        notificationSlot={<NotificationBell />}
      />

      {apiError && (
        <div
          role="alert"
          className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-4 no-print"
        >
          <div className="flex items-center justify-between gap-3 bg-red-50 border border-red-200 text-red-800 rounded-xl px-4 py-3 text-sm">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{apiError}</span>
            </div>
            <button
              type="button"
              onClick={() => setApiError(null)}
              className="text-xs font-medium underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <main
        key={authView ? `auth-${authView}` : activeTab}
        className={`flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 animate-[fadeIn_180ms_ease-out] ${
          isLoading ? 'opacity-75 transition-opacity' : ''
        }`}
      >
        {authView ? (
          <AuthPortalPage
            view={authView}
            onSwitchView={(next) => openAuthView(next)}
            onAuthComplete={(dest) => handleNavigate(dest, false)}
            onBackToOverview={() => handleNavigate('overview', false)}
          />
        ) : (
          <>
            {activeTab === 'overview' && (
              <OverviewPage
                listings={listings}
                records={records}
                wasteRequests={wasteRequests}
                monthlyBiogas={monthlyBiogas}
                forecasts={forecasts}
                role={effectiveRole}
                nowMs={nowMs}
                queuedCount={queuedActions.length}
                onNavigate={handleNavigate}
                onResetDemo={handleResetDemo}
              />
            )}

            {activeTab === 'food-donation' && (
              <ProtectedRoute
                tab="food-donation"
                onGoHome={() => handleNavigate('overview', false)}
              >
                <FoodDonationPage
                  listings={listings}
                  receivers={receivers}
                  role={effectiveRole}
                  nowMs={nowMs}
                  initialShowForm={openCreateFormOnDonation}
                  prefillData={prefillListing}
                  onClearPrefill={() => setPrefillListing(null)}
                  onCreateListing={handleCreateListing}
                  onClaimListing={handleClaimListing}
                  onAllocateMeals={handleAllocateMeals}
                  onBatchAllocateMeals={handleBatchAllocateMeals}
                  onUpdateAllocationStatus={handleUpdateAllocationStatus}
                  onAdvanceStatus={handleAdvanceListingStatus}
                  onRerouteToBiogas={handleRerouteToBiogas}
                  onGoToBiogas={() => handleNavigate('waste-to-biogas')}
                  onOpenTracking={handleOpenTracking}
                />
              </ProtectedRoute>
            )}

            {activeTab === 'demand-forecast' && (
              <ProtectedRoute
                tab="demand-forecast"
                onGoHome={() => handleNavigate('overview', false)}
              >
                <DemandForecastPage
                  forecasts={forecasts}
                  role={effectiveRole}
                  onPreScheduleDonation={handlePreScheduleFromForecast}
                />
              </ProtectedRoute>
            )}

            {activeTab === 'waste-to-biogas' && (
              <ProtectedRoute
                tab="waste-to-biogas"
                onGoHome={() => handleNavigate('overview', false)}
              >
                <BiogasPortalPage
                  requests={wasteRequests}
                  facilities={facilities}
                  monthlyMetrics={monthlyBiogas}
                  role={effectiveRole}
                  onCreateWasteRequest={handleCreateWasteRequest}
                  onAdvanceWasteStatus={handleAdvanceWasteStatus}
                  onOpenTracking={handleOpenTracking}
                />
              </ProtectedRoute>
            )}

            {activeTab === 'tracking-map' && (
              <ProtectedRoute
                tab="tracking-map"
                onGoHome={() => handleNavigate('overview', false)}
              >
                <TrackingSystemPage
                  trackingItems={trackingItems}
                  listings={listings}
                  receivers={receivers}
                  facilities={facilities}
                  role={effectiveRole}
                  selectedTrackingId={selectedTrackingId}
                  userCoords={userCoords}
                  liveTrackingCoords={liveTrackingCoords}
                  onSelectTrackingId={(id) => setSelectedTrackingId(id)}
                  onUpdateUserCoords={setUserCoords}
                  onUpdateLiveCoords={(id, coords) =>
                    setLiveTrackingCoords((prev) => ({ ...prev, [id]: coords }))
                  }
                  onUpdateTrackingStatus={handleUpdateTrackingStatus}
                />
              </ProtectedRoute>
            )}

            {activeTab === 'donation-records' && (
              <ProtectedRoute
                tab="donation-records"
                onGoHome={() => handleNavigate('overview', false)}
              >
                <DonationRecordsPage
                  records={records}
                  auditLogs={auditLogs}
                  onSeedCloudDemo={() =>
                    seedDemoFirestoreBatch(listings, wasteRequests, trackingItems)
                  }
                />
              </ProtectedRoute>
            )}

            {activeTab === 'ai-hub' && (
              <ProtectedRoute
                tab="ai-hub"
                onGoHome={() => handleNavigate('overview', false)}
              >
                <AiDispatchHubPage
                  listings={listings}
                  trackingItems={trackingItems}
                  wasteRequests={wasteRequests}
                  userCoords={userCoords}
                  onNavigateToFoodDonation={() => handleNavigate('food-donation', false)}
                />
              </ProtectedRoute>
            )}

            {activeTab === 'waste-scanner' && (
              <ProtectedRoute
                tab="waste-scanner"
                onGoHome={() => handleNavigate('overview', false)}
              >
                <WasteScannerPage
                  onBookFromScan={(scan) => {
                    setPrefillScan(scan);
                    handleNavigate('smart-booking', false);
                  }}
                />
              </ProtectedRoute>
            )}

            {activeTab === 'smart-booking' && (
              <ProtectedRoute
                tab="smart-booking"
                onGoHome={() => handleNavigate('overview', false)}
              >
                <SmartBookingPage
                  prefillScan={prefillScan}
                  onClearPrefill={() => setPrefillScan(null)}
                />
              </ProtectedRoute>
            )}

            {activeTab === 'ecopoints' && (
              <ProtectedRoute
                tab="ecopoints"
                onGoHome={() => handleNavigate('overview', false)}
              >
                <EcoPointsPage />
              </ProtectedRoute>
            )}

            {activeTab === 'impact-calculator' && (
              <ProtectedRoute
                tab="impact-calculator"
                onGoHome={() => handleNavigate('overview', false)}
              >
                <ImpactCalculatorPage />
              </ProtectedRoute>
            )}

            {activeTab === 'complaints' && (
              <ProtectedRoute
                tab="complaints"
                onGoHome={() => handleNavigate('overview', false)}
              >
                <ComplaintsPage />
              </ProtectedRoute>
            )}

            {activeTab === 'driver-dashboard' && (
              <ProtectedRoute
                tab="driver-dashboard"
                allowedRoles={['biogas-operator', 'admin']}
                onGoHome={() => handleNavigate('overview', false)}
              >
                <DriverDashboardPage />
              </ProtectedRoute>
            )}

            {activeTab === 'admin-dashboard' && (
              <ProtectedRoute
                tab="admin-dashboard"
                allowedRoles={['admin']}
                onGoHome={() => handleNavigate('overview', false)}
              >
                <AdminDashboardPage />
              </ProtectedRoute>
            )}

            {activeTab === 'intelligence-center' && (
              <ProtectedRoute
                tab="intelligence-center"
                onGoHome={() => handleNavigate('overview', false)}
              >
                <IntelligenceCenterPage />
              </ProtectedRoute>
            )}

            {activeTab === 'next-gen-hub' && (
              <ProtectedRoute
                tab="next-gen-hub"
                onGoHome={() => handleNavigate('overview', false)}
              >
                <NextGenHubPage />
              </ProtectedRoute>
            )}

            {activeTab === 'ngo-portal' && (
              <NgoReceiverPortalPage
                onNavigateSupport={() => handleNavigate('complaints', false)}
              />
            )}

            {activeTab === 'v42-hub' && (
              <V42PlatformHubPage
                onOpenVoiceStudio={() => setShowVoiceStudio(true)}
              />
            )}
          </>
        )}
      </main>

      <footer className="border-t border-[#E2E8F0] bg-white mt-12 no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#475569]">
          <div className="flex items-center gap-2.5">
            <span className="font-display font-bold text-sm text-[#1B4332]">EcoNova</span>
            <span aria-hidden="true">·</span>
            <span>by team econova</span>
            <span aria-hidden="true">·</span>
            <span>Two-Pathway Food Recovery &amp; Biogas Platform</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={() => handleNavigate('food-donation', false)}
              className="hover:text-[#0F172A] cursor-pointer"
            >
              Food Donation
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('demand-forecast')}
              className="hover:text-[#0F172A] cursor-pointer"
            >
              Demand Forecast
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('waste-to-biogas')}
              className="hover:text-[#0F172A] cursor-pointer"
            >
              Waste-to-Biogas
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('tracking-map')}
              className="hover:text-[#0F172A] cursor-pointer"
            >
              Tracking &amp; Map
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('donation-records')}
              className="hover:text-[#0F172A] cursor-pointer"
            >
              Donation Records
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('ai-hub')}
              className="hover:text-[#0F172A] cursor-pointer"
            >
              AI Dispatch
            </button>
            {effectiveRole === 'admin' && (
              <button
                type="button"
                onClick={handleResetDemo}
                className="inline-flex items-center gap-1 text-[#475569] hover:text-[#0F172A] cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{t('resetDemoData')}</span>
              </button>
            )}
          </div>
        </div>
      </footer>

      <ProfileModal
        open={showProfileModal}
        onClose={() => setShowProfileModal(false)}
      />
      <AccessibilityToolbarModal
        open={showAccessibilityModal}
        onClose={() => setShowAccessibilityModal(false)}
      />
      <VoiceStudioModal
        open={showVoiceStudio}
        onClose={() => setShowVoiceStudio(false)}
      />

      <AIAssistantDrawer
        role={effectiveRole}
        listings={listings}
        trackingItems={trackingItems}
        wasteRequests={wasteRequests}
        receivers={receivers}
        facilities={facilities}
        records={records}
        userCoords={userCoords}
        onOpenTracking={handleOpenTracking}
        onOpenComplaints={() => handleNavigate('complaints', false)}
      />
      <NotificationDrawer />
      <NotificationToast />
      <NotificationSettingsModal />
    </div>
  );
}
