import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Clock,
  Flame,
  Leaf,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { useLocale } from '../contexts/LocaleContext';
import { useAnimatedCounter } from '../hooks/useAnimatedCounter';
import { econovaApi } from '../services/api';
import {
  BiogasMonthlyMetric,
  DonationRecord,
  FoodListing,
  ImpactSummaryResponse,
  NavTab,
  SurplusForecastItem,
  UserRole,
  WastePickupRequest,
} from '../types/econova';
import { evaluateListingPriority } from '../utils/safetyAndPriority';

interface OverviewPageProps {
  listings: FoodListing[];
  records: DonationRecord[];
  wasteRequests: WastePickupRequest[];
  monthlyBiogas: BiogasMonthlyMetric[];
  forecasts: SurplusForecastItem[];
  role: UserRole;
  nowMs: number;
  queuedCount?: number;
  onNavigate: (tab: NavTab, openCreateForm?: boolean) => void;
  onResetDemo: () => void;
}

const ROLE_SUMMARIES: Record<UserRole, { label: string; guidance: string }> = {
  donor: {
    label: 'Donor Mode',
    guidance:
      'Create safety-checked surplus listings, pre-list at-risk items from Demand Forecast, or reroute expired stock to biogas.',
  },
  receiver: {
    label: 'NGO Receiver Mode',
    guidance:
      'Claim urgency-ranked surplus listings, assign pickup windows, and confirm delivery completion.',
  },
  'biogas-operator': {
    label: 'Biogas Operator Mode',
    guidance:
      'Match incoming organic waste pickups to authorized plants and verify anaerobic methane yields.',
  },
  admin: {
    label: 'Admin Oversight Mode',
    guidance:
      'Full access across food donation safety workflows, biogas fallback routing, and audit record exports.',
  },
};

