import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Leaf,
  Printer,
  QrCode,
  RefreshCw,
  X,
} from 'lucide-react';
import { v42Api } from '../services/v42Api';
import {
  STORAGE_CLASS_RULES,
  type ExpressRescueSubmission,
  type StorageClass,
  type VenueStandee,
  type VenueType,
} from '../types/v42';

interface VenueStandeesTabProps {
  standees: VenueStandee[];
  submissions: ExpressRescueSubmission[];
  requireSignedIn: () => boolean;
  onRefresh: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

const VENUE_TYPES: VenueType[] = [
  'College Mess',
  'Hostel',
  'Restaurant',
  'Wedding Hall',
  'Catering Kitchen',
  'Community Hall',
];

export const VenueStandeesTab: React.FC<VenueStandeesTabProps> = ({
  standees,
  submissions,
  requireSignedIn,
  onRefresh,
  onNotice,
  onError,
}) => {
  const [form, setForm] = useState({
    venueName: '',
    venueType: 'College Mess' as VenueType,
    pickupAddress: '',
    neighborhood: 'Bhimavaram Central',
    managerName: '',
    managerPhone: '',
    defaultStorageClass: 'ambient' as StorageClass,
  });
  const [creating, setCreating] = useState(false);
  const [qrDataUrls, setQrDataUrls] = useState<Record<string, string>>({});
  const [printStandee, setPrintStandee] = useState<VenueStandee | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const buildUrl = (token: string) =>
    `${typeof window !== 'undefined' ? window.location.origin : ''}/express/${token}`;

  useEffect(() => {
    let active = true;
    Promise.all(
      standees.map(async (s) => {
        const url = buildUrl(s.qrToken);
        try {
          const dataUrl = await QRCode.toDataURL(url, {
            width: 320,
            margin: 2,
            color: { dark: '#146B45', light: '#FFFFFF' },
          });
          return [s.id, dataUrl] as const;
        } catch {
          return [s.id, ''] as const;
        }
      })
    ).then((pairs) => {
      if (!active) return;
      const map: Record<string, string> = {};
      for (const [id, img] of pairs) {
        if (img) map[id] = img;
      }
      setQrDataUrls(map);
    });
    return () => {
      active = false;
    };
  }, [standees]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSignedIn()) return;
    setCreating(true);
    try {
      await v42Api.createStandee(form);
      onNotice(`Printable QR standee generated for ${form.venueName}.`);
      setForm({
        venueName: '',
        venueType: 'College Mess',
        pickupAddress: '',
        neighborhood: 'Bhimavaram Central',
        managerName: '',
        managerPhone: '',
        defaultStorageClass: 'ambient',
      });
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not create QR standee.');
    } finally {
      setCreating(false);
    }
  };

