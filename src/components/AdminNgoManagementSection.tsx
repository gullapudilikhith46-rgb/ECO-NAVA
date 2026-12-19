import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  History,
  Loader2,
  PackageCheck,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { econovaApi } from '../services/api.ts';
import type {
  NgoActivityLog,
  NgoDiscrepancyRecord,
  NgoDocument,
  NgoDonationRequest,
  NgoPickupRecord,
  NgoProfile,
  NgoVerificationStatus,
} from '../types/econova.ts';

type AdminNgoTab = 'orgs' | 'requests' | 'discrepancies' | 'logs';

type AdminNgoEntry = NgoProfile & { documents: NgoDocument[] };

const STATUS_BADGE: Record<NgoVerificationStatus, string> = {
  'Pending verification': 'bg-amber-50 text-amber-800 border-amber-200',
  'Under review': 'bg-sky-50 text-sky-800 border-sky-200',
  Verified: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Rejected: 'bg-red-50 text-red-800 border-red-200',
  Suspended: 'bg-stone-100 text-stone-800 border-stone-300',
};

const REQUEST_BADGE: Record<NgoDonationRequest['status'], string> = {
  Pending: 'bg-amber-50 text-amber-800 border-amber-200',
  Approved: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  'Partially Approved': 'bg-sky-50 text-sky-800 border-sky-200',
  Rejected: 'bg-red-50 text-red-800 border-red-200',
  Cancelled: 'bg-stone-100 text-stone-600 border-stone-200',
};

function isSafePreviewUrl(url: string): boolean {
  return (
    url.startsWith('/api/uploads/') ||
    /^data:(image\/(jpeg|png|webp)|application\/pdf);base64,/i.test(url)
  );
}