export const OverviewPage: React.FC<OverviewPageProps> = ({
  listings,
  records,
  wasteRequests,
  monthlyBiogas,
  forecasts,
  role,
  nowMs,
  queuedCount = 0,
  onNavigate,
  onResetDemo,
}) => {
  const { locale, t } = useLocale();
  const [foodImgError, setFoodImgError] = useState(false);
  const [biogasImgError, setBiogasImgError] = useState(false);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryData, setSummaryData] = useState<ImpactSummaryResponse | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  // Dynamically computed strictly from live application state (no hardcoded magic baselines)
  const totalMealsSavedRaw = records
    .filter((r) => r.pathway === 'Food Donation')
    .reduce((sum, r) => sum + r.mealsCount, 0);

  const verifiedDonationsRaw = records.filter((r) => r.pathway === 'Food Donation').length;

  // Monthly baseline (Jul-Nov) + live December waste requests (non-scheduled)
  const priorMonthsWasteKg = monthlyBiogas
    .slice(0, 5)
    .reduce((sum, m) => sum + m.wasteDivertedKg, 0);
  const activeDecWasteKg = wasteRequests
    .filter((w) => w.status !== 'Collection Scheduled')
    .reduce((sum, w) => sum + w.weightKg, 0);
  const totalOrganicWasteDivertedRaw = priorMonthsWasteKg + activeDecWasteKg;

  const priorMonthsBiogasM3 = monthlyBiogas
    .slice(0, 5)
    .reduce((sum, m) => sum + m.biogasGeneratedM3, 0);
  const activeDecBiogasM3 = wasteRequests.reduce(
    (sum, w) =>
      sum +
      (w.status === 'Biogas Verified'
        ? w.verifiedBiogasM3
        : w.status !== 'Collection Scheduled'
        ? w.estimatedBiogasM3
        : 0),
    0
  );
  const estimatedBiogasRaw = Math.round(priorMonthsBiogasM3 + activeDecBiogasM3);

  const foodCo2Kg = records
    .filter((r) => r.pathway === 'Food Donation')
    .reduce((sum, r) => sum + r.co2OffsetKg, 0);
  const priorBiogasCo2Kg = Math.round(priorMonthsWasteKg * 0.35);
  const activeBiogasCo2Kg = wasteRequests
    .filter((w) => w.status !== 'Collection Scheduled')
    .reduce((sum, w) => sum + w.co2OffsetKg, 0);
  const estimatedCo2AvoidedRaw = foodCo2Kg + priorBiogasCo2Kg + activeBiogasCo2Kg;

  // Animated KPI counters
  const totalMealsSaved = useAnimatedCounter(totalMealsSavedRaw);
  const verifiedDonationsCompleted = useAnimatedCounter(verifiedDonationsRaw);
  const totalOrganicWasteDiverted = useAnimatedCounter(totalOrganicWasteDivertedRaw);
  const estimatedBiogasGenerated = useAnimatedCounter(estimatedBiogasRaw);
  const estimatedCo2Avoided = useAnimatedCounter(estimatedCo2AvoidedRaw);

  const activeListings = listings
    .filter((l) => l.status !== 'Delivered')
    .map((l) => ({ listing: l, priority: evaluateListingPriority(l, nowMs) }))
    .sort((a, b) => b.priority.priorityScore - a.priority.priorityScore);
  const topUrgent = activeListings[0];
  const highRiskForecasts = forecasts.filter((f) => f.riskLevel === 'High');

  const handleGenerateSummary = async () => {
    setSummaryLoading(true);
    setSummaryError(null);
    try {
      const res = await econovaApi.ai.summarize({
        scope: 'dashboard',
        locale,
        metricsSnapshot: {
          totalMealsSaved: totalMealsSavedRaw,
          verifiedDonationsCompleted: verifiedDonationsRaw,
          organicWasteDivertedKg: totalOrganicWasteDivertedRaw,
          estimatedBiogasM3: estimatedBiogasRaw,
          estimatedCo2AvoidedKg: estimatedCo2AvoidedRaw,
          activeFoodListingsCount: activeListings.length,
          urgentOrCriticalCount: activeListings.filter(
            (a) => a.priority.tier === 'urgent' || a.priority.tier === 'expired'
          ).length,
          highRiskForecastsCount: highRiskForecasts.length,
          pendingBiogasPickups: wasteRequests.filter((w) => w.status === 'Collection Scheduled')
            .length,
          topUrgentListing: topUrgent
            ? {
                title: topUrgent.listing.title,
                remainingMinutes: topUrgent.priority.remainingMinutes,
                priority: topUrgent.priority.urgencyBadge,
              }
            : null,
        },
      });
      setSummaryData(res);
    } catch (err) {
      setSummaryData(null);
      setSummaryError(
        err instanceof Error ? err.message : 'Unable to generate ECO NOVA summary.'
      );
    } finally {
      setSummaryLoading(false);
    }
  };

  return (
    <div className="space-y-10">
      {/* Hero Section */}
      <section className="pt-2">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-3xl space-y-3.5">
            <p className="text-xs font-semibold text-[#146B45] dark:text-[#A8D96C] tracking-wide">
              ECONOVA v4.2 · 3-Tier Circular Sustainability Platform · {ROLE_SUMMARIES[role].label}
            </p>
            <h1
              className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-[#202B25] dark:text-[#F2F8F3] leading-[1.12]"
              style={{ textWrap: 'balance' }}
            >
              {t('heroHeadline')}
            </h1>
            <p className="text-base sm:text-lg text-[#4B6054] dark:text-[#B6CBC0] leading-relaxed max-w-2xl">
              {ROLE_SUMMARIES[role].guidance}
            </p>
            <div className="pt-1 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('v42-hub', false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#146B45] hover:bg-[#0F5234] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <span>Open v4.2 11-Role &amp; Voice Hub</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {queuedCount > 0 && (
              <p className="inline-block text-xs font-semibold bg-[#FEF3C7] text-[#B45309] border border-amber-300 px-3 py-1 rounded-lg">
                {queuedCount} queued offline action{queuedCount === 1 ? '' : 's'} will auto-sync on reconnect
              </p>
            )}
          </div>
        </div>

        {/* Two Primary Pathway CTA Cards */}
        <div className="mt-8 grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
          {/* Pathway 1: Donate Surplus Food */}
          <article className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden flex flex-col justify-between shadow-xs hover:shadow-md hover:-translate-y-0.5 transition-all duration-200">
            <div>
              <div className="aspect-[16/9] w-full bg-[#D8F3DC]/40 overflow-hidden relative">
                {!foodImgError ? (
                  <img
                    src="/src/assets/images/econova_food_rescue_1798123720508.jpg"
                    alt="Volunteers labeling sealed surplus meal boxes inside a sunlit community kitchen"
                    referrerPolicy="no-referrer"
                    onError={() => setFoodImgError(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#D8F3DC] to-slate-100 flex flex-col items-center justify-center p-6 text-[#1B4332]">
                    <Leaf className="w-10 h-10 mb-2" />
                    <span className="font-display font-semibold text-sm">
                      Pathway 1 · Safe Surplus Food Recovery
                    </span>
                  </div>
                )}
              </div>
              <div className="p-6 sm:p-7 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#2D6A4F]">
                  <span>Pathway 01</span>
                  <span aria-hidden="true">·</span>
                  <span>Human Consumption Priority</span>
                </div>
                <h2 className="font-display text-2xl font-bold text-[#0F172A] tracking-tight">
                  Donate Surplus Food
                </h2>
                <p className="text-sm text-[#475569] leading-relaxed">
                  Publish safety-verified surplus meals, baked goods, and produce using category
                  storage-duration rules, live countdowns, urgency ranking, and automatic fallback
                  to biogas if unclaimed.
                </p>
                <div className="pt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#475569]">
                  <span>4h–72h preset windows</span>
                  <span aria-hidden="true">·</span>
                  <span>3-item safety checklist</span>
                  <span aria-hidden="true">·</span>
                  <span>Verified NGO matching</span>
                </div>
              </div>
            </div>
            <div className="px-6 sm:px-7 pb-6 sm:pb-7 pt-2 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('food-donation', true)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332] focus-visible:ring-offset-2"
              >
                <span>{t('donateSurplusFood')}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('food-donation', false)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#E2E8F0] hover:bg-[#D8F3DC]/40 text-[#1B4332] text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Browse Priority Queue
              </button>
            </div>
          </article>

          {/* Pathway 2: Convert Waste to Biogas */}
          <article className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden flex flex-col justify-between shadow-xs hover:shadow-md hover:-translate-y-0.5 transition-all duration-200">
            <div>
              <div className="aspect-[16/9] w-full bg-[#FEF3C7]/40 overflow-hidden relative">
                {!biogasImgError ? (
                  <img
                    src="/src/assets/images/econova_biogas_loop_1798123722221.jpg"
                    alt="Modern forest-green anaerobic biogas digester dome surrounded by lush Andhra farmland"
                    referrerPolicy="no-referrer"
                    onError={() => setBiogasImgError(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#FEF3C7] to-slate-100 flex flex-col items-center justify-center p-6 text-[#B45309]">
                    <Flame className="w-10 h-10 mb-2" />
                    <span className="font-display font-semibold text-sm">
                      Pathway 2 · Circular Anaerobic Digestion
                    </span>
                  </div>
                )}
              </div>
              <div className="p-6 sm:p-7 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#B45309]">
                  <span>Pathway 02</span>
                  <span aria-hidden="true">·</span>
                  <span>Renewable Biogas Energy</span>
                </div>
                <h2 className="font-display text-2xl font-bold text-[#0F172A] tracking-tight">
                  Convert Waste to Biogas
                </h2>
                <p className="text-sm text-[#475569] leading-relaxed">
                  Divert vegetable trimmings, bakery waste, and expired organics to authorized local
                  anaerobic digesters with full capacity matching, energy estimates, and metered
                  biogas verification.
                </p>
                <div className="pt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#475569]">
                  <span>Authorized plant matching</span>
                  <span aria-hidden="true">·</span>
                  <span>4-stage lifecycle</span>
                  <span aria-hidden="true">·</span>
                  <span>Verified m³ &amp; kWh output</span>
                </div>
              </div>
            </div>
            <div className="px-6 sm:px-7 pb-6 sm:pb-7 pt-2 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('waste-to-biogas')}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] focus-visible:ring-offset-2"
              >
                <span>{t('convertWasteToBiogas')}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('demand-forecast')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#E2E8F0] hover:bg-[#FEF3C7]/60 text-[#B45309] text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                View Demand Forecast
              </button>
            </div>
          </article>
        </div>
      </section>

      {/* Live Impact Counter Strip (5 State-Computed KPIs) */}
      <section aria-label="Live platform impact metrics">
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 sm:p-7 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-100">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#0F172A]">
                Live Impact Counter
              </h2>
              <p className="text-xs text-[#475569] mt-0.5">
                Computed directly from live donation deliveries, biogas verification, and diversion
                logs
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleGenerateSummary()}
                disabled={summaryLoading}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-[#1B4332] hover:bg-[#2D6A4F] disabled:opacity-60 px-3 py-1.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Sparkles className={`w-3.5 h-3.5 ${summaryLoading ? 'animate-pulse' : ''}`} />
                <span>{summaryLoading ? 'Summarizing…' : 'Summarize with ECO NOVA'}</span>
              </button>
              {role === 'admin' && (
                <button
                  type="button"
                  onClick={onResetDemo}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] hover:text-[#0F172A] px-3 py-1.5 rounded-lg border border-[#E2E8F0] hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{t('resetDemoData')}</span>
                </button>
              )}
            </div>
          </div>

          {(summaryLoading || summaryError || summaryData) && (
            <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 text-xs space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-[#1B4332]">
                  <Sparkles className="w-4 h-4" />
                  <span>{summaryData?.headline || 'ECO NOVA Impact Summary'}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSummaryData(null);
                    setSummaryError(null);
                  }}
                  aria-label="Close summary"
                  className="text-[#475569] hover:text-[#0F172A] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {summaryLoading && (
                <div className="space-y-2 animate-pulse">
                  <div className="h-3 bg-emerald-200/60 rounded w-3/4" />
                  <div className="h-3 bg-emerald-200/60 rounded w-5/6" />
                </div>
              )}

              {!summaryLoading && summaryError && (
                <div role="alert" className="flex items-start justify-between gap-2 bg-red-50 border border-red-200 text-red-800 rounded-lg p-2.5">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{summaryError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleGenerateSummary()}
                    className="underline font-semibold shrink-0 cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              )}

              {!summaryLoading && summaryData && (
                <div className="space-y-2.5 text-[#334155]">
                  <p className="text-[#0F172A] leading-relaxed">{summaryData.summary}</p>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {summaryData.highlights.length > 0 && (
                      <div className="bg-white border border-[#E2E8F0] rounded-lg p-2.5 space-y-1">
                        <p className="font-semibold text-[#1B4332]">Highlights</p>
                        <ul className="list-disc pl-4 space-y-0.5">
                          {summaryData.highlights.map((h) => (
                            <li key={h}>{h}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {summaryData.delaysOrRisks.length > 0 && (
                      <div className="bg-white border border-amber-200 rounded-lg p-2.5 space-y-1">
                        <p className="font-semibold text-[#B45309]">Delays &amp; Risks</p>
                        <ul className="list-disc pl-4 space-y-0.5">
                          {summaryData.delaysOrRisks.map((d) => (
                            <li key={d}>{d}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {summaryData.suggestedActions.length > 0 && (
                      <div className="bg-white border border-[#E2E8F0] rounded-lg p-2.5 space-y-1">
                        <p className="font-semibold text-[#0F172A]">Suggested Actions</p>
                        <ul className="list-disc pl-4 space-y-0.5">
                          {summaryData.suggestedActions.map((a) => (
                            <li key={a}>{a}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                  <p className="text-[10px] text-[#64748B]">
                    AI suggestion — verify against live records before taking action.
                  </p>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-6 pt-5">
            <div className="space-y-1">
              <p className="text-xs font-medium text-[#475569]">Total Meals Saved</p>
              <p className="font-mono text-3xl font-semibold text-[#1B4332] tabular-nums">
                {totalMealsSaved.toLocaleString()}
              </p>
              <p className="text-xs text-[#475569]">Delivered to community kitchens</p>
            </div>

            <div className="space-y-1 sm:border-l sm:border-slate-100 sm:pl-5">
              <p className="text-xs font-medium text-[#475569]">Verified Donations</p>
              <p className="font-mono text-3xl font-semibold text-[#0F172A] tabular-nums">
                {verifiedDonationsCompleted.toLocaleString()}
              </p>
              <p className="text-xs text-[#475569]">Completed Pathway 1 handoffs</p>
            </div>

            <div className="space-y-1 lg:border-l lg:border-slate-100 lg:pl-5">
              <p className="text-xs font-medium text-[#475569]">Organic Waste Diverted</p>
              <p className="font-mono text-3xl font-semibold text-[#D97706] tabular-nums">
                {totalOrganicWasteDiverted.toLocaleString()}{' '}
                <span className="text-sm font-sans font-medium text-[#475569]">kg</span>
              </p>
              <p className="text-xs text-[#475569]">Kept out of landfills</p>
            </div>

            <div className="space-y-1 sm:border-l sm:border-slate-100 sm:pl-5">
              <p className="text-xs font-medium text-[#475569]">Estimated Biogas</p>
              <p className="font-mono text-3xl font-semibold text-[#B45309] tabular-nums">
                {estimatedBiogasGenerated.toLocaleString()}{' '}
                <span className="text-sm font-sans font-medium text-[#475569]">m³</span>
              </p>
              <p className="text-xs text-[#475569]">Renewable methane yield</p>
            </div>

            <div className="space-y-1 lg:border-l lg:border-slate-100 lg:pl-5">
              <p className="text-xs font-medium text-[#475569]">Estimated CO₂e Avoided</p>
              <p className="font-mono text-3xl font-semibold text-[#2D6A4F] tabular-nums">
                {estimatedCo2Avoided.toLocaleString()}{' '}
                <span className="text-sm font-sans font-medium text-[#475569]">kg</span>
              </p>
              <p className="text-xs text-[#475569]">Combined two-pathway abatement</p>
            </div>
          </div>
        </div>
      </section>

      {/* Operational Snapshots */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-4 shadow-xs">
          <div className="flex items-center justify-between gap-4">
            <h3 className="font-display text-base font-semibold text-[#0F172A]">
              Highest Urgency Food Queue Item
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('food-donation', false)}
              className="text-xs font-semibold text-[#1B4332] hover:underline whitespace-nowrap cursor-pointer"
            >
              Open Food Hub →
            </button>
          </div>
          {topUrgent ? (
            <div className="space-y-3 pt-1">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-medium text-[#0F172A]">{topUrgent.listing.title}</p>
                  <p className="text-xs text-[#475569] mt-0.5">
                    {topUrgent.listing.donorName} · {topUrgent.listing.neighborhood} ·{' '}
                    {topUrgent.listing.estimatedMeals} meals
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 ${
                    topUrgent.priority.isExpired || topUrgent.priority.tier === 'urgent'
                      ? 'bg-[#FEF3C7] text-[#B45309] border border-amber-300'
                      : 'bg-[#D8F3DC] text-[#1B4332]'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>{topUrgent.priority.remainingLabel}</span>
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs text-[#475569] pt-2 border-t border-slate-100">
                <ShieldCheck className="w-4 h-4 text-[#2D6A4F] shrink-0" />
                <span>
                  Status: <strong className="font-medium text-[#0F172A]">{topUrgent.listing.status}</strong>{' '}
                  {topUrgent.priority.isExpired
                    ? '· Ready for one-click Biogas fallback rerouting'
                    : '· 3-item safety checklist verified'}
                </span>
              </div>
            </div>
          ) : (
            <p className="text-sm text-[#475569]">All listed surplus batches have been processed.</p>
          )}
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-4 shadow-xs">
          <div className="flex items-center justify-between gap-4">
            <h3 className="font-display text-base font-semibold text-[#0F172A]">
              At-Risk Surplus Alerts
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('demand-forecast')}
              className="text-xs font-semibold text-[#B45309] hover:underline whitespace-nowrap cursor-pointer"
            >
              View Demand Forecast →
            </button>
          </div>
          <div className="space-y-2.5">
            {highRiskForecasts.slice(0, 2).map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 py-2 border-b last:border-b-0 border-slate-100"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#0F172A] truncate">{item.itemName}</p>
                  <p className="text-xs text-[#475569] truncate">
                    {item.businessName} · {item.confidencePct}% confidence
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-xs font-semibold text-[#B45309] tabular-nums">
                    ~{item.predictedSurplusQty} {item.unit}
                  </span>
                  <TrendingUp className="w-4 h-4 text-[#D97706]" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
};
