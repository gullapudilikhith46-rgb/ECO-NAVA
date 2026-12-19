import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Loader2,
  Maximize2,
  RefreshCw,
  SwitchCamera,
  Trash2,
  X,
} from 'lucide-react';
import { econovaApi } from '../services/api.ts';
import type { UploadedPhoto } from '../types/econova.ts';

interface PhotoUploaderProps {
  photos: UploadedPhoto[];
  onChange: (nextPhotos: UploadedPhoto[]) => void;
  maxPhotos?: number;
  accent?: 'green' | 'amber';
  label?: string;
  helperText?: string;
}

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

function formatCaptureTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Live capture';
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export const PhotoUploader: React.FC<PhotoUploaderProps> = ({
  photos,
  onChange,
  maxPhotos = 5,
  accent = 'green',
  label = 'Instant Camera Verification Photos',
  helperText = 'Live camera capture only · Pre-taken gallery uploads are disabled',
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [isUploading, setIsUploading] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<UploadedPhoto | null>(null);
  const [replaceTargetId, setReplaceTargetId] = useState<string | null>(null);

  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  const startCameraStream = async (mode: 'environment' | 'user') => {
    stopCameraStream();
    setCameraStarting(true);
    setCameraError(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setCameraStarting(false);
      setCameraError(
        'Live camera access is unavailable in this browser or context. Please open EcoNova over HTTPS and allow camera access.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: mode },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Camera permission was denied. Please allow camera access in your browser settings to take an instant photo.'
          : err instanceof Error && err.name === 'NotFoundError'
          ? 'No camera device was detected on this device.'
          : 'Unable to start live camera preview. Please check device permissions and retry.';
      setCameraError(msg);
    } finally {
      setCameraStarting(false);
    }
  };

  useEffect(() => {
    if (cameraOpen) {
      void startCameraStream(facingMode);
    } else {
      stopCameraStream();
    }
    return () => {
      stopCameraStream();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraOpen, facingMode]);

  const openInstantCamera = (targetReplaceId: string | null = null) => {
    setErrorMsg(null);
    if (!targetReplaceId && photos.length >= maxPhotos) {
      setErrorMsg(`Maximum of ${maxPhotos} instant photos allowed per entry.`);
      return;
    }
    setReplaceTargetId(targetReplaceId);
    setCameraOpen(true);
  };

  const closeInstantCamera = () => {
    stopCameraStream();
    setCameraOpen(false);
    setCameraError(null);
    setReplaceTargetId(null);
  };

  const captureAndUploadFrame = async () => {
    const video = videoRef.current;
    if (!video || !streamRef.current || video.videoWidth === 0 || video.videoHeight === 0) {
      setCameraError('Camera preview is not ready yet. Please wait a moment and try again.');
      return;
    }

    const maxDim = 1280;
    let width = video.videoWidth;
    let height = video.videoHeight;
    if (width > maxDim || height > maxDim) {
      if (width >= height) {
        height = Math.round((height * maxDim) / width);
        width = maxDim;
      } else {
        width = Math.round((width * maxDim) / height);
        height = maxDim;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setCameraError('Unable to capture image frame from camera.');
      return;
    }

    ctx.drawImage(video, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.85)
    );
    if (!blob) {
      setCameraError('Failed to encode instant photo. Please retry.');
      return;
    }
    if (blob.size > MAX_BYTES) {
      setCameraError('Captured image exceeds the 5 MB limit. Please retake.');
      return;
    }

    const timestamp = Date.now();
    const capturedFile = new File([blob], `econova-live-${timestamp}.jpg`, {
      type: 'image/jpeg',
    });

    const targetReplaceId = replaceTargetId;
    closeInstantCamera();

    setIsUploading(true);
    setProgressPct(35);
    setErrorMsg(null);

    try {
      setProgressPct(70);
      let uploaded: UploadedPhoto[];
      try {
        const res = await econovaApi.uploadPhotos([capturedFile], ['']);
        uploaded = res.photos;
      } catch (uploadErr) {
        if (typeof navigator !== 'undefined' && navigator.onLine) {
          throw uploadErr instanceof Error
            ? uploadErr
            : new Error('Unable to upload instant photo. Please check your sign-in session.');
        }
        // Offline fallback: store live captured compressed frame until connection resumes
        uploaded = [
          {
            id: `ph-live-${timestamp}`,
            url: dataUrl,
            uploadedAt: new Date(timestamp).toISOString(),
            sizeBytes: capturedFile.size,
            mimeType: 'image/jpeg',
          },
        ];
      }

      setProgressPct(100);
      if (targetReplaceId && uploaded[0]) {
        onChange(
          photos.map((p) =>
            p.id === targetReplaceId ? { ...uploaded[0], caption: p.caption } : p
          )
        );
      } else {
        onChange([...photos, ...uploaded].slice(0, maxPhotos));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save instant photo.');
    } finally {
      window.setTimeout(() => {
        setIsUploading(false);
        setProgressPct(0);
      }, 200);
    }
  };

  const handleCaptionChange = (id: string, caption: string) => {
    onChange(photos.map((p) => (p.id === id ? { ...p, caption } : p)));
  };

  const handleRemove = (id: string) => {
    onChange(photos.filter((p) => p.id !== id));
  };

  const accentBtn =
    accent === 'amber'
      ? 'bg-[#D97706] hover:bg-[#B45309] text-white'
      : 'bg-[#1B4332] hover:bg-[#2D6A4F] text-white';

  const accentIconBg =
    accent === 'amber'
      ? 'bg-[#FEF3C7] text-[#B45309] border-amber-200'
      : 'bg-[#D8F3DC] text-[#1B4332] border-emerald-200';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-[#0F172A]">{label}</span>
        <span className="font-mono text-[11px] text-[#475569] tabular-nums">
          {photos.length}/{maxPhotos} live captures
        </span>
      </div>

      {/* Instant Camera Only Control Bar */}
      <div className="rounded-xl border border-[#E2E8F0] bg-slate-50/70 p-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className={`p-2 rounded-xl border shrink-0 ${accentIconBg}`}>
              <Camera className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-semibold text-[#0F172A]">
                Take an instant photo for live verification
              </p>
              <p className="text-[11px] text-[#475569] mt-0.5">{helperText}</p>
            </div>
          </div>

          <button
            type="button"
            disabled={isUploading || photos.length >= maxPhotos}
            onClick={() => openInstantCamera(null)}
            className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0 transition-colors ${accentBtn}`}
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Take Instant Photo</span>
          </button>
        </div>

        {isUploading && (
          <div className="mt-3 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-[#475569]">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Saving instant photo...
              </span>
              <span className="font-mono tabular-nums">{progressPct}%</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
              <div
                className={`h-full transition-all duration-200 ${
                  accent === 'amber' ? 'bg-[#D97706]' : 'bg-[#1B4332]'
                }`}
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700"
        >
          <span className="inline-flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            {errorMsg}
          </span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Captured Thumbnails Grid */}
      {photos.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {photos.map((photo) => (
            <div
              key={photo.id}
              className="flex items-start gap-3 p-2.5 rounded-xl bg-white border border-[#E2E8F0]"
            >
              <button
                type="button"
                onClick={() => setLightboxPhoto(photo)}
                className="relative w-16 h-16 rounded-lg overflow-hidden border border-[#E2E8F0] shrink-0 group cursor-pointer"
                title="View full-size photo"
              >
                <img
                  src={photo.url}
                  alt={photo.caption || 'Instant verification photo'}
                  className="w-full h-full object-cover"
                />
                <span className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                  <Maximize2 className="w-3.5 h-3.5" />
                </span>
              </button>

              <div className="flex-1 min-w-0 space-y-1.5">
                <input
                  type="text"
                  value={photo.caption ?? ''}
                  onChange={(e) => handleCaptionChange(photo.id, e.target.value)}
                  placeholder="Optional caption (e.g., sealed trays)..."
                  maxLength={120}
                  className="w-full text-xs rounded-lg border border-[#E2E8F0] px-2.5 py-1.5 text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#1B4332]"
                />
                <div className="flex items-center justify-between gap-2 text-[11px] text-[#475569]">
                  <span className="font-mono tabular-nums truncate">
                    Live {formatCaptureTime(photo.uploadedAt)} · {Math.max(1, Math.round(photo.sizeBytes / 1024))} KB
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openInstantCamera(photo.id)}
                      className="inline-flex items-center gap-1 hover:text-[#0F172A] cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Retake</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemove(photo.id)}
                      className="inline-flex items-center gap-1 text-red-600 hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Remove</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Live Instant Camera Capture Modal */}
      {cameraOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Instant Camera Capture"
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={closeInstantCamera}
        >
          <div
            className="bg-white rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl border border-[#E2E8F0]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Camera className="w-4 h-4 text-[#1B4332]" />
                <span className="text-sm font-semibold text-[#0F172A]">
                  {replaceTargetId ? 'Retake Instant Photo' : 'Capture Instant Photo'}
                </span>
              </div>
              <button
                type="button"
                onClick={closeInstantCamera}
                aria-label="Close camera"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative bg-slate-950 aspect-[4/3] w-full flex items-center justify-center overflow-hidden">
              {cameraError ? (
                <div className="p-6 text-center space-y-3 text-white max-w-sm">
                  <AlertCircle className="w-8 h-8 text-amber-400 mx-auto" />
                  <p className="text-xs leading-relaxed text-slate-200">{cameraError}</p>
                  <button
                    type="button"
                    onClick={() => void startCameraStream(facingMode)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white text-slate-900 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Retry Camera</span>
                  </button>
                </div>
              ) : (
                <>
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                  {cameraStarting && (
                    <div className="absolute inset-0 bg-slate-950/70 flex flex-col items-center justify-center gap-2 text-white text-xs">
                      <Loader2 className="w-6 h-6 animate-spin" />
                      <span>Starting live camera...</span>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="px-4 py-3.5 bg-white border-t border-[#E2E8F0] flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() =>
                  setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
                }
                disabled={cameraStarting}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E8F0] text-xs font-medium text-[#0F172A] hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                <SwitchCamera className="w-4 h-4" />
                <span>Switch Camera</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={closeInstantCamera}
                  className="px-3 py-2 rounded-lg text-xs font-medium text-[#475569] hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={cameraStarting || Boolean(cameraError)}
                  onClick={() => void captureAndUploadFrame()}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${accentBtn}`}
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Capture Photo</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Full-Size Lightbox Modal */}
      {lightboxPhoto && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Photo preview"
          className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxPhoto(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl border border-[#E2E8F0]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-[#0F172A] truncate">
                {lightboxPhoto.caption || 'Instant Verification Photo'}
              </span>
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                aria-label="Close photo preview"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-slate-950 flex items-center justify-center max-h-[75vh]">
              <img
                src={lightboxPhoto.url}
                alt={lightboxPhoto.caption || 'Verification full preview'}
                className="max-h-[75vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
