import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Factory,
  Flame,
  Link2,
  Plus,
  Truck,
  Zap,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAnimatedCounter } from '../hooks/useAnimatedCounter';
import {
  BiogasFacility,
  BiogasMonthlyMetric,
  BiogasStatus,
  UploadedPhoto,
  UserRole,
  WastePickupRequest,
  WasteType,
} from '../types/econova';
import { WASTE_TYPE_YIELD_RATES } from '../utils/safetyAndPriority';
import { PhotoUploader } from './PhotoUploader';

interface BiogasPortalPageProps {
  requests: WastePickupRequest[];
  facilities: BiogasFacility[];
  monthlyMetrics: BiogasMonthlyMetric[];
  role: UserRole;
  onCreateWasteRequest: (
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
  ) => void;
  onAdvanceWasteStatus: (requestId: string, nextStatus: BiogasStatus) => void;
  onOpenTracking?: (trackingId: string) => void;
}

const WASTE_TYPES: WasteType[] = [
  'Vegetable Peels & Trimmings',
  'Expired Cooked Food',
  'Bakery Waste',
  'Mixed Organic',
];

const BIOGAS_PIPELINE: BiogasStatus[] = [
  'Collection Scheduled',
  'Collected',
  'Processing',
  'Biogas Verified',
];

