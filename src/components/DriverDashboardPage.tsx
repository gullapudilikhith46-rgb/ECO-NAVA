import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MapPin,
  Navigation,
  Phone,
  Radio,
  RefreshCw,
  Truck,
  XCircle,
} from 'lucide-react';
import { econovaApi } from '../services/api.ts';
import type {
  CollectionTrackingStage,
  DriverProfile,
  DriverStatus,
  UploadedPhoto,
  WasteBooking,
} from '../types/econova.ts';
import { PhotoUploader } from './PhotoUploader.tsx';

const DRIVER_STATUSES: DriverStatus[] = [
  'Available',
  'Assigned',
  'On the way',
  'Collecting',
  'Completed',
  'Offline',
];

const TRACKING_STAGES: CollectionTrackingStage[] = [
  'Request received',
  'Driver assigned',
  'Driver on the way',
  'Driver arrived',
  'Waste collected',
  'Collection completed',
];

export const DriverDashboardPage: React.FC = () => {
  const [driver, setDriver] = useState<DriverProfile | null>(null);
  const [bookings, setBookings] = useState<WasteBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  // Driver profile editing
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileForm, setProfileForm] = useState({
    fullName: '',
    phone: '',
    vehicleNumber: '',
    vehicleType: 'Electric Waste Van',
    zone: 'Bhimavaram Central',
  });
  const [savingProfile, setSavingProfile] = useState(false);

  // Live GPS sharing
  const [sharingActive, setSharingActive] = useState(false);
  const [activeShareBookingId, setActiveShareBookingId] = useState<string>('');
  const [lastGps, setLastGps] = useState<{ lat: number; lng: number; accuracy?: number; at: string } | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const watchIdRef = useRef<number | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  // Per-booking controls
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [actualKgInput, setActualKgInput] = useState<string>('');
  const [beforePhotos, setBeforePhotos] = useState<UploadedPhoto[]>([]);
  const [afterPhotos, setAfterPhotos] = useState<UploadedPhoto[]>([]);
  const [stageNote, setStageNote] = useState<string>('');
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [profileRes, bookingsRes] = await Promise.all([
        econovaApi.profile.get(),
        econovaApi.bookings.list(),
      ]);
      setDriver(profileRes.driverProfile);
      if (profileRes.driverProfile) {
        setProfileForm({
          fullName: profileRes.driverProfile.fullName,
          phone: profileRes.driverProfile.phone,
          vehicleNumber: profileRes.driverProfile.vehicleNumber,
          vehicleType: profileRes.driverProfile.vehicleType,
          zone: profileRes.driverProfile.zone,
        });
      } else {
        setProfileForm((prev) => ({
          ...prev,
          fullName: profileRes.user.fullName,
          phone: profileRes.notificationPrefs.phone || '',
        }));
      }
      setBookings(bookingsRes.bookings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load driver dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const stopGpsSharing = useCallback(async () => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore close error
      }
      wsRef.current = null;
    }
    setWsConnected(false);
    setSharingActive(false);

    if (lastGps) {
      try {
        await econovaApi.drivers.sendLocation({
          bookingId: activeShareBookingId || undefined,
          lat: lastGps.lat,
          lng: lastGps.lng,
          accuracy: lastGps.accuracy,
          active: false,
        });
      } catch {
        // non-blocking cleanup
      }
    }
  }, [activeShareBookingId, lastGps]);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const pushCoordinates = useCallback(
    async (lat: number, lng: number, accuracy: number | undefined, bookingId: string) => {
      const payload = {
        type: 'driver-location',
        bookingId: bookingId || undefined,
        lat,
        lng,
        accuracy,
        active: true,
      };
      setLastGps({ lat, lng, accuracy, at: new Date().toISOString() });

      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify(payload));
        return;
      }

      try {
        const res = await econovaApi.drivers.sendLocation({
          bookingId: bookingId || undefined,
          lat,
          lng,
          accuracy,
          active: true,
        });
        setDriver(res.driver);
      } catch (err) {
        setGpsError(err instanceof Error ? err.message : 'Failed to transmit GPS location.');
      }
    },
    []
  );

  const startGpsSharing = useCallback(() => {
    setGpsError(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError('Geolocation is not supported in this browser.');
      return;
    }

    const bookingToShare =
      activeShareBookingId ||
      bookings.find((b) => b.status === 'Assigned' || b.status === 'In Progress')?.id ||
      '';

    if (bookingToShare && !activeShareBookingId) {
      setActiveShareBookingId(bookingToShare);
    }

    // Open WebSocket connection to /api/live-location
    try {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/api/live-location`;
      const ws = new WebSocket(wsUrl);
      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => setWsConnected(false);
      ws.onerror = () => setWsConnected(false);
      wsRef.current = ws;
    } catch {
      setWsConnected(false);
    }

    setSharingActive(true);
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        setGpsError(null);
        void pushCoordinates(
          pos.coords.latitude,
          pos.coords.longitude,
          Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : undefined,
          bookingToShare
        );
      },
      (err) => {
        setGpsError(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission denied. Allow GPS access in browser settings to share live location.'
            : `Unable to read GPS coordinates: ${err.message}`
        );
        setSharingActive(false);
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
  }, [activeShareBookingId, bookings, pushCoordinates]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setError(null);
    setActionMessage(null);
    try {
      const res = await econovaApi.drivers.updateMyProfile(profileForm);
      setDriver(res.driver);
      setEditingProfile(false);
      setActionMessage('Driver profile saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save driver profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleStatusChange = async (status: DriverStatus) => {
    setError(null);
    setActionMessage(null);
    try {
      const res = await econovaApi.drivers.updateMyStatus(status);
      setDriver(res.driver);
      setActionMessage(`Driver status updated to ${status}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update driver status.');
    }
  };

  const handleDriverAction = async (bookingId: string, action: 'accept' | 'reject') => {
    setSubmittingId(bookingId);
    setError(null);
    setActionMessage(null);
    try {
      const res = await econovaApi.bookings.updateStatus(bookingId, {
        driverAction: action,
        note: action === 'accept' ? 'Driver accepted assignment.' : 'Driver declined assignment.',
      });
      setBookings((prev) => prev.map((b) => (b.id === bookingId ? res.booking : b)));
      setActionMessage(
        action === 'accept'
          ? `Accepted pickup ${bookingId}.`
          : `Declined pickup ${bookingId}. Admin can reassign.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setSubmittingId(null);
    }
  };

  const handleAdvanceStage = async (booking: WasteBooking, stage: CollectionTrackingStage) => {
    setSubmittingId(booking.id);
    setError(null);
    setActionMessage(null);
    try {
      const isCompleted = stage === 'Collection completed';
      const parsedKg = Number(actualKgInput);
      const actualQuantityKg =
        isCompleted && Number.isFinite(parsedKg) && parsedKg > 0
          ? parsedKg
          : isCompleted
          ? booking.estimatedQtyKg
          : undefined;

      const nextStatus: WasteBooking['status'] =
        stage === 'Collection completed'
          ? 'Completed'
          : stage === 'Driver assigned' || stage === 'Request received'
          ? 'Assigned'
          : 'In Progress';

      const res = await econovaApi.bookings.updateStatus(booking.id, {
        status: nextStatus,
        trackingStage: stage,
        actualQuantityKg,
        beforePhotos: beforePhotos.length > 0 ? beforePhotos : undefined,
        afterPhotos: afterPhotos.length > 0 ? afterPhotos : undefined,
        note: stageNote.trim() || `Updated to ${stage}`,
      });

      setBookings((prev) => prev.map((b) => (b.id === booking.id ? res.booking : b)));
      setStageNote('');
      setBeforePhotos([]);
      setAfterPhotos([]);
      if (res.awardedTransaction) {
        setActionMessage(
          `Completed ${booking.id}! Customer awarded +${res.awardedTransaction.points} EcoPoints.`
        );
      } else {
        setActionMessage(`Updated ${booking.id} to "${stage}".`);
      }
      if (isCompleted) {
        void loadData();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update pickup stage.');
    } finally {
      setSubmittingId(null);
    }
  };

  const now = Date.now();
  const oneDayAgo = now - 24 * 60 * 60 * 1000;
  const sevenDaysAgo = now - 7 * 24 * 60 * 60 * 1000;
  const completedBookings = bookings.filter((b) => b.status === 'Completed');
  const completedToday = completedBookings.filter((b) => new Date(b.updatedAt).getTime() >= oneDayAgo).length;
  const completedWeek = completedBookings.filter((b) => new Date(b.updatedAt).getTime() >= sevenDaysAgo).length;
  const activeCount = bookings.filter(
    (b) => b.status === 'Assigned' || b.status === 'In Progress' || b.status === 'Confirmed'
  ).length;

  if (loading && bookings.length === 0) {
    return (
      <div className="flex items-center justify-center py-20 text-stone-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#1B4332]" />
        Loading driver portal...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-stone-900">Driver Operations Portal</h1>
          <p className="mt-1 text-sm text-stone-600">
            Manage assigned pickups, capture before/after proof photos, and share real device GPS.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex items-center gap-2 rounded-lg border border-stone-200 bg-white px-3.5 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {actionMessage && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#1B4332]" />
          <span>{actionMessage}</span>
        </div>
      )}

      {/* Daily / Weekly Stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-medium text-stone-500">Active Pickups</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-stone-900">{activeCount}</p>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-medium text-stone-500">Completed Today</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[#1B4332]">{completedToday}</p>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-medium text-stone-500">Completed (7d)</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[#1B4332]">{completedWeek}</p>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-medium text-stone-500">Total Completed</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[#D97706]">
            {driver?.totalCompleted ?? completedBookings.length}
          </p>
        </div>
      </div>

      {/* Status + Real GPS Sharing */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900">
              <Truck className="h-5 w-5 text-[#1B4332]" />
              Driver Profile &amp; Status
            </h2>
            <button
              type="button"
              onClick={() => setEditingProfile((v) => !v)}
              className="text-xs font-semibold text-[#1B4332] hover:underline"
            >
              {editingProfile ? 'Close' : 'Edit Profile'}
            </button>
          </div>

          {editingProfile || !driver ? (
            <form onSubmit={handleSaveProfile} className="mt-4 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  placeholder="Full name"
                  value={profileForm.fullName}
                  onChange={(e) => setProfileForm((p) => ({ ...p, fullName: e.target.value }))}
                  className="rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                />
                <input
                  type="tel"
                  required
                  placeholder="Contact phone"
                  value={profileForm.phone}
                  onChange={(e) => setProfileForm((p) => ({ ...p, phone: e.target.value }))}
                  className="rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                />
                <input
                  type="text"
                  required
                  placeholder="Vehicle number (e.g. AP-37-EV-1024)"
                  value={profileForm.vehicleNumber}
                  onChange={(e) => setProfileForm((p) => ({ ...p, vehicleNumber: e.target.value }))}
                  className="rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                />
                <input
                  type="text"
                  placeholder="Assigned zone"
                  value={profileForm.zone}
                  onChange={(e) => setProfileForm((p) => ({ ...p, zone: e.target.value }))}
                  className="rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={savingProfile}
                className="inline-flex items-center gap-2 rounded-lg bg-[#1B4332] px-4 py-2 text-sm font-medium text-white hover:bg-[#143326] disabled:opacity-60"
              >
                {savingProfile && <Loader2 className="h-4 w-4 animate-spin" />}
                Save Driver Profile
              </button>
            </form>
          ) : (
            <div className="mt-4 space-y-4">
              <div className="text-sm text-stone-700">
                <p className="font-semibold text-stone-900">{driver.fullName}</p>
                <p className="mt-0.5 text-stone-600">
                  {driver.vehicleNumber} · {driver.vehicleType} · Zone: {driver.zone}
                </p>
                <p className="mt-0.5 inline-flex items-center gap-1.5 text-stone-600">
                  <Phone className="h-3.5 w-3.5" /> {driver.phone}
                </p>
              </div>
              <div>
                <p className="mb-2 text-xs font-medium uppercase tracking-wide text-stone-500">
                  Current Duty Status
                </p>
                <div className="flex flex-wrap gap-2">
                  {DRIVER_STATUSES.map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => void handleStatusChange(st)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                        driver.status === st
                          ? 'border-[#1B4332] bg-[#1B4332] text-white'
                          : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900">
              <Radio className={`h-5 w-5 ${sharingActive ? 'text-emerald-600' : 'text-stone-400'}`} />
              Real GPS Location Sharing
            </h2>
            <span
              className={`rounded-md px-2 py-0.5 text-xs font-medium ${
                sharingActive ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-100 text-stone-600'
              }`}
            >
              {sharingActive ? (wsConnected ? 'Live (WS)' : 'Live (HTTP)') : 'Off'}
            </span>
          </div>
          <p className="mt-2 text-xs text-stone-600">
            Broadcasts your actual device GPS coordinates securely to the assigned customer and
            admins. No simulated movement is ever sent.
          </p>

          <div className="mt-3">
            <label className="text-xs font-medium text-stone-600">Share for booking</label>
            <select
              value={activeShareBookingId}
              onChange={(e) => setActiveShareBookingId(e.target.value)}
              disabled={sharingActive}
              className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm disabled:opacity-60"
            >
              <option value="">General driver position</option>
              {bookings
                .filter((b) => b.status !== 'Completed' && b.status !== 'Cancelled')
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.id} — {b.customerName} ({b.serviceArea})
                  </option>
                ))}
            </select>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            {!sharingActive ? (
              <button
                type="button"
                onClick={startGpsSharing}
                className="inline-flex items-center gap-2 rounded-lg bg-[#1B4332] px-4 py-2 text-sm font-medium text-white hover:bg-[#143326]"
              >
                <Navigation className="h-4 w-4" />
                Start Sharing Live GPS
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void stopGpsSharing()}
                className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
              >
                <XCircle className="h-4 w-4" />
                Stop Sharing GPS
              </button>
            )}
          </div>

          {gpsError && (
            <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
              {gpsError}
            </p>
          )}

          {lastGps && (
            <p className="mt-3 text-xs text-stone-600 tabular-nums">
              Last fix: {lastGps.lat.toFixed(5)}, {lastGps.lng.toFixed(5)}
              {lastGps.accuracy ? ` (±${lastGps.accuracy}m)` : ''} at{' '}
              {new Date(lastGps.at).toLocaleTimeString()}
            </p>
          )}
        </section>
      </div>

      {/* Assigned Pickups */}
      <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
        <h2 className="text-base font-semibold text-stone-900">Assigned Collection Requests</h2>
        {bookings.length === 0 ? (
          <div className="mt-4 rounded-lg border border-dashed border-stone-200 p-8 text-center text-sm text-stone-500">
            No collection requests assigned yet. When an administrator assigns a pickup, it will
            appear here.
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {bookings.map((booking) => {
              const isExpanded = selectedBookingId === booking.id;
              const mapHref = booking.pickupCoords
                ? `https://www.google.com/maps/dir/?api=1&destination=${booking.pickupCoords.lat},${booking.pickupCoords.lng}`
                : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(booking.pickupAddress)}`;

              return (
                <div
                  key={booking.id}
                  className="rounded-xl border border-stone-200 bg-stone-50/50 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-stone-900">
                          {booking.id}
                        </span>
                        <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-xs font-medium text-[#1B4332]">
                          {booking.status}
                        </span>
                        <span className="rounded-md bg-stone-200 px-2 py-0.5 text-xs font-medium text-stone-700">
                          {booking.wasteCategory}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm font-medium text-stone-800">
                        {booking.customerName}{' '}
                        {booking.customerPhone ? `· ${booking.customerPhone}` : ''}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-stone-600">
                        <MapPin className="h-3.5 w-3.5 shrink-0" />
                        {booking.pickupAddress} ({booking.serviceArea})
                      </p>
                      <p className="mt-0.5 text-xs text-stone-500">
                        {booking.pickupDate} · {booking.timeSlot} · Est. {booking.estimatedQtyKg} kg
                        {booking.actualQuantityKg ? ` · Actual ${booking.actualQuantityKg} kg` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={mapHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
                      >
                        Navigate
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                      {booking.status === 'Assigned' && (
                        <>
                          <button
                            type="button"
                            disabled={submittingId === booking.id}
                            onClick={() => void handleDriverAction(booking.id, 'accept')}
                            className="rounded-lg bg-[#1B4332] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#143326]"
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            disabled={submittingId === booking.id}
                            onClick={() => void handleDriverAction(booking.id, 'reject')}
                            className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                          >
                            Reject
                          </button>
                        </>
                      )}
                      {booking.status !== 'Completed' && booking.status !== 'Cancelled' && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedBookingId(isExpanded ? null : booking.id);
                            setActualKgInput(String(booking.actualQuantityKg ?? booking.estimatedQtyKg));
                            setBeforePhotos([]);
                            setAfterPhotos([]);
                            setStageNote('');
                          }}
                          className="rounded-lg border border-[#1B4332] bg-white px-3 py-1.5 text-xs font-medium text-[#1B4332] hover:bg-emerald-50"
                        >
                          {isExpanded ? 'Hide Controls' : 'Update Stage'}
                        </button>
                      )}
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="mt-4 space-y-4 border-t border-stone-200 pt-4">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="text-xs font-medium text-stone-700">
                            Actual Collected Weight (kg)
                          </label>
                          <input
                            type="number"
                            step="0.1"
                            min="0.1"
                            value={actualKgInput}
                            onChange={(e) => setActualKgInput(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="text-xs font-medium text-stone-700">
                            Stage Note (optional)
                          </label>
                          <input
                            type="text"
                            value={stageNote}
                            onChange={(e) => setStageNote(e.target.value)}
                            placeholder="Arrived at gate, bags verified..."
                            className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div>
                          <p className="mb-1.5 text-xs font-semibold text-stone-700">
                            Before Pickup Proof (Instant Camera)
                          </p>
                          <PhotoUploader
                            photos={beforePhotos}
                            onChange={setBeforePhotos}
                            maxPhotos={2}
                          />
                        </div>
                        <div>
                          <p className="mb-1.5 text-xs font-semibold text-stone-700">
                            After Collection Proof (Instant Camera)
                          </p>
                          <PhotoUploader
                            photos={afterPhotos}
                            onChange={setAfterPhotos}
                            maxPhotos={2}
                          />
                        </div>
                      </div>

                      <div>
                        <p className="mb-2 text-xs font-semibold text-stone-700">
                          Advance 6-Stage Tracking Status
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {TRACKING_STAGES.map((stage) => (
                            <button
                              key={stage}
                              type="button"
                              disabled={submittingId === booking.id}
                              onClick={() => void handleAdvanceStage(booking, stage)}
                              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-60 ${
                                booking.trackingStage === stage
                                  ? 'border-[#1B4332] bg-[#1B4332] text-white'
                                  : stage === 'Collection completed'
                                  ? 'border-[#D97706] bg-amber-50 text-[#B45309] hover:bg-amber-100'
                                  : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-100'
                              }`}
                            >
                              {stage}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
