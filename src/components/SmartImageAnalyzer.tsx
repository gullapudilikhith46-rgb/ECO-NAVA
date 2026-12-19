import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Flame,
  Leaf,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { econovaApi } from '../services/api';
import type {
  FoodCategory,
  PhotoAnalysisResponse,
  UploadedPhoto,
} from '../types/econova';

interface SmartImageAnalyzerProps {
  photos: UploadedPhoto[];
  hintText?: string;
  onApplyFoodSuggestion: (data: {
    title: string;
    category: FoodCategory;
    notes: string;
  }) => void;
  onSwitchToBiogas?: () => void;
}

const CATEGORY_LABELS: Record<FoodCategory | 'organic-waste', string> = {
  'cooked-meals': 'Cooked Meals',
  'baked-goods': 'Baked Goods',
  'fresh-produce': 'Fresh Produce',
  'packaged-items': 'Packaged Items',
  'organic-waste': 'Organic Waste (Biogas)',
};

export function SmartImageAnalyzer({
  photos,
  hintText,
  onApplyFoodSuggestion,
  onSwitchToBiogas,
}: SmartImageAnalyzerProps) {
  const analyzedIdsRef = useRef<Set<string>>(new Set());
  const [analyzing, setAnalyzing] = useState(false);
  const [result, setResult] = useState<PhotoAnalysisResponse | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [applied, setApplied] = useState(false);

  const latestPhoto = photos.length > 0 ? photos[photos.length - 1] : null;

  const runAnalysis = async (photo: UploadedPhoto) => {
    setAnalyzing(true);
    setErrorText(null);
    setApplied(false);
    try {
      const payload = photo.url.startsWith('data:')
        ? { imageDataUrl: photo.url, hintText }
        : { photoUrl: photo.url, hintText };
      const res = await econovaApi.ai.analyzePhoto(payload);
      setResult(res);
    } catch (err) {
      setResult(null);
      setErrorText(
        err instanceof Error ? err.message : 'ECO NOVA photo analysis failed.'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  useEffect(() => {
    if (!latestPhoto) {
      setResult(null);
      setErrorText(null);
      setApplied(false);
      return;
    }
    if (!analyzedIdsRef.current.has(latestPhoto.id)) {
      analyzedIdsRef.current.add(latestPhoto.id);
      void runAnalysis(latestPhoto);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latestPhoto?.id]);

  if (!latestPhoto) {
    return null;
  }

  const isBiogas = result?.recommendedPathway === 'Waste-to-Biogas';

  return (
    <div className="mt-3 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#1B4332]" />
          <span className="text-xs font-semibold text-[#0F172A]">
            ECO NOVA Vision Check
          </span>
        </div>
        <button
          type="button"
          onClick={() => void runAnalysis(latestPhoto)}
          disabled={analyzing}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1B4332] hover:underline disabled:opacity-50 cursor-pointer"
        >
          <RotateCcw className={`w-3 h-3 ${analyzing ? 'animate-spin' : ''}`} />
          <span>{analyzing ? 'Analyzing…' : 'Re-analyze Photo'}</span>
        </button>
      </div>

      {analyzing && (
        <div className="space-y-2 animate-pulse">
          <div className="h-3 bg-slate-200 rounded w-1/2" />
          <div className="h-3 bg-slate-200 rounded w-5/6" />
          <div className="h-7 bg-slate-200 rounded w-36" />
        </div>
      )}

      {!analyzing && errorText && (
        <div
          role="alert"
          className="flex items-start justify-between gap-2 bg-red-50 border border-red-200 rounded-lg p-2.5 text-xs text-red-800"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-medium">{errorText}</p>
              {errorText.toLowerCase().includes('api key') && (
                <p className="text-[11px] text-red-700 mt-0.5">
                  Configure your server AI key in Settings &gt; Secrets to enable photo analysis.
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void runAnalysis(latestPhoto)}
            className="text-[11px] font-semibold underline shrink-0 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {!analyzing && result && (
        <div className="space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-semibold ${
                isBiogas
                  ? 'bg-amber-100 text-[#B45309] border border-amber-300'
                  : 'bg-emerald-100 text-[#1B4332] border border-emerald-300'
              }`}
            >
              {isBiogas ? <Flame className="w-3 h-3" /> : <Leaf className="w-3 h-3" />}
              {result.recommendedPathway}
            </span>
            <span className="px-2 py-0.5 rounded bg-white border border-[#E2E8F0] text-[#334155] font-medium">
              {CATEGORY_LABELS[result.suggestedCategory] ?? result.suggestedCategory}
            </span>
            <span className="text-[11px] text-[#64748B] ml-auto">
              Confidence: {result.confidencePct}%
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 bg-white border border-[#E2E8F0] rounded-lg p-2.5">
            <div>
              <p className="text-[10px] uppercase tracking-wider text-[#64748B] font-semibold">
                Suggested Title
              </p>
              <p className="text-[#0F172A] font-medium mt-0.5">{result.suggestedTitle}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-[#64748B] font-semibold">
                Packaging Observed
              </p>
              <p className="text-[#334155] mt-0.5">{result.packagingObserved}</p>
            </div>
            <div className="sm:col-span-2">
              <p className="text-[10px] uppercase tracking-wider text-[#64748B] font-semibold">
                Condition Notes
              </p>
              <p className="text-[#334155] mt-0.5">{result.conditionNotes}</p>
            </div>
            <div className="sm:col-span-2">
              <p className="text-[10px] uppercase tracking-wider text-[#64748B] font-semibold">
                Quantity Hint
              </p>
              <p className="text-[#334155] mt-0.5">{result.estimatedQuantityHint}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[10px] text-[#64748B]">{result.disclaimer}</p>
            <div className="flex items-center gap-2">
              {!isBiogas && result.suggestedCategory !== 'organic-waste' && (
                <button
                  type="button"
                  onClick={() => {
                    onApplyFoodSuggestion({
                      title: result.suggestedTitle,
                      category: result.suggestedCategory as FoodCategory,
                      notes: `${result.conditionNotes} (Packaging: ${result.packagingObserved})`,
                    });
                    setApplied(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1B4332] text-white font-semibold hover:bg-[#143326] cursor-pointer"
                >
                  {applied ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Applied to Form</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Apply to Form</span>
                    </>
                  )}
                </button>
              )}
              {isBiogas && onSwitchToBiogas && (
                <button
                  type="button"
                  onClick={onSwitchToBiogas}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D97706] text-white font-semibold hover:bg-[#B45309] cursor-pointer"
                >
                  <span>Route to Biogas Portal</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
