import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Bell,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  HelpCircle,
  KeyRound,
  LayoutDashboard,
  Loader2,
  LogIn,
  MapPin,
  Package,
  PackageCheck,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  Store,
  Trash2,
  Truck,
  Upload,
  Users,
  Utensils,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { econovaApi } from '../services/api.ts';
import type {
  NgoActivityLog,
  NgoAnalyticsSummary,
  NgoDeliveryConfirmation,
  NgoDiscrepancyRecord,
  NgoDistributionRecord,
  NgoDocument,
  NgoDocumentType,
  NgoDonationRequest,
  NgoMarketplaceListing,
  NgoNotification,
  NgoNotificationPrefs,
  NgoPickupRecord,
  NgoPickupStatus,
  NgoProfile,
  NgoServiceAreaRecord,
  NgoStaffMember,
  NgoStaffRole,
  UploadedPhoto,
} from '../types/econova.ts';
import { FOOD_SAFETY_RULES } from '../utils/safetyAndPriority.ts';
import { PhotoUploader } from './PhotoUploader.tsx';

type PortalTab =
  | 'dashboard'
  | 'marketplace'
  | 'requests'
  | 'pickups'
  | 'deliveries'
  | 'distributions'
  | 'analytics'
  | 'notifications'
  | 'team'
  | 'profile'
  | 'help';

interface NgoReceiverPortalPageProps {
  onNavigateSupport?: () => void;
}

const PICKUP_PIPELINE: NgoPickupStatus[] = [
  'Awaiting approval',
  'Confirmed',
  'Awaiting pickup',
  'Driver assigned',
  'Driver en route',
  'Arrived',
  'Pickup completed',
  'Delivery confirmed',
];

const NEXT_PICKUP_STATUS: Partial<Record<NgoPickupStatus, NgoPickupStatus>> = {
  Confirmed: 'Awaiting pickup',
  'Awaiting pickup': 'Driver assigned',
  'Driver assigned': 'Driver en route',
  'Driver en route': 'Arrived',
  Arrived: 'Pickup completed',
};

const STAFF_ROLES: NgoStaffRole[] = [
  'NGO Owner',
  'NGO Administrator',
  'Donation Coordinator',
  'Pickup Coordinator',
  'Distribution Manager',
  'Read-only Staff',
];

const DOC_TYPE_LABELS: Record<NgoDocumentType, string> = {
  'registration-certificate': 'NGO Registration Certificate',
  'identity-authorization': 'Representative ID / Authorization',
  'food-safety-license': 'Food Safety / Hygiene Permit',
  'address-proof': 'Office Address Proof',
  additional: 'Additional Supporting Document',
};

const VERIFICATION_STYLE: Record<NgoProfile['verificationStatus'], string> = {
  'Pending verification': 'border-amber-300 bg-amber-50 text-amber-900',
  'Under review': 'border-sky-300 bg-sky-50 text-sky-900',
  Verified: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  Rejected: 'border-red-300 bg-red-50 text-red-900',
  Suspended: 'border-stone-400 bg-stone-100 text-stone-900',
};

const REQUEST_STYLE: Record<NgoDonationRequest['status'], string> = {
  Pending: 'border-amber-200 bg-amber-50 text-amber-800',
  Approved: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  'Partially Approved': 'border-sky-200 bg-sky-50 text-sky-800',
  Rejected: 'border-red-200 bg-red-50 text-red-800',
  Cancelled: 'border-stone-200 bg-stone-100 text-stone-600',
};

const MAX_DOC_BYTES = 5 * 1024 * 1024;
const ALLOWED_DOC_MIMES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

