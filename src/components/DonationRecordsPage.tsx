import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  FileText,
  Flame,
  History,
  Leaf,
  Printer,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useAnimatedCounter } from '../hooks/useAnimatedCounter';
import { econovaApi } from '../services/api';
import { AuditLogEntry, DonationRecord, PathwayLabel } from '../types/econova';
import { exportRecordsToCsv } from '../utils/safetyAndPriority';
import { AdminUsersPanel } from './auth/AdminUsersPanel';

interface DonationRecordsPageProps {
  records: DonationRecord[];
  auditLogs?: AuditLogEntry[];
  onSeedCloudDemo?: () => Promise<number>;
}

export const DonationRecordsPage: React.FC<DonationRecordsPageProps> = ({
  records,
  auditLogs = [],
  onSeedCloudDemo,
}) => {
  const { user, firebaseUser } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [pathwayFilter, setPathwayFilter] = useState<PathwayLabel | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'Delivered' | 'Biogas Verified'>('all');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [selectedRecord, setSelectedRecord] = useState<DonationRecord | null>(null);
  const [cloudSeedMsg, setCloudSeedMsg] = useState<string | null>(null);
  const [seedingCloud, setSeedingCloud] = useState(false);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((rec) => {
      if (pathwayFilter !== 'all' && rec.pathway !== pathwayFilter) return false;
      if (statusFilter !== 'all' && rec.status !== statusFilter) return false;
      if (dateFilter && rec.date !== dateFilter) return false;
      if (
        q &&
        !rec.itemOrWasteType.toLowerCase().includes(q) &&
        !rec.donorOrGenerator.toLowerCase().includes(q) &&
        !rec.recipientOrFacility.toLowerCase().includes(q) &&
        !rec.id.toLowerCase().includes(q) &&
        !rec.date.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [records, searchQuery, pathwayFilter, statusFilter, dateFilter]);

  const totalMealsFiltered = useAnimatedCounter(
    filteredRecords.reduce((s, r) => s + r.mealsCount, 0)
  );
  const totalWasteFiltered = useAnimatedCounter(
    filteredRecords.reduce((s, r) => s + r.wasteKg, 0)
  );
  const totalRecordsCount = useAnimatedCounter(filteredRecords.length);

  const handleExportCsv = async () => {
    try {
      await econovaApi.downloadRecordsCsv({
        pathway: pathwayFilter,
        status: statusFilter,
        date: dateFilter,
        q: searchQuery,
      });
    } catch {
      const rows = filteredRecords.map((r) => ({
        date: r.date,
        id: r.id,
        pathway: r.pathway,
        itemOrWasteType: r.itemOrWasteType,
        quantity: r.quantityLabel,
        donorOrGenerator: r.donorOrGenerator,
        recipientOrFacility: r.recipientOrFacility,
        status: r.status,
      }));

      exportRecordsToCsv(
        rows,
        [
          { key: 'date', label: 'Date' },
          { key: 'id', label: 'Record ID' },
          { key: 'pathway', label: 'Pathway' },
          { key: 'itemOrWasteType', label: 'Item/Waste Type' },
          { key: 'quantity', label: 'Quantity' },
          { key: 'donorOrGenerator', label: 'Donor/Generator' },
          { key: 'recipientOrFacility', label: 'Recipient/Facility' },
          { key: 'status', label: 'Status' },
        ],
        'econova-records-export.csv'
      );
    }
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#E2E8F0] pb-6">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-[#2D6A4F]">
            Unified Audit Ledger · Pathway 1 &amp; Pathway 2 Traceability
          </p>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#0F172A]">
            Digital Donation &amp; Biogas Records
          </h1>
          <p className="text-sm text-[#475569] max-w-2xl">
            Searchable compliance history covering every completed surplus food delivery and
            verified biogas yield batch. Export filtered records directly to CSV.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start md:self-auto shrink-0 no-print">
          {user?.role === 'admin' && firebaseUser && onSeedCloudDemo && (
            <button
              type="button"
              disabled={seedingCloud}
              onClick={async () => {
                setSeedingCloud(true);
                setCloudSeedMsg(null);
                try {
                  const n = await onSeedCloudDemo();
                  setCloudSeedMsg(
                    n > 0
                      ? `Synced ${n} baseline EcoNova documents to Cloud Firestore.`
                      : 'Cloud Firestore already contains your baseline records.'
                  );
                } catch (err) {
                  setCloudSeedMsg(
                    err instanceof Error ? err.message : 'Cloud seed sync unavailable.'
                  );
                } finally {
                  setSeedingCloud(false);
                }
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-[#2D6A4F]/40 bg-[#D8F3DC]/40 hover:bg-[#D8F3DC] text-[#1B4332] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              <Database className="w-3.5 h-3.5" />
              <span>{seedingCloud ? 'Syncing Cloud...' : 'Seed Cloud Demo'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-[#0F172A] text-sm font-medium transition-colors whitespace-nowrap cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Print / PDF Summary</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredRecords.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] disabled:bg-slate-200 disabled:text-slate-500 text-white text-sm font-medium transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Export to CSV ({filteredRecords.length})</span>
          </button>
        </div>
      </div>

      {cloudSeedMsg && (
        <div className="rounded-xl bg-[#D8F3DC]/70 border border-[#2D6A4F]/30 px-4 py-3 text-xs font-medium text-[#1B4332] flex items-center justify-between gap-2">
          <span>{cloudSeedMsg}</span>
          <button
            type="button"
            onClick={() => setCloudSeedMsg(null)}
            className="underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-1 shadow-xs">
          <p className="text-xs font-medium text-[#475569]">Matching Records</p>
          <p className="font-mono text-2xl font-semibold text-[#0F172A] tabular-nums">
            {totalRecordsCount}
          </p>
          <p className="text-xs text-[#475569]">Included in current CSV export</p>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-1 shadow-xs">
          <p className="text-xs font-medium text-[#475569]">Meals Logged (Pathway 1)</p>
          <p className="font-mono text-2xl font-semibold text-[#1B4332] tabular-nums">
            {totalMealsFiltered.toLocaleString()} meals
          </p>
          <p className="text-xs text-[#475569]">Verified NGO &amp; kitchen deliveries</p>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-1 shadow-xs">
          <p className="text-xs font-medium text-[#475569]">Organics Verified (Pathway 2)</p>
          <p className="font-mono text-2xl font-semibold text-[#B45309] tabular-nums">
            {totalWasteFiltered.toLocaleString()} kg
          </p>
          <p className="text-xs text-[#475569]">Metered biogas digester batches</p>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white border border-[#E2E8F0] rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-xs">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by ID, item/waste type, donor, or facility..."
            className="w-full pl-10 pr-3.5 py-2 rounded-xl border border-[#E2E8F0] text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Filter records by pathway"
            value={pathwayFilter}
            onChange={(e) => setPathwayFilter(e.target.value as PathwayLabel | 'all')}
            className="text-xs font-medium text-[#0F172A] bg-slate-50 border border-[#E2E8F0] rounded-xl px-3 py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
          >
            <option value="all">All Pathways</option>
            <option value="Food Donation">Pathway 1: Food Donation</option>
            <option value="Waste-to-Biogas">Pathway 2: Waste-to-Biogas</option>
          </select>

          <select
            aria-label="Filter records by status"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'all' | 'Delivered' | 'Biogas Verified')
            }
            className="text-xs font-medium text-[#0F172A] bg-slate-50 border border-[#E2E8F0] rounded-xl px-3 py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
          >
            <option value="all">All Statuses</option>
            <option value="Delivered">Delivered</option>
            <option value="Biogas Verified">Biogas Verified</option>
          </select>

          <input
            type="date"
            aria-label="Filter records by date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="text-xs font-mono text-[#0F172A] bg-slate-50 border border-[#E2E8F0] rounded-xl px-3 py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
          />

          {(dateFilter || pathwayFilter !== 'all' || statusFilter !== 'all' || searchQuery) && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setPathwayFilter('all');
                setStatusFilter('all');
                setDateFilter('');
              }}
              className="text-xs font-medium text-[#475569] hover:text-[#0F172A] underline cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Unified Table */}
      <div className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden shadow-xs">
        {filteredRecords.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <p className="font-display text-base font-semibold text-[#0F172A]">
              No matching records found
            </p>
            <p className="text-sm text-[#475569]">
              Try clearing your filters or complete a Food Donation or Biogas cycle.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-slate-50/75 text-xs font-medium text-[#475569]">
                  <th className="py-3 px-5">Date</th>
                  <th className="py-3 px-4">Record ID</th>
                  <th className="py-3 px-4">Pathway</th>
                  <th className="py-3 px-4">Item/Waste Type</th>
                  <th className="py-3 px-4">Quantity</th>
                  <th className="py-3 px-4">Donor/Generator</th>
                  <th className="py-3 px-4">Recipient/Facility</th>
                  <th className="py-3 px-5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredRecords.map((rec) => {
                  const isFood = rec.pathway === 'Food Donation';
                  return (
                    <tr
                      key={rec.id}
                      onClick={() => setSelectedRecord(rec)}
                      className="hover:bg-slate-50/80 transition-colors cursor-pointer"
                    >
                      <td className="py-3.5 px-5 font-mono text-xs text-[#0F172A] tabular-nums whitespace-nowrap">
                        {rec.date}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs font-semibold text-[#0F172A] whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          <FileText className="w-3.5 h-3.5 text-slate-400" />
                          {rec.id}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-xs font-semibold ${
                            isFood
                              ? 'bg-[#D8F3DC] text-[#1B4332]'
                              : 'bg-[#FEF3C7] text-[#B45309]'
                          }`}
                        >
                          {isFood ? (
                            <Leaf className="w-3 h-3" />
                          ) : (
                            <Flame className="w-3 h-3" />
                          )}
                          <span>{rec.pathway}</span>
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-medium text-[#0F172A]">
                        {rec.itemOrWasteType}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-[#0F172A] tabular-nums whitespace-nowrap">
                        {rec.quantityLabel}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#475569] whitespace-nowrap">
                        {rec.donorOrGenerator}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-medium text-[#0F172A] whitespace-nowrap">
                        {rec.recipientOrFacility}
                      </td>
                      <td className="py-3.5 px-5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold ${
                            isFood
                              ? 'bg-[#D8F3DC]/70 text-[#1B4332]'
                              : 'bg-[#FEF3C7]/80 text-[#B45309]'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{rec.status}</span>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Record Receipt Modal */}
      {selectedRecord && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="receipt-modal-title"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white border border-[#E2E8F0] rounded-2xl max-w-md w-full p-6 space-y-5 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-mono text-xs text-[#2D6A4F] font-semibold">
                  {selectedRecord.pathway} Certificate · {selectedRecord.id}
                </p>
                <h3
                  id="receipt-modal-title"
                  className="font-display text-xl font-bold text-[#0F172A] mt-1"
                >
                  {selectedRecord.itemOrWasteType}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRecord(null)}
                aria-label="Close receipt"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="border-y border-slate-100 py-4 space-y-2.5 text-sm">
              <div className="flex justify-between gap-4">
                <span className="text-[#475569]">Date</span>
                <span className="font-mono text-[#0F172A]">{selectedRecord.date}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-[#475569]">Donor / Generator</span>
                <span className="font-medium text-[#0F172A]">
                  {selectedRecord.donorOrGenerator}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-[#475569]">Recipient / Facility</span>
                <span className="font-medium text-[#0F172A]">
                  {selectedRecord.recipientOrFacility}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-[#475569]">Verified Quantity</span>
                <span className="font-mono font-semibold text-[#1B4332] tabular-nums">
                  {selectedRecord.quantityLabel}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-[#475569]">Estimated CO₂e Avoided</span>
                <span className="font-mono text-[#0F172A] tabular-nums">
                  {selectedRecord.co2OffsetKg} kg
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-[#475569]">Compliance</span>
                <span className="text-[#0F172A] text-right">
                  {selectedRecord.complianceSummary}
                </span>
              </div>
              {selectedRecord.trackingId && (
                <div className="flex justify-between gap-4">
                  <span className="text-[#475569]">Tracking ID</span>
                  <span className="font-mono font-semibold text-[#1B4332]">
                    {selectedRecord.trackingId}
                  </span>
                </div>
              )}
              {selectedRecord.sourceTraceId && (
                <div className="flex justify-between gap-4">
                  <span className="text-[#475569]">Pathway 1 Origin</span>
                  <span className="font-mono text-[#B45309] font-medium">
                    Rerouted from {selectedRecord.sourceTraceId}
                  </span>
                </div>
              )}
              {selectedRecord.photos && selectedRecord.photos.length > 0 && (
                <div className="pt-2 space-y-1.5">
                  <span className="text-[#475569] text-xs block">Attached Proof Photos</span>
                  <div className="flex flex-wrap gap-2">
                    {selectedRecord.photos.map((ph) => (
                      <img
                        key={ph.id}
                        src={ph.url}
                        alt={ph.caption || 'Verification photo'}
                        className="w-14 h-14 rounded-lg object-cover border border-[#E2E8F0]"
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1B4332]">
                <ShieldCheck className="w-4 h-4" />
                {selectedRecord.status}
              </span>
              <button
                type="button"
                onClick={() => setSelectedRecord(null)}
                className="px-4 py-2 rounded-xl bg-[#0F172A] text-white text-xs font-medium cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Immutable Activity & Chain-of-Custody Audit Log */}
      <section className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden shadow-xs">
        <div className="px-6 py-4 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#D8F3DC] text-[#1B4332] flex items-center justify-center">
              <History className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-[#0F172A]">
                Immutable Operations Audit Log
              </h2>
              <p className="text-xs text-[#475569]">
                Append-only record of actor, role, pathway action, target ID, and GPS coordinates
              </p>
            </div>
          </div>
          <span className="font-mono text-xs font-semibold text-[#1B4332] bg-[#D8F3DC]/60 px-2.5 py-1 rounded-lg">
            {auditLogs.length} Verified Events
          </span>
        </div>

        {auditLogs.length === 0 ? (
          <p className="p-6 text-xs text-[#475569]">No audit events recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-slate-50/75 text-[#475569]">
                  <th className="py-2.5 px-5 font-semibold">Timestamp</th>
                  <th className="py-2.5 px-4 font-semibold">Actor &amp; Role</th>
                  <th className="py-2.5 px-4 font-semibold">Action</th>
                  <th className="py-2.5 px-4 font-semibold">Target</th>
                  <th className="py-2.5 px-4 font-semibold">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.slice(0, 20).map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-5 font-mono text-[11px] text-[#475569] whitespace-nowrap">
                      {new Date(entry.createdAt).toLocaleString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span className="font-semibold text-[#0F172A]">{entry.actorName}</span>{' '}
                      <span className="text-[11px] text-[#475569]">({entry.actorRole})</span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] font-semibold text-[#1B4332] whitespace-nowrap">
                      {entry.action}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-[#0F172A] whitespace-nowrap">
                      {entry.targetId}
                    </td>
                    <td className="py-2.5 px-4 text-[#475569]">{entry.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Admin-Only Account Access Directory */}
      <AdminUsersPanel />
    </div>
  );
};
