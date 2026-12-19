import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Download,
  Globe2,
  Leaf,
  Loader2,
  Printer,
  Recycle,
  RefreshCw,
  User,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Area,
  AreaChart,
} from 'recharts';
import { econovaApi } from '../services/api.ts';
import type { ImpactAnalyticsResponse } from '../types/econova.ts';

function downloadImpactCsv(data: ImpactAnalyticsResponse, scopeLabel: string) {
  const rows: string[][] = [
    ['Section', 'Metric', 'Value', 'Unit'],
    ['Measured', 'Scope', scopeLabel, ''],
    ['Measured', 'Total Collections', String(data.measured.totalCollections), 'bookings'],
    ['Measured', 'Completed Collections', String(data.measured.completedCollections), 'bookings'],
    ['Measured', 'Total Waste Collected', String(data.measured.totalWasteKg), 'kg'],
    ['Measured', 'Total Waste Collected', String(data.measured.totalWasteTonnes), 'tonnes'],
    ['Measured', 'Recyclable Waste', String(data.measured.recyclableKg), 'kg'],
    ['Measured', 'Biodegradable Waste', String(data.measured.biodegradableKg), 'kg'],
    ['Measured', 'Food Waste', String(data.measured.foodWasteKg), 'kg'],
    ['Measured', 'Hazardous Waste', String(data.measured.hazardousKg), 'kg'],
    ['Measured', 'Diverted From Landfill', String(data.measured.divertedFromLandfillKg), 'kg'],
    ['Measured', 'Recycling Percentage', String(data.measured.recyclingPct), '%'],
    ['Measured', 'Active Participants', String(data.measured.participantsCount), 'users'],
    ['Estimated', 'Estimated CO2e Saved', String(data.estimated.estimatedCo2eSavedKg), 'kg CO2e'],
    ['Estimated', 'Methodology Note', data.estimated.note, ''],
    [],
    ['Category', 'Measured Kg'],
    ...data.byCategory.map((c) => [c.category, String(c.kg)]),
  ];

  const csv = rows
    .map((r) => r.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(','))
    .join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `econova-impact-${scopeLabel.toLowerCase().replaceAll(/\s+/g, '-')}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const ImpactCalculatorPage: React.FC = () => {
  const [scope, setScope] = useState<'global' | 'me'>('global');
  const [data, setData] = useState<ImpactAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadImpact = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res =
        scope === 'global' ? await econovaApi.impact.global() : await econovaApi.impact.me();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load environmental impact data.');
    } finally {
      setLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    void loadImpact();
  }, [loadImpact]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-stone-900">Environmental Impact Calculator</h1>
          <p className="mt-1 text-sm text-stone-600">
            Computed directly from verified pickup records — measured weights are separated from
            estimated emissions benefits.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-stone-200 bg-stone-100 p-0.5 text-xs font-medium">
            <button
              type="button"
              onClick={() => setScope('global')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition-colors ${
                scope === 'global' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600'
              }`}
            >
              <Globe2 className="h-3.5 w-3.5" />
              Community Impact
            </button>
            <button
              type="button"
              onClick={() => setScope('me')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition-colors ${
                scope === 'me' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600'
              }`}
            >
              <User className="h-3.5 w-3.5" />
              My Impact
            </button>
          </div>
          {data && (
            <>
              <button
                type="button"
                onClick={() => downloadImpactCsv(data, scope === 'global' ? 'Community' : 'Personal')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
              >
                <Download className="h-3.5 w-3.5" />
                CSV
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50 print:hidden"
              >
                <Printer className="h-3.5 w-3.5" />
                Print
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => void loadImpact()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50 print:hidden"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {loading && !data && (
        <div className="flex items-center justify-center py-20 text-stone-500">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#1B4332]" />
          Calculating verified impact...
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {data && (
        <>
          {/* Section 1: Measured Quantities */}
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <Recycle className="h-4 w-4 text-[#1B4332]" />
              <h2 className="text-sm font-semibold uppercase tracking-wide text-stone-600">
                Measured Quantities (Verified Database Records)
              </h2>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-stone-200 bg-white p-4">
                <p className="text-xs font-medium text-stone-500">Total Collected</p>
                <p className="mt-1 text-2xl font-bold tabular-nums text-stone-900">
                  {data.measured.totalWasteKg.toFixed(1)} kg
                </p>
                <p className="text-xs text-stone-500 tabular-nums">
                  {data.measured.totalWasteTonnes.toFixed(3)} tonnes
                </p>
              </div>
              <div className="rounded-xl border border-stone-200 bg-white p-4">
                <p className="text-xs font-medium text-stone-500">Diverted from Landfill</p>
                <p className="mt-1 text-2xl font-bold tabular-nums text-[#1B4332]">
                  {data.measured.divertedFromLandfillKg.toFixed(1)} kg
                </p>
                <p className="text-xs text-stone-500 tabular-nums">
                  {data.measured.completedCollections} completed pickups
                </p>
              </div>
              <div className="rounded-xl border border-stone-200 bg-white p-4">
                <p className="text-xs font-medium text-stone-500">Recycling Rate</p>
                <p className="mt-1 text-2xl font-bold tabular-nums text-[#D97706]">
                  {data.measured.recyclingPct.toFixed(1)}%
                </p>
                <p className="text-xs text-stone-500 tabular-nums">
                  {data.measured.recyclableKg.toFixed(1)} kg recyclable
                </p>
              </div>
              <div className="rounded-xl border border-stone-200 bg-white p-4">
                <p className="text-xs font-medium text-stone-500">Participants</p>
                <p className="mt-1 flex items-center gap-1.5 text-2xl font-bold tabular-nums text-stone-900">
                  <Users className="h-5 w-5 text-[#1B4332]" />
                  {data.measured.participantsCount}
                </p>
                <p className="text-xs text-stone-500">
                  {data.measured.foodWasteKg.toFixed(1)} kg food · {data.measured.hazardousKg.toFixed(1)} kg hazardous
                </p>
              </div>
            </div>
          </section>

          {/* Section 2: Estimated Environmental Benefit */}
          <section className="rounded-xl border border-amber-200 bg-amber-50/70 p-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#B45309]">
                  <Leaf className="h-4 w-4" />
                  Estimated Environmental Benefit
                </div>
                <p className="mt-2 text-3xl font-bold tabular-nums text-stone-900">
                  {data.estimated.estimatedCo2eSavedKg.toFixed(1)}{' '}
                  <span className="text-base font-medium text-stone-600">kg CO₂e avoided (est.)</span>
                </p>
                <p className="mt-1 text-xs text-stone-600">{data.estimated.note}</p>
              </div>
            </div>
          </section>

          {/* Charts */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
              <h3 className="text-base font-semibold text-stone-900">Measured Waste by Category (kg)</h3>
              {data.byCategory.length === 0 ? (
                <div className="mt-6 rounded-lg border border-dashed border-stone-200 p-8 text-center text-sm text-stone-500">
                  No completed pickups recorded yet for this view.
                </div>
              ) : (
                <div className="mt-4 h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.byCategory} margin={{ top: 8, right: 12, left: 0, bottom: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                      <XAxis
                        dataKey="category"
                        tick={{ fontSize: 11, fill: '#57534e' }}
                        angle={-20}
                        textAnchor="end"
                        interval={0}
                      />
                      <YAxis tick={{ fontSize: 11, fill: '#57534e' }} />
                      <Tooltip />
                      <Bar dataKey="kg" name="Measured (kg)" fill="#1B4332" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
              <h3 className="text-base font-semibold text-stone-900">Monthly Verified Collection Trend</h3>
              {data.monthlyTrends.length === 0 ? (
                <div className="mt-6 rounded-lg border border-dashed border-stone-200 p-8 text-center text-sm text-stone-500">
                  Monthly trends will populate as collections are completed.
                </div>
              ) : (
                <div className="mt-4 h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={data.monthlyTrends} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                      <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#57534e' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#57534e' }} />
                      <Tooltip />
                      <Area
                        type="monotone"
                        dataKey="measuredKg"
                        name="Collected (kg)"
                        stroke="#D97706"
                        fill="#fef3c7"
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
};