export const AdminNgoManagementSection: React.FC = () => {
  const [tab, setTab] = useState<AdminNgoTab>('orgs');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [ngos, setNgos] = useState<AdminNgoEntry[]>([]);
  const [requests, setRequests] = useState<NgoDonationRequest[]>([]);
  const [pickups, setPickups] = useState<NgoPickupRecord[]>([]);
  const [discrepancies, setDiscrepancies] = useState<NgoDiscrepancyRecord[]>([]);
  const [logs, setLogs] = useState<NgoActivityLog[]>([]);

  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedNgo, setSelectedNgo] = useState<AdminNgoEntry | null>(null);
  const [reasonDraft, setReasonDraft] = useState<string>('');
  const [reasonTarget, setReasonTarget] = useState<{
    ngoId: string;
    orgName: string;
    status: 'Rejected' | 'Suspended';
  } | null>(null);

  const [partialInputs, setPartialInputs] = useState<Record<string, string>>({});
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [discEdits, setDiscEdits] = useState<
    Record<string, { status: NgoDiscrepancyRecord['status']; adminNote: string }>
  >({});

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await econovaApi.admin.ngos.list();
      setNgos(data.ngos);
      setRequests(data.requests);
      setPickups(data.pickups);
      setDiscrepancies(data.discrepancies);
      setLogs(data.activityLogs);

      const nextDisc: typeof discEdits = {};
      data.discrepancies.forEach((d) => {
        nextDisc[d.id] = { status: d.status, adminNote: d.adminNote ?? '' };
      });
      setDiscEdits(nextDisc);

      if (selectedNgo) {
        const refreshed = data.ngos.find((n) => n.id === selectedNgo.id) ?? null;
        setSelectedNgo(refreshed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load NGO management data.');
    } finally {
      setLoading(false);
    }
  }, [selectedNgo]);

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleStatusChange = async (
    ngoId: string,
    status: NgoVerificationStatus,
    reason?: string
  ) => {
    setBusyId(ngoId);
    setError(null);
    setNotice(null);
    try {
      const res = await econovaApi.admin.ngos.updateStatus(ngoId, status, reason);
      setNgos((prev) =>
        prev.map((n) => (n.id === ngoId ? { ...n, ...res.ngo } : n))
      );
      if (selectedNgo?.id === ngoId) {
        setSelectedNgo((prev) => (prev ? { ...prev, ...res.ngo } : null));
      }
      setNotice(`Updated "${res.ngo.organizationName}" status to ${status}.`);
      setReasonTarget(null);
      setReasonDraft('');
      void loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update NGO verification status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReviewRequest = async (
    reqItem: NgoDonationRequest,
    decision: 'approve' | 'partial' | 'reject'
  ) => {
    setBusyId(reqItem.id);
    setError(null);
    setNotice(null);
    try {
      const approvedMeals =
        decision === 'partial' ? Number(partialInputs[reqItem.id]) : undefined;
      if (
        decision === 'partial' &&
        (!Number.isInteger(approvedMeals) ||
          (approvedMeals ?? 0) < 1 ||
          (approvedMeals ?? 0) > reqItem.requestedMeals)
      ) {
        setError(
          `Enter a valid partial meal count between 1 and ${reqItem.requestedMeals}.`
        );
        setBusyId(null);
        return;
      }
      const res = await econovaApi.ngo.reviewRequest(reqItem.id, {
        decision,
        approvedMeals,
        reviewNote: reviewNotes[reqItem.id]?.trim() || undefined,
      });
      setNotice(
        decision === 'reject'
          ? `Rejected request ${reqItem.id}.`
          : `Approved ${res.request.approvedMeals} meals for ${reqItem.ngoName}${
              res.pickup ? ` · Pickup ${res.pickup.pickupRef} (OTP ${res.pickup.handoverOtp})` : ''
            }.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to review donation request.');
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateDiscrepancy = async (id: string) => {
    const edit = discEdits[id];
    if (!edit) return;
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      await econovaApi.admin.ngos.updateDiscrepancy(id, edit.status, edit.adminNote);
      setNotice(`Discrepancy ${id} updated to ${edit.status}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update discrepancy.');
    } finally {
      setBusyId(null);
    }
  };

  const handleExportCsv = async () => {
    setError(null);
    try {
      await econovaApi.admin.ngos.downloadCsv();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export NGO registry CSV.');
    }
  };

  const filteredNgos =
    statusFilter === 'all'
      ? ngos
      : ngos.filter((n) => n.verificationStatus === statusFilter);

  const pendingCount = ngos.filter(
    (n) =>
      n.verificationStatus === 'Pending verification' ||
      n.verificationStatus === 'Under review'
  ).length;
  const verifiedCount = ngos.filter((n) => n.verificationStatus === 'Verified').length;
  const openDiscrepancies = discrepancies.filter((d) => d.status !== 'Resolved').length;
  const pendingRequests = requests.filter((r) => r.status === 'Pending').length;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white p-5">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-stone-900">
            <Building2 className="h-5 w-5 text-[#1B4332]" />
            NGO Receiver Verification &amp; Oversight
          </h2>
          <p className="mt-0.5 text-xs text-stone-600">
            Verify organization credentials, review donation requests and partial approvals, resolve handover discrepancies, and audit activity.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleExportCsv()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B4332] px-3 py-2 text-xs font-medium text-white hover:bg-[#2D6A4F] cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Export NGOs CSV
          </button>
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-medium text-stone-500">Registered NGOs</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-stone-900">{ngos.length}</p>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4">
          <p className="text-xs font-medium text-amber-800">Pending Review</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-amber-900">{pendingCount}</p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
          <p className="text-xs font-medium text-emerald-800">Verified NGOs</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[#1B4332]">{verifiedCount}</p>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-medium text-stone-500">Open Discrepancies</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[#D97706]">{openDiscrepancies}</p>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#1B4332]" />
          <span>{notice}</span>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2 border-b border-stone-200 pb-3">
        {(
          [
            { id: 'orgs', label: `Organizations (${ngos.length})`, icon: Building2 },
            { id: 'requests', label: `Requests (${pendingRequests} pending)`, icon: PackageCheck },
            { id: 'discrepancies', label: `Pickups & Discrepancies (${openDiscrepancies})`, icon: AlertTriangle },
            { id: 'logs', label: `Activity Audit (${logs.length})`, icon: History },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? 'border-[#1B4332] bg-[#1B4332] text-white'
                  : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {loading && ngos.length === 0 ? (
        <div className="flex items-center justify-center rounded-xl border border-stone-200 bg-white py-12 text-sm text-stone-500">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#1B4332]" />
          Loading NGO verification queue...
        </div>
      ) : tab === 'orgs' ? (
        <section className="rounded-xl border border-stone-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-stone-900">NGO Applications &amp; Directory</h3>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="all">All statuses</option>
              <option value="Pending verification">Pending verification</option>
              <option value="Under review">Under review</option>
              <option value="Verified">Verified</option>
              <option value="Rejected">Rejected</option>
              <option value="Suspended">Suspended</option>
            </select>
          </div>

          {filteredNgos.length === 0 ? (
            <p className="py-8 text-center text-sm text-stone-500">
              No NGOs registered under this filter yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-stone-200 uppercase text-stone-500">
                    <th className="py-2 pr-3">Organization</th>
                    <th className="py-2 pr-3">Contact &amp; Area</th>
                    <th className="py-2 pr-3">Docs</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {filteredNgos.map((n) => (
                    <tr key={n.id}>
                      <td className="py-3 pr-3 align-top">
                        <p className="font-semibold text-stone-900">{n.organizationName}</p>
                        <p className="font-mono text-[11px] text-stone-500">{n.registrationNumber}</p>
                        <p className="text-[11px] text-stone-500">
                          {n.organizationType} · {n.dailyMealCapacity} meals/day · {n.profileCompletionPct}% profile
                        </p>
                      </td>
                      <td className="py-3 pr-3 align-top text-stone-700">
                        <p>{n.contactPerson}</p>
                        <p className="text-stone-500">{n.officialEmail}</p>
                        <p className="text-stone-500">{n.city}, {n.state}</p>
                      </td>
                      <td className="py-3 pr-3 align-top">
                        <button
                          type="button"
                          onClick={() => setSelectedNgo(n)}
                          className="inline-flex items-center gap-1 rounded border border-stone-300 bg-stone-50 px-2 py-1 text-[11px] font-medium text-stone-800 hover:bg-stone-100 cursor-pointer"
                        >
                          <FileText className="h-3 w-3" />
                          {n.documents.length} file{n.documents.length === 1 ? '' : 's'}
                        </button>
                      </td>
                      <td className="py-3 pr-3 align-top">
                        <span
                          className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                            STATUS_BADGE[n.verificationStatus]
                          }`}
                        >
                          {n.verificationStatus}
                        </span>
                        {n.rejectionReason && (
                          <p className="mt-1 max-w-[180px] text-[11px] text-red-700">
                            {n.rejectionReason}
                          </p>
                        )}
                      </td>
                      <td className="py-3 text-right align-top">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {n.verificationStatus !== 'Verified' && (
                            <button
                              type="button"
                              disabled={busyId === n.id}
                              onClick={() => void handleStatusChange(n.id, 'Verified')}
                              className="inline-flex items-center gap-1 rounded-md bg-[#1B4332] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#2D6A4F] disabled:opacity-50 cursor-pointer"
                            >
                              <ShieldCheck className="h-3 w-3" />
                              Verify
                            </button>
                          )}
                          {n.verificationStatus === 'Pending verification' && (
                            <button
                              type="button"
                              disabled={busyId === n.id}
                              onClick={() => void handleStatusChange(n.id, 'Under review')}
                              className="rounded-md border border-sky-200 bg-sky-50 px-2 py-1 text-[11px] font-medium text-sky-800 hover:bg-sky-100 cursor-pointer"
                            >
                              Review
                            </button>
                          )}
                          {n.verificationStatus !== 'Rejected' && n.verificationStatus !== 'Verified' && (
                            <button
                              type="button"
                              disabled={busyId === n.id}
                              onClick={() =>
                                setReasonTarget({
                                  ngoId: n.id,
                                  orgName: n.organizationName,
                                  status: 'Rejected',
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-medium text-red-700 hover:bg-red-100 cursor-pointer"
                            >
                              <XCircle className="h-3 w-3" />
                              Reject
                            </button>
                          )}
                          {n.verificationStatus === 'Verified' && (
                            <button
                              type="button"
                              disabled={busyId === n.id}
                              onClick={() =>
                                setReasonTarget({
                                  ngoId: n.id,
                                  orgName: n.organizationName,
                                  status: 'Suspended',
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900 hover:bg-amber-100 cursor-pointer"
                            >
                              <ShieldAlert className="h-3 w-3" />
                              Suspend
                            </button>
                          )}
                          {n.verificationStatus === 'Suspended' && (
                            <button
                              type="button"
                              disabled={busyId === n.id}
                              onClick={() => void handleStatusChange(n.id, 'Verified')}
                              className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                            >
                              Restore
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : tab === 'requests' ? (
        <section className="space-y-3 rounded-xl border border-stone-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-stone-900">
            Donation Requests &amp; Partial Approval Queue ({requests.length})
          </h3>
          {requests.length === 0 ? (
            <p className="py-8 text-center text-sm text-stone-500">No NGO donation requests yet.</p>
          ) : (
            requests.map((r) => (
              <div
                key={r.id}
                className="rounded-xl border border-stone-200 bg-stone-50/50 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-stone-900">{r.id}</span>
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                          REQUEST_BADGE[r.status]
                        }`}
                      >
                        {r.status}
                      </span>
                      {r.safetyFlagged && (
                        <span className="rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900">
                          Safety Flagged
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-sm font-semibold text-stone-900">
                      {r.listingTitle} <span className="font-normal text-stone-500">({r.donorName})</span>
                    </p>
                    <p className="text-xs text-stone-600">
                      Requested by <strong>{r.ngoName}</strong> ·{' '}
                      <span className="tabular-nums font-medium">{r.requestedMeals} meals</span>
                      {r.approvedMeals !== undefined ? ` (Approved: ${r.approvedMeals})` : ''} · Pickup:{' '}
                      {r.requiredPickupDate} · {r.preferredPickupTime} ({r.pickupMethod})
                    </p>
                    {r.safetyFlags.length > 0 && (
                      <ul className="mt-1 list-disc pl-4 text-[11px] text-amber-800">
                        {r.safetyFlags.map((flag) => (
                          <li key={flag}>{flag}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                {r.status === 'Pending' && (
                  <div className="flex flex-wrap items-end gap-2 border-t border-stone-200 pt-3">
                    <label className="text-[11px] text-stone-600">
                      Partial meals (1–{r.requestedMeals})
                      <input
                        type="number"
                        min={1}
                        max={r.requestedMeals}
                        placeholder={String(Math.max(1, Math.floor(r.requestedMeals / 2)))}
                        value={partialInputs[r.id] ?? ''}
                        onChange={(e) =>
                          setPartialInputs((p) => ({ ...p, [r.id]: e.target.value }))
                        }
                        className="mt-0.5 block w-28 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                      />
                    </label>
                    <label className="flex-1 min-w-[180px] text-[11px] text-stone-600">
                      Coordinator note
                      <input
                        type="text"
                        placeholder="Optional note or rejection reason..."
                        value={reviewNotes[r.id] ?? ''}
                        onChange={(e) =>
                          setReviewNotes((p) => ({ ...p, [r.id]: e.target.value }))
                        }
                        className="mt-0.5 block w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={busyId === r.id}
                      onClick={() => void handleReviewRequest(r, 'approve')}
                      className="rounded-lg bg-[#1B4332] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2D6A4F] disabled:opacity-50 cursor-pointer"
                    >
                      Approve Full ({r.requestedMeals})
                    </button>
                    <button
                      type="button"
                      disabled={busyId === r.id}
                      onClick={() => void handleReviewRequest(r, 'partial')}
                      className="rounded-lg border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-50 cursor-pointer"
                    >
                      Partial Approve
                    </button>
                    <button
                      type="button"
                      disabled={busyId === r.id}
                      onClick={() => void handleReviewRequest(r, 'reject')}
                      className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50 cursor-pointer"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </section>
      ) : tab === 'discrepancies' ? (
        <div className="space-y-4">
          <section className="rounded-xl border border-stone-200 bg-white p-5 space-y-3">
            <h3 className="text-sm font-semibold text-stone-900">
              Reported Discrepancies &amp; Safety Issues ({discrepancies.length})
            </h3>
            {discrepancies.length === 0 ? (
              <p className="py-6 text-center text-sm text-stone-500">
                No discrepancies reported across NGO handovers.
              </p>
            ) : (
              discrepancies.map((d) => {
                const edit = discEdits[d.id] ?? { status: d.status, adminNote: d.adminNote ?? '' };
                return (
                  <div
                    key={d.id}
                    className="rounded-xl border border-amber-200 bg-amber-50/30 p-4 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-stone-900">{d.id}</span>
                        <span className="rounded border border-amber-300 bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                          {d.type}
                        </span>
                        <span className="text-xs font-medium text-stone-700">{d.ngoName}</span>
                      </div>
                      <span className="text-xs tabular-nums text-stone-600">
                        Expected {d.expectedMeals} · Actual {d.actualMeals}
                      </span>
                    </div>
                    <p className="text-xs text-stone-800">{d.description}</p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <select
                        value={edit.status}
                        onChange={(e) =>
                          setDiscEdits((p) => ({
                            ...p,
                            [d.id]: {
                              ...edit,
                              status: e.target.value as NgoDiscrepancyRecord['status'],
                            },
                          }))
                        }
                        className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="Open">Open</option>
                        <option value="Under Investigation">Under Investigation</option>
                        <option value="Resolved">Resolved</option>
                      </select>
                      <input
                        type="text"
                        placeholder="Admin investigation note..."
                        value={edit.adminNote}
                        onChange={(e) =>
                          setDiscEdits((p) => ({
                            ...p,
                            [d.id]: { ...edit, adminNote: e.target.value },
                          }))
                        }
                        className="flex-1 min-w-[200px] rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        disabled={busyId === d.id}
                        onClick={() => void handleUpdateDiscrepancy(d.id)}
                        className="rounded-lg bg-[#1B4332] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#2D6A4F] cursor-pointer"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </section>

          <section className="rounded-xl border border-stone-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-stone-900">
              All NGO Pickups ({pickups.length})
            </h3>
            {pickups.length === 0 ? (
              <p className="mt-3 text-sm text-stone-500">No pickups scheduled yet.</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-stone-200 uppercase text-stone-500">
                      <th className="py-2 pr-3">Ref</th>
                      <th className="py-2 pr-3">NGO / Donor</th>
                      <th className="py-2 pr-3">Meals</th>
                      <th className="py-2 pr-3">Schedule</th>
                      <th className="py-2 pr-3">OTP</th>
                      <th className="py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {pickups.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2.5 pr-3 font-mono font-semibold text-stone-900">
                          {p.pickupRef}
                        </td>
                        <td className="py-2.5 pr-3">
                          <p className="font-medium text-stone-900">{p.ngoName}</p>
                          <p className="text-stone-500">{p.donorName}</p>
                        </td>
                        <td className="py-2.5 pr-3 tabular-nums">{p.expectedMeals}</td>
                        <td className="py-2.5 pr-3 text-stone-600">
                          {p.scheduledDate} · {p.scheduledTime}
                        </td>
                        <td className="py-2.5 pr-3 font-mono font-semibold text-[#1B4332]">
                          {p.handoverOtp}
                        </td>
                        <td className="py-2.5 font-medium text-stone-800">{p.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : (
        <section className="rounded-xl border border-stone-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-stone-900">
            NGO Portal Activity Audit Log ({logs.length})
          </h3>
          {logs.length === 0 ? (
            <p className="mt-3 text-sm text-stone-500">No NGO activity logged yet.</p>
          ) : (
            <div className="mt-3 space-y-2 max-h-[480px] overflow-y-auto pr-1">
              {logs.map((l) => (
                <div
                  key={l.id}
                  className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-stone-200 bg-stone-50/60 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-mono font-semibold text-[#1B4332]">{l.action}</span>
                    <span className="mx-1.5 text-stone-400">·</span>
                    <span className="font-medium text-stone-900">{l.actorName}</span>
                    <p className="mt-0.5 text-stone-600">{l.note}</p>
                  </div>
                  <span className="font-mono text-[11px] text-stone-500">
                    {new Date(l.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Mandatory Reason Modal (Reject / Suspend) */}
      {reasonTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={() => setReasonTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-5 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-stone-900">
                {reasonTarget.status === 'Rejected' ? 'Reject NGO Application' : 'Suspend Verified NGO'}
              </h3>
              <button
                type="button"
                onClick={() => setReasonTarget(null)}
                className="rounded-lg p-1 text-stone-500 hover:bg-stone-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-stone-600">
              Provide a mandatory reason for setting <strong>{reasonTarget.orgName}</strong> to{' '}
              <strong>{reasonTarget.status}</strong>. This reason will be shared in the NGO&apos;s verification banner and notification feed.
            </p>
            <textarea
              rows={3}
              required
              value={reasonDraft}
              onChange={(e) => setReasonDraft(e.target.value)}
              placeholder="e.g., Registration certificate unreadable or expired..."
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReasonTarget(null)}
                className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!reasonDraft.trim() || busyId === reasonTarget.ngoId}
                onClick={() =>
                  void handleStatusChange(
                    reasonTarget.ngoId,
                    reasonTarget.status,
                    reasonDraft.trim()
                  )
                }
                className="rounded-lg bg-red-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50 cursor-pointer"
              >
                Confirm {reasonTarget.status}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Documents & Profile Inspection Modal */}
      {selectedNgo && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={() => setSelectedNgo(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-2xl border border-stone-200 bg-white p-5 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 border-b border-stone-200 pb-3">
              <div>
                <h3 className="text-base font-semibold text-stone-900">
                  {selectedNgo.organizationName}
                </h3>
                <p className="font-mono text-xs text-stone-500">
                  {selectedNgo.registrationNumber} · {selectedNgo.verificationStatus}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedNgo(null)}
                className="rounded-lg p-1 text-stone-500 hover:bg-stone-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs text-stone-700">
              <p><strong>Contact:</strong> {selectedNgo.contactPerson}</p>
              <p><strong>Representative:</strong> {selectedNgo.authorizedRepresentative}</p>
              <p><strong>Phone:</strong> {selectedNgo.phone}</p>
              <p><strong>Email:</strong> {selectedNgo.officialEmail}</p>
              <p className="sm:col-span-2">
                <strong>Address:</strong> {selectedNgo.address}, {selectedNgo.city},{' '}
                {selectedNgo.district}, {selectedNgo.state} - {selectedNgo.postalCode}
              </p>
              <p><strong>Storage:</strong> {selectedNgo.storageFacilities || 'Not specified'}</p>
              <p><strong>Transport:</strong> {selectedNgo.transportationFacilities || 'Not specified'}</p>
            </div>

            <div className="space-y-2 border-t border-stone-200 pt-3">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                Verification Documents ({selectedNgo.documents.length})
              </h4>
              {selectedNgo.documents.length === 0 ? (
                <p className="text-xs text-stone-500">No verification documents uploaded yet.</p>
              ) : (
                <div className="space-y-2">
                  {selectedNgo.documents.map((doc) => (
                    <div
                      key={doc.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-200 bg-stone-50 p-3 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-stone-900">{doc.fileName}</p>
                        <p className="text-stone-500">
                          {doc.type} · {Math.max(1, Math.round(doc.sizeBytes / 1024))} KB · {doc.status}
                        </p>
                      </div>
                      {isSafePreviewUrl(doc.url) && (
                        <a
                          href={doc.url}
                          download={doc.fileName}
                          className="inline-flex items-center gap-1 rounded-md border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-medium text-stone-800 hover:bg-stone-100"
                        >
                          <ExternalLink className="h-3 w-3" />
                          Download / View
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
