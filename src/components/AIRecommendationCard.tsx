import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Compass,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { useLocale } from '../contexts/LocaleContext';
import { econovaApi } from '../services/api';
import type { SmartRecommendationResponse } from '../types/econova';

interface AIRecommendationCardProps {
  entry: Record<string, unknown>;
  candidates: Record<string, unknown>;
  accent?: 'green' | 'amber';
  autoLoad?: boolean;
  title?: string;
}

const URGENCY_BADGE: Record<SmartRecommendationResponse['urgencyLevel'], string> = {
  Critical: 'bg-red-100 text-red-800 border-red-200',
  High: 'bg-amber-100 text-[#B45309] border-amber-300',
  Moderate: 'bg-sky-100 text-sky-800 border-sky-200',
  Low: 'bg-emerald-100 text-[#1B4332] border-emerald-200',
};

export function AIRecommendationCard({
  entry,
  candidates,
  accent = 'green',
  autoLoad = false,
  title = 'ECO NOVA Dispatch Suggestion',
}: AIRecommendationCardProps) {
  const { locale } = useLocale();
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<SmartRecommendationResponse | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const entryKey = JSON.stringify(entry);

  const fetchRecommendation = async () => {
    setLoading(true);
    setErrorText(null);
    try {
      const res = await econovaApi.ai.recommend({
        entry,
        candidates,
        locale,
      });
      setData(res);
    } catch (err) {
      setData(null);
      setErrorText(
        err instanceof Error ? err.message : 'Unable to generate ECO NOVA recommendation.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (autoLoad) {
      void fetchRecommendation();
    } else {
      setData(null);
      setErrorText(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryKey, autoLoad, locale]);

  const accentBorder =
    accent === 'amber' ? 'border-amber-200 bg-amber-50/40' : 'border-emerald-200 bg-emerald-50/40';
  const accentBtn =
    accent === 'amber'
      ? 'bg-[#D97706] hover:bg-[#B45309] text-white'
      : 'bg-[#1B4332] hover:bg-[#143326] text-white';
  const accentText = accent === 'amber' ? 'text-[#B45309]' : 'text-[#1B4332]';

  if (!data && !loading && !errorText) {
    return (
      <div className={`rounded-lg border ${accentBorder} px-3 py-2 flex items-center justify-between gap-2`}>
        <div className={`flex items-center gap-1.5 text-xs font-medium ${accentText}`}>
          <Sparkles className="w-3.5 h-3.5" />
          <span>{title}</span>
        </div>
        <button
          type="button"
          onClick={() => void fetchRecommendation()}
          className={`text-[11px] font-semibold px-2.5 py-1 rounded-md cursor-pointer ${accentBtn}`}
        >
          Recommend Match
        </button>
      </div>
    );
  }

  return (
    <div className={`rounded-lg border ${accentBorder} p-3 space-y-2 text-xs`}>
      <div className="flex items-center justify-between gap-2">
        <div className={`flex items-center gap-1.5 font-semibold ${accentText}`}>
          <Compass className="w-3.5 h-3.5" />
          <span>{data?.headline || title}</span>
        </div>
        <div className="flex items-center gap-2">
          {data && (
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${URGENCY_BADGE[data.urgencyLevel]}`}
            >
              {data.urgencyLevel}
            </span>
          )}
          <button
            type="button"
            onClick={() => void fetchRecommendation()}
            disabled={loading}
            aria-label="Refresh ECO NOVA recommendation"
            className={`inline-flex items-center gap-1 text-[11px] font-medium ${accentText} hover:underline disabled:opacity-50 cursor-pointer`}
          >
            <RotateCcw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {loading && (
        <div className="space-y-1.5 animate-pulse">
          <div className="h-3 bg-slate-200 rounded w-4/5" />
          <div className="h-3 bg-slate-200 rounded w-2/3" />
        </div>
      )}

      {!loading && errorText && (
        <div role="alert" className="flex items-start gap-2 text-red-800 bg-red-50 border border-red-200 rounded-md p-2">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p>{errorText}</p>
          </div>
          <button
            type="button"
            onClick={() => void fetchRecommendation()}
            className="underline font-semibold shrink-0 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {!loading && data && (
        <div className="space-y-1.5 text-[#334155]">
          <p className="text-[#0F172A] leading-relaxed">{data.recommendation}</p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
            <span>
              <strong className="text-[#0F172A]">Best Match:</strong> {data.bestMatchName} ({data.bestMatchType})
            </span>
            <span>
              <strong className="text-[#0F172A]">Order:</strong> {data.pickupOrderAdvice}
            </span>
          </div>
          <div className="flex items-start gap-1.5 text-[11px] text-[#92400E] bg-amber-50/80 border border-amber-200 rounded px-2 py-1">
            <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
            <span>
              <strong>Fallback:</strong> {data.fallbackEscalation}
            </span>
          </div>
          <p className="text-[10px] text-[#64748B]">{data.disclaimer}</p>
        </div>
      )}
    </div>
  );
}