  const handleCopy = async (s: VenueStandee) => {
    try {
      await navigator.clipboard.writeText(buildUrl(s.qrToken));
      setCopiedId(s.id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      onError('Copy blocked by browser clipboard permissions.');
    }
  };

  const openExpressPreview = (token: string) => {
    window.history.pushState({}, '', `/express/${token}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Standee Creation Form */}
        <form
          onSubmit={handleCreate}
          className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-5 space-y-3"
        >
          <div className="flex items-center gap-2">
            <QrCode className="w-5 h-5 text-[#146B45]" />
            <h3 className="font-display text-base font-bold">Generate Venue QR Standee</h3>
          </div>
          <p className="text-xs text-[#4B6054] dark:text-[#B6CBC0]">
            Admins generate printable QR standees for kitchens. Staff scan with zero login to list surplus food or organic waste in under 30 seconds.
          </p>
          <input
            required
            placeholder="Venue name (e.g., Block B Hostel Mess)"
            value={form.venueName}
            onChange={(e) => setForm({ ...form, venueName: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-[#D4E4D8] text-xs"
          />
          <select
            value={form.venueType}
            onChange={(e) => setForm({ ...form, venueType: e.target.value as VenueType })}
            className="w-full px-3 py-2 rounded-xl border border-[#D4E4D8] text-xs"
          >
            {VENUE_TYPES.map((vt) => (
              <option key={vt} value={vt}>
                {vt}
              </option>
            ))}
          </select>
          <textarea
            required
            rows={2}
            placeholder="Pre-filled pickup gate address"
            value={form.pickupAddress}
            onChange={(e) => setForm({ ...form, pickupAddress: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-[#D4E4D8] text-xs"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              required
              placeholder="Manager name"
              value={form.managerName}
              onChange={(e) => setForm({ ...form, managerName: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#D4E4D8] text-xs"
            />
            <input
              required
              placeholder="Manager phone"
              value={form.managerPhone}
              onChange={(e) => setForm({ ...form, managerPhone: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#D4E4D8] text-xs font-mono"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              placeholder="Neighborhood"
              value={form.neighborhood}
              onChange={(e) => setForm({ ...form, neighborhood: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#D4E4D8] text-xs"
            />
            <select
              value={form.defaultStorageClass}
              onChange={(e) => setForm({ ...form, defaultStorageClass: e.target.value as StorageClass })}
              className="px-3 py-2 rounded-xl border border-[#D4E4D8] text-xs"
            >
              {(Object.keys(STORAGE_CLASS_RULES) as StorageClass[]).map((sc) => (
                <option key={sc} value={sc}>
                  {STORAGE_CLASS_RULES[sc].label}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            disabled={creating}
            className="w-full py-2.5 rounded-xl bg-[#146B45] hover:bg-[#0F5234] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {creating ? 'Generating…' : 'Create Printable QR Standee'}
          </button>
        </form>

        {/* Active Venue Standees Grid */}
        <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4 content-start">
          {standees.length === 0 ? (
            <div className="sm:col-span-2 rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-8 text-center text-xs text-[#4B6054]">
              No venue QR standees created in this workspace yet. Generate one on the left or switch to Sandbox Demo to preview pre-seeded mess &amp; wedding hall standees.
            </div>
          ) : (
            standees.map((s) => (
              <div
                key={s.id}
                className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex items-start gap-3">
                  {qrDataUrls[s.id] ? (
                    <img
                      src={qrDataUrls[s.id]}
                      alt={`QR code for ${s.venueName}`}
                      className="w-24 h-24 rounded-xl border border-[#D4E4D8] shrink-0 bg-white"
                    />
                  ) : (
                    <div className="w-24 h-24 rounded-xl bg-[#F2F8F3] shrink-0" />
                  )}
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-[10px] font-semibold text-[#146B45] dark:text-[#A8D96C]">
                      {s.venueType} · {s.active ? 'Active' : 'Paused'}
                    </p>
                    <h4 className="font-display font-bold text-sm leading-tight truncate">
                      {s.venueName}
                    </h4>
                    <p className="text-[11px] text-[#4B6054] dark:text-[#B6CBC0] line-clamp-2">
                      {s.pickupAddress}
                    </p>
                    <p className="text-[11px] text-[#4B6054] dark:text-[#B6CBC0] tabular-nums">
                      {s.managerName} ({s.managerPhoneMasked}) · {s.submissionsCount} scan(s)
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-2 border-t border-[#D4E4D8] dark:border-[#274035]">
                  <button
                    type="button"
                    onClick={() => setPrintStandee(s)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#146B45] text-white text-[11px] font-semibold cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print Standee</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openExpressPreview(s.qrToken)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#20A66A] text-white text-[11px] font-semibold cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Test Scan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopy(s)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D4E4D8] text-[11px] font-semibold cursor-pointer"
                  >
                    {copiedId === s.id ? <CheckCircle2 className="w-3.5 h-3.5 text-[#20A66A]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedId === s.id ? 'Copied' : 'Link'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!requireSignedIn()) return;
                      v42Api
                        .updateStandee(s.id, { active: !s.active })
                        .then(() => {
                          onNotice(`${s.venueName} standee ${s.active ? 'paused' : 'activated'}.`);
                          return onRefresh();
                        })
                        .catch((err) => onError(err instanceof Error ? err.message : 'Update failed.'));
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-[#D4E4D8] text-[11px] font-semibold cursor-pointer"
                  >
                    {s.active ? 'Pause' : 'Resume'}
                  </button>
                  <button
                    type="button"
                    title="Regenerate QR Token"
                    onClick={() => {
                      if (!requireSignedIn()) return;
                      v42Api
                        .updateStandee(s.id, { regenerateToken: true })
                        .then(() => {
                          onNotice(`Regenerated QR token for ${s.venueName}; old printouts invalidated.`);
                          return onRefresh();
                        })
                        .catch((err) => onError(err instanceof Error ? err.message : 'Could not regenerate.'));
                    }}
                    className="p-1.5 rounded-lg border border-[#D4E4D8] cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Recent Express Submissions */}
      <div className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-5 space-y-3 overflow-x-auto">
        <h3 className="font-display text-base font-bold">
          Recent Express Rescue Submissions ({submissions.length})
        </h3>
        {submissions.length === 0 ? (
          <p className="text-xs text-[#4B6054]">
            No zero-login QR submissions yet. Click &ldquo;Test Scan&rdquo; on any venue card to run the sub-30-second flow.
          </p>
        ) : (
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#D4E4D8] text-[#4B6054]">
                <th className="py-2 pr-3">ID</th>
                <th className="py-2 pr-3">Venue</th>
                <th className="py-2 pr-3">Item</th>
                <th className="py-2 pr-3">Pathway</th>
                <th className="py-2 pr-3">Storage Class</th>
                <th className="py-2 pr-3">OTP Status</th>
                <th className="py-2">Batch</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D4E4D8]/60 tabular-nums">
              {submissions.map((sub) => (
                <tr key={sub.id}>
                  <td className="py-2 pr-3 font-mono">{sub.id}</td>
                  <td className="py-2 pr-3 font-medium">{sub.venueName}</td>
                  <td className="py-2 pr-3">{sub.title}</td>
                  <td className="py-2 pr-3">
                    {sub.pathway === 'biogas_compost' ? 'Biogas' : 'Human Rescue'}
                  </td>
                  <td className="py-2 pr-3">{STORAGE_CLASS_RULES[sub.storageClass].label}</td>
                  <td className="py-2 pr-3 font-semibold">{sub.otpStatus}</td>
                  <td className="py-2 font-mono text-[#146B45] dark:text-[#A8D96C]">
                    {sub.batchId || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Printable A4 / A5 Standee Poster Modal */}
      {printStandee && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setPrintStandee(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white text-[#202B25] overflow-hidden shadow-2xl border-2 border-[#146B45]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#146B45] text-white px-6 py-5 flex items-start justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 font-display text-lg font-bold">
                  <Leaf className="w-5 h-5 text-[#A8D96C]" />
                  <span>ECONOVA Express Rescue</span>
                </div>
                <p className="text-xs text-[#A8D96C] mt-0.5">{printStandee.venueType} Standee</p>
              </div>
              <button
                type="button"
                onClick={() => setPrintStandee(null)}
                className="no-print p-1.5 rounded-lg bg-white/15 cursor-pointer"
                aria-label="Close printable standee"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 text-center space-y-4">
              <h3 className="font-display text-xl font-bold">{printStandee.venueName}</h3>
              {qrDataUrls[printStandee.id] && (
                <img
                  src={qrDataUrls[printStandee.id]}
                  alt={`Printable QR standee for ${printStandee.venueName}`}
                  className="w-56 h-56 mx-auto rounded-2xl border-2 border-[#146B45]/20 p-2 bg-white"
                />
              )}
              <div className="text-xs text-[#4B6054] space-y-1">
                <p className="font-semibold text-[#202B25]">Scan to list surplus food or organic waste in 30 seconds</p>
                <p>1. Scan QR · 2. Pick storage duration &amp; snap quick photo · 3. Enter manager OTP</p>
                <p className="pt-1 text-[11px]">
                  Pickup Gate: {printStandee.pickupAddress} · Manager: {printStandee.managerName} ({printStandee.managerPhoneMasked})
                </p>
              </div>
              <div className="no-print flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[#146B45] text-white text-xs font-bold cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Print Standee</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintStandee(null)}
                  className="px-4 py-2.5 rounded-xl border border-[#D4E4D8] text-xs font-semibold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
