import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Flame,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
  Trophy,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { econovaApi } from '../services/api.ts';
import type { BadgeThreshold, PointTransaction, RewardRules } from '../types/econova.ts';

interface EcoPointsSummaryState {
  totalPoints: number;
  currentBadge: BadgeThreshold;
  nextBadge: BadgeThreshold | null;
  badges: (BadgeThreshold & { unlocked: boolean })[];
  transactions: PointTransaction[];
  weeklyLeaderboard: { userId: string; userName: string; points: number; collections: number }[];
  monthlyLeaderboard: { userId: string; userName: string; points: number; collections: number }[];
  challenges: { id: string; title: string; progress: number; target: number; rewardPoints: number }[];
  rules: RewardRules;
}

export const EcoPointsPage: React.FC = () => {
  const [data, setData] = useState<EcoPointsSummaryState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [boardTab, setBoardTab] = useState<'weekly' | 'monthly'>('weekly');

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await econovaApi.ecopoints.summary();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load EcoPoints summary.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-20 text-stone-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#1B4332]" />
        Loading EcoPoints &amp; rewards...
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-red-200 bg-red-50 p-6 text-center">
        <AlertCircle className="mx-auto mb-2 h-8 w-8 text-red-600" />
        <p className="font-semibold text-red-900">Could not load EcoPoints</p>
        <p className="mt-1 text-sm text-red-700">{error}</p>
        <button
          type="button"
          onClick={() => void loadSummary()}
          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#1B4332] px-4 py-2 text-sm font-medium text-white hover:bg-[#143326]"
        >
          <RefreshCw className="h-4 w-4" />
          Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  const progressPct = data.nextBadge
    ? Math.min(
        100,
        Math.max(
          0,
          Math.round(
            ((data.totalPoints - data.currentBadge.minPoints) /
              Math.max(1, data.nextBadge.minPoints - data.currentBadge.minPoints)) *
              100
          )
        )
      )
    : 100;

  const leaderboard = boardTab === 'weekly' ? data.weeklyLeaderboard : data.monthlyLeaderboard;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-stone-900">EcoPoints &amp; Rewards</h1>
          <p className="mt-1 text-sm text-stone-600">
            Points are credited strictly after a driver verifies and completes a waste pickup.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadSummary()}
          className="inline-flex items-center gap-2 rounded-lg border border-stone-200 bg-white px-3.5 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Hero Points Card */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-xl bg-[#1B4332] p-6 text-white shadow-sm lg:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-md bg-white/15 px-2.5 py-1 text-xs font-medium text-emerald-100">
                <Sparkles className="h-3.5 w-3.5" />
                Verified Recycling Balance
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-4xl font-bold tabular-nums tracking-tight">
                  {data.totalPoints.toLocaleString()}
                </span>
                <span className="text-sm font-medium text-emerald-200">EcoPoints</span>
              </div>
              <p className="mt-2 text-sm text-emerald-100">
                Current tier: <strong className="text-white">{data.currentBadge.label}</strong>
              </p>
            </div>
            <div className="rounded-xl border border-white/15 bg-white/10 p-4 text-right">
              <Award className="ml-auto h-7 w-7 text-amber-300" />
              <p className="mt-1 text-xs text-emerald-100">Points per kg</p>
              <p className="text-lg font-bold tabular-nums">{data.rules.pointsPerKg} pts</p>
            </div>
          </div>

          <div className="mt-6">
            <div className="flex items-center justify-between text-xs text-emerald-100">
              <span>{data.currentBadge.label}</span>
              <span>
                {data.nextBadge
                  ? `${Math.max(0, data.nextBadge.minPoints - data.totalPoints)} pts to ${data.nextBadge.label}`
                  : 'Top tier unlocked'}
              </span>
            </div>
            <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-white/20">
              <div
                className="h-full rounded-full bg-amber-400 transition-all duration-500"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* Reward Rules */}
        <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-stone-900">
            <ShieldCheck className="h-4 w-4 text-[#1B4332]" />
            Earning Rules
          </h2>
          <dl className="mt-4 space-y-2.5 text-sm">
            <div className="flex items-center justify-between border-b border-stone-100 pb-2">
              <dt className="text-stone-600">Base rate</dt>
              <dd className="font-semibold tabular-nums text-stone-900">{data.rules.pointsPerKg} pts / kg</dd>
            </div>
            <div className="flex items-center justify-between border-b border-stone-100 pb-2">
              <dt className="text-stone-600">Segregation bonus</dt>
              <dd className="font-semibold tabular-nums text-[#1B4332]">+{data.rules.segregationBonusPoints} pts</dd>
            </div>
            <div className="flex items-center justify-between border-b border-stone-100 pb-2">
              <dt className="text-stone-600">Recyclable bonus</dt>
              <dd className="font-semibold tabular-nums text-[#D97706]">+{data.rules.recyclableBonusPoints} pts</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-stone-600">Min weight for bonus</dt>
              <dd className="font-semibold tabular-nums text-stone-900">{data.rules.minKgForBonus} kg</dd>
            </div>
          </dl>
          <p className="mt-4 text-xs text-stone-500">
            Each completed booking can award EcoPoints only once to prevent duplicate credits.
          </p>
        </div>
      </div>

      {/* Badges */}
      <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
        <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900">
          <Award className="h-5 w-5 text-[#D97706]" />
          Badges
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {data.badges.map((badge) => (
            <div
              key={badge.id}
              className={`rounded-xl border p-4 transition-colors ${
                badge.unlocked
                  ? 'border-[#1B4332]/30 bg-emerald-50/50'
                  : 'border-stone-200 bg-stone-50 opacity-80'
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`inline-flex h-9 w-9 items-center justify-center rounded-lg ${
                    badge.unlocked
                      ? 'bg-[#1B4332] text-white'
                      : 'bg-stone-200 text-stone-500'
                  }`}
                >
                  {badge.unlocked ? <CheckCircle2 className="h-5 w-5" /> : <Award className="h-5 w-5" />}
                </span>
                <span className="text-xs font-semibold tabular-nums text-stone-600">
                  {badge.minPoints} pts
                </span>
              </div>
              <h3 className="mt-3 text-sm font-semibold text-stone-900">{badge.label}</h3>
              <p className="mt-1 text-xs text-stone-600">{badge.description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Challenges + Leaderboard */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
          <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900">
            <Target className="h-5 w-5 text-[#1B4332]" />
            Active Challenges
          </h2>
          {data.challenges.length === 0 ? (
            <p className="mt-4 text-sm text-stone-500">No active challenges right now.</p>
          ) : (
            <div className="mt-4 space-y-4">
              {data.challenges.map((ch) => {
                const pct = Math.min(100, Math.round((ch.progress / Math.max(1, ch.target)) * 100));
                return (
                  <div key={ch.id} className="rounded-lg border border-stone-100 bg-stone-50/70 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-stone-900">{ch.title}</span>
                      <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-xs font-semibold text-[#D97706]">
                        <Flame className="h-3 w-3" />+{ch.rewardPoints} pts
                      </span>
                    </div>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-stone-200">
                      <div className="h-full rounded-full bg-[#1B4332]" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="mt-1.5 flex justify-between text-xs text-stone-500 tabular-nums">
                      <span>
                        {ch.progress} / {ch.target}
                      </span>
                      <span>{pct}%</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900">
              <Trophy className="h-5 w-5 text-[#D97706]" />
              Community Leaderboard
            </h2>
            <div className="inline-flex rounded-lg border border-stone-200 bg-stone-100 p-0.5 text-xs font-medium">
              <button
                type="button"
                onClick={() => setBoardTab('weekly')}
                className={`rounded-md px-3 py-1 transition-colors ${
                  boardTab === 'weekly' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600'
                }`}
              >
                Weekly
              </button>
              <button
                type="button"
                onClick={() => setBoardTab('monthly')}
                className={`rounded-md px-3 py-1 transition-colors ${
                  boardTab === 'monthly' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600'
                }`}
              >
                Monthly
              </button>
            </div>
          </div>

          {leaderboard.length === 0 ? (
            <div className="mt-6 rounded-lg border border-dashed border-stone-200 p-6 text-center text-sm text-stone-500">
              No verified collections recorded for this period yet. Complete a pickup to appear here!
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-stone-200 text-xs uppercase tracking-wide text-stone-500">
                    <th className="py-2 pr-3">Rank</th>
                    <th className="py-2 pr-3">Member</th>
                    <th className="py-2 pr-3 text-right">Pickups</th>
                    <th className="py-2 text-right">EcoPoints</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {leaderboard.map((row, idx) => (
                    <tr key={row.userId}>
                      <td className="py-2.5 pr-3 font-semibold tabular-nums text-stone-700">#{idx + 1}</td>
                      <td className="py-2.5 pr-3 font-medium text-stone-900">{row.userName}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums text-stone-600">{row.collections}</td>
                      <td className="py-2.5 text-right font-semibold tabular-nums text-[#1B4332]">
                        {row.points.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Transaction History */}
      <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
        <h2 className="text-base font-semibold text-stone-900">Verified Points History</h2>
        {data.transactions.length === 0 ? (
          <div className="mt-4 rounded-lg border border-dashed border-stone-200 p-6 text-center text-sm text-stone-500">
            No EcoPoints earned yet. Book a smart waste pickup to start earning verified rewards.
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200 text-xs uppercase tracking-wide text-stone-500">
                  <th className="py-2 pr-4">Date</th>
                  <th className="py-2 pr-4">Booking</th>
                  <th className="py-2 pr-4">Category</th>
                  <th className="py-2 pr-4 text-right">Verified Qty</th>
                  <th className="py-2 pr-4">Reason</th>
                  <th className="py-2 text-right">Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {data.transactions.map((tx) => (
                  <tr key={tx.id}>
                    <td className="py-2.5 pr-4 whitespace-nowrap text-stone-600">
                      {new Date(tx.createdAt).toLocaleDateString()}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-xs text-stone-700">{tx.bookingId}</td>
                    <td className="py-2.5 pr-4 text-stone-800">{tx.wasteCategory}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums text-stone-700">
                      {tx.verifiedKg.toFixed(1)} kg
                    </td>
                    <td className="py-2.5 pr-4 text-stone-600">
                      {tx.reason}
                      {tx.flaggedSuspicious && (
                        <span className="ml-2 rounded bg-red-100 px-1.5 py-0.5 text-[11px] font-medium text-red-700">
                          Under Review
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 text-right font-semibold tabular-nums text-[#1B4332]">
                      +{tx.points}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