export const BiogasPortalPage: React.FC<BiogasPortalPageProps> = ({
  requests,
  facilities,
  monthlyMetrics,
  role,
  onCreateWasteRequest,
  onAdvanceWasteStatus,
  onOpenTracking,
}) => {
  const [businessName, setBusinessName] = useState('Greenleaf Market');
  const [businessType, setBusinessType] = useState('Supermarket');
  const [wasteType, setWasteType] = useState<WasteType>('Vegetable Peels & Trimmings');
  const [weightKg, setWeightKg] = useState<number>(250);
  const [pickupLocation, setPickupLocation] = useState('750 Market Plaza, Loading Bay 2');
  const [pickupSlot, setPickupSlot] = useState('Today, 17:00 – 19:00');
  const [photos, setPhotos] = useState<UploadedPhoto[]>([]);
  const [statusFilter, setStatusFilter] = useState<BiogasStatus | 'all'>('all');
  const [submittedNotice, setSubmittedNotice] = useState<string | null>(null);

  // Match facilities by accepted waste type, available capacity >= weightKg, and shortest distance
  const matchingFacilities = useMemo(() => {
    return facilities
      .filter((f) => f.acceptedWasteTypes.includes(wasteType))
      .sort((a, b) => {
        const aFits = a.availableCapacityKg >= weightKg ? 0 : 1;
        const bFits = b.availableCapacityKg >= weightKg ? 0 : 1;
        if (aFits !== bFits) return aFits - bFits;
        return a.distanceKm - b.distanceKm;
      });
  }, [facilities, wasteType, weightKg]);

  const [selectedFacilityId, setSelectedFacilityId] = useState<string>(
    matchingFacilities[0]?.id ?? facilities[0].id
  );

  const activeFacility =
    matchingFacilities.find((f) => f.id === selectedFacilityId) ??
    matchingFacilities[0] ??
    facilities[0];

  const yieldSpec = WASTE_TYPE_YIELD_RATES[wasteType];
  const previewBiogasM3 = Number(
    (weightKg * yieldSpec.m3PerKg * activeFacility.conversionRateModifier).toFixed(1)
  );
  const previewElectricityKwh = Math.round(previewBiogasM3 * 2.1);
  const previewCo2Kg = Math.round(weightKg * yieldSpec.co2FactorPerKg);

  const handleWasteTypeChange = (nextType: WasteType) => {
    setWasteType(nextType);
    const compatible = facilities.filter((f) => f.acceptedWasteTypes.includes(nextType));
    if (compatible.length > 0 && !compatible.some((f) => f.id === selectedFacilityId)) {
      setSelectedFacilityId(compatible[0].id);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessName.trim() || !pickupLocation.trim() || weightKg <= 0) return;

    onCreateWasteRequest({
      businessName: businessName.trim(),
      businessType,
      wasteType,
      weightKg,
      pickupLocation: pickupLocation.trim(),
      pickupSlot,
      pickupDate: new Date().toISOString().slice(0, 10),
      facilityId: activeFacility.id,
      facilityName: activeFacility.name,
      estimatedBiogasM3: previewBiogasM3,
      electricityKwh: previewElectricityKwh,
      co2OffsetKg: previewCo2Kg,
      photos,
    });

    setPhotos([]);
    setSubmittedNotice(
      `Pickup scheduled with ${activeFacility.name} (${activeFacility.authorizationCode}).`
    );
    setTimeout(() => setSubmittedNotice(null), 5000);
  };

  // Live Energy & Diversion KPIs computed strictly from state
  const priorWasteKg = monthlyMetrics.slice(0, 5).reduce((s, m) => s + m.wasteDivertedKg, 0);
  const decDivertedKg = requests
    .filter((r) => r.status !== 'Collection Scheduled')
    .reduce((s, r) => s + r.weightKg, 0);
  const totalDivertedRaw = priorWasteKg + decDivertedKg;

  const priorBiogasM3 = monthlyMetrics.slice(0, 5).reduce((s, m) => s + m.biogasGeneratedM3, 0);
  const decVerifiedBiogasM3 = requests.reduce(
    (s, r) => s + (r.status === 'Biogas Verified' ? r.verifiedBiogasM3 : 0),
    0
  );
  const verifiedBiogasRaw = Math.round(priorBiogasM3 + decVerifiedBiogasM3);
  const electricityKwhRaw = Math.round(verifiedBiogasRaw * 2.1);
  const totalCo2AvoidedRaw =
    Math.round(priorWasteKg * 0.35) +
    requests.filter((r) => r.status !== 'Collection Scheduled').reduce((s, r) => s + r.co2OffsetKg, 0);

  const totalDivertedKg = useAnimatedCounter(totalDivertedRaw);
  const verifiedBiogasM3 = useAnimatedCounter(verifiedBiogasRaw);
  const electricityKwh = useAnimatedCounter(electricityKwhRaw);
  const totalCo2AvoidedKg = useAnimatedCounter(totalCo2AvoidedRaw);

  // Build cumulative Recharts series dynamically from Jul–Nov baseline + live Dec requests
  const cumulativeChartData = useMemo(() => {
    const decActiveKg = requests
      .filter((r) => r.status !== 'Collection Scheduled')
      .reduce((s, r) => s + r.weightKg, 0);
    const decActiveM3 = requests.reduce(
      (s, r) =>
        s +
        (r.status === 'Biogas Verified'
          ? r.verifiedBiogasM3
          : r.status !== 'Collection Scheduled'
          ? r.estimatedBiogasM3
          : 0),
      0
    );

    let runningWaste = 0;
    let runningBiogas = 0;

    return monthlyMetrics.map((m, idx) => {
      const monthWaste = idx === monthlyMetrics.length - 1 ? decActiveKg : m.wasteDivertedKg;
      const monthBiogas =
        idx === monthlyMetrics.length - 1 ? Math.round(decActiveM3) : m.biogasGeneratedM3;
      runningWaste += monthWaste;
      runningBiogas += monthBiogas;
      return {
        month: m.month,
        'Cumulative Waste Diverted (kg)': runningWaste,
        'Cumulative Biogas (m³)': runningBiogas,
      };
    });
  }, [monthlyMetrics, requests]);

  const filteredRequests = requests.filter(
    (r) => statusFilter === 'all' || r.status === statusFilter
  );

  const getNextBiogasStatus = (current: BiogasStatus): BiogasStatus | null => {
    const idx = BIOGAS_PIPELINE.indexOf(current);
    return idx >= 0 && idx < BIOGAS_PIPELINE.length - 1 ? BIOGAS_PIPELINE[idx + 1] : null;
  };

  const getNextActionLabel = (current: BiogasStatus): string => {
    if (current === 'Collection Scheduled') return 'Confirm Collected';
    if (current === 'Collected') return 'Start Processing';
    if (current === 'Processing') return 'Verify Biogas Yield';
    return 'Biogas Verified';
  };

  const isOperatorFocused = role === 'biogas-operator' || role === 'admin';

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#E2E8F0] pb-6">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-[#B45309]">
            Pathway 02 ·{' '}
            {isOperatorFocused
              ? 'Biogas Operator Focus: Facility Dispatch & Yield Verification'
              : 'Donor / Receiver View: Schedule Pickup for Unavoidable Organic Waste'}
          </p>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#0F172A]">
            Organic Waste-to-Biogas Portal
          </h1>
          <p className="text-sm text-[#475569] max-w-2xl">
            Match unavoidable organic waste and rerouted Pathway 1 items with authorized local
            digesters, calculate methane &amp; kWh output, and verify circular energy recovery.
          </p>
        </div>
      </div>

      {submittedNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 bg-[#FEF3C7] border border-amber-300 text-[#B45309] rounded-2xl px-4 py-3 text-sm font-medium"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{submittedNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setSubmittedNotice(null)}
            className="text-xs underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Renewable Energy Metrics Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-1 shadow-xs">
          <p className="text-xs font-medium text-[#475569]">Organic Waste Diverted</p>
          <p className="font-mono text-2xl font-semibold text-[#D97706] tabular-nums">
            {totalDivertedKg.toLocaleString()} kg
          </p>
          <p className="text-xs text-[#475569]">Kept out of municipal landfills</p>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-1 shadow-xs">
          <p className="text-xs font-medium text-[#475569]">Verified Biogas Generated</p>
          <p className="font-mono text-2xl font-semibold text-[#B45309] tabular-nums">
            {verifiedBiogasM3.toLocaleString()} m³
          </p>
          <p className="text-xs text-[#475569]">Metered anaerobic digester yield</p>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-1 shadow-xs">
          <p className="text-xs font-medium text-[#475569]">Electricity Equivalent</p>
          <p className="font-mono text-2xl font-semibold text-[#0F172A] tabular-nums">
            {electricityKwh.toLocaleString()} kWh
          </p>
          <p className="text-xs text-[#475569]">~2.1 kWh clean power per m³</p>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-1 shadow-xs">
          <p className="text-xs font-medium text-[#475569]">CO₂e Avoided</p>
          <p className="font-mono text-2xl font-semibold text-[#1B4332] tabular-nums">
            {totalCo2AvoidedKg.toLocaleString()} kg
          </p>
          <p className="text-xs text-[#475569]">Net greenhouse abatement</p>
        </div>
      </div>

      {/* Main Split: Pickup Request Form + Recharts Cumulative Impact Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-6 bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-5 shadow-xs"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#0F172A]">
                Organic Waste Pickup Request
              </h2>
              <p className="text-xs text-[#475569] mt-0.5">
                Auto-matches authorized plants by capacity &amp; distance
              </p>
            </div>
            <Flame className="w-5 h-5 text-[#D97706]" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="bio-business"
                className="block text-xs font-medium text-[#0F172A] mb-1.5"
              >
                Business / Generator Name
              </label>
              <input
                id="bio-business"
                type="text"
                required
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm text-[#0F172A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706]"
              />
            </div>

            <div>
              <label
                htmlFor="bio-business-type"
                className="block text-xs font-medium text-[#0F172A] mb-1.5"
              >
                Generator Type
              </label>
              <select
                id="bio-business-type"
                value={businessType}
                onChange={(e) => setBusinessType(e.target.value)}
                className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm text-[#0F172A] bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706]"
              >
                <option value="Supermarket">Supermarket</option>
                <option value="Restaurant">Restaurant</option>
                <option value="Bakery">Bakery</option>
                <option value="Food Processing">Food Processing Industry</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="waste-type"
                className="block text-xs font-medium text-[#0F172A] mb-1.5"
              >
                Waste Type
              </label>
              <select
                id="waste-type"
                value={wasteType}
                onChange={(e) => handleWasteTypeChange(e.target.value as WasteType)}
                className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm text-[#0F172A] bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706]"
              >
                {WASTE_TYPES.map((wt) => (
                  <option key={wt} value={wt}>
                    {wt} ({WASTE_TYPE_YIELD_RATES[wt].m3PerKg} m³/kg)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="waste-weight"
                className="block text-xs font-medium text-[#0F172A] mb-1.5"
              >
                Weight (kg)
              </label>
              <input
                id="waste-weight"
                type="number"
                min={5}
                step={5}
                required
                value={weightKg}
                onChange={(e) => setWeightKg(Math.max(5, Number(e.target.value) || 5))}
                className="w-full font-mono rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm text-[#0F172A] tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="waste-location"
                className="block text-xs font-medium text-[#0F172A] mb-1.5"
              >
                Location
              </label>
              <input
                id="waste-location"
                type="text"
                required
                value={pickupLocation}
                onChange={(e) => setPickupLocation(e.target.value)}
                className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm text-[#0F172A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706]"
              />
            </div>

            <div>
              <label
                htmlFor="waste-slot"
                className="block text-xs font-medium text-[#0F172A] mb-1.5"
              >
                Pickup Slot
              </label>
              <select
                id="waste-slot"
                value={pickupSlot}
                onChange={(e) => setPickupSlot(e.target.value)}
                className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm text-[#0F172A] bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706]"
              >
                <option value="Today, 17:00 – 19:00">Today, 17:00 – 19:00</option>
                <option value="Today, 20:00 – 22:00">Today, 20:00 – 22:00</option>
                <option value="Tomorrow, 07:00 – 09:00">Tomorrow, 07:00 – 09:00</option>
                <option value="Tomorrow, 13:00 – 15:00">Tomorrow, 13:00 – 15:00</option>
              </select>
            </div>
          </div>

          {/* Authorized Biogas Facility Matching */}
          <div className="space-y-2 pt-1">
            <p className="text-xs font-medium text-[#0F172A]">
              Authorized Facility Match (Capacity &amp; Distance Ranked)
            </p>
            <div className="space-y-2">
              {matchingFacilities.map((fac, idx) => (
                <label
                  key={fac.id}
                  className={`flex items-start justify-between gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                    activeFacility.id === fac.id
                      ? 'border-[#D97706] bg-[#FEF3C7]/45'
                      : 'border-[#E2E8F0] hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <input
                      type="radio"
                      name="biogas-facility"
                      checked={activeFacility.id === fac.id}
                      onChange={() => setSelectedFacilityId(fac.id)}
                      className="mt-1 accent-[#D97706]"
                    />
                    <div>
                      <p className="text-sm font-semibold text-[#0F172A]">
                        {fac.name}{' '}
                        {idx === 0 && (
                          <span className="ml-1 text-[11px] font-semibold text-[#B45309]">
                            (Recommended)
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-[#475569]">
                        {fac.authorizationCode} · Available{' '}
                        {(fac.availableCapacityKg / 1000).toFixed(1)}t /{' '}
                        {(fac.dailyCapacityKg / 1000).toFixed(1)}t daily capacity
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-xs text-[#475569] tabular-nums whitespace-nowrap">
                    {fac.distanceKm} km
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div className="bg-[#FEF3C7]/50 border border-amber-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[#B45309] font-medium flex items-center gap-1.5">
              <Zap className="w-4 h-4" />
              Projected Yield ({yieldSpec.m3PerKg} m³/kg base)
            </span>
            <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
              ~{previewBiogasM3} m³ · {previewElectricityKwh} kWh · {previewCo2Kg} kg CO₂e
            </span>
          </div>

          <PhotoUploader
            photos={photos}
            onChange={setPhotos}
            maxPhotos={5}
            accent="amber"
            label="Organic Waste Batch Photos (Optional)"
          />

          <button
            type="submit"
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white text-sm font-medium transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Schedule Biogas Pickup</span>
          </button>
        </form>

        {/* Cumulative Recharts AreaChart */}
        <section className="lg:col-span-6 bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-5 shadow-xs">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#0F172A]">
              Cumulative Biogas &amp; Waste Diverted Over Time
            </h2>
            <p className="text-xs text-[#475569] mt-0.5">
              6-month cumulative trajectory updated live as new waste batches are verified
            </p>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={cumulativeChartData}
                margin={{ top: 8, right: 12, left: -8, bottom: 4 }}
              >
                <defs>
                  <linearGradient id="wasteAmberGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#D97706" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#D97706" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="biogasGreenGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#1B4332" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#1B4332" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="month"
                  tick={{ fill: '#475569', fontSize: 12 }}
                  axisLine={{ stroke: '#E2E8F0' }}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="left"
                  tick={{ fill: '#B45309', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  tick={{ fill: '#1B4332', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#E2E8F0',
                    borderRadius: '12px',
                    fontSize: '12px',
                    boxShadow: '0 4px 12px rgba(15,23,42,0.08)',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <Area
                  yAxisId="left"
                  type="monotone"
                  dataKey="Cumulative Waste Diverted (kg)"
                  stroke="#D97706"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#wasteAmberGrad)"
                />
                <Area
                  yAxisId="right"
                  type="monotone"
                  dataKey="Cumulative Biogas (m³)"
                  stroke="#1B4332"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#biogasGreenGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className="border-t border-slate-100 pt-4 space-y-2">
            <h3 className="text-xs font-semibold text-[#0F172A]">
              Authorized Local Biogas Plants
            </h3>
            <div className="divide-y divide-slate-100 text-xs">
              {facilities.map((fac) => (
                <div key={fac.id} className="py-2 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-medium text-[#0F172A]">{fac.name}</p>
                    <p className="text-[#475569]">
                      {fac.authorizationCode} · {fac.neighborhood} · {fac.distanceKm} km
                    </p>
                  </div>
                  <span className="font-mono text-[#B45309] font-medium tabular-nums whitespace-nowrap">
                    {(fac.availableCapacityKg / 1000).toFixed(1)}t free
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Lifecycle Tracking Pipeline */}
      <section className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden shadow-xs">
        <div className="px-6 py-4 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#0F172A]">
              Waste-to-Biogas Lifecycle Tracking
            </h2>
            <p className="text-xs text-[#475569]">
              Moving a batch to Biogas Verified automatically logs to Donation Records and updates
              energy &amp; CO₂e KPIs
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl self-start">
            {(['all', ...BIOGAS_PIPELINE] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  statusFilter === st
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {st === 'all' ? 'All Batches' : st}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {filteredRequests.map((req) => {
            const stageIdx = BIOGAS_PIPELINE.indexOf(req.status);
            const nextStatus = getNextBiogasStatus(req.status);

            return (
              <div key={req.id} className="p-5 sm:p-6 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#475569]">
                      <span className="font-mono font-semibold text-[#0F172A]">{req.id}</span>
                      {req.trackingId && onOpenTracking && (
                        <button
                          type="button"
                          onClick={() => onOpenTracking(req.trackingId!)}
                          className="font-mono text-[11px] font-semibold text-[#B45309] bg-[#FEF3C7] hover:bg-amber-200 px-2 py-0.5 rounded-md cursor-pointer"
                        >
                          Track: {req.trackingId}
                        </button>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{req.pickupSlot}</span>
                      <span aria-hidden="true">·</span>
                      <span>{req.businessName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{req.pickupLocation}</span>
                      {req.sourceListingId && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-[#B45309] font-semibold">
                            <Link2 className="w-3 h-3" />
                            Rerouted from {req.sourceListingId}
                          </span>
                        </>
                      )}
                    </div>
                    <h3 className="font-display text-base font-bold text-[#0F172A]">
                      {req.wasteType} —{' '}
                      <span className="font-mono tabular-nums">{req.weightKg} kg</span>
                    </h3>
                    <p className="text-xs text-[#475569] flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1">
                        <Factory className="w-3.5 h-3.5 text-slate-400" />
                        {req.facilityName}
                      </span>
                      {req.sourceItemTitle && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Source batch: {req.sourceItemTitle}</span>
                        </>
                      )}
                    </p>
                    {req.photos && req.photos.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1.5">
                        {req.photos.map((ph) => (
                          <div
                            key={ph.id}
                            className="w-12 h-12 rounded-lg overflow-hidden border border-[#E2E8F0]"
                            title={ph.caption || 'Waste batch photo'}
                          >
                            <img
                              src={ph.url}
                              alt={ph.caption || 'Waste batch photo'}
                              className="w-full h-full object-cover"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-4 shrink-0">
                    <div className="text-left lg:text-right">
                      <p className="text-xs text-[#475569]">
                        {req.status === 'Biogas Verified' ? 'Verified Yield' : 'Estimated Yield'}
                      </p>
                      <p className="font-mono text-sm font-semibold text-[#B45309] tabular-nums">
                        {req.status === 'Biogas Verified'
                          ? req.verifiedBiogasM3
                          : req.estimatedBiogasM3}{' '}
                        m³ · {req.electricityKwh} kWh
                      </p>
                    </div>

                    {nextStatus ? (
                      <button
                        type="button"
                        onClick={() => onAdvanceWasteStatus(req.id, nextStatus)}
                        className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                          isOperatorFocused
                            ? 'bg-[#D97706] hover:bg-[#B45309] text-white'
                            : 'border border-[#D97706] text-[#B45309] hover:bg-[#FEF3C7]'
                        }`}
                      >
                        <Truck className="w-3.5 h-3.5" />
                        <span>{getNextActionLabel(req.status)}</span>
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#D8F3DC] text-[#1B4332] text-xs font-semibold whitespace-nowrap">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Logged in Records</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* 4-Stage Pipeline */}
                <div className="flex flex-wrap items-center gap-2 sm:gap-3 pt-1">
                  {BIOGAS_PIPELINE.map((stage, i) => {
                    const done = i <= stageIdx;
                    const current = i === stageIdx;
                    return (
                      <React.Fragment key={stage}>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-mono ${
                              done
                                ? 'bg-[#D97706] text-white'
                                : 'bg-slate-100 text-slate-400 border border-[#E2E8F0]'
                            }`}
                          >
                            {done ? <Check className="w-3 h-3" /> : i + 1}
                          </span>
                          <span
                            className={`text-xs whitespace-nowrap ${
                              current
                                ? 'font-semibold text-[#0F172A]'
                                : done
                                ? 'font-medium text-[#475569]'
                                : 'text-slate-400'
                            }`}
                          >
                            {stage}
                          </span>
                        </div>
                        {i < BIOGAS_PIPELINE.length - 1 && (
                          <span
                            aria-hidden="true"
                            className={`hidden sm:inline-block w-5 h-px ${
                              i < stageIdx ? 'bg-[#D97706]' : 'bg-slate-200'
                            }`}
                          />
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
