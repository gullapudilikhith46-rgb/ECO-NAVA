import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CalendarPlus,
  Camera,
  CheckCircle2,
  FileText,
  Flame,
  History,
  Leaf,
  Loader2,
  Package,
  Recycle,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Upload,
  Wine,
  Wrench,
  X,
} from 'lucide-react';
import { econovaApi } from '../services/api';
import type { WasteRecognitionCategory, WasteScanRecord } from '../types/econova';

interface WasteScannerPageProps {
  onBookFromScan: (scan: WasteScanRecord) => void;
}

const CATEGORY_META: Record<
  WasteRecognitionCategory,
  { color: string; bg: string; icon: React.ReactNode; bin: string }
> = {
  Biodegradable: {
    color: 'text-[#1B4332]',
    bg: 'bg-[#D8F3DC] border-emerald-300',
    icon: <Leaf className="w-5 h-5" />,
    bin: 'Green Wet Bin',
  },
  'Non-biodegradable': {
    color: 'text-slate-800',
    bg: 'bg-slate-200 border-slate-300',
    icon: <Package className="w-5 h-5" />,
    bin: 'Dry General Bin',
  },
  Recyclable: {
    color: 'text-sky-900',
    bg: 'bg-sky-100 border-sky-300',
    icon: <Recycle className="w-5 h-5" />,
    bin: 'Blue Recyclables Bin',
  },
  Plastic: {
    color: 'text-indigo-900',
    bg: 'bg-indigo-100 border-indigo-300',
    icon: <Package className="w-5 h-5" />,
    bin: 'Blue Dry Plastic Bin',
  },
  Paper: {
    color: 'text-amber-900',
    bg: 'bg-amber-100 border-amber-300',
    icon: <FileText className="w-5 h-5" />,
    bin: 'Blue Paper / Cardboard Bin',
  },
  Glass: {
    color: 'text-teal-900',
    bg: 'bg-teal-100 border-teal-300',
    icon: <Wine className="w-5 h-5" />,
    bin: 'Glass Safe Crate',
  },
  Metal: {
    color: 'text-zinc-900',
    bg: 'bg-zinc-200 border-zinc-300',
    icon: <Wrench className="w-5 h-5" />,
    bin: 'Metal Recovery Bin',
  },
  'Food waste': {
    color: 'text-[#B45309]',
    bg: 'bg-[#FEF3C7] border-amber-300',
    icon: <Flame className="w-5 h-5" />,
    bin: 'Organic / Biogas Bin',
  },
  'Hazardous waste': {
    color: 'text-red-900',
    bg: 'bg-red-100 border-red-300',
    icon: <ShieldAlert className="w-5 h-5" />,
    bin: 'Red Special Handling',
  },
};

