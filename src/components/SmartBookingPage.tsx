import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  LocateFixed,
  MapPin,
  Navigation,
  Phone,
  Radio,
  Truck,
  XCircle,
} from 'lucide-react';
import { econovaApi } from '../services/api';
import type {
  CollectionTrackingStage,
  GeoPoint,
  ServiceArea,
  UploadedPhoto,
  WasteBooking,
  WasteRecognitionCategory,
  WasteScanRecord,
} from '../types/econova';
import { haversineDistanceKm } from '../utils/distance';
import { PhotoUploader } from './PhotoUploader';

interface SmartBookingPageProps {
  prefillScan?: WasteScanRecord | null;
  onClearPrefill?: () => void;
}

const CATEGORIES: WasteRecognitionCategory[] = [
  'Biodegradable',
  'Non-biodegradable',
  'Recyclable',
  'Plastic',
  'Paper',
  'Glass',
  'Metal',
  'Food waste',
  'Hazardous waste',
];

const TRACKING_STAGES: CollectionTrackingStage[] = [
  'Request received',
  'Driver assigned',
  'Driver on the way',
  'Driver arrived',
  'Waste collected',
  'Collection completed',
];

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export const SmartBookingPage: React.FC<SmartBookingPageProps> = ({
  prefillScan,
  onClearPrefill,
}) => {
  const [serviceAreas, setServiceAreas] = useState<ServiceArea[]>([]);
  const [bookings, setBookings] = useState<WasteBooking[]>([]);
  const [selectedBooking, setSelectedBooking] = useState<WasteBooking | null>(null);

  const [wasteCategory, setWasteCategory] = useState<WasteRecognitionCategory>(
    prefillScan?.detectedCategory ?? 'Recyclable'
  );
  const [estimatedQtyKg, setEstimatedQtyKg] = useState<number>(5);
  const [segregated, setSegregated] = useState(true);
  const [pickupAddress, setPickupAddress] = useState('');
  const [serviceArea, setServiceArea] = useState('Bhimavaram Central');
  const [pickupCoords, setPickupCoords] = useState<GeoPoint | undefined>(undefined);
  const [pickupDate, setPickupDate] = useState(todayIso());
  const [timeSlot, setTimeSlot] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [photos, setPhotos] = useState<UploadedPhoto[]>([]);
  const [slots, setSlots] = useState<
    { slot: string; booked: number; capacity: number; available: boolean }[]
  >([]);

  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmedBooking, setConfirmedBooking] = useState<WasteBooking | null>(null);
  const [wsConnected, setWsConnected] = useState(false);

  const [rescheduleTarget, setRescheduleTarget] = useState<WasteBooking | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState(todayIso());
  const [rescheduleSlot, setRescheduleSlot] = useState('10:00 - 12:00');

  useEffect(() => {
    if (prefillScan) {
      setWasteCategory(prefillScan.detectedCategory);
      setNotes(`From AI Scan ${prefillScan.id}: ${prefillScan.itemName}`);
    }
  }, [prefillScan]);

  const loadInitial = async () => {
    try {
      const [areasRes, bookingsRes] = await Promise.all([
        econovaApi.serviceAreas.list(),
        econovaApi.bookings.list(),
      ]);
      const activeAreas = areasRes.serviceAreas.filter((a) => a.active);
      setServiceAreas(activeAreas);
      if (activeAreas.length > 0 && !activeAreas.some((a) => a.name === serviceArea)) {
        setServiceArea(activeAreas[0].name);
      }
      setBookings(bookingsRes.bookings);
      if (bookingsRes.bookings.length > 0 && !selectedBooking) {
        setSelectedBooking(bookingsRes.bookings[0]);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load booking data.');
    }
  };

  useEffect(() => {
    void loadInitial();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadSlots = async (date: string, area: string) => {
    try {
      const res = await econovaApi.bookings.slots(date, area);
      setSlots(res.slots);
      const firstOpen = res.slots.find((s) => s.available);
      if (firstOpen && !res.slots.some((s) => s.slot === timeSlot && s.available)) {
        setTimeSlot(firstOpen.slot);
      }
    } catch {
      // Ignore slot fetch error
    }
  };

  useEffect(() => {
    void loadSlots(pickupDate, serviceArea);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickupDate, serviceArea]);

  // Real-time WebSocket listener for live driver GPS & booking updates
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/api/live-location`);

    ws.onopen = () => setWsConnected(true);
    ws.onclose = () => setWsConnected(false);
    ws.onerror = () => setWsConnected(false);
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as {
          type?: string;
          bookingId?: string;
          coords?: GeoPoint;
          updatedAt?: string;
          active?: boolean;
          booking?: WasteBooking;
        };
        if (msg.type === 'driver_location' && msg.bookingId) {
          setBookings((prev) =>
            prev.map((b) =>
              b.id === msg.bookingId
                ? {
                    ...b,
                    driverLiveCoords: msg.coords ?? b.driverLiveCoords,
                    driverLocationUpdatedAt: msg.updatedAt ?? b.driverLocationUpdatedAt,
                    driverLocationSharing: Boolean(msg.active),
                  }
                : b
            )
          );
          setSelectedBooking((prev) =>
            prev && prev.id === msg.bookingId
              ? {
                  ...prev,
                  driverLiveCoords: msg.coords ?? prev.driverLiveCoords,
                  driverLocationUpdatedAt: msg.updatedAt ?? prev.driverLocationUpdatedAt,
                  driverLocationSharing: Boolean(msg.active),
                }
              : prev
          );
        } else if (msg.type === 'booking_updated' && msg.booking) {
          setBookings((prev) => prev.map((b) => (b.id === msg.booking!.id ? msg.booking! : b)));
          setSelectedBooking((prev) =>
            prev && prev.id === msg.booking!.id ? msg.booking! : prev
          );
        }
      } catch {
        // Ignore malformed frame
      }
    };

    return () => ws.close();
  }, []);

  const detectLocation = () => {
    if (!navigator.geolocation) {
      setGpsStatus('Geolocation is not supported. Please enter your address manually.');
      return;
    }
    setGpsStatus('Requesting device location permission...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        };
        setPickupCoords(coords);
        if (!pickupAddress.trim()) {
          setPickupAddress(`GPS Location (${coords.lat}, ${coords.lng}), ${serviceArea}`);
        }
        setGpsStatus(`Location captured (${coords.lat}, ${coords.lng}). Verify street address below.`);
      },
      () => {
        setGpsStatus('Location permission denied or unavailable. Please enter address manually.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSubmitBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setConfirmedBooking(null);
    setSubmitting(true);
    try {
      const res = await econovaApi.bookings.create({
        wasteCategory,
        estimatedQtyKg,
        segregated,
        pickupAddress,
        serviceArea,
        pickupCoords,
        pickupDate,
        timeSlot,
        customerPhone,
        notes,
        scanId: prefillScan?.id,
        photos,
      });
      setConfirmedBooking(res.booking);
      setBookings((prev) => [res.booking, ...prev]);
      setSelectedBooking(res.booking);
      setPhotos([]);
      setNotes('');
      onClearPrefill?.();
      await loadSlots(pickupDate, serviceArea);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit booking.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (b: WasteBooking) => {
    try {
      const res = await econovaApi.bookings.manage(b.id, { action: 'cancel' });
      setBookings((prev) => prev.map((x) => (x.id === b.id ? res.booking : x)));
      if (selectedBooking?.id === b.id) setSelectedBooking(res.booking);
      await loadSlots(pickupDate, serviceArea);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to cancel booking.');
    }
  };

  const handleReschedule = async () => {
    if (!rescheduleTarget) return;
    try {
      const res = await econovaApi.bookings.manage(rescheduleTarget.id, {
        action: 'reschedule',
        pickupDate: rescheduleDate,
        timeSlot: rescheduleSlot,
      });
      setBookings((prev) => prev.map((x) => (x.id === res.booking.id ? res.booking : x)));
      if (selectedBooking?.id === res.booking.id) setSelectedBooking(res.booking);
      setRescheduleTarget(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reschedule booking.');
    }
  };

  const computeEtaText = (b: WasteBooking): string | null => {
    if (!b.driverLocationSharing || !b.driverLiveCoords || !b.pickupCoords) return null;
    const km = haversineDistanceKm(b.driverLiveCoords, b.pickupCoords);
    const estMins = Math.max(2, Math.round((km / 24) * 60));
    return `~${estMins} min (${km.toFixed(2)} km away)`;
  };

  const activeStageIdx = selectedBooking
    ? TRACKING_STAGES.indexOf(selectedBooking.trackingStage)
    : -1;

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E2E8F0] pb-6">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-[#2D6A4F]">
            Smart Pickup Scheduling · Live GPS WebSocket Tracking
          </p>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#0F172A]">
            Smart Waste Pickup Booking
          </h1>
          <p className="text-sm text-[#475569] max-w-2xl">
            Book verified collection slots with double-booking prevention, automatic address
            detection, unique <span className="font-mono font-semibold">BK-2026</span> IDs, and
            live driver GPS tracking when location sharing is active.
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-white text-xs font-medium">
          <Radio className={`w-3.5 h-3.5 ${wsConnected ? 'text-emerald-600' : 'text-slate-400'}`} />
          <span>{wsConnected ? 'Live Updates Active' : 'Connecting Live Updates'}</span>
        </div>
      </div>

      {confirmedBooking && (
        <div className="rounded-2xl bg-[#D8F3DC]/60 border border-emerald-300 p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-6 h-6 text-[#1B4332] shrink-0" />
            <div className="text-xs">
              <p className="text-sm font-bold text-[#1B4332]">
                Booking Confirmed · {confirmedBooking.id}
              </p>
              <p className="text-[#0F172A] mt-0.5">
                {confirmedBooking.wasteCategory} ({confirmedBooking.estimatedQtyKg} kg) scheduled for{' '}
                <strong>{confirmedBooking.pickupDate}</strong>, {confirmedBooking.timeSlot}.
              </p>
              {confirmedBooking.voiceConfirmationStatus && (
                <p className="text-[11px] font-medium text-[#2D6A4F] mt-1">
                  AI Voice Call:{' '}
                  {confirmedBooking.voiceConfirmationStatus === 'queued'
                    ? 'Confirmation call queued via Exotel.'
                    : confirmedBooking.voiceConfirmationStatus === 'confirmed'
                      ? 'Customer availability confirmed by voice.'
                      : confirmedBooking.voiceConfirmationStatus === 'reschedule-requested'
                        ? 'Reschedule requested via voice call.'
                        : confirmedBooking.voiceConfirmationStatus === 'opted-out'
                          ? 'Skipped (customer opted out of outbound calls).'
                          : confirmedBooking.voiceConfirmationStatus === 'provider-unconfigured'
                            ? 'Not placed (voice provider not yet configured).'
                            : confirmedBooking.voiceConfirmationStatus}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setConfirmedBooking(null)}
            className="text-xs font-semibold text-[#1B4332] underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Booking Form */}
        <form
          onSubmit={(e) => void handleSubmitBooking(e)}
          className="lg:col-span-6 bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-4 shadow-xs"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-[#0F172A]">Schedule a Pickup</h2>
            {prefillScan && (
              <span className="text-[11px] font-semibold bg-emerald-100 text-[#1B4332] px-2 py-0.5 rounded">
                Pre-filled from {prefillScan.id}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#0F172A] mb-1">Waste Category</label>
              <select
                value={wasteCategory}
                onChange={(e) => setWasteCategory(e.target.value as WasteRecognitionCategory)}
                className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#0F172A] mb-1">
                Estimated Quantity (kg)
              </label>
              <input
                type="number"
                min={0.5}
                max={5000}
                step={0.5}
                required
                value={estimatedQtyKg}
                onChange={(e) => setEstimatedQtyKg(Number(e.target.value))}
                className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm"
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 p-3 rounded-xl bg-emerald-50/60 border border-emerald-200 text-xs text-[#1B4332] cursor-pointer">
            <input
              type="checkbox"
              checked={segregated}
              onChange={(e) => setSegregated(e.target.checked)}
              className="accent-[#1B4332]"
            />
            <span>Waste is cleanly segregated at source (eligible for bonus EcoPoints)</span>
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#0F172A] mb-1">Service Area</label>
              <select
                value={serviceArea}
                onChange={(e) => setServiceArea(e.target.value)}
                className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
              >
                {serviceAreas.map((a) => (
                  <option key={a.id} value={a.name}>
                    {a.name} ({a.pincode})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#0F172A] mb-1">Contact Phone</label>
              <input
                type="tel"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="+91 98XXXXXX10"
                className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-[#0F172A]">Pickup Address</label>
              <button
                type="button"
                onClick={detectLocation}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1B4332] hover:underline cursor-pointer"
              >
                <LocateFixed className="w-3.5 h-3.5" /> Detect My Location
              </button>
            </div>
            <input
              type="text"
              required
              minLength={5}
              value={pickupAddress}
              onChange={(e) => setPickupAddress(e.target.value)}
              placeholder="House/Shop no, Street, Landmark, Bhimavaram"
              className="w-full rounded-xl border border-[#E2E8F0] px-3.5 py-2 text-sm"
            />
            {gpsStatus && <p className="text-[11px] text-[#475569]">{gpsStatus}</p>}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#0F172A] mb-1">Pickup Date</label>
              <input
                type="date"
                min={todayIso()}
                required
                value={pickupDate}
                onChange={(e) => setPickupDate(e.target.value)}
                className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#0F172A] mb-1">
                Available Time Slots
              </label>
              <select
                required
                value={timeSlot}
                onChange={(e) => setTimeSlot(e.target.value)}
                className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
              >
                {slots.map((s) => (
                  <option key={s.slot} value={s.slot} disabled={!s.available}>
                    {s.slot} {s.available ? `(${s.capacity - s.booked} left)` : '(FULL)'}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <PhotoUploader
            photos={photos}
            onChange={setPhotos}
            maxPhotos={3}
            label="Instant Waste Verification Photo (Optional)"
          />

          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Pickup instructions (gate code, landmark)..."
            className="w-full rounded-xl border border-[#E2E8F0] px-3.5 py-2 text-sm"
          />

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
          >
            <Calendar className="w-4 h-4" />
            <span>{submitting ? 'Confirming Booking…' : 'Confirm Smart Pickup Booking'}</span>
          </button>
        </form>

        {/* Live Collection Tracking Panel */}
        <section className="lg:col-span-6 bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-5 shadow-xs">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <h2 className="font-display text-lg font-bold text-[#0F172A]">
              Live Collection Tracker
            </h2>
            {selectedBooking && (
              <span className="font-mono text-xs font-bold text-[#1B4332] bg-[#D8F3DC] px-2.5 py-1 rounded-lg">
                {selectedBooking.id}
              </span>
            )}
          </div>

          {!selectedBooking ? (
            <p className="text-xs text-[#475569] py-8 text-center">
              Select a booking from your list below to track real-time collection progress and driver GPS.
            </p>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-sm text-[#0F172A]">
                    {selectedBooking.wasteCategory} · {selectedBooking.estimatedQtyKg} kg
                  </p>
                  <p className="text-[#475569] flex items-center gap-1 mt-0.5">
                    <MapPin className="w-3.5 h-3.5" /> {selectedBooking.pickupAddress}
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-slate-100 font-semibold text-[#0F172A]">
                  {selectedBooking.status}
                </span>
              </div>

              {/* 6-Step Real Tracking Timeline */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {TRACKING_STAGES.map((stage, idx) => {
                  const done = idx <= activeStageIdx && selectedBooking.status !== 'Cancelled';
                  return (
                    <div
                      key={stage}
                      className={`p-2.5 rounded-xl border text-[11px] font-medium ${
                        done
                          ? 'bg-[#D8F3DC]/60 border-emerald-300 text-[#1B4332]'
                          : 'bg-slate-50 border-[#E2E8F0] text-[#64748B]'
                      }`}
                    >
                      <span className="font-mono text-[10px] mr-1">{idx + 1}.</span>
                      {stage}
                    </div>
                  );
                })}
              </div>

              {/* Driver Profile & Real GPS Status */}
              <div className="rounded-xl border border-[#E2E8F0] bg-slate-50 p-4 space-y-2.5">
                {selectedBooking.assignedDriverName ? (
                  <>
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-full bg-[#1B4332] text-white flex items-center justify-center">
                          <Truck className="w-4 h-4" />
                        </div>
                        <div>
                          <p className="font-semibold text-[#0F172A]">
                            {selectedBooking.assignedDriverName}
                          </p>
                          <p className="text-[11px] text-[#475569]">
                            Vehicle: {selectedBooking.assignedVehicleNumber || 'Assigned'}
                          </p>
                        </div>
                      </div>
                      {selectedBooking.assignedDriverPhone && (
                        <a
                          href={`tel:${selectedBooking.assignedDriverPhone}`}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-[#E2E8F0] text-[#1B4332] font-semibold hover:bg-emerald-50"
                        >
                          <Phone className="w-3.5 h-3.5" /> Call Driver
                        </a>
                      )}
                    </div>

                    {selectedBooking.driverLocationSharing && selectedBooking.driverLiveCoords ? (
                      <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 flex flex-wrap items-center justify-between gap-2 text-[#1B4332]">
                        <div>
                          <p className="font-semibold">
                            Live GPS Sharing Active · {selectedBooking.driverLiveCoords.lat},{' '}
                            {selectedBooking.driverLiveCoords.lng}
                          </p>
                          <p className="text-[11px] mt-0.5">
                            {computeEtaText(selectedBooking) || 'Calculating route distance...'}
                            {selectedBooking.driverLocationUpdatedAt
                              ? ` · Updated ${new Date(selectedBooking.driverLocationUpdatedAt).toLocaleTimeString()}`
                              : ''}
                          </p>
                        </div>
                        <a
                          href={`https://www.google.com/maps?q=${selectedBooking.driverLiveCoords.lat},${selectedBooking.driverLiveCoords.lng}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1B4332] text-white font-semibold"
                        >
                          <Navigation className="w-3 h-3" /> Open Map
                        </a>
                      </div>
                    ) : (
                      <div className="rounded-lg bg-white border border-[#E2E8F0] p-3 text-[#475569]">
                        Live GPS sharing is currently inactive. Coordinates and ETA will appear here
                        once your assigned driver enables real location sharing.
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex items-center gap-2 text-[#475569]">
                    <Clock className="w-4 h-4 text-[#D97706]" />
                    <span>Awaiting administrator driver assignment for this request.</span>
                  </div>
                )}
              </div>

              {selectedBooking.pointsAwarded && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-[#92400E] font-semibold">
                  Verified Collection · +{selectedBooking.pointsAmount} EcoPoints credited to your account!
                </div>
              )}

              {selectedBooking.status !== 'Completed' && selectedBooking.status !== 'Cancelled' && (
                <div className="flex items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setRescheduleTarget(selectedBooking);
                      setRescheduleDate(selectedBooking.pickupDate);
                      setRescheduleSlot(selectedBooking.timeSlot);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] hover:bg-slate-50 font-semibold cursor-pointer"
                  >
                    Reschedule
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCancel(selectedBooking)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 font-semibold cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Cancel Pickup
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* User's Booking History */}
      <section className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden shadow-xs">
        <div className="px-6 py-4 border-b border-[#E2E8F0]">
          <h2 className="font-display text-base font-bold text-[#0F172A]">
            My Pickup History ({bookings.length})
          </h2>
        </div>
        {bookings.length === 0 ? (
          <p className="p-6 text-xs text-[#475569]">No waste pickup bookings yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-[#E2E8F0] text-[#475569]">
                  <th className="py-3 px-4">Booking ID</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Qty</th>
                  <th className="py-3 px-4">Date &amp; Slot</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Stage</th>
                  <th className="py-3 px-4">Voice Call</th>
                  <th className="py-3 px-4 text-right">Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bookings.map((b) => (
                  <tr
                    key={b.id}
                    onClick={() => setSelectedBooking(b)}
                    className={`cursor-pointer hover:bg-slate-50 ${
                      selectedBooking?.id === b.id ? 'bg-[#D8F3DC]/25' : ''
                    }`}
                  >
                    <td className="py-3 px-4 font-mono font-bold text-[#0F172A]">{b.id}</td>
                    <td className="py-3 px-4">{b.wasteCategory}</td>
                    <td className="py-3 px-4 font-mono">
                      {b.actualQuantityKg ?? b.estimatedQtyKg} kg
                    </td>
                    <td className="py-3 px-4">
                      {b.pickupDate} · {b.timeSlot}
                    </td>
                    <td className="py-3 px-4 font-semibold">{b.status}</td>
                    <td className="py-3 px-4 text-[#475569]">{b.trackingStage}</td>
                    <td className="py-3 px-4">
                      {b.voiceConfirmationStatus ? (
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[10px] font-semibold ${
                            b.voiceConfirmationStatus === 'confirmed'
                              ? 'bg-emerald-100 text-emerald-800'
                              : b.voiceConfirmationStatus === 'reschedule-requested'
                                ? 'bg-amber-100 text-amber-800'
                                : b.voiceConfirmationStatus === 'queued'
                                  ? 'bg-blue-100 text-blue-800'
                                  : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {b.voiceConfirmationStatus === 'provider-unconfigured'
                            ? 'Not configured'
                            : b.voiceConfirmationStatus === 'opted-out'
                              ? 'Opted out'
                              : b.voiceConfirmationStatus === 'reschedule-requested'
                                ? 'Reschedule'
                                : b.voiceConfirmationStatus}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-[#1B4332]">
                      {b.pointsAwarded ? `+${b.pointsAmount}` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Reschedule Modal */}
      {rescheduleTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          onClick={() => setRescheduleTarget(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-base font-bold text-[#0F172A]">
              Reschedule {rescheduleTarget.id}
            </h3>
            <div>
              <label className="block text-xs font-medium mb-1">New Date</label>
              <input
                type="date"
                min={todayIso()}
                value={rescheduleDate}
                onChange={(e) => setRescheduleDate(e.target.value)}
                className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">New Slot</label>
              <select
                value={rescheduleSlot}
                onChange={(e) => setRescheduleSlot(e.target.value)}
                className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
              >
                {['08:00 - 10:00', '10:00 - 12:00', '12:00 - 14:00', '14:00 - 16:00', '16:00 - 18:00'].map(
                  (s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  )
                )}
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRescheduleTarget(null)}
                className="px-3 py-2 rounded-lg text-xs font-medium hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleReschedule()}
                className="px-4 py-2 rounded-lg bg-[#1B4332] text-white text-xs font-semibold cursor-pointer"
              >
                Save New Window
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
