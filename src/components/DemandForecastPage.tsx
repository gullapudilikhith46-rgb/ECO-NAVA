import React, { useMemo, useState } from 'react';
import { ArrowRight, Calendar, TrendingDown } from 'lucide-react';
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
import { useAnimatedCounter } from '../hooks/useAnimatedCounter';
import { FoodCategory, SurplusForecastItem, UserRole } from '../types/econova';
import { FOOD_SAFETY_RULES } from '../utils/safetyAndPriority';

interface DemandForecastPageProps {
  forecasts: SurplusForecastItem[];
  role: UserRole;
  onPreScheduleDonation: (item: SurplusForecastItem) => void;
}

const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const DemandForecastPage: React.FC<DemandForecastPageProps> = ({
  forecasts,
  role,
  onPreScheduleDonation,
}) => {
  const [selectedBusiness, setSelectedBusiness] = useState<string>('all');
  const [horizon, setHorizon] = useState<'today' | 'week'>('today');
  const [chartGrouping, setChartGrouping] = useState<'day' | 'item'>('day');

  const businesses = useMemo(
    () => Array.from(new Set(forecasts.map((f) => f.businessName))),
    [forecasts]
  );

  const filteredItems = useMemo(() => {
    return forecasts.filter(
      (item) => selectedBusiness === 'all' || item.businessName === selectedBusiness
    );
  }, [forecasts, selectedBusiness]);

  const multiplier = horizon === 'week' ? 7 : 1;

  const totalPredictedMealsRaw = filteredItems.reduce(
    (sum, i) => sum + i.estimatedMeals * multiplier,
    0
  );
  const highRiskCountRaw = filteredItems.filter((i) => i.riskLevel === 'High').length;

  const avgSellThroughRaw = useMemo(() => {
    if (filteredItems.length === 0) return 0;
    const totalPrep = filteredItems.reduce((s, i) => s + i.avgDailyPrepared, 0);
    const totalSold = filteredItems.reduce((s, i) => s + i.avgDailySold, 0);
    return totalPrep > 0 ? Math.round((totalSold / totalPrep) * 100) : 0;
  }, [filteredItems]);

  const totalPredictedMeals = useAnimatedCounter(totalPredictedMealsRaw);
  const highRiskCount = useAnimatedCounter(highRiskCountRaw);
  const avgSellThrough = useAnimatedCounter(avgSellThroughRaw);

  const chartDataByDay = useMemo(() => {
    return WEEK_DAYS.map((day, idx) => {
      const prepared = filteredItems.reduce((s, i) => s + (i.weeklyPrepared[idx] ?? 0), 0);
      const sold = filteredItems.reduce((s, i) => s + (i.weeklySold[idx] ?? 0), 0);
      const surplus = Math.max(0, prepared - sold);
      return {
        label: day,
        Prepared: prepared,
        Sold: sold,
        'Predicted Surplus': surplus,
      };
    });
  }, [filteredItems]);

  const chartDataByItem = useMemo(() => {
    return filteredItems.map((item) => ({
      label:
        item.itemName.length > 20 ? `${item.itemName.slice(0, 19)}…` : item.itemName,
      Prepared: item.avgDailyPrepared * multiplier,
      Sold: item.avgDailySold * multiplier,
      'Predicted Surplus': item.predictedSurplusQty * multiplier,
    }));
  }, [filteredItems, multiplier]);

  const activeChartData = chartGrouping === 'day' ? chartDataByDay : chartDataByItem;

  const getCategoryLabel = (cat: FoodCategory) => FOOD_SAFETY_RULES[cat].label;

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#E2E8F0] pb-6">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-[#2D6A4F]">
            Business Analytics ·{' '}
            {role === 'donor' || role === 'admin'
              ? 'Proactive Pre-Listing Enabled'
              : 'Surplus Demand Visibility'}
          </p>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#0F172A]">
            Surplus Demand Forecast
          </h1>
          <p className="text-sm text-[#475569] max-w-2xl">
            Compare prepared volume, historical sales, and predicted leftover quantities by day or
            item so businesses can pre-list surplus food before closing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <select
            aria-label="Filter forecast by food business"
            value={selectedBusiness}
            onChange={(e) => setSelectedBusiness(e.target.value)}
            className="text-xs font-medium text-[#0F172A] bg-white border border-[#E2E8F0] rounded-xl px-3 py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
          >
            <option value="all">All Partner Businesses</option>
            {businesses.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-1 bg-slate-100 border border-[#E2E8F0] rounded-xl">
            <button
              type="button"
              onClick={() => setHorizon('today')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                horizon === 'today'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Today&apos;s Forecast
            </button>
            <button
              type="button"
              onClick={() => setHorizon('week')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                horizon === 'week'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              7-Day Outlook
            </button>
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-1 shadow-xs">
          <p className="text-xs font-medium text-[#475569]">
            Predicted At-Risk Meals ({horizon === 'today' ? 'Today' : '7 Days'})
          </p>
          <p className="font-mono text-2xl font-semibold text-[#1B4332] tabular-nums">
            {totalPredictedMeals.toLocaleString()} meals
          </p>
          <p className="text-xs text-[#475569]">Ready for proactive NGO pre-listing</p>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-1 shadow-xs">
          <p className="text-xs font-medium text-[#475569]">High-Risk Surplus Items</p>
          <p className="font-mono text-2xl font-semibold text-[#B45309] tabular-nums">
            {highRiskCount} items
          </p>
          <p className="text-xs text-[#475569]">&gt;18% historical leftover rate</p>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-1 shadow-xs">
          <p className="text-xs font-medium text-[#475569]">Historical Sell-Through</p>
          <p className="font-mono text-2xl font-semibold text-[#0F172A] tabular-nums">
            {avgSellThrough}%
          </p>
          <p className="text-xs text-[#475569]">Trailing 8-week POS baseline</p>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-1 shadow-xs">
          <p className="text-xs font-medium text-[#475569]">Optimal Pre-List Lead Time</p>
          <p className="font-mono text-2xl font-semibold text-[#2D6A4F] tabular-nums">
            2.5 hrs
          </p>
          <p className="text-xs text-[#475569]">Ahead of daily service close</p>
        </div>
      </div>

      {/* Main Content Split: Recharts BarChart + At-Risk Surplus Forecast Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#0F172A]">
                Prepared vs. Sold vs. Predicted Surplus
              </h2>
              <p className="text-xs text-[#475569] mt-0.5">
                Interactive Recharts breakdown across weekly demand cycles or menu items
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setChartGrouping('day')}
                className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  chartGrouping === 'day'
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                By Day
              </button>
              <button
                type="button"
                onClick={() => setChartGrouping('item')}
                className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  chartGrouping === 'item'
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                By Item
              </button>
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={activeChartData}
                margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#475569', fontSize: 12 }}
                  axisLine={{ stroke: '#E2E8F0' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#475569', fontSize: 11 }}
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
                <Bar dataKey="Prepared" fill="#CBD5E1" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Sold" fill="#1B4332" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Predicted Surplus" fill="#D97706" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* At-Risk Surplus Forecast Cards */}
        <section className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-4 shadow-xs">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-[#0F172A]">
              At-Risk Surplus Forecast
            </h2>
            <TrendingDown className="w-4 h-4 text-[#D97706]" />
          </div>
          <p className="text-xs text-[#475569]">
            One-click pre-listing populates the Food Donation form with predicted leftover
            quantities.
          </p>

          <div className="space-y-3">
            {filteredItems.map((item) => {
              const qty = item.predictedSurplusQty * multiplier;
              const meals = item.estimatedMeals * multiplier;
              return (
                <div
                  key={item.id}
                  className="rounded-xl border border-[#E2E8F0] p-4 space-y-2.5 hover:border-[#2D6A4F]/40 transition-colors"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-[#0F172A]">{item.itemName}</p>
                      <p className="text-xs text-[#475569] mt-0.5">
                        {item.businessName} · {getCategoryLabel(item.category)}
                      </p>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 ${
                        item.riskLevel === 'High'
                          ? 'bg-[#FEF3C7] text-[#B45309]'
                          : 'bg-slate-100 text-[#475569]'
                      }`}
                    >
                      {item.riskLevel} Risk
                    </span>
                  </div>

                  <p className="text-xs text-[#475569]">{item.confidenceNote}</p>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                    <span className="font-mono text-xs font-semibold text-[#0F172A] tabular-nums">
                      Leftover: {qty} {item.unit} (~{meals} meals)
                    </span>
                    <button
                      type="button"
                      onClick={() => onPreScheduleDonation(item)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1B4332] hover:bg-[#2D6A4F] text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span>Pre-List for Donation</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Breakdown Table */}
      <section className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden shadow-xs">
        <div className="px-6 py-4 border-b border-[#E2E8F0] flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-[#0F172A]">
            Item-Level Forecast Schedule
          </h2>
          <span className="text-xs text-[#475569] flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5" />
            {horizon === 'today' ? 'Daily Projection' : '7-Day Projection'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-slate-50/75 text-xs font-medium text-[#475569]">
                <th className="py-3 px-6">Item &amp; Business</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4 text-right">Prepared</th>
                <th className="py-3 px-4 text-right">Avg Sold</th>
                <th className="py-3 px-4 text-right">Predicted Surplus</th>
                <th className="py-3 px-4">Confidence</th>
                <th className="py-3 px-6 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredItems.map((item) => {
                const prepared = item.avgDailyPrepared * multiplier;
                const sold = item.avgDailySold * multiplier;
                const surplus = item.predictedSurplusQty * multiplier;
                const meals = item.estimatedMeals * multiplier;

                return (
                  <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-6">
                      <p className="font-medium text-[#0F172A]">{item.itemName}</p>
                      <p className="text-xs text-[#475569]">{item.businessName}</p>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#475569] whitespace-nowrap">
                      {getCategoryLabel(item.category)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs text-[#0F172A] tabular-nums whitespace-nowrap">
                      {prepared} {item.unit}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs text-[#0F172A] tabular-nums whitespace-nowrap">
                      {sold} {item.unit}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs font-semibold text-[#B45309] tabular-nums whitespace-nowrap">
                      {surplus} {item.unit}{' '}
                      <span className="font-sans font-normal text-[#475569]">({meals} meals)</span>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-[#2D6A4F] whitespace-nowrap">
                      {item.confidencePct}%
                    </td>
                    <td className="py-3.5 px-6 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onPreScheduleDonation(item)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#D8F3DC] text-[#1B4332] hover:bg-[#1B4332] hover:text-white text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <span>Pre-List for Donation</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