export const WasteScannerPage: React.FC<WasteScannerPageProps> = ({ onBookFromScan }) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [scanning, setScanning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeScan, setActiveScan] = useState<WasteScanRecord | null>(null);
  const [history, setHistory] = useState<WasteScanRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);

  const loadHistory = async () => {
    try {
      const res = await econovaApi.ai.listWasteScans();
      setHistory(res.scans);
    } catch {
      // Ignore quietly if empty
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    void loadHistory();
  }, []);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
  };

  const startCamera = async () => {
    stopCamera();
    setCameraError(null);
    setCameraOpen(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Live camera is unavailable in this browser. Try uploading an image instead.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : 'Unable to access device camera.');
    }
  };

  useEffect(() => () => stopCamera(), []);

  const captureFromVideo = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) {
      setCameraError('Camera stream not ready yet.');
      return;
    }
    const maxDim = 1024;
    let w = video.videoWidth;
    let h = video.videoHeight;
    if (w > maxDim || h > maxDim) {
      if (w >= h) {
        h = Math.round((h * maxDim) / w);
        w = maxDim;
      } else {
        w = Math.round((w * maxDim) / h);
        h = maxDim;
      }
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    setPreviewDataUrl(dataUrl);
    setActiveScan(null);
    setErrorMsg(null);
    stopCamera();
    setCameraOpen(false);
  };

  const handleFileUpload = (file: File | null) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setErrorMsg('Please select a JPEG, PNG, or WebP image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg('Image must be 5 MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setPreviewDataUrl(String(reader.result ?? ''));
      setActiveScan(null);
      setErrorMsg(null);
    };
    reader.readAsDataURL(file);
  };

  const handleRunScan = async () => {
    if (!previewDataUrl) {
      setErrorMsg('Take a photo or upload an image first.');
      return;
    }
    setScanning(true);
    setErrorMsg(null);
    try {
      const res = await econovaApi.ai.wasteScan({
        imageDataUrl: previewDataUrl,
        note: note.trim() || undefined,
      });
      setActiveScan(res.scan);
      setHistory((prev) => [res.scan, ...prev]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI waste recognition failed.');
    } finally {
      setScanning(false);
    }
  };

  const meta = activeScan ? CATEGORY_META[activeScan.detectedCategory] : null;

  return (
    <div className="space-y-8">
      <div className="border-b border-[#E2E8F0] pb-6 space-y-1.5">
        <p className="text-xs font-semibold text-[#2D6A4F]">
          ECO NOVA Vision AI · 9-Category Smart Waste Classification
        </p>
        <h1 className="font-display text-3xl font-bold tracking-tight text-[#0F172A]">
          AI Waste Scanner
        </h1>
        <p className="text-sm text-[#475569] max-w-2xl">
          Capture an instant waste photo or upload an image for real AI vision identification across
          Biodegradable, Non-biodegradable, Recyclable, Plastic, Paper, Glass, Metal, Food waste,
          and Hazardous waste.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Capture & Scan Controls */}
        <section className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-5 shadow-xs">
          <div className="aspect-[4/3] w-full rounded-xl bg-slate-900/5 border border-dashed border-[#CBD5E1] overflow-hidden flex items-center justify-center relative">
            {previewDataUrl ? (
              <>
                <img
                  src={previewDataUrl}
                  alt="Waste preview ready for AI analysis"
                  className="w-full h-full object-contain bg-slate-950"
                />
                <button
                  type="button"
                  onClick={() => {
                    setPreviewDataUrl(null);
                    setActiveScan(null);
                  }}
                  aria-label="Clear selected photo"
                  className="absolute top-2.5 right-2.5 p-1.5 rounded-full bg-slate-900/70 text-white hover:bg-slate-900 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </>
            ) : (
              <div className="text-center p-6 space-y-2 text-[#475569]">
                <Camera className="w-10 h-10 mx-auto text-[#1B4332]/60" />
                <p className="text-sm font-medium text-[#0F172A]">
                  Capture or upload a waste photo
                </p>
                <p className="text-xs">JPEG, PNG, or WebP · Max 5 MB</p>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => void startCamera()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] text-white text-xs font-semibold cursor-pointer"
            >
              <Camera className="w-4 h-4" />
              <span>Instant Camera</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#CBD5E1] bg-white hover:bg-slate-50 text-[#0F172A] text-xs font-semibold cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>Upload Image</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                handleFileUpload(e.target.files?.[0] ?? null);
                e.target.value = '';
              }}
            />
          </div>

          <div>
            <label htmlFor="scan-note" className="block text-xs font-medium text-[#0F172A] mb-1.5">
              Optional Note (e.g., mixed container, wet packaging)
            </label>
            <input
              id="scan-note"
              type="text"
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Add extra context to improve accuracy..."
              className="w-full rounded-xl border border-[#E2E8F0] px-3.5 py-2 text-sm text-[#0F172A]"
            />
          </div>

          <button
            type="button"
            disabled={!previewDataUrl || scanning}
            onClick={() => void handleRunScan()}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#D97706] hover:bg-[#B45309] disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
          >
            {scanning ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Identifying with ECO NOVA Vision…</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>Analyze Waste Photo</span>
              </>
            )}
          </button>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-800 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="font-medium">{errorMsg}</p>
                <button
                  type="button"
                  onClick={() => void handleRunScan()}
                  className="underline font-semibold mt-1 inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" /> Retry Scan
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Right: Results Card */}
        <section className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-5 shadow-xs">
          {!activeScan ? (
            <div className="py-12 text-center space-y-4">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-[#D8F3DC] text-[#1B4332] flex items-center justify-center">
                <Recycle className="w-7 h-7" />
              </div>
              <div className="space-y-1">
                <h2 className="font-display text-lg font-bold text-[#0F172A]">
                  Ready for Real AI Recognition
                </h2>
                <p className="text-xs text-[#475569] max-w-md mx-auto">
                  Results will display the detected waste category, confidence score, disposal
                  steps, handling classification, and a direct pickup booking button.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                {(Object.keys(CATEGORY_META) as WasteRecognitionCategory[]).map((cat) => (
                  <span
                    key={cat}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium ${CATEGORY_META[cat].bg} ${CATEGORY_META[cat].color}`}
                  >
                    {cat}
                  </span>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {activeScan.isUnclearImage && (
                <div className="rounded-xl bg-amber-50 border border-amber-300 p-3.5 text-xs text-amber-900 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
                  <div>
                    <p className="font-semibold">Unclear Image Detected</p>
                    <p className="mt-0.5">
                      {activeScan.unclearReason ||
                        'Please retake the photo in better lighting closer to the waste item.'}
                    </p>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                <div className="flex items-start gap-3">
                  <div className={`p-3 rounded-2xl border ${meta?.bg} ${meta?.color}`}>
                    {meta?.icon}
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Detected Category
                    </p>
                    <h2 className="font-display text-2xl font-bold text-[#0F172A]">
                      {activeScan.detectedCategory}
                    </h2>
                    <p className="text-xs text-[#475569] mt-0.5">{activeScan.itemName}</p>
                  </div>
                </div>

                <div className="text-right">
                  <p className="text-[11px] font-medium text-[#64748B]">Confidence Score</p>
                  <p className="font-mono text-2xl font-bold text-[#1B4332]">
                    {activeScan.confidenceScore}%
                  </p>
                  <div className="w-28 h-2 rounded-full bg-slate-200 overflow-hidden mt-1">
                    <div
                      className="h-full bg-[#1B4332]"
                      style={{ width: `${activeScan.confidenceScore}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 border border-[#E2E8F0]">
                  <p className="text-[10px] uppercase tracking-wider font-semibold text-[#64748B]">
                    Collection Category
                  </p>
                  <p className="font-semibold text-[#0F172A] mt-1">
                    {activeScan.collectionCategory}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-[#E2E8F0]">
                  <p className="text-[10px] uppercase tracking-wider font-semibold text-[#64748B]">
                    Recommended Handling
                  </p>
                  <p
                    className={`font-semibold mt-1 ${
                      activeScan.handlingType === 'Special Handling'
                        ? 'text-red-700'
                        : 'text-[#1B4332]'
                    }`}
                  >
                    {activeScan.handlingType}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-[#E2E8F0]">
                  <p className="text-[10px] uppercase tracking-wider font-semibold text-[#64748B]">
                    Recommended Bin
                  </p>
                  <p className="font-semibold text-[#0F172A] mt-1">{meta?.bin}</p>
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#0F172A]">
                  Disposal Instructions
                </h3>
                <ul className="space-y-1.5 text-xs text-[#334155]">
                  {activeScan.disposalInstructions.map((step, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-[#1B4332] shrink-0 mt-0.5" />
                      <span>{step}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3 text-xs text-[#1B4332]">
                <strong>Segregation Tip:</strong> {activeScan.segregationTip}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <p className="text-[11px] text-[#64748B]">{activeScan.disclaimer}</p>
                <button
                  type="button"
                  onClick={() => onBookFromScan(activeScan)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] text-white text-xs font-semibold cursor-pointer"
                >
                  <CalendarPlus className="w-4 h-4" />
                  <span>Book Pickup for {activeScan.detectedCategory}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Saved Account Scan History */}
      <section className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden shadow-xs">
        <div className="px-6 py-4 border-b border-[#E2E8F0] flex items-center gap-2">
          <History className="w-4 h-4 text-[#1B4332]" />
          <h2 className="font-display text-base font-bold text-[#0F172A]">
            Your Saved Scan History ({history.length})
          </h2>
        </div>

        {loadingHistory ? (
          <div className="p-6 text-xs text-[#475569]">Loading scan history...</div>
        ) : history.length === 0 ? (
          <div className="p-6 text-xs text-[#475569]">
            No scans saved yet. Capture or upload a waste image above to start building your history.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-slate-50 text-[#475569]">
                  <th className="py-3 px-4">Scan ID</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Item</th>
                  <th className="py-3 px-4">Handling</th>
                  <th className="py-3 px-4">Confidence</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono font-semibold text-[#0F172A]">{s.id}</td>
                    <td className="py-3 px-4 font-medium">{s.detectedCategory}</td>
                    <td className="py-3 px-4 text-[#475569]">{s.itemName}</td>
                    <td className="py-3 px-4">{s.handlingType}</td>
                    <td className="py-3 px-4 font-mono">{s.confidenceScore}%</td>
                    <td className="py-3 px-4 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => setActiveScan(s)}
                        className="text-[#1B4332] font-semibold hover:underline cursor-pointer"
                      >
                        View
                      </button>
                      <button
                        type="button"
                        onClick={() => onBookFromScan(s)}
                        className="text-[#D97706] font-semibold hover:underline cursor-pointer"
                      >
                        Book
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Live Camera Modal */}
      {cameraOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            stopCamera();
            setCameraOpen(false);
          }}
        >
          <div
            className="bg-white rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between">
              <span className="text-sm font-semibold text-[#0F172A]">Capture Waste Photo</span>
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setCameraOpen(false);
                }}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-slate-950 aspect-[4/3] flex items-center justify-center">
              {cameraError ? (
                <div className="p-6 text-center text-xs text-white space-y-2">
                  <AlertCircle className="w-6 h-6 text-amber-400 mx-auto" />
                  <p>{cameraError}</p>
                </div>
              ) : (
                <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
              )}
            </div>
            <div className="px-4 py-3 flex justify-end gap-2 border-t border-[#E2E8F0]">
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setCameraOpen(false);
                }}
                className="px-3 py-2 rounded-lg text-xs font-medium text-[#475569] hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(cameraError)}
                onClick={captureFromVideo}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1B4332] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Camera className="w-3.5 h-3.5" /> Capture Frame
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