export const NgoReceiverPortalPage: React.FC<NgoReceiverPortalPageProps> = ({
  onNavigateSupport,
}) => {
  const { user, isAuthenticated, openAuthView, refreshSession } = useAuth();
  const [activeTab, setActiveTab] = useState<PortalTab>('dashboard');

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Registration state
  const [regForm, setRegForm] = useState({
    organizationName: '',
    registrationNumber: '',
    organizationType: 'NGO' as 'NGO' | 'Orphanage' | 'Community Kitchen',
    contactPerson: '',
    officialEmail: '',
    phone: '',
    address: '',
    city: 'Bhimavaram',
    district: 'West Godavari',
    state: 'Andhra Pradesh',
    postalCode: '534201',
    operatingAreas: 'Bhimavaram Central, JP Road',
    description: '',
    dailyMealCapacity: 150,
    storageFacilities: 'Clean covered food-grade steel containers and dry pantry shelves',
    transportationFacilities: 'Dedicated insulated van with two volunteers',
    authorizedRepresentative: '',
    password: '',
    confirmPassword: '',
  });

  // NGO snapshot state
  const [hasNgoProfile, setHasNgoProfile] = useState<boolean>(false);
  const [ngo, setNgo] = useState<NgoProfile | null>(null);
  const [staffRole, setStaffRole] = useState<NgoStaffRole>('Read-only Staff');
  const [documents, setDocuments] = useState<NgoDocument[]>([]);
  const [serviceAreas, setServiceAreas] = useState<NgoServiceAreaRecord[]>([]);
  const [staff, setStaff] = useState<NgoStaffMember[]>([]);
  const [notifications, setNotifications] = useState<NgoNotification[]>([]);
  const [prefs, setPrefs] = useState<NgoNotificationPrefs | null>(null);
  const [activityLogs, setActivityLogs] = useState<NgoActivityLog[]>([]);
  const [analytics, setAnalytics] = useState<NgoAnalyticsSummary | null>(null);

  // Operational records
  const [marketplace, setMarketplace] = useState<NgoMarketplaceListing[]>([]);
  const [marketTotal, setMarketTotal] = useState(0);
  const [marketPage, setMarketPage] = useState(1);
  const [marketFilters, setMarketFilters] = useState({
    q: '',
    category: 'all',
    minMeals: '',
    maxDistanceKm: '',
    deadlineHours: '',
    sort: 'urgency',
  });

  const [requests, setRequests] = useState<NgoDonationRequest[]>([]);
  const [pickups, setPickups] = useState<NgoPickupRecord[]>([]);
  const [deliveries, setDeliveries] = useState<NgoDeliveryConfirmation[]>([]);
  const [distributions, setDistributions] = useState<NgoDistributionRecord[]>([]);

  // Donor / Admin inline review state
  const [partialReviewDraft, setPartialReviewDraft] = useState<Record<string, string>>({});
  const [noteReviewDraft, setNoteReviewDraft] = useState<Record<string, string>>({});

  // Marketplace Details & Request Modal
  const [selectedListing, setSelectedListing] = useState<NgoMarketplaceListing | null>(null);
  const [reqDraft, setReqDraft] = useState({
    requestedMeals: 10,
    requiredPickupDate: new Date().toISOString().slice(0, 10),
    preferredPickupTime: '',
    pickupMethod: 'NGO Self-Pickup' as NgoDonationRequest['pickupMethod'],
    transportationAvailable: true,
    beneficiariesCount: 10,
    specialRequirements: '',
    notes: '',
    safetyAcknowledged: false,
  });

  // Pickup helpers
  const [revealedOtps, setRevealedOtps] = useState<Record<string, boolean>>({});
  const [rescheduleTarget, setRescheduleTarget] = useState<NgoPickupRecord | null>(null);
  const [rescheduleForm, setRescheduleForm] = useState({
    scheduledDate: '',
    scheduledTime: '',
    assignedDriverName: '',
    assignedVehicleNumber: '',
    notes: '',
  });
  const [issueTarget, setIssueTarget] = useState<NgoPickupRecord | null>(null);
  const [issueForm, setIssueForm] = useState<{
    type: NgoDiscrepancyRecord['type'];
    actualMeals: string;
    description: string;
  }>({
    type: 'quantity-mismatch',
    actualMeals: '',
    description: '',
  });

  // Delivery Confirmation Form
  const [confirmForm, setConfirmForm] = useState({
    pickupId: '',
    otpCode: '',
    actualReceivedMeals: 0,
    conditionStatus: 'Good / Intact' as NgoDeliveryConfirmation['conditionStatus'],
    authorizedReceiverName: '',
    notes: '',
  });
  const [confirmPhotos, setConfirmPhotos] = useState<UploadedPhoto[]>([]);

  // Distribution Form
  const [distForm, setDistForm] = useState({
    deliveryConfirmationId: '',
    distributionDate: new Date().toISOString().slice(0, 10),
    quantityDistributedMeals: 1,
    estimatedMealPortions: 1,
    distributionLocation: '',
    beneficiaryGroup: 'Community meal beneficiaries',
    staffMemberName: '',
    notes: '',
  });
  const [distPhotos, setDistPhotos] = useState<UploadedPhoto[]>([]);

  // Staff Form
  const [staffForm, setStaffForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    role: 'Donation Coordinator' as NgoStaffRole,
  });

  // Profile / Area / Doc Forms
  const [profileDraft, setProfileDraft] = useState({
    organizationName: '',
    contactPerson: '',
    phone: '',
    address: '',
    city: '',
    district: '',
    state: '',
    postalCode: '',
    dailyMealCapacity: 0,
    storageFacilities: '',
    transportationFacilities: '',
    authorizedRepresentative: '',
    description: '',
  });
  const [newArea, setNewArea] = useState({ areaName: '', city: 'Bhimavaram', postalCode: '' });
  const [docType, setDocType] = useState<NgoDocumentType>('registration-certificate');

  const hydrateProfile = useCallback(async () => {
    if (!isAuthenticated) {
      setHasNgoProfile(false);
      setNgo(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const meRes = await econovaApi.ngo.me();
      setHasNgoProfile(true);
      setNgo(meRes.ngo);
      setStaffRole(meRes.staffRole);
      setDocuments(meRes.documents);
      setServiceAreas(meRes.serviceAreas);
      setStaff(meRes.staff);
      setNotifications(meRes.notifications);
      setPrefs(meRes.notificationPrefs);
      setActivityLogs(meRes.activityLogs);
      setAnalytics(meRes.analytics);

      setProfileDraft({
        organizationName: meRes.ngo.organizationName,
        contactPerson: meRes.ngo.contactPerson,
        phone: meRes.ngo.phone,
        address: meRes.ngo.address,
        city: meRes.ngo.city,
        district: meRes.ngo.district,
        state: meRes.ngo.state,
        postalCode: meRes.ngo.postalCode,
        dailyMealCapacity: meRes.ngo.dailyMealCapacity,
        storageFacilities: meRes.ngo.storageFacilities,
        transportationFacilities: meRes.ngo.transportationFacilities,
        authorizedRepresentative: meRes.ngo.authorizedRepresentative,
        description: meRes.ngo.description,
      });

      const [reqRes, pkpRes, delRes, dstRes] = await Promise.all([
        econovaApi.ngo.listRequests(),
        econovaApi.ngo.listPickups(),
        econovaApi.ngo.listDeliveries(),
        econovaApi.ngo.listDistributions(),
      ]);
      setRequests(reqRes.requests);
      setPickups(pkpRes.pickups);
      setDeliveries(delRes.deliveries);
      setDistributions(dstRes.distributions);

      setConfirmForm((prev) => ({
        ...prev,
        authorizedReceiverName: prev.authorizedReceiverName || meRes.ngo.authorizedRepresentative || meRes.ngo.contactPerson,
      }));
      setDistForm((prev) => ({
        ...prev,
        staffMemberName: prev.staffMemberName || meRes.ngo.contactPerson,
      }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.toLowerCase().includes('no ngo organization profile')) {
        setHasNgoProfile(false);
        setNgo(null);
        // Donors and admins can still see and review pending NGO requests
        if (user?.role === 'donor' || user?.role === 'admin') {
          try {
            const reqRes = await econovaApi.ngo.listRequests();
            setRequests(reqRes.requests);
          } catch {
            // ignore
          }
        }
      } else {
        setError(msg || 'Unable to load NGO portal.');
      }
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, user?.role]);

  const loadMarketplace = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const res = await econovaApi.ngo.marketplace({
        q: marketFilters.q || undefined,
        category: marketFilters.category !== 'all' ? marketFilters.category : undefined,
        minMeals: marketFilters.minMeals ? Number(marketFilters.minMeals) : undefined,
        maxDistanceKm: marketFilters.maxDistanceKm ? Number(marketFilters.maxDistanceKm) : undefined,
        deadlineHours: marketFilters.deadlineHours ? Number(marketFilters.deadlineHours) : undefined,
        sort: marketFilters.sort,
        page: marketPage,
        pageSize: 9,
      });
      setMarketplace(res.items);
      setMarketTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load live food marketplace.');
    }
  }, [isAuthenticated, marketFilters, marketPage]);

  useEffect(() => {
    void hydrateProfile();
  }, [hydrateProfile]);

  useEffect(() => {
    if (hasNgoProfile) {
      void loadMarketplace();
    }
  }, [hasNgoProfile, loadMarketplace]);

  // Remaining undistributed meals per delivery confirmation
  const deliveryBalances = useMemo(() => {
    const map = new Map<string, number>();
    for (const del of deliveries) {
      const used = distributions
        .filter((d) => d.deliveryConfirmationId === del.id)
        .reduce((sum, d) => sum + d.quantityDistributedMeals, 0);
      map.set(del.id, Math.max(0, del.actualReceivedMeals - used));
    }
    return map;
  }, [deliveries, distributions]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const canManageTeam = staffRole === 'NGO Owner' || staffRole === 'NGO Administrator';
  const canRequest = ['NGO Owner', 'NGO Administrator', 'Donation Coordinator'].includes(staffRole);
  const canPickup = ['NGO Owner', 'NGO Administrator', 'Pickup Coordinator'].includes(staffRole);
  const canDistribute = ['NGO Owner', 'NGO Administrator', 'Distribution Manager'].includes(staffRole);

  const handleRegisterNgo = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await econovaApi.ngo.register({
        ...regForm,
        dailyMealCapacity: Number(regForm.dailyMealCapacity) || 0,
        authorizedRepresentative: regForm.authorizedRepresentative || regForm.contactPerson,
      });
      await refreshSession();
      setNotice(
        `Registered "${res.ngo.organizationName}" (${res.ngo.registrationNumber}). Status: ${res.ngo.verificationStatus}. Upload verification documents next to accelerate approval.`
      );
      await hydrateProfile();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setBusy(false);
    }
  };

  const openListingModal = (item: NgoMarketplaceListing) => {
    setSelectedListing(item);
    setReqDraft({
      requestedMeals: Math.min(item.remainingMeals, Math.max(1, Math.min(20, item.remainingMeals))),
      requiredPickupDate: new Date().toISOString().slice(0, 10),
      preferredPickupTime: item.pickupWindow,
      pickupMethod: 'NGO Self-Pickup',
      transportationAvailable: true,
      beneficiariesCount: Math.min(item.remainingMeals, 20),
      specialRequirements: '',
      notes: '',
      safetyAcknowledged: false,
    });
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedListing) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await econovaApi.ngo.createRequest({
        listingId: selectedListing.id,
        requestedMeals: Number(reqDraft.requestedMeals),
        requiredPickupDate: reqDraft.requiredPickupDate,
        preferredPickupTime: reqDraft.preferredPickupTime,
        pickupMethod: reqDraft.pickupMethod,
        transportationAvailable: reqDraft.transportationAvailable,
        beneficiariesCount: Number(reqDraft.beneficiariesCount),
        specialRequirements: reqDraft.specialRequirements || undefined,
        notes: reqDraft.notes || undefined,
        safetyAcknowledged: reqDraft.safetyAcknowledged,
      });
      setRequests(res.requests);
      setSelectedListing(null);
      setNotice(`Submitted request ${res.request.id} for ${res.request.requestedMeals} meals.`);
      setActiveTab('requests');
      void hydrateProfile();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit donation request.');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelRequest = async (requestId: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await econovaApi.ngo.cancelRequest(requestId);
      setRequests(res.requests);
      setNotice(`Cancelled request ${requestId}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel request.');
    } finally {
      setBusy(false);
    }
  };

  const handleReviewRequest = async (
    reqItem: NgoDonationRequest,
    decision: 'approve' | 'partial' | 'reject'
  ) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const approvedMeals =
        decision === 'partial' ? Number(partialReviewDraft[reqItem.id]) : undefined;
      const res = await econovaApi.ngo.reviewRequest(reqItem.id, {
        decision,
        approvedMeals,
        reviewNote: noteReviewDraft[reqItem.id]?.trim() || undefined,
      });
      setNotice(
        decision === 'reject'
          ? `Rejected ${reqItem.id}.`
          : `Approved ${res.request.approvedMeals} meals${
              res.pickup ? ` · Pickup ${res.pickup.pickupRef} (OTP: ${res.pickup.handoverOtp})` : ''
            }.`
      );
      await hydrateProfile();
      await loadMarketplace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to review donation request.');
    } finally {
      setBusy(false);
    }
  };

  const handleAdvancePickup = async (pickup: NgoPickupRecord, nextStatus: NgoPickupStatus) => {
    setBusy(true);
    setError(null);
    try {
      const res = await econovaApi.ngo.updatePickupStatus(pickup.id, { status: nextStatus });
      setPickups((prev) => prev.map((p) => (p.id === pickup.id ? res.pickup : p)));
      setNotice(`Pickup ${pickup.pickupRef} updated to ${nextStatus}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update pickup status.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleTarget) return;
    setBusy(true);
    setError(null);
    try {
      const res = await econovaApi.ngo.updatePickupStatus(rescheduleTarget.id, {
        scheduledDate: rescheduleForm.scheduledDate,
        scheduledTime: rescheduleForm.scheduledTime,
        assignedDriverName: rescheduleForm.assignedDriverName || undefined,
        assignedVehicleNumber: rescheduleForm.assignedVehicleNumber || undefined,
        notes: rescheduleForm.notes || undefined,
      });
      setPickups((prev) => prev.map((p) => (p.id === rescheduleTarget.id ? res.pickup : p)));
      setRescheduleTarget(null);
      setNotice(`Pickup ${res.pickup.pickupRef} schedule updated.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update pickup details.');
    } finally {
      setBusy(false);
    }
  };

  const handleReportIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!issueTarget) return;
    setBusy(true);
    setError(null);
    try {
      const res = await econovaApi.ngo.reportPickupIssue(issueTarget.id, {
        type: issueForm.type,
        description: issueForm.description,
        actualMeals: issueForm.actualMeals ? Number(issueForm.actualMeals) : undefined,
      });
      setIssueTarget(null);
      setIssueForm({ type: 'quantity-mismatch', actualMeals: '', description: '' });
      setNotice(`Issue logged under reference ${res.discrepancy.id} for admin review.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to log pickup issue.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmForm.pickupId) {
      setError('Select a pickup to confirm delivery.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await econovaApi.ngo.confirmDelivery(confirmForm.pickupId, {
        otpCode: confirmForm.otpCode.trim(),
        actualReceivedMeals: Number(confirmForm.actualReceivedMeals),
        conditionStatus: confirmForm.conditionStatus,
        authorizedReceiverName: confirmForm.authorizedReceiverName.trim(),
        notes: confirmForm.notes.trim() || undefined,
        photos: confirmPhotos,
      });
      setConfirmForm({
        pickupId: '',
        otpCode: '',
        actualReceivedMeals: 0,
        conditionStatus: 'Good / Intact',
        authorizedReceiverName: ngo?.authorizedRepresentative || ngo?.contactPerson || '',
        notes: '',
      });
      setConfirmPhotos([]);
      setNotice(
        `Delivery confirmed! Ref: ${res.confirmation.confirmationRef} (${res.confirmation.actualReceivedMeals} meals received).${
          res.discrepancy
            ? ` Discrepancy ${res.discrepancy.id} auto-logged for admin review.`
            : ''
        }`
      );
      await hydrateProfile();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to confirm delivery.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordDistribution = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await econovaApi.ngo.recordDistribution({
        deliveryConfirmationId: distForm.deliveryConfirmationId,
        distributionDate: distForm.distributionDate,
        quantityDistributedMeals: Number(distForm.quantityDistributedMeals),
        estimatedMealPortions: Number(distForm.estimatedMealPortions),
        distributionLocation: distForm.distributionLocation,
        beneficiaryGroup: distForm.beneficiaryGroup,
        staffMemberName: distForm.staffMemberName,
        notes: distForm.notes || undefined,
        photos: distPhotos,
      });
      setDistributions(res.distributions);
      setDistForm((prev) => ({
        ...prev,
        quantityDistributedMeals: 1,
        estimatedMealPortions: 1,
        distributionLocation: '',
        notes: '',
      }));
      setDistPhotos([]);
      setNotice(
        `Distribution ${res.distribution.id} saved (${res.distribution.quantityDistributedMeals} meals distributed, ${res.distribution.quantityRemainingAfterMeals} remaining).`
      );
      await hydrateProfile();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record distribution.');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadDoc = async (file: File | undefined) => {
    if (!file) return;
    if (!ALLOWED_DOC_MIMES.has(file.type)) {
      setError('Only PDF, JPEG, PNG, or WebP files are accepted.');
      return;
    }
    if (file.size > MAX_DOC_BYTES) {
      setError('Document exceeds 5 MB maximum size.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Could not read file.'));
        reader.readAsDataURL(file);
      });
      const res = await econovaApi.ngo.uploadDocument({
        type: docType,
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        url: dataUrl,
      });
      setDocuments(res.documents);
      setNgo(res.ngo);
      setNotice(`Uploaded "${file.name}". Verification status: ${res.ngo.verificationStatus}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload document.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await econovaApi.ngo.deleteDocument(docId);
      setDocuments(res.documents);
      setNgo(res.ngo);
      setNotice('Document removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete document.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await econovaApi.ngo.updateProfile({
        ...profileDraft,
        dailyMealCapacity: Number(profileDraft.dailyMealCapacity) || 0,
      });
      setNgo(res.ngo);
      setNotice('Organization profile updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddArea = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await econovaApi.ngo.addServiceArea(newArea);
      setServiceAreas(res.serviceAreas);
      setNewArea({ areaName: '', city: ngo?.city || 'Bhimavaram', postalCode: '' });
      setNotice('Operating service area added.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add service area.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await econovaApi.ngo.addStaff(staffForm);
      setStaff(res.staff);
      setStaffForm({ fullName: '', email: '', phone: '', role: 'Donation Coordinator' });
      setNotice(`Added ${res.member.fullName} as ${res.member.role}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add team member.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateStaff = async (staffId: string, patch: { role?: NgoStaffRole; active?: boolean }) => {
    setBusy(true);
    setError(null);
    try {
      const res = await econovaApi.ngo.updateStaff(staffId, patch);
      setStaff(res.staff);
      setNotice(`Updated ${res.member.fullName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update team member.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdatePrefs = async (patch: Partial<NgoNotificationPrefs>) => {
    try {
      const res = await econovaApi.ngo.updateNotificationPrefs(patch);
      setPrefs(res.prefs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update notification preferences.');
    }
  };

  // ----------- Render Unauthenticated or Non-NGO View -----------
  if (loading && !ngo) {
    return (
      <div className="flex items-center justify-center rounded-2xl border border-[#E2E8F0] bg-white py-20 text-sm text-[#475569]">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#1B4332]" />
        Loading NGO Receiver Portal...
      </div>
    );
  }

  if (!isAuthenticated || !hasNgoProfile || !ngo) {
    return (
      <div className="space-y-6">
        <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-[#D8F3DC]/60 via-white to-white p-6 sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-2xl space-y-2">
              <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#1B4332]">
                <Building2 className="h-4 w-4" />
                EcoNova NGO Receiver Portal
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
                Receive Verified Surplus Food Safely &amp; Transparently
              </h1>
              <p className="text-sm text-[#475569]">
                Register your verified NGO, orphanage, or community kitchen to browse live safe food donations, request partial or full meal allocations, confirm deliveries with 4-digit handover OTPs, and track real meal distribution impact.
              </p>
            </div>
            {!isAuthenticated && (
              <button
                type="button"
                onClick={() => openAuthView('login', 'ngo-portal')}
                className="inline-flex items-center gap-2 rounded-xl bg-[#1B4332] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#2D6A4F] cursor-pointer"
              >
                <LogIn className="h-4 w-4" />
                Existing NGO? Sign In
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#1B4332]" />
            <span>{notice}</span>
          </div>
        )}

        {isAuthenticated && (user?.role === 'donor' || user?.role === 'admin') && (
          <section className="rounded-2xl border border-[#E2E8F0] bg-white p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[#0F172A]">
                Donor / Admin Incoming NGO Request Review ({requests.filter((r) => r.status === 'Pending').length} pending)
              </h2>
              <p className="text-xs text-[#475569]">
                Your current account ({user.email}) is signed in as <strong>{user.role}</strong>. You can approve, partially approve, or reject pending NGO requests right here.
              </p>
            </div>
            {requests.length === 0 ? (
              <p className="text-sm text-[#475569]">No NGO donation requests submitted yet.</p>
            ) : (
              <div className="space-y-3">
                {requests.map((r) => (
                  <div key={r.id} className="rounded-xl border border-stone-200 bg-stone-50/50 p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono text-xs font-bold text-stone-900">{r.id}</span>{' '}
                        <span className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-semibold ${REQUEST_STYLE[r.status]}`}>
                          {r.status}
                        </span>
                        <p className="mt-1 text-sm font-semibold text-stone-900">
                          {r.ngoName} → {r.listingTitle}
                        </p>
                        <p className="text-xs text-stone-600">
                          Requested <strong>{r.requestedMeals} meals</strong>
                          {r.approvedMeals !== undefined ? ` · Approved: ${r.approvedMeals}` : ''} · {r.requiredPickupDate} ({r.preferredPickupTime})
                        </p>
                      </div>
                    </div>
                    {r.status === 'Pending' && (
                      <div className="flex flex-wrap items-end gap-2 pt-2 border-t border-stone-200">
                        <input
                          type="number"
                          min={1}
                          max={r.requestedMeals}
                          placeholder={`Partial (1–${r.requestedMeals})`}
                          value={partialReviewDraft[r.id] ?? ''}
                          onChange={(e) => setPartialReviewDraft((p) => ({ ...p, [r.id]: e.target.value }))}
                          className="w-36 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                        />
                        <input
                          type="text"
                          placeholder="Review note..."
                          value={noteReviewDraft[r.id] ?? ''}
                          onChange={(e) => setNoteReviewDraft((p) => ({ ...p, [r.id]: e.target.value }))}
                          className="flex-1 min-w-[160px] rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleReviewRequest(r, 'approve')}
                          className="rounded-lg bg-[#1B4332] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2D6A4F] cursor-pointer"
                        >
                          Approve Full
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleReviewRequest(r, 'partial')}
                          className="rounded-lg border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-900 cursor-pointer"
                        >
                          Partial Approve
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleReviewRequest(r, 'reject')}
                          className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 cursor-pointer"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* NGO Registration Form */}
        <section className="rounded-2xl border border-[#E2E8F0] bg-white p-6 sm:p-8 shadow-sm">
          <h2 className="text-lg font-semibold text-[#0F172A]">Register Your Organization</h2>
          <p className="mt-1 text-xs text-[#475569]">
            New organizations start in <strong>Pending verification</strong> status. Only EcoNova-verified NGOs may request or receive food donations.
          </p>

          <form onSubmit={handleRegisterNgo} className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <label className="text-xs font-medium text-[#334155]">
              Organization Name *
              <input
                required
                minLength={3}
                value={regForm.organizationName}
                onChange={(e) => setRegForm((p) => ({ ...p, organizationName: e.target.value }))}
                placeholder="e.g., Hope Community Kitchen"
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-[#334155]">
              NGO Registration Number *
              <input
                required
                minLength={4}
                value={regForm.registrationNumber}
                onChange={(e) => setRegForm((p) => ({ ...p, registrationNumber: e.target.value }))}
                placeholder="e.g., AP-NGO-2026-041"
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm font-mono uppercase"
              />
            </label>
            <label className="text-xs font-medium text-[#334155]">
              Organization Type *
              <select
                value={regForm.organizationType}
                onChange={(e) =>
                  setRegForm((p) => ({
                    ...p,
                    organizationType: e.target.value as 'NGO' | 'Orphanage' | 'Community Kitchen',
                  }))
                }
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
              >
                <option value="NGO">NGO</option>
                <option value="Orphanage">Orphanage</option>
                <option value="Community Kitchen">Community Kitchen</option>
              </select>
            </label>

            <label className="text-xs font-medium text-[#334155]">
              Primary Contact Person *
              <input
                required
                value={regForm.contactPerson}
                onChange={(e) => setRegForm((p) => ({ ...p, contactPerson: e.target.value }))}
                placeholder="Full name"
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-[#334155]">
              Official Email *
              <input
                required
                type="email"
                value={regForm.officialEmail}
                onChange={(e) => setRegForm((p) => ({ ...p, officialEmail: e.target.value }))}
                placeholder="coordinator@ngo.org"
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-[#334155]">
              Phone Number *
              <input
                required
                value={regForm.phone}
                onChange={(e) => setRegForm((p) => ({ ...p, phone: e.target.value }))}
                placeholder="10-digit mobile number"
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </label>

            <label className="text-xs font-medium text-[#334155] sm:col-span-2">
              Street Address *
              <input
                required
                value={regForm.address}
                onChange={(e) => setRegForm((p) => ({ ...p, address: e.target.value }))}
                placeholder="Building, street, landmark"
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-[#334155]">
              Postal Code *
              <input
                required
                value={regForm.postalCode}
                onChange={(e) => setRegForm((p) => ({ ...p, postalCode: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </label>

            <label className="text-xs font-medium text-[#334155]">
              City *
              <input
                required
                value={regForm.city}
                onChange={(e) => setRegForm((p) => ({ ...p, city: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-[#334155]">
              District
              <input
                value={regForm.district}
                onChange={(e) => setRegForm((p) => ({ ...p, district: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-[#334155]">
              State *
              <input
                required
                value={regForm.state}
                onChange={(e) => setRegForm((p) => ({ ...p, state: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </label>

            <label className="text-xs font-medium text-[#334155]">
              Daily Meal Capacity
              <input
                type="number"
                min={10}
                value={regForm.dailyMealCapacity}
                onChange={(e) =>
                  setRegForm((p) => ({ ...p, dailyMealCapacity: Number(e.target.value) }))
                }
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm tabular-nums"
              />
            </label>
            <label className="text-xs font-medium text-[#334155] sm:col-span-2">
              Operating Service Areas (comma separated)
              <input
                value={regForm.operatingAreas}
                onChange={(e) => setRegForm((p) => ({ ...p, operatingAreas: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </label>

            <label className="text-xs font-medium text-[#334155]">
              Food Storage Facilities
              <input
                value={regForm.storageFacilities}
                onChange={(e) => setRegForm((p) => ({ ...p, storageFacilities: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-[#334155]">
              Transport Facilities
              <input
                value={regForm.transportationFacilities}
                onChange={(e) =>
                  setRegForm((p) => ({ ...p, transportationFacilities: e.target.value }))
                }
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-[#334155]">
              Authorized Representative
              <input
                value={regForm.authorizedRepresentative}
                onChange={(e) =>
                  setRegForm((p) => ({ ...p, authorizedRepresentative: e.target.value }))
                }
                placeholder="Defaults to contact person"
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </label>

            <label className="text-xs font-medium text-[#334155] sm:col-span-2 lg:col-span-3">
              Organization Description
              <textarea
                rows={2}
                value={regForm.description}
                onChange={(e) => setRegForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="Briefly describe the communities you serve and your food handling process..."
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </label>

            <label className="text-xs font-medium text-[#334155]">
              Account Password * (8+ chars, letter + number)
              <input
                required
                type="password"
                minLength={8}
                value={regForm.password}
                onChange={(e) => setRegForm((p) => ({ ...p, password: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-[#334155]">
              Confirm Password *
              <input
                required
                type="password"
                minLength={8}
                value={regForm.confirmPassword}
                onChange={(e) => setRegForm((p) => ({ ...p, confirmPassword: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </label>

            <div className="flex items-end">
              <button
                type="submit"
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#1B4332] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#2D6A4F] disabled:opacity-50 cursor-pointer"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Submit NGO Application
              </button>
            </div>
          </form>
        </section>
      </div>
    );
  }

  // ----------- Authenticated NGO Portal View -----------
  const navItems: {
    id: PortalTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'marketplace', label: 'Food Marketplace', icon: Store, badge: marketTotal || undefined },
    {
      id: 'requests',
      label: 'My Requests',
      icon: Package,
      badge: requests.filter((r) => r.status === 'Pending').length || undefined,
    },
    {
      id: 'pickups',
      label: 'Pickups',
      icon: Truck,
      badge: pickups.filter((p) => p.status !== 'Delivery confirmed' && p.status !== 'Cancelled').length || undefined,
    },
    { id: 'deliveries', label: 'Delivery Confirm', icon: PackageCheck },
    { id: 'distributions', label: 'Distributions', icon: Utensils },
    { id: 'analytics', label: 'Impact & Reports', icon: BarChart3 },
    { id: 'notifications', label: 'Notifications', icon: Bell, badge: unreadCount || undefined },
    { id: 'team', label: 'Team & Roles', icon: Users },
    { id: 'profile', label: 'Profile & Docs', icon: FileText },
    { id: 'help', label: 'Help & Safety', icon: HelpCircle },
  ];

  const activePickupsForConfirm = pickups.filter(
    (p) => p.status !== 'Delivery confirmed' && p.status !== 'Cancelled'
  );
  const selectedConfirmPickup = pickups.find((p) => p.id === confirmForm.pickupId) ?? null;

  return (
    <div className="space-y-5">
      {/* Top Portal Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E2E8F0] bg-white p-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Building2 className="h-5 w-5 text-[#1B4332]" />
            <h1 className="font-display text-xl font-bold text-[#0F172A]">{ngo.organizationName}</h1>
            <span
              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                VERIFICATION_STYLE[ngo.verificationStatus]
              }`}
            >
              {ngo.verificationStatus}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#475569]">
            Reg #{ngo.registrationNumber} · {ngo.organizationType} · Role: <strong>{staffRole}</strong> · {ngo.city}, {ngo.state}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            void hydrateProfile();
            void loadMarketplace();
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50 cursor-pointer print:hidden"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Verification Status Banner */}
      {ngo.verificationStatus !== 'Verified' && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-xs ${
            VERIFICATION_STYLE[ngo.verificationStatus]
          }`}
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">
                Account Status: {ngo.verificationStatus} — Donation requests are locked until verified.
              </p>
              <p className="mt-0.5 opacity-90">
                {ngo.rejectionReason
                  ? `Admin Note: ${ngo.rejectionReason}`
                  : 'Upload your NGO registration certificate and authorization documents under Profile & Docs so an EcoNova administrator can verify your organization.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className="rounded-lg border border-current bg-white/70 px-3 py-1.5 text-xs font-semibold cursor-pointer"
          >
            Upload Documents
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-start justify-between gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800">
          <span className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            {error}
          </span>
          <button type="button" onClick={() => setError(null)} className="underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}
      {notice && (
        <div className="flex items-start justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900">
          <span className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#1B4332]" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Responsive Sidebar */}
        <aside className="flex gap-1.5 overflow-x-auto pb-1 lg:col-span-3 lg:flex-col lg:overflow-visible print:hidden">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex shrink-0 items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'border-[#1B4332] bg-[#1B4332] text-white'
                    : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                      active ? 'bg-white/20 text-white' : 'bg-[#D8F3DC] text-[#1B4332]'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </aside>

        {/* Main Content */}
        <div className="lg:col-span-9 space-y-5">
          {activeTab === 'dashboard' && analytics && (
            <>
              {/* Profile Completion Meter */}
              <div className="rounded-xl border border-stone-200 bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-stone-900">Profile &amp; Verification Readiness</span>
                  <span className="font-mono font-bold tabular-nums text-[#1B4332]">
                    {ngo.profileCompletionPct}%
                  </span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-stone-100">
                  <div
                    className="h-full rounded-full bg-[#1B4332] transition-all"
                    style={{ width: `${ngo.profileCompletionPct}%` }}
                  />
                </div>
              </div>

              {/* KPI Strip */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-stone-200 bg-white p-4">
                  <p className="text-[11px] font-medium text-stone-500">Nearby Available</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-[#1B4332]">
                    {analytics.availableDonationsNearby}
                  </p>
                </div>
                <div className="rounded-xl border border-stone-200 bg-white p-4">
                  <p className="text-[11px] font-medium text-stone-500">Pending Requests</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-[#D97706]">
                    {analytics.pendingRequests}
                  </p>
                </div>
                <div className="rounded-xl border border-stone-200 bg-white p-4">
                  <p className="text-[11px] font-medium text-stone-500">Meals Received (Actual)</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-stone-900">
                    {analytics.totalMealsReceivedActual}
                  </p>
                </div>
                <div className="rounded-xl border border-stone-200 bg-white p-4">
                  <p className="text-[11px] font-medium text-stone-500">Meals Distributed</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-[#1B4332]">
                    {analytics.totalMealsDistributedActual}
                  </p>
                  <p className="text-[11px] text-stone-500">
                    {analytics.totalMealsRemainingToDistribute} remaining
                  </p>
                </div>
              </div>

              {/* Quick Actions */}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('marketplace')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B4332] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#2D6A4F] cursor-pointer"
                >
                  <Store className="h-3.5 w-3.5" />
                  Browse Food Marketplace
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('deliveries')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-xs font-semibold text-stone-800 hover:bg-stone-50 cursor-pointer"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  Confirm Handover (OTP)
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('distributions')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-xs font-semibold text-stone-800 hover:bg-stone-50 cursor-pointer"
                >
                  <Utensils className="h-3.5 w-3.5" />
                  Log Distribution
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <section className="rounded-xl border border-stone-200 bg-white p-5">
                  <h3 className="text-sm font-semibold text-stone-900">Monthly Meal Flow</h3>
                  {analytics.monthlyTrends.length === 0 ? (
                    <p className="mt-6 text-xs text-stone-500">
                      Confirm a food delivery to start populating monthly impact charts.
                    </p>
                  ) : (
                    <div className="mt-3 h-56 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={analytics.monthlyTrends}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                          <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                          <YAxis tick={{ fontSize: 11 }} />
                          <Tooltip />
                          <Legend wrapperStyle={{ fontSize: 11 }} />
                          <Bar dataKey="receivedMeals" name="Received" fill="#2D6A4F" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="distributedMeals" name="Distributed" fill="#D97706" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </section>

                <section className="rounded-xl border border-stone-200 bg-white p-5">
                  <h3 className="text-sm font-semibold text-stone-900">Recent Portal Activity</h3>
                  {activityLogs.length === 0 ? (
                    <p className="mt-4 text-xs text-stone-500">No activity recorded yet.</p>
                  ) : (
                    <div className="mt-3 space-y-2 max-h-56 overflow-y-auto pr-1">
                      {activityLogs.slice(0, 10).map((log) => (
                        <div key={log.id} className="rounded-lg border border-stone-100 bg-stone-50 px-3 py-2 text-xs">
                          <p className="font-medium text-stone-900">{log.note}</p>
                          <p className="text-[11px] text-stone-500">
                            {log.actorName} · {new Date(log.createdAt).toLocaleString()}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </>
          )}

          {activeTab === 'marketplace' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-stone-200 bg-white p-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
                <div className="relative lg:col-span-2">
                  <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-stone-400" />
                  <input
                    type="search"
                    placeholder="Search food, donor, or area..."
                    value={marketFilters.q}
                    onChange={(e) => {
                      setMarketPage(1);
                      setMarketFilters((p) => ({ ...p, q: e.target.value }));
                    }}
                    className="w-full rounded-lg border border-stone-300 py-1.5 pl-8 pr-3 text-xs"
                  />
                </div>
                <select
                  value={marketFilters.category}
                  onChange={(e) => {
                    setMarketPage(1);
                    setMarketFilters((p) => ({ ...p, category: e.target.value }));
                  }}
                  className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="all">All Categories</option>
                  <option value="cooked-meals">Cooked Meals</option>
                  <option value="fresh-produce">Fresh Produce</option>
                  <option value="baked-goods">Baked Goods</option>
                  <option value="packaged-items">Packaged Items</option>
                </select>
                <input
                  type="number"
                  min={1}
                  placeholder="Min meals"
                  value={marketFilters.minMeals}
                  onChange={(e) => {
                    setMarketPage(1);
                    setMarketFilters((p) => ({ ...p, minMeals: e.target.value }));
                  }}
                  className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs tabular-nums"
                />
                <input
                  type="number"
                  min={1}
                  placeholder="Max km"
                  value={marketFilters.maxDistanceKm}
                  onChange={(e) => {
                    setMarketPage(1);
                    setMarketFilters((p) => ({ ...p, maxDistanceKm: e.target.value }));
                  }}
                  className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs tabular-nums"
                />
                <select
                  value={marketFilters.sort}
                  onChange={(e) => setMarketFilters((p) => ({ ...p, sort: e.target.value }))}
                  className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="urgency">Sort: Urgency</option>
                  <option value="distance">Sort: Nearest</option>
                  <option value="quantity">Sort: Most Meals</option>
                </select>
              </div>

              {marketplace.length === 0 ? (
                <div className="rounded-xl border border-stone-200 bg-white py-12 text-center text-sm text-stone-500">
                  No safe, active food donations match your filters right now. Expired, delivered, and zero-remaining listings are automatically hidden.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {marketplace.map((item) => (
                    <article
                      key={item.id}
                      className="flex flex-col justify-between rounded-xl border border-stone-200 bg-white p-4 shadow-xs space-y-3"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-mono text-[11px] font-semibold text-stone-500">
                            {item.id}
                          </span>
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                              item.safety.safeToAccept
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                : 'border-amber-300 bg-amber-50 text-amber-900'
                            }`}
                          >
                            {item.safety.safeToAccept ? 'Safety Passed' : 'Manual Review'}
                          </span>
                        </div>
                        <h3 className="text-sm font-bold text-stone-900">{item.title}</h3>
                        <p className="text-xs text-stone-600">{item.donorName}</p>
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-stone-600">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3 w-3 text-[#1B4332]" />
                            {item.distanceKm.toFixed(1)} km · {item.neighborhood}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3 text-[#D97706]" />
                            {item.safety.remainingMinutes} min left
                          </span>
                        </div>
                        <div className="rounded-lg bg-[#D8F3DC]/40 px-3 py-2 text-xs">
                          <span className="font-bold tabular-nums text-[#1B4332]">
                            {item.remainingMeals} meals remaining
                          </span>{' '}
                          <span className="text-stone-600">of {item.estimatedMeals} total</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openListingModal(item)}
                        className="w-full rounded-lg bg-[#1B4332] px-3 py-2 text-xs font-semibold text-white hover:bg-[#2D6A4F] cursor-pointer"
                      >
                        Inspect Safety &amp; Request
                      </button>
                    </article>
                  ))}
                </div>
              )}

              {marketTotal > 9 && (
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={marketPage <= 1}
                    onClick={() => setMarketPage((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs disabled:opacity-40 cursor-pointer"
                  >
                    Previous
                  </button>
                  <span className="text-xs text-stone-600 tabular-nums">
                    Page {marketPage} of {Math.ceil(marketTotal / 9)}
                  </span>
                  <button
                    type="button"
                    disabled={marketPage >= Math.ceil(marketTotal / 9)}
                    onClick={() => setMarketPage((p) => p + 1)}
                    className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs disabled:opacity-40 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTab === 'requests' && (
            <section className="rounded-xl border border-stone-200 bg-white p-5 space-y-4">
              <h2 className="text-base font-semibold text-stone-900">
                Donation Requests ({requests.length})
              </h2>
              {requests.length === 0 ? (
                <p className="py-8 text-center text-sm text-stone-500">
                  No requests submitted yet. Browse the Food Marketplace to request safe surplus meals.
                </p>
              ) : (
                <div className="space-y-3">
                  {requests.map((r) => (
                    <div key={r.id} className="rounded-xl border border-stone-200 bg-stone-50/50 p-4 space-y-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-stone-900">{r.id}</span>
                            <span
                              className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
                                REQUEST_STYLE[r.status]
                              }`}
                            >
                              {r.status}
                            </span>
                            {r.safetyFlagged && (
                              <span className="rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] text-amber-900">
                                Safety Note
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-sm font-semibold text-stone-900">
                            {r.listingTitle} <span className="font-normal text-stone-500">from {r.donorName}</span>
                          </p>
                          <p className="text-xs text-stone-600 tabular-nums">
                            Requested: <strong>{r.requestedMeals}</strong>
                            {r.approvedMeals !== undefined ? ` · Approved: ${r.approvedMeals}` : ''} · Pickup:{' '}
                            {r.requiredPickupDate} · {r.preferredPickupTime} · {r.pickupMethod}
                          </p>
                          {r.reviewNote && (
                            <p className="mt-1 text-xs text-stone-700">Note: {r.reviewNote}</p>
                          )}
                        </div>
                        {r.status === 'Pending' && canRequest && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleCancelRequest(r.id)}
                            className="rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {activeTab === 'pickups' && (
            <section className="rounded-xl border border-stone-200 bg-white p-5 space-y-4">
              <h2 className="text-base font-semibold text-stone-900">
                Pickup Management &amp; Tracking ({pickups.length})
              </h2>
              {pickups.length === 0 ? (
                <p className="py-8 text-center text-sm text-stone-500">
                  No approved pickups scheduled yet. Pickups appear automatically once a donor or admin approves your request.
                </p>
              ) : (
                <div className="space-y-4">
                  {pickups.map((p) => {
                    const nextStage = NEXT_PICKUP_STATUS[p.status];
                    const otpShown = Boolean(revealedOtps[p.id]);
                    const currIdx = PICKUP_PIPELINE.indexOf(p.status);
                    return (
                      <div key={p.id} className="rounded-xl border border-stone-200 p-4 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-bold text-[#1B4332]">
                                {p.pickupRef}
                              </span>
                              <span className="rounded border border-stone-300 bg-stone-100 px-2 py-0.5 text-[11px] font-semibold text-stone-800">
                                {p.status}
                              </span>
                            </div>
                            <p className="mt-1 text-sm font-semibold text-stone-900">
                              {p.listingTitle} · {p.expectedMeals} expected meals
                            </p>
                            <p className="text-xs text-stone-600">
                              Donor: {p.donorName} ({p.donorLocation}) · {p.scheduledDate} · {p.scheduledTime}
                            </p>
                            {(p.assignedDriverName || p.assignedVehicleNumber) && (
                              <p className="text-xs text-stone-700 mt-0.5">
                                Driver: {p.assignedDriverName || 'TBD'} · Vehicle: {p.assignedVehicleNumber || 'TBD'}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs">
                            <KeyRound className="h-3.5 w-3.5 text-[#1B4332]" />
                            <span className="text-stone-600">OTP:</span>
                            <span className="font-mono font-bold text-[#1B4332]">
                              {otpShown ? p.handoverOtp : '••••'}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setRevealedOtps((prev) => ({ ...prev, [p.id]: !otpShown }))
                              }
                              className="ml-1 text-stone-500 hover:text-stone-900 cursor-pointer"
                              aria-label={otpShown ? 'Hide OTP' : 'Reveal OTP'}
                            >
                              {otpShown ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                            </button>
                          </div>
                        </div>

                        {/* Pipeline Bar */}
                        {p.status !== 'Cancelled' && (
                          <div className="grid grid-cols-4 sm:grid-cols-8 gap-1">
                            {PICKUP_PIPELINE.map((stage, i) => (
                              <div
                                key={stage}
                                title={stage}
                                className={`h-1.5 rounded-full ${
                                  i <= currIdx ? 'bg-[#1B4332]' : 'bg-stone-200'
                                }`}
                              />
                            ))}
                          </div>
                        )}

                        {p.status !== 'Delivery confirmed' && p.status !== 'Cancelled' && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {nextStage && canPickup && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleAdvancePickup(p, nextStage)}
                                className="rounded-lg bg-[#1B4332] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2D6A4F] cursor-pointer"
                              >
                                Mark: {nextStage}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmForm((prev) => ({
                                  ...prev,
                                  pickupId: p.id,
                                  actualReceivedMeals: p.expectedMeals,
                                }));
                                setActiveTab('deliveries');
                              }}
                              className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-[#1B4332] cursor-pointer"
                            >
                              Confirm Handover (OTP)
                            </button>
                            {canPickup && (
                              <button
                                type="button"
                                onClick={() => {
                                  setRescheduleTarget(p);
                                  setRescheduleForm({
                                    scheduledDate: p.scheduledDate,
                                    scheduledTime: p.scheduledTime,
                                    assignedDriverName: p.assignedDriverName || '',
                                    assignedVehicleNumber: p.assignedVehicleNumber || '',
                                    notes: p.notes || '',
                                  });
                                }}
                                className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 cursor-pointer"
                              >
                                Reschedule / Driver
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setIssueTarget(p);
                                setIssueForm({
                                  type: 'quantity-mismatch',
                                  actualMeals: String(p.expectedMeals),
                                  description: '',
                                });
                              }}
                              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 cursor-pointer"
                            >
                              Report Issue
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {activeTab === 'deliveries' && (
            <div className="space-y-5">
              <section className="rounded-xl border border-stone-200 bg-white p-5 space-y-4">
                <div>
                  <h2 className="text-base font-semibold text-stone-900">
                    Confirm Handover &amp; Delivery (4-Digit OTP)
                  </h2>
                  <p className="text-xs text-stone-600">
                    Enter the handover OTP from your pickup record. Any mismatch between expected and actual received quantity or packaging damage automatically logs a discrepancy record for admin review.
                  </p>
                </div>

                {activePickupsForConfirm.length === 0 ? (
                  <p className="rounded-lg bg-stone-50 p-4 text-xs text-stone-500">
                    No active pickups awaiting delivery confirmation.
                  </p>
                ) : (
                  <form onSubmit={handleConfirmDelivery} className="space-y-4">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className="text-xs font-medium text-stone-700">
                        Select Pickup *
                        <select
                          required
                          value={confirmForm.pickupId}
                          onChange={(e) => {
                            const found = pickups.find((p) => p.id === e.target.value);
                            setConfirmForm((prev) => ({
                              ...prev,
                              pickupId: e.target.value,
                              actualReceivedMeals: found?.expectedMeals ?? 0,
                            }));
                          }}
                          className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
                        >
                          <option value="">Choose pickup...</option>
                          {activePickupsForConfirm.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.pickupRef} · {p.listingTitle} ({p.expectedMeals} meals expected)
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="text-xs font-medium text-stone-700">
                        4-Digit Handover OTP *
                        <input
                          required
                          maxLength={4}
                          pattern="\d{4}"
                          placeholder="e.g., 4821"
                          value={confirmForm.otpCode}
                          onChange={(e) =>
                            setConfirmForm((p) => ({
                              ...p,
                              otpCode: e.target.value.replace(/\D/g, '').slice(0, 4),
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm font-mono tracking-widest"
                        />
                      </label>

                      <label className="text-xs font-medium text-stone-700">
                        Actual Meals Received *
                        <input
                          required
                          type="number"
                          min={0}
                          value={confirmForm.actualReceivedMeals}
                          onChange={(e) =>
                            setConfirmForm((p) => ({
                              ...p,
                              actualReceivedMeals: Number(e.target.value),
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm tabular-nums"
                        />
                      </label>

                      <label className="text-xs font-medium text-stone-700">
                        Condition Status *
                        <select
                          value={confirmForm.conditionStatus}
                          onChange={(e) =>
                            setConfirmForm((p) => ({
                              ...p,
                              conditionStatus: e.target.value as NgoDeliveryConfirmation['conditionStatus'],
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
                        >
                          <option value="Good / Intact">Good / Intact</option>
                          <option value="Partial Damage">Partial Damage</option>
                          <option value="Unsafe - Rejected">Unsafe - Rejected</option>
                        </select>
                      </label>

                      <label className="text-xs font-medium text-stone-700">
                        Authorized Receiver Name *
                        <input
                          required
                          value={confirmForm.authorizedReceiverName}
                          onChange={(e) =>
                            setConfirmForm((p) => ({ ...p, authorizedReceiverName: e.target.value }))
                          }
                          className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                        />
                      </label>

                      <label className="text-xs font-medium text-stone-700">
                        Handover Notes
                        <input
                          value={confirmForm.notes}
                          onChange={(e) => setConfirmForm((p) => ({ ...p, notes: e.target.value }))}
                          placeholder="Any packaging or count observations..."
                          className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                        />
                      </label>
                    </div>

                    {selectedConfirmPickup &&
                      confirmForm.actualReceivedMeals !== selectedConfirmPickup.expectedMeals && (
                        <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          <span>
                            Quantity mismatch detected ({selectedConfirmPickup.expectedMeals} expected vs{' '}
                            {confirmForm.actualReceivedMeals} actual). A discrepancy record will be automatically created.
                          </span>
                        </div>
                      )}

                    <PhotoUploader
                      photos={confirmPhotos}
                      onChange={setConfirmPhotos}
                      maxPhotos={3}
                      label="Handover Photo Proof (Optional)"
                      helperText="Live camera capture for sealed containers received"
                    />

                    <button
                      type="submit"
                      disabled={busy || (!canPickup && !canDistribute)}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#1B4332] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#2D6A4F] disabled:opacity-50 cursor-pointer"
                    >
                      <PackageCheck className="h-4 w-4" />
                      Confirm Delivery &amp; Generate Receipt
                    </button>
                  </form>
                )}
              </section>

              <section className="rounded-xl border border-stone-200 bg-white p-5">
                <h3 className="text-sm font-semibold text-stone-900">
                  Confirmed Deliveries Ledger ({deliveries.length})
                </h3>
                {deliveries.length === 0 ? (
                  <p className="mt-3 text-xs text-stone-500">No confirmed deliveries yet.</p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-stone-200 uppercase text-stone-500">
                          <th className="py-2 pr-3">Ref</th>
                          <th className="py-2 pr-3">Expected / Actual</th>
                          <th className="py-2 pr-3">Condition</th>
                          <th className="py-2 pr-3">Receiver</th>
                          <th className="py-2 text-right">Undistributed</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {deliveries.map((d) => (
                          <tr key={d.id}>
                            <td className="py-2.5 pr-3 font-mono font-semibold text-[#1B4332]">
                              {d.confirmationRef}
                            </td>
                            <td className="py-2.5 pr-3 tabular-nums">
                              {d.expectedMeals} / <strong>{d.actualReceivedMeals}</strong>
                            </td>
                            <td className="py-2.5 pr-3">{d.conditionStatus}</td>
                            <td className="py-2.5 pr-3">{d.authorizedReceiverName}</td>
                            <td className="py-2.5 text-right font-semibold tabular-nums">
                              {deliveryBalances.get(d.id) ?? 0} meals
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}

          {activeTab === 'distributions' && (
            <div className="space-y-5">
              <section className="rounded-xl border border-stone-200 bg-white p-5 space-y-4">
                <div>
                  <h2 className="text-base font-semibold text-stone-900">Record Food Distribution</h2>
                  <p className="text-xs text-stone-600">
                    The backend prevents distributing more meals than confirmed received. Do not enter personal beneficiary identities (group labels only).
                  </p>
                </div>

                {deliveries.filter((d) => (deliveryBalances.get(d.id) ?? 0) > 0).length === 0 ? (
                  <p className="rounded-lg bg-stone-50 p-4 text-xs text-stone-500">
                    All confirmed received meals are already distributed (or no deliveries have been confirmed yet).
                  </p>
                ) : (
                  <form onSubmit={handleRecordDistribution} className="space-y-4">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      <label className="text-xs font-medium text-stone-700 sm:col-span-2 lg:col-span-1">
                        Confirmed Delivery *
                        <select
                          required
                          value={distForm.deliveryConfirmationId}
                          onChange={(e) => {
                            const bal = deliveryBalances.get(e.target.value) ?? 1;
                            setDistForm((p) => ({
                              ...p,
                              deliveryConfirmationId: e.target.value,
                              quantityDistributedMeals: Math.min(bal, Math.max(1, p.quantityDistributedMeals)),
                              estimatedMealPortions: Math.min(bal, Math.max(1, p.estimatedMealPortions)),
                            }));
                          }}
                          className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
                        >
                          <option value="">Select delivery...</option>
                          {deliveries
                            .filter((d) => (deliveryBalances.get(d.id) ?? 0) > 0)
                            .map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.confirmationRef} ({deliveryBalances.get(d.id)} meals left)
                              </option>
                            ))}
                        </select>
                      </label>

                      <label className="text-xs font-medium text-stone-700">
                        Distribution Date *
                        <input
                          required
                          type="date"
                          value={distForm.distributionDate}
                          onChange={(e) =>
                            setDistForm((p) => ({ ...p, distributionDate: e.target.value }))
                          }
                          className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                        />
                      </label>

                      <label className="text-xs font-medium text-stone-700">
                        Meals Distributed (Actual) *
                        <input
                          required
                          type="number"
                          min={1}
                          value={distForm.quantityDistributedMeals}
                          onChange={(e) =>
                            setDistForm((p) => ({
                              ...p,
                              quantityDistributedMeals: Number(e.target.value),
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm tabular-nums"
                        />
                      </label>

                      <label className="text-xs font-medium text-stone-700">
                        Estimated Portions Served
                        <input
                          type="number"
                          min={1}
                          value={distForm.estimatedMealPortions}
                          onChange={(e) =>
                            setDistForm((p) => ({
                              ...p,
                              estimatedMealPortions: Number(e.target.value),
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm tabular-nums"
                        />
                      </label>

                      <label className="text-xs font-medium text-stone-700">
                        Distribution Location *
                        <input
                          required
                          placeholder="e.g., Railway Station Shelter"
                          value={distForm.distributionLocation}
                          onChange={(e) =>
                            setDistForm((p) => ({ ...p, distributionLocation: e.target.value }))
                          }
                          className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                        />
                      </label>

                      <label className="text-xs font-medium text-stone-700">
                        Beneficiary Group (Non-PII) *
                        <input
                          required
                          placeholder="e.g., Daily wage families"
                          value={distForm.beneficiaryGroup}
                          onChange={(e) =>
                            setDistForm((p) => ({ ...p, beneficiaryGroup: e.target.value }))
                          }
                          className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                        />
                      </label>

                      <label className="text-xs font-medium text-stone-700">
                        Staff Member Name *
                        <input
                          required
                          value={distForm.staffMemberName}
                          onChange={(e) =>
                            setDistForm((p) => ({ ...p, staffMemberName: e.target.value }))
                          }
                          className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                        />
                      </label>

                      <label className="text-xs font-medium text-stone-700 sm:col-span-2">
                        Notes
                        <input
                          value={distForm.notes}
                          onChange={(e) => setDistForm((p) => ({ ...p, notes: e.target.value }))}
                          placeholder="Optional serving notes..."
                          className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                        />
                      </label>
                    </div>

                    <PhotoUploader
                      photos={distPhotos}
                      onChange={setDistPhotos}
                      maxPhotos={3}
                      label="Distribution Photo Proof (Optional)"
                      helperText="Live capture of meal serving site"
                    />

                    <button
                      type="submit"
                      disabled={busy || !canDistribute}
                      className="rounded-xl bg-[#1B4332] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#2D6A4F] disabled:opacity-50 cursor-pointer"
                    >
                      Save Distribution Record
                    </button>
                  </form>
                )}
              </section>

              <section className="rounded-xl border border-stone-200 bg-white p-5">
                <h3 className="text-sm font-semibold text-stone-900">
                  Distribution History ({distributions.length})
                </h3>
                {distributions.length === 0 ? (
                  <p className="mt-3 text-xs text-stone-500">No distribution records logged yet.</p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-stone-200 uppercase text-stone-500">
                          <th className="py-2 pr-3">Date</th>
                          <th className="py-2 pr-3">Food / Ref</th>
                          <th className="py-2 pr-3">Location &amp; Group</th>
                          <th className="py-2 pr-3 text-right">Distributed</th>
                          <th className="py-2 text-right">Remaining</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {distributions.map((d) => (
                          <tr key={d.id}>
                            <td className="py-2.5 pr-3 tabular-nums">{d.distributionDate}</td>
                            <td className="py-2.5 pr-3">
                              <p className="font-medium text-stone-900">{d.listingTitle}</p>
                              <p className="font-mono text-[11px] text-stone-500">{d.id}</p>
                            </td>
                            <td className="py-2.5 pr-3">
                              <p>{d.distributionLocation}</p>
                              <p className="text-stone-500">{d.beneficiaryGroup}</p>
                            </td>
                            <td className="py-2.5 pr-3 text-right font-semibold tabular-nums text-[#1B4332]">
                              {d.quantityDistributedMeals} (est {d.estimatedMealPortions})
                            </td>
                            <td className="py-2.5 text-right tabular-nums">
                              {d.quantityRemainingAfterMeals}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}

          {activeTab === 'analytics' && analytics && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white p-4">
                <div>
                  <h2 className="text-base font-semibold text-stone-900">Impact &amp; Analytics Report</h2>
                  <p className="text-xs text-stone-600">
                    Real backend metrics separating actual confirmed meals from estimated portions served.
                  </p>
                </div>
                <div className="flex gap-2 print:hidden">
                  <button
                    type="button"
                    onClick={() => void econovaApi.ngo.downloadReportCsv()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B4332] px-3 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download CSV / Excel
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-700 cursor-pointer"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Print / PDF
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-stone-200 bg-white p-4">
                  <p className="text-[11px] text-stone-500">Pickup Completion Rate</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-[#1B4332]">
                    {analytics.completionRatePct}%
                  </p>
                </div>
                <div className="rounded-xl border border-stone-200 bg-white p-4">
                  <p className="text-[11px] text-stone-500">Actual Meals Received</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-stone-900">
                    {analytics.totalMealsReceivedActual}
                  </p>
                </div>
                <div className="rounded-xl border border-stone-200 bg-white p-4">
                  <p className="text-[11px] text-stone-500">Actual Distributed</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-[#1B4332]">
                    {analytics.totalMealsDistributedActual}
                  </p>
                </div>
                <div className="rounded-xl border border-stone-200 bg-white p-4">
                  <p className="text-[11px] text-stone-500">Estimated Portions</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-[#D97706]">
                    {analytics.estimatedMealPortionsServed}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <section className="rounded-xl border border-stone-200 bg-white p-5">
                  <h3 className="text-sm font-semibold text-stone-900">Approved Meals by Category</h3>
                  {analytics.byCategory.length === 0 ? (
                    <p className="mt-4 text-xs text-stone-500">No approved categories yet.</p>
                  ) : (
                    <div className="mt-3 h-56 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={analytics.byCategory}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                          <XAxis dataKey="category" tick={{ fontSize: 10 }} />
                          <YAxis tick={{ fontSize: 10 }} />
                          <Tooltip />
                          <Bar dataKey="meals" fill="#1B4332" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </section>
                <section className="rounded-xl border border-stone-200 bg-white p-5">
                  <h3 className="text-sm font-semibold text-stone-900">Distribution by Location</h3>
                  {analytics.byLocation.length === 0 ? (
                    <p className="mt-4 text-xs text-stone-500">No distribution locations logged yet.</p>
                  ) : (
                    <div className="mt-3 h-56 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={analytics.byLocation}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                          <XAxis dataKey="location" tick={{ fontSize: 10 }} />
                          <YAxis tick={{ fontSize: 10 }} />
                          <Tooltip />
                          <Bar dataKey="meals" fill="#D97706" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </section>
              </div>
            </div>
          )}

          {activeTab === 'notifications' && (
            <div className="space-y-5">
              {prefs && (
                <section className="rounded-xl border border-stone-200 bg-white p-5 space-y-3">
                  <h2 className="text-sm font-semibold text-stone-900">Notification Channel Preferences</h2>
                  <p className="text-[11px] text-stone-500">
                    In-app notifications are live. Email, SMS, and WhatsApp preferences are saved on your organization profile and require external provider credentials configured in the deployment environment for live dispatch.
                  </p>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 text-xs">
                    {(
                      [
                        ['inApp', 'In-App Alerts'],
                        ['email', 'Email Updates'],
                        ['sms', 'SMS Alerts'],
                        ['whatsapp', 'WhatsApp Updates'],
                        ['nearbyAlerts', 'Nearby Donations'],
                        ['distributionReminders', 'Distribution Reminders'],
                      ] as const
                    ).map(([key, label]) => (
                      <label
                        key={key}
                        className="flex items-center gap-2 rounded-lg border border-stone-200 px-3 py-2 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={prefs[key]}
                          onChange={(e) => void handleUpdatePrefs({ [key]: e.target.checked })}
                          className="accent-[#1B4332]"
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                </section>
              )}

              <section className="rounded-xl border border-stone-200 bg-white p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-stone-900">
                    Notifications ({notifications.length})
                  </h2>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        void econovaApi.ngo
                          .markAllNotificationsRead()
                          .then((r) => setNotifications(r.notifications))
                      }
                      className="text-xs font-semibold text-[#1B4332] hover:underline cursor-pointer"
                    >
                      Mark all read
                    </button>
                  )}
                </div>
                {notifications.length === 0 ? (
                  <p className="text-xs text-stone-500">No notifications yet.</p>
                ) : (
                  <div className="space-y-2">
                    {notifications.map((n) => (
                      <div
                        key={n.id}
                        className={`flex items-start justify-between gap-2 rounded-lg border p-3 text-xs ${
                          n.read ? 'border-stone-200 bg-white' : 'border-emerald-200 bg-emerald-50/50'
                        }`}
                      >
                        <div>
                          <p className="font-semibold text-stone-900">{n.title}</p>
                          <p className="mt-0.5 text-stone-600">{n.message}</p>
                          <p className="mt-1 text-[10px] text-stone-400">
                            {new Date(n.createdAt).toLocaleString()}
                          </p>
                        </div>
                        {!n.read && (
                          <button
                            type="button"
                            onClick={() =>
                              void econovaApi.ngo
                                .markNotificationRead(n.id)
                                .then((r) => setNotifications(r.notifications))
                            }
                            className="shrink-0 text-[11px] font-medium text-[#1B4332] hover:underline cursor-pointer"
                          >
                            Mark read
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {activeTab === 'team' && (
            <div className="space-y-5">
              {canManageTeam && (
                <section className="rounded-xl border border-stone-200 bg-white p-5">
                  <h2 className="text-base font-semibold text-stone-900">Add Team Member</h2>
                  <form onSubmit={handleAddStaff} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <input
                      required
                      placeholder="Full name"
                      value={staffForm.fullName}
                      onChange={(e) => setStaffForm((p) => ({ ...p, fullName: e.target.value }))}
                      className="rounded-lg border border-stone-300 px-3 py-2 text-xs"
                    />
                    <input
                      required
                      type="email"
                      placeholder="Email"
                      value={staffForm.email}
                      onChange={(e) => setStaffForm((p) => ({ ...p, email: e.target.value }))}
                      className="rounded-lg border border-stone-300 px-3 py-2 text-xs"
                    />
                    <input
                      placeholder="Phone"
                      value={staffForm.phone}
                      onChange={(e) => setStaffForm((p) => ({ ...p, phone: e.target.value }))}
                      className="rounded-lg border border-stone-300 px-3 py-2 text-xs"
                    />
                    <select
                      value={staffForm.role}
                      onChange={(e) =>
                        setStaffForm((p) => ({ ...p, role: e.target.value as NgoStaffRole }))
                      }
                      className="rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
                    >
                      {STAFF_ROLES.filter((r) => r !== 'NGO Owner').map((r) => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      disabled={busy}
                      className="sm:col-span-2 lg:col-span-4 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Team Member
                    </button>
                  </form>
                </section>
              )}

              <section className="rounded-xl border border-stone-200 bg-white p-5">
                <h2 className="text-base font-semibold text-stone-900">
                  Team Members &amp; Role Access ({staff.length})
                </h2>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-stone-200 uppercase text-stone-500">
                        <th className="py-2 pr-3">Name</th>
                        <th className="py-2 pr-3">Contact</th>
                        <th className="py-2 pr-3">Role</th>
                        <th className="py-2 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {staff.map((m) => (
                        <tr key={m.id}>
                          <td className="py-2.5 pr-3 font-medium text-stone-900">{m.fullName}</td>
                          <td className="py-2.5 pr-3 text-stone-600">{m.email}</td>
                          <td className="py-2.5 pr-3">
                            {canManageTeam && m.role !== 'NGO Owner' ? (
                              <select
                                value={m.role}
                                onChange={(e) =>
                                  void handleUpdateStaff(m.id, { role: e.target.value as NgoStaffRole })
                                }
                                className="rounded border border-stone-300 bg-white px-2 py-1 text-xs"
                              >
                                {STAFF_ROLES.filter((r) => r !== 'NGO Owner').map((r) => (
                                  <option key={r} value={r}>{r}</option>
                                ))}
                              </select>
                            ) : (
                              <span className="font-semibold text-[#1B4332]">{m.role}</span>
                            )}
                          </td>
                          <td className="py-2.5 text-right">
                            {canManageTeam && m.role !== 'NGO Owner' ? (
                              <button
                                type="button"
                                onClick={() => void handleUpdateStaff(m.id, { active: !m.active })}
                                className="rounded border border-stone-300 px-2 py-0.5 text-[11px] font-medium cursor-pointer"
                              >
                                {m.active ? 'Deactivate' : 'Activate'}
                              </button>
                            ) : (
                              <span className="text-emerald-700 font-semibold">Active</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {activeTab === 'profile' && (
            <div className="space-y-5">
              {/* Verification Documents */}
              <section className="rounded-xl border border-stone-200 bg-white p-5 space-y-4">
                <div>
                  <h2 className="text-base font-semibold text-stone-900">Verification Documents</h2>
                  <p className="text-xs text-stone-600">
                    Upload PDF, JPEG, PNG, or WebP files (max 5 MB). Uploading your first document automatically moves status from Pending verification to Under review.
                  </p>
                </div>

                {canManageTeam && (
                  <div className="flex flex-wrap items-center gap-3">
                    <select
                      value={docType}
                      onChange={(e) => setDocType(e.target.value as NgoDocumentType)}
                      className="rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
                    >
                      {(Object.keys(DOC_TYPE_LABELS) as NgoDocumentType[]).map((k) => (
                        <option key={k} value={k}>{DOC_TYPE_LABELS[k]}</option>
                      ))}
                    </select>
                    <label className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B4332] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#2D6A4F] cursor-pointer">
                      <Upload className="h-3.5 w-3.5" />
                      <span>Upload Document</span>
                      <input
                        type="file"
                        accept=".pdf,image/jpeg,image/png,image/webp"
                        className="sr-only"
                        onChange={(e) => {
                          void handleUploadDoc(e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                )}

                {documents.length === 0 ? (
                  <p className="text-xs text-stone-500">No verification documents uploaded yet.</p>
                ) : (
                  <div className="space-y-2">
                    {documents.map((d) => (
                      <div
                        key={d.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-200 bg-stone-50 p-3 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-stone-900">{d.fileName}</p>
                          <p className="text-stone-500">
                            {DOC_TYPE_LABELS[d.type]} · {Math.max(1, Math.round(d.sizeBytes / 1024))} KB · {d.status}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <a
                            href={d.url}
                            download={d.fileName}
                            className="inline-flex items-center gap-1 rounded border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-medium"
                          >
                            <ExternalLink className="h-3 w-3" />
                            View
                          </a>
                          {canManageTeam && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteDoc(d.id)}
                              className="rounded border border-red-200 bg-white p-1 text-red-600 hover:bg-red-50 cursor-pointer"
                              aria-label="Remove document"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Service Areas */}
              <section className="rounded-xl border border-stone-200 bg-white p-5 space-y-3">
                <h2 className="text-sm font-semibold text-stone-900">Operating Service Areas</h2>
                {canManageTeam && (
                  <form onSubmit={handleAddArea} className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                    <input
                      required
                      placeholder="Area / neighborhood"
                      value={newArea.areaName}
                      onChange={(e) => setNewArea((p) => ({ ...p, areaName: e.target.value }))}
                      className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs"
                    />
                    <input
                      required
                      placeholder="City"
                      value={newArea.city}
                      onChange={(e) => setNewArea((p) => ({ ...p, city: e.target.value }))}
                      className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs"
                    />
                    <input
                      placeholder="Postal code"
                      value={newArea.postalCode}
                      onChange={(e) => setNewArea((p) => ({ ...p, postalCode: e.target.value }))}
                      className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-[#1B4332] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      Add Area
                    </button>
                  </form>
                )}
                <div className="flex flex-wrap gap-2">
                  {serviceAreas.map((a) => (
                    <span
                      key={a.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs"
                    >
                      <MapPin className="h-3 w-3 text-[#1B4332]" />
                      {a.areaName}, {a.city}
                      {canManageTeam && (
                        <button
                          type="button"
                          onClick={() =>
                            void econovaApi.ngo
                              .removeServiceArea(a.id)
                              .then((r) => setServiceAreas(r.serviceAreas))
                          }
                          className="text-stone-400 hover:text-red-600 cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              </section>

              {/* Edit Org Profile */}
              <section className="rounded-xl border border-stone-200 bg-white p-5">
                <h2 className="text-sm font-semibold text-stone-900">Organization Profile Details</h2>
                <form onSubmit={handleSaveProfile} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input
                    value={profileDraft.organizationName}
                    onChange={(e) => setProfileDraft((p) => ({ ...p, organizationName: e.target.value }))}
                    placeholder="Organization Name"
                    className="rounded-lg border border-stone-300 px-3 py-2 text-xs"
                  />
                  <input
                    value={profileDraft.contactPerson}
                    onChange={(e) => setProfileDraft((p) => ({ ...p, contactPerson: e.target.value }))}
                    placeholder="Contact Person"
                    className="rounded-lg border border-stone-300 px-3 py-2 text-xs"
                  />
                  <input
                    value={profileDraft.phone}
                    onChange={(e) => setProfileDraft((p) => ({ ...p, phone: e.target.value }))}
                    placeholder="Phone"
                    className="rounded-lg border border-stone-300 px-3 py-2 text-xs"
                  />
                  <input
                    type="number"
                    min={0}
                    value={profileDraft.dailyMealCapacity}
                    onChange={(e) =>
                      setProfileDraft((p) => ({ ...p, dailyMealCapacity: Number(e.target.value) }))
                    }
                    placeholder="Daily Meal Capacity"
                    className="rounded-lg border border-stone-300 px-3 py-2 text-xs tabular-nums"
                  />
                  <input
                    value={profileDraft.address}
                    onChange={(e) => setProfileDraft((p) => ({ ...p, address: e.target.value }))}
                    placeholder="Address"
                    className="sm:col-span-2 rounded-lg border border-stone-300 px-3 py-2 text-xs"
                  />
                  <input
                    value={profileDraft.storageFacilities}
                    onChange={(e) => setProfileDraft((p) => ({ ...p, storageFacilities: e.target.value }))}
                    placeholder="Storage Facilities"
                    className="rounded-lg border border-stone-300 px-3 py-2 text-xs"
                  />
                  <input
                    value={profileDraft.transportationFacilities}
                    onChange={(e) =>
                      setProfileDraft((p) => ({ ...p, transportationFacilities: e.target.value }))
                    }
                    placeholder="Transport Facilities"
                    className="rounded-lg border border-stone-300 px-3 py-2 text-xs"
                  />
                  {canManageTeam && (
                    <button
                      type="submit"
                      disabled={busy}
                      className="sm:col-span-2 rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                    >
                      Save Profile Changes
                    </button>
                  )}
                </form>
              </section>
            </div>
          )}

          {activeTab === 'help' && (
            <section className="rounded-xl border border-stone-200 bg-white p-6 space-y-4">
              <h2 className="text-base font-semibold text-stone-900">Help, Safety Policy &amp; Handover Guide</h2>
              <div className="space-y-3 text-xs text-stone-700 leading-relaxed">
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-4 space-y-1">
                  <p className="font-semibold text-[#1B4332]">EcoNova Food Safety Windows</p>
                  <p>
                    EcoNova evaluates edible surplus using preset category safe storage-duration windows and the mandatory 3-item hygiene checklist (sealed food-grade containers, no visible spoilage or unusual odor, within safe time window):
                  </p>
                  <ul className="list-disc pl-5 mt-1 space-y-0.5">
                    {Object.values(FOOD_SAFETY_RULES).map((r) => (
                      <li key={r.category}>
                        <strong>{r.label}:</strong> {r.maxSafeHours}-hour window — {r.storageRule}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-lg border border-stone-200 bg-stone-50 p-4 space-y-1">
                  <p className="font-semibold text-stone-900">4-Digit Handover OTP Workflow</p>
                  <p>
                    When a donor or admin approves (or partially approves) your request, EcoNova generates a unique pickup reference (<span className="font-mono">PU-YYYY-XXXX</span>) and a 4-digit handover OTP. Enter this OTP during delivery confirmation to generate your verified receipt (<span className="font-mono">DCN-YYYY-XXXXXX</span>) and unlock food distribution logging.
                  </p>
                </div>
                {onNavigateSupport && (
                  <button
                    type="button"
                    onClick={onNavigateSupport}
                    className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-xs font-semibold text-stone-800 hover:bg-stone-50 cursor-pointer"
                  >
                    Open Complaints &amp; Support Center
                  </button>
                )}
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Donation Safety Assessment & Request Modal */}
      {selectedListing && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={() => setSelectedListing(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-2xl border border-stone-200 bg-white p-5 sm:p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-stone-200 pb-3">
              <div>
                <span className="font-mono text-xs text-stone-500">{selectedListing.id}</span>
                <h3 className="text-lg font-bold text-stone-900">{selectedListing.title}</h3>
                <p className="text-xs text-stone-600">
                  {selectedListing.donorName} · {selectedListing.location} ·{' '}
                  <strong>{selectedListing.remainingMeals} meals remaining</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedListing(null)}
                className="rounded-lg p-1 text-stone-500 hover:bg-stone-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Food Safety Assessment */}
            <div className="rounded-xl border border-stone-200 bg-stone-50 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-stone-800">
                  <ShieldCheck className="h-4 w-4 text-[#1B4332]" />
                  Food Safety &amp; Hygiene Checks
                </h4>
                <span
                  className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
                    selectedListing.safety.safeToAccept
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-amber-300 bg-amber-50 text-amber-900'
                  }`}
                >
                  {selectedListing.safety.safeToAccept ? 'Safe to Request' : 'Manual Review Flagged'}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 text-xs">
                {selectedListing.safety.checks.map((c) => (
                  <div key={c.id} className="flex items-start gap-2 rounded bg-white border border-stone-200 p-2">
                    {c.passed ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                    )}
                    <div>
                      <p className="font-semibold text-stone-900">{c.label}</p>
                      <p className="text-[11px] text-stone-600">{c.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-stone-600">
                <strong>Storage Window:</strong> {selectedListing.safety.storageInstruction}
              </p>
              <p className="text-[11px] text-stone-600">
                <strong>Allergen / Notes:</strong> {selectedListing.allergenInfo}
              </p>
            </div>

            <form onSubmit={handleSubmitRequest} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="text-xs font-medium text-stone-700">
                  Requested Meals (max {selectedListing.remainingMeals}) *
                  <input
                    required
                    type="number"
                    min={1}
                    max={selectedListing.remainingMeals}
                    value={reqDraft.requestedMeals}
                    onChange={(e) =>
                      setReqDraft((p) => ({ ...p, requestedMeals: Number(e.target.value) }))
                    }
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm tabular-nums"
                  />
                </label>
                <label className="text-xs font-medium text-stone-700">
                  Estimated Beneficiaries
                  <input
                    type="number"
                    min={1}
                    value={reqDraft.beneficiariesCount}
                    onChange={(e) =>
                      setReqDraft((p) => ({ ...p, beneficiariesCount: Number(e.target.value) }))
                    }
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm tabular-nums"
                  />
                </label>
                <label className="text-xs font-medium text-stone-700">
                  Pickup Date *
                  <input
                    required
                    type="date"
                    value={reqDraft.requiredPickupDate}
                    onChange={(e) =>
                      setReqDraft((p) => ({ ...p, requiredPickupDate: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                  />
                </label>
                <label className="text-xs font-medium text-stone-700">
                  Pickup Method
                  <select
                    value={reqDraft.pickupMethod}
                    onChange={(e) =>
                      setReqDraft((p) => ({
                        ...p,
                        pickupMethod: e.target.value as NgoDonationRequest['pickupMethod'],
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="NGO Self-Pickup">NGO Self-Pickup</option>
                    <option value="EcoNova Volunteer">EcoNova Volunteer</option>
                    <option value="Shared Dispatch">Shared Dispatch</option>
                  </select>
                </label>
                <label className="text-xs font-medium text-stone-700 sm:col-span-2">
                  Special Requirements / Notes
                  <input
                    value={reqDraft.notes}
                    onChange={(e) => setReqDraft((p) => ({ ...p, notes: e.target.value }))}
                    placeholder="Container availability, arrival contact note..."
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                  />
                </label>
              </div>

              <label className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 text-xs text-stone-800 cursor-pointer">
                <input
                  type="checkbox"
                  required
                  checked={reqDraft.safetyAcknowledged}
                  onChange={(e) =>
                    setReqDraft((p) => ({ ...p, safetyAcknowledged: e.target.checked }))
                  }
                  className="mt-0.5 accent-[#1B4332]"
                />
                <span>
                  <strong>Mandatory Safety Acknowledgement:</strong> I confirm our team will inspect sealed containers upon handover, distribute strictly within the preset safe consumption window, and reject any item showing spoilage or packaging damage.
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedListing(null)}
                  className="rounded-lg border border-stone-300 px-4 py-2 text-xs font-medium text-stone-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy || ngo.verificationStatus !== 'Verified' || !canRequest}
                  className="rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2D6A4F] disabled:opacity-50 cursor-pointer"
                >
                  {ngo.verificationStatus !== 'Verified'
                    ? 'Verification Required'
                    : 'Submit Donation Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reschedule / Driver Info Modal */}
      {rescheduleTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={() => setRescheduleTarget(null)}
        >
          <form
            onSubmit={handleSaveReschedule}
            className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-5 shadow-xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-stone-900">
              Update Pickup {rescheduleTarget.pickupRef}
            </h3>
            <label className="block text-xs font-medium text-stone-700">
              Scheduled Date
              <input
                type="date"
                value={rescheduleForm.scheduledDate}
                onChange={(e) => setRescheduleForm((p) => ({ ...p, scheduledDate: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="block text-xs font-medium text-stone-700">
              Scheduled Time Window
              <input
                value={rescheduleForm.scheduledTime}
                onChange={(e) => setRescheduleForm((p) => ({ ...p, scheduledTime: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="block text-xs font-medium text-stone-700">
              Assigned Driver Name
              <input
                value={rescheduleForm.assignedDriverName}
                onChange={(e) =>
                  setRescheduleForm((p) => ({ ...p, assignedDriverName: e.target.value }))
                }
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="block text-xs font-medium text-stone-700">
              Vehicle Number
              <input
                value={rescheduleForm.assignedVehicleNumber}
                onChange={(e) =>
                  setRescheduleForm((p) => ({ ...p, assignedVehicleNumber: e.target.value }))
                }
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-xs"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRescheduleTarget(null)}
                className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#1B4332] px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >
                Save Update
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Report Issue Modal */}
      {issueTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={() => setIssueTarget(null)}
        >
          <form
            onSubmit={handleReportIssue}
            className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-5 shadow-xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-stone-900">
              Report Pickup Issue ({issueTarget.pickupRef})
            </h3>
            <label className="block text-xs font-medium text-stone-700">
              Issue Type
              <select
                value={issueForm.type}
                onChange={(e) =>
                  setIssueForm((p) => ({
                    ...p,
                    type: e.target.value as NgoDiscrepancyRecord['type'],
                  }))
                }
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
              >
                <option value="quantity-mismatch">Quantity Mismatch</option>
                <option value="missing-item">Missing Item</option>
                <option value="damaged-packaging">Damaged Packaging</option>
                <option value="safety-concern">Safety Concern</option>
              </select>
            </label>
            <label className="block text-xs font-medium text-stone-700">
              Observed Meal Count
              <input
                type="number"
                min={0}
                value={issueForm.actualMeals}
                onChange={(e) => setIssueForm((p) => ({ ...p, actualMeals: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-xs tabular-nums"
              />
            </label>
            <label className="block text-xs font-medium text-stone-700">
              Description *
              <textarea
                required
                rows={3}
                value={issueForm.description}
                onChange={(e) => setIssueForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="Describe the issue clearly for admin investigation..."
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-xs"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIssueTarget(null)}
                className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#D97706] px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >
                Submit Issue
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
