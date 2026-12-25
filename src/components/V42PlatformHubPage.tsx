import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  FlaskConical,
  Leaf,
  MapPin,
  Package,
  PhoneCall,
  Printer,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { v42Api } from '../services/v42Api';
import {
  ACCOUNT_SUBTYPES,
  STORAGE_CLASS_RULES,
  VALID_RESCUE_TRANSITIONS,
  type AccountSubtype,
  type DiversionTier,
  type RescueState,
  type StorageClass,
  type V42HealthReport,
  type V42Snapshot,
} from '../types/v42';

import { VenueStandeesTab } from './VenueStandeesTab';

type HubSection = 'operations' | 'circular' | 'community' | 'voice' | 'standees' | 'governance';

interface V42PlatformHubPageProps {
  onOpenVoiceStudio: () => void;
  initialSection?: HubSection;
}

export const V42PlatformHubPage: React.FC<V42PlatformHubPageProps> = ({
  onOpenVoiceStudio,
  initialSection = 'operations',
}) => {
  const { user, isAuthenticated, openAuthView } = useAuth();
  const [section, setSection] = useState<HubSection>(initialSection);
  const [selectedSubtype, setSelectedSubtype] = useState<AccountSubtype>('restaurant_hotel');
  const [snapshot, setSnapshot] = useState<V42Snapshot | null>(null);
  const [health, setHealth] = useState<V42HealthReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Batch creation form (zero-sensor duration rules only)
  const [batchForm, setBatchForm] = useState({
    title: '',
    donorName: '',
    storageClass: 'ambient' as StorageClass,
    quantityMeals: 30,
    weightKg: 10,
    neighborhood: 'Balusumudi',
    packagingIntact: true,
    hygieneDeclared: true,
  });

  // Bulk CSV text
  const [csvText, setCsvText] = useState('');

  // Quick transition fields per batch
  const [proofInput, setProofInput] = useState<Record<string, { otp?: string; note?: string; driver?: string; claimMeals?: number }>>({});

  // Circular ledger form
  const [ledgerForm, setLedgerForm] = useState({
    title: '',
    tier: 'biogas_compost' as DiversionTier,
    weightKg: 20,
    mealsCount: 0,
    sourceOrg: '',
    destinationOrg: 'Bhimavaram Green Energy Biogas',
  });

  // Community forms
  const [crateForm, setCrateForm] = useState({ holderName: '', depositInr: 250 });
  const [needForm, setNeedForm] = useState({
    ngoName: '',
    mealsNeeded: 35,
    preferredStorage: 'ambient' as StorageClass,
    neighborhood: 'Balusumudi',
    urgency: 'High' as 'Normal' | 'High' | 'Urgent',
  });
  const [pkgForm, setPkgForm] = useState({
    ownerName: '',
    itemName: '',
    quantity: 50,
    kind: 'Offer' as 'Offer' | 'Request',
  });
  const [recForm, setRecForm] = useState({
    businessName: '',
    scheduleLabel: 'Daily · 22:30 IST',
    estimatedKg: 15,
    tier: 'biogas_compost' as 'animal_feed' | 'biogas_compost',
  });
  const [compostForm, setCompostForm] = useState({
    buyerName: '',
    productType: 'Compost' as 'Compost' | 'Organic Slurry',
    quantityKg: 25,
  });

  // Governance forms
  const [approvalSummary, setApprovalSummary] = useState('');
  const [surgeReason, setSurgeReason] = useState('Heavy rain pickup surge');

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [snap, h] = await Promise.all([v42Api.snapshot(), v42Api.health()]);
      setSnapshot(snap);
      setHealth(h);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load v4.2 platform state.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const requireSignedIn = (): boolean => {
    if (!isAuthenticated) {
      setError('Please sign in first to save changes to the server.');
      openAuthView('login', 'v42-hub');
      return false;
    }
    return true;
  };

  const runAction = async (fn: () => Promise<unknown>, successText: string) => {
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(successText);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleToggleMode = async () => {
    if (!requireSignedIn() || !snapshot) return;
    const next = snapshot.mode === 'sandbox' ? 'production' : 'sandbox';
    await runAction(() => v42Api.setMode(next), `Switched active workspace to ${next.toUpperCase()} mode.`);
  };

  const handleResetSandbox = async () => {
    if (!requireSignedIn()) return;
    await runAction(() => v42Api.resetSandbox(), 'Sandbox / Judge Demo workspace reset cleanly.');
  };

  const handleCreateBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSignedIn()) return;
    if (!batchForm.packagingIntact || !batchForm.hygieneDeclared) {
      setError('Packaging integrity and hygiene declaration are required before listing.');
      return;
    }
    await runAction(
      () =>
        v42Api.createBatch({
          ...batchForm,
          donorSubtype: selectedSubtype,
        }),
      'Batch listed with 6-digit handoff OTP, QR token, and storage-duration expiry timer.'
    );
    setBatchForm((prev) => ({ ...prev, title: '' }));
  };

  const handleBulkCsv = async () => {
    if (!requireSignedIn()) return;
    const lines = csvText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const rows = lines.map((line) => {
      const [title, donorName, sc, meals, kg, neighborhood] = line.split(',').map((s) => s.trim());
      const storageClass: StorageClass =
        sc === 'dry' || sc === 'chilled' || sc === 'frozen' ? sc : 'ambient';
      return {
        title: title || 'Bulk Item',
        donorName: donorName || user?.organization || 'Bulk Donor',
        storageClass,
        quantityMeals: Number(meals) || 20,
        weightKg: Number(kg) || 7,
        neighborhood: neighborhood || 'Bhimavaram Central',
      };
    });
    if (rows.length === 0) {
      setError('Paste at least one CSV line (title,donor,storageClass,meals,kg,area).');
      return;
    }
    await runAction(
      () => v42Api.bulkCsvImport(rows),
      `Imported ${rows.length} batch(es) into live state.`
    );
    setCsvText('');
  };

  const exportDossierCsv = () => {
    if (!snapshot) return;
    const header = ['ID', 'Title', 'Tier', 'WeightKg', 'Meals', 'BiogasM3', 'CO2OffsetKg', 'Credits', 'Source', 'Destination', 'Date'];
    const rows = snapshot.ledger.map((e) => [
      e.id,
      `"${e.title.replace(/"/g, '""')}"`,
      e.tier,
      e.weightKg,
      e.mealsCount,
      e.biogasM3,
      e.co2OffsetKg,
      e.greenCreditsEarned,
      `"${e.sourceOrg.replace(/"/g, '""')}"`,
      `"${e.destinationOrg.replace(/"/g, '""')}"`,
      e.recordedAt,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `econova-v42-compliance-ledger-${snapshot.mode}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const activeRoleMeta = useMemo(
    () => ACCOUNT_SUBTYPES.find((r) => r.id === selectedSubtype) ?? ACCOUNT_SUBTYPES[0],
    [selectedSubtype]
  );

  if (loading && !snapshot) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 text-center text-sm text-[#4B6054]">
        Loading ECONOVA v4.2 live workspace…
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl bg-[#146B45] text-white p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-[#A8D96C]">
            ECONOVA v4.2 · Mode: {snapshot?.mode === 'sandbox' ? 'Isolated Sandbox / Judge Demo' : 'Production Live State'}
            {snapshot?.surgeMode.active ? ` · Surge Active (${snapshot.surgeMode.radiusMultiplier}× Radius)` : ''}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
            11-Role Circular Rescue &amp; Governance Hub
          </h1>
          <p className="text-sm text-emerald-100 max-w-2xl">
            Every batch, crate, need request, green credit, approval, and voice call reads and writes directly to server state. Storage duration rules only—no thermal sensors.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleToggleMode()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <FlaskConical className="w-4 h-4 text-[#A8D96C]" />
            <span>{snapshot?.mode === 'sandbox' ? 'Switch to Production' : 'Open Sandbox Demo'}</span>
          </button>
          {snapshot?.mode === 'sandbox' && (
            <button
              type="button"
              onClick={() => void handleResetSandbox()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#A8D96C] text-[#202B25] hover:opacity-90 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Sandbox</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenVoiceStudio}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#20A66A] hover:bg-[#188856] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <PhoneCall className="w-3.5 h-3.5" />
            <span>AI Voice Studio</span>
          </button>
        </div>
      </div>

      {/* Notices */}
      {notice && (
        <div className="rounded-2xl border border-[#20A66A]/40 bg-white dark:bg-[#15221C] p-3.5 text-xs font-medium text-[#146B45] dark:text-[#A8D96C] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="rounded-2xl border border-red-300 bg-red-50 dark:bg-red-950/30 p-3.5 text-xs font-medium text-red-700 dark:text-red-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Live Snapshot KPI Strip (zero hardcoded numbers) */}
      {snapshot && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: 'Meals Rescued', value: snapshot.totals.mealsRescued },
            { label: 'Animal Feed (kg)', value: snapshot.totals.animalFeedKg },
            { label: 'Biogas (m³)', value: snapshot.totals.biogasM3 },
            { label: 'Compost (kg)', value: snapshot.totals.compostKg },
            { label: 'CO₂ Offset (kg)', value: snapshot.totals.co2OffsetKg },
            { label: 'Green Credits', value: snapshot.totals.greenCreditsBalance },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-4"
            >
              <p className="text-[11px] font-medium text-[#4B6054] dark:text-[#B6CBC0]">{stat.label}</p>
              <p className="font-mono text-xl font-bold text-[#202B25] dark:text-[#F2F8F3] tabular-nums mt-1">
                {stat.value.toLocaleString()}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Section Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#D4E4D8] dark:border-[#274035] pb-3">
        {(
          [
            { id: 'operations', label: '11 Roles & 14-State Queue' },
            { id: 'circular', label: '3-Tier Ledger & Biogas' },
            { id: 'community', label: 'Crates, Need Board & Hubs' },
            { id: 'voice', label: 'Voice Drafts & Call Logs' },
            { id: 'standees', label: 'QR Venue Standees' },
            { id: 'governance', label: 'Dual-Admin & Health' },
          ] as { id: HubSection; label: string }[]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSection(tab.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
              section === tab.id
                ? 'bg-[#146B45] text-white'
                : 'bg-white dark:bg-[#15221C] text-[#202B25] dark:text-[#F2F8F3] border border-[#D4E4D8] dark:border-[#274035] hover:border-[#20A66A]'
            }`}
          >
            {tab.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => void refresh()}
          className="ml-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#D4E4D8] dark:border-[#274035] bg-white dark:bg-[#15221C] text-xs font-semibold cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {/* SECTION 1: 11 ROLES & 14-STATE MACHINE */}
      {section === 'operations' && snapshot && (
        <div className="space-y-6">
          {/* 11 Account Subtypes Picker */}
          <div className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-[#202B25] dark:text-[#F2F8F3]">
                11 Account Subtypes
              </h2>
              <span className="text-xs text-[#4B6054] dark:text-[#B6CBC0]">
                Active view: <strong>{activeRoleMeta.label}</strong> (RBAC tier: {activeRoleMeta.baseRole})
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {ACCOUNT_SUBTYPES.map((role) => (
                <button
                  key={role.id}
                  type="button"
                  onClick={() => setSelectedSubtype(role.id)}
                  className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                    selectedSubtype === role.id
                      ? 'bg-[#146B45] text-white border-[#146B45]'
                      : 'bg-[#F2F8F3] dark:bg-[#1C2D25] text-[#202B25] dark:text-[#F2F8F3] border-[#D4E4D8] dark:border-[#274035]'
                  }`}
                >
                  <div className="text-xs font-semibold">{role.label}</div>
                  <div className={`text-[11px] mt-0.5 ${selectedSubtype === role.id ? 'text-emerald-100' : 'text-[#4B6054] dark:text-[#B6CBC0]'}`}>
                    {role.summary}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Create Batch + Event Templates + Bulk CSV */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <form
              onSubmit={handleCreateBatch}
              className="lg:col-span-2 rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-5 space-y-4"
            >
              <h3 className="font-display text-base font-bold text-[#202B25] dark:text-[#F2F8F3]">
                Create Surplus Batch (Duration-Safe Rules Only)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  required
                  placeholder="Item title (e.g., Sealed Veg Pulao Trays)"
                  value={batchForm.title}
                  onChange={(e) => setBatchForm({ ...batchForm, title: e.target.value })}
                  className="px-3 py-2 rounded-xl border border-[#D4E4D8] text-xs"
                />
                <input
                  required
                  placeholder="Donor / kitchen name"
                  value={batchForm.donorName}
                  onChange={(e) => setBatchForm({ ...batchForm, donorName: e.target.value })}
                  className="px-3 py-2 rounded-xl border border-[#D4E4D8] text-xs"
                />
                <select
                  value={batchForm.storageClass}
                  onChange={(e) => setBatchForm({ ...batchForm, storageClass: e.target.value as StorageClass })}
                  aria-label="Storage duration class"
                  className="px-3 py-2 rounded-xl border border-[#D4E4D8] text-xs"
                >
                  {(Object.keys(STORAGE_CLASS_RULES) as StorageClass[]).map((sc) => (
                    <option key={sc} value={sc}>
                      {STORAGE_CLASS_RULES[sc].label} (max {STORAGE_CLASS_RULES[sc].maxDurationHours}h)
                    </option>
                  ))}
                </select>
                <input
                  placeholder="Neighborhood"
                  value={batchForm.neighborhood}
                  onChange={(e) => setBatchForm({ ...batchForm, neighborhood: e.target.value })}
                  className="px-3 py-2 rounded-xl border border-[#D4E4D8] text-xs"
                />
                <input
                  type="number"
                  min={0}
                  placeholder="Meals count"
                  value={batchForm.quantityMeals}
                  onChange={(e) => setBatchForm({ ...batchForm, quantityMeals: Number(e.target.value) })}
                  className="px-3 py-2 rounded-xl border border-[#D4E4D8] text-xs tabular-nums"
                />
                <input
                  type="number"
                  min={0.5}
                  step={0.5}
                  placeholder="Weight (kg)"
                  value={batchForm.weightKg}
                  onChange={(e) => setBatchForm({ ...batchForm, weightKg: Number(e.target.value) })}
                  className="px-3 py-2 rounded-xl border border-[#D4E4D8] text-xs tabular-nums"
                />
              </div>
              <p className="text-[11px] text-[#4B6054] dark:text-[#B6CBC0]">
                {STORAGE_CLASS_RULES[batchForm.storageClass].guidance}
              </p>
              <div className="flex flex-wrap gap-4 text-xs">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={batchForm.packagingIntact}
                    onChange={(e) => setBatchForm({ ...batchForm, packagingIntact: e.target.checked })}
                  />
                  <span>Packaging intact &amp; covered</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={batchForm.hygieneDeclared}
                    onChange={(e) => setBatchForm({ ...batchForm, hygieneDeclared: e.target.checked })}
                  />
                  <span>FSSAI-style hygiene declaration confirmed</span>
                </label>
              </div>
              <button
                type="submit"
                className="px-4 py-2.5 rounded-xl bg-[#146B45] hover:bg-[#0F5234] text-white text-xs font-semibold cursor-pointer"
              >
                Publish Batch to 14-State Queue
              </button>
            </form>

            {/* Event Fast-List + Bulk CSV */}
            <div className="space-y-4">
              <div className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-4 space-y-2.5">
                <h3 className="text-xs font-bold text-[#202B25] dark:text-[#F2F8F3]">
                  Event / Festival Fast-List Templates
                </h3>
                {snapshot.eventTemplates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() =>
                      setBatchForm({
                        ...batchForm,
                        title: tpl.name,
                        quantityMeals: tpl.defaultMeals,
                        weightKg: Math.round(tpl.defaultMeals / 3),
                        storageClass: tpl.storageClass,
                      })
                    }
                    className="w-full text-left p-2.5 rounded-xl bg-[#F2F8F3] dark:bg-[#1C2D25] hover:border-[#20A66A] border border-transparent text-xs cursor-pointer"
                  >
                    <div className="font-semibold">{tpl.name}</div>
                    <div className="text-[11px] text-[#4B6054] dark:text-[#B6CBC0]">
                      {tpl.eventType} · {tpl.defaultMeals} meals · {STORAGE_CLASS_RULES[tpl.storageClass].label}
                    </div>
                  </button>
                ))}
              </div>

              <div className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-4 space-y-2">
                <h3 className="inline-flex items-center gap-1.5 text-xs font-bold text-[#202B25] dark:text-[#F2F8F3]">
                  <Upload className="w-3.5 h-3.5 text-[#146B45]" />
                  <span>Bulk CSV Upload</span>
                </h3>
                <textarea
                  rows={3}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  placeholder="Bread Loaves,Fresh Mart,dry,40,12,Undi Road"
                  className="w-full px-2.5 py-2 rounded-xl border border-[#D4E4D8] text-[11px] font-mono"
                />
                <button
                  type="button"
                  onClick={() => void handleBulkCsv()}
                  className="w-full py-2 rounded-xl bg-[#20A66A] hover:bg-[#188856] text-white text-xs font-semibold cursor-pointer"
                >
                  Import CSV Rows
                </button>
              </div>
            </div>
          </div>

          {/* 14-State Batch Lifecycle Queue */}
          <div className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-5 space-y-4">
            <h3 className="font-display text-base font-bold text-[#202B25] dark:text-[#F2F8F3]">
              Active Batches ({snapshot.batches.length})
            </h3>
            {snapshot.batches.length === 0 ? (
              <p className="text-xs text-[#4B6054] dark:text-[#B6CBC0]">
                No batches in this workspace yet. Create one above or switch to Sandbox Demo to test the full 14-state flow.
              </p>
            ) : (
              <div className="space-y-3">
                {snapshot.batches.map((b) => {
                  const allowedNext = VALID_RESCUE_TRANSITIONS[b.state];
                  const draftProof = proofInput[b.id] ?? {};
                  return (
                    <div
                      key={b.id}
                      className="rounded-2xl border border-[#D4E4D8] dark:border-[#274035] bg-[#F2F8F3]/60 dark:bg-[#1C2D25] p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-sm text-[#202B25] dark:text-[#F2F8F3]">
                            {b.title}
                          </p>
                          <p className="text-xs text-[#4B6054] dark:text-[#B6CBC0] tabular-nums">
                            {b.id} · {b.donorName} · {STORAGE_CLASS_RULES[b.storageClass].label} · {b.remainingMeals}/{b.quantityMeals} meals remaining · {b.weightKg} kg · {b.neighborhood}
                          </p>
                          <p className="font-mono text-[11px] text-[#146B45] dark:text-[#A8D96C] mt-1">
                            OTP: {b.handoffOtp} · QR: {b.qrToken} · State: {b.state} · Tier: {b.tier}
                          </p>
                        </div>
                      </div>

                      {allowedNext.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#D4E4D8] dark:border-[#274035]">
                          <input
                            placeholder="Driver name"
                            value={draftProof.driver ?? ''}
                            onChange={(e) =>
                              setProofInput((p) => ({ ...p, [b.id]: { ...p[b.id], driver: e.target.value } }))
                            }
                            className="px-2.5 py-1.5 rounded-lg border border-[#D4E4D8] text-[11px] w-28"
                          />
                          <input
                            placeholder="6-digit OTP"
                            value={draftProof.otp ?? ''}
                            onChange={(e) =>
                              setProofInput((p) => ({ ...p, [b.id]: { ...p[b.id], otp: e.target.value } }))
                            }
                            className="px-2.5 py-1.5 rounded-lg border border-[#D4E4D8] text-[11px] font-mono w-24"
                          />
                          <input
                            placeholder="Before/after proof note"
                            value={draftProof.note ?? ''}
                            onChange={(e) =>
                              setProofInput((p) => ({ ...p, [b.id]: { ...p[b.id], note: e.target.value } }))
                            }
                            className="px-2.5 py-1.5 rounded-lg border border-[#D4E4D8] text-[11px] w-40"
                          />
                          {allowedNext.map((nextState: RescueState) => (
                            <button
                              key={nextState}
                              type="button"
                              onClick={() => {
                                if (!requireSignedIn()) return;
                                void runAction(
                                  () =>
                                    v42Api.transitionBatch(b.id, {
                                      targetState: nextState,
                                      assignedDriver: draftProof.driver,
                                      otpProvided: nextState === 'Delivered' ? draftProof.otp : undefined,
                                      beforeProofNote: nextState === 'Picked Up' ? draftProof.note : undefined,
                                      afterProofNote: nextState === 'Delivered' ? draftProof.note : undefined,
                                      note: draftProof.note,
                                    }),
                                  `Batch ${b.id} moved to ${nextState}.`
                                );
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-[#146B45] hover:bg-[#0F5234] text-white text-[11px] font-semibold cursor-pointer"
                            >
                              → {nextState}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 2: 3-TIER CIRCULAR LEDGER & BIOGAS */}
      {section === 'circular' && snapshot && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!requireSignedIn()) return;
                void runAction(
                  () => v42Api.addLedgerEntry(ledgerForm),
                  'Recorded circular diversion receipt & credited Green Credit Wallet.'
                );
                setLedgerForm((p) => ({ ...p, title: '' }));
              }}
              className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-5 space-y-3"
            >
              <h3 className="font-display text-base font-bold text-[#202B25] dark:text-[#F2F8F3]">
                Log 3-Tier Circular Diversion Receipt
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  required
                  placeholder="Receipt description"
                  value={ledgerForm.title}
                  onChange={(e) => setLedgerForm({ ...ledgerForm, title: e.target.value })}
                  className="px-3 py-2 rounded-xl border border-[#D4E4D8] text-xs"
                />
                <select
                  value={ledgerForm.tier}
                  onChange={(e) => setLedgerForm({ ...ledgerForm, tier: e.target.value as DiversionTier })}
                  className="px-3 py-2 rounded-xl border border-[#D4E4D8] text-xs"
                >
                  <option value="human_rescue">Tier 1 — Human Rescue</option>
                  <option value="animal_feed">Tier 2 — Animal Feed</option>
                  <option value="biogas_compost">Tier 3 — Biogas / Compost</option>
                </select>
                <input
                  type="number"
                  min={1}
                  placeholder="Weight (kg)"
                  value={ledgerForm.weightKg}
                  onChange={(e) => setLedgerForm({ ...ledgerForm, weightKg: Number(e.target.value) })}
                  className="px-3 py-2 rounded-xl border border-[#D4E4D8] text-xs tabular-nums"
                />
                <input
                  required
                  placeholder="Source organization"
                  value={ledgerForm.sourceOrg}
                  onChange={(e) => setLedgerForm({ ...ledgerForm, sourceOrg: e.target.value })}
                  className="px-3 py-2 rounded-xl border border-[#D4E4D8] text-xs"
                />
              </div>
              <input
                required
                placeholder="Destination partner"
                value={ledgerForm.destinationOrg}
                onChange={(e) => setLedgerForm({ ...ledgerForm, destinationOrg: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#D4E4D8] text-xs"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#146B45] hover:bg-[#0F5234] text-white text-xs font-semibold cursor-pointer"
              >
                Issue Yield Receipt &amp; Credits
              </button>
            </form>

            <div className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="inline-flex items-center gap-1.5 font-display text-base font-bold text-[#202B25] dark:text-[#F2F8F3]">
                  <Award className="w-4 h-4 text-[#20A66A]" />
                  <span>Green Credit Wallet &amp; Streak</span>
                </h3>
                <span className="font-mono text-sm font-bold text-[#146B45] dark:text-[#A8D96C] tabular-nums">
                  {snapshot.totals.greenCreditsBalance} pts · {snapshot.totals.streakDays} active day(s)
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={exportDossierCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#D4E4D8] text-xs font-semibold cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-[#146B45]" />
                  <span>Export Ledger CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#202B25] text-white text-xs font-semibold cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Compliance PDF Dossier</span>
                </button>
              </div>
              <div className="max-h-40 overflow-y-auto divide-y divide-[#D4E4D8] dark:divide-[#274035] text-xs">
                {snapshot.greenCredits.length === 0 ? (
                  <p className="text-[#4B6054] py-2">No green credit entries yet.</p>
                ) : (
                  snapshot.greenCredits.map((c) => (
                    <div key={c.id} className="py-2 flex items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold">{c.orgName}</p>
                        <p className="text-[11px] text-[#4B6054] dark:text-[#B6CBC0]">{c.reason}</p>
                      </div>
                      <span className="font-mono font-bold text-[#20A66A] tabular-nums">
                        +{c.deltaCredits}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Partner Capacity Calendars + Recurring Pickups + Compost Pre-Orders */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-5 space-y-2.5">
              <h3 className="text-xs font-bold">Partner Capacity Calendars</h3>
              {snapshot.capacitySlots.map((slot) => (
                <div key={slot.id} className="p-3 rounded-xl bg-[#F2F8F3] dark:bg-[#1C2D25] text-xs">
                  <p className="font-semibold">{slot.partnerName}</p>
                  <p className="text-[11px] text-[#4B6054] dark:text-[#B6CBC0] tabular-nums">
                    {slot.date} · {slot.slotLabel} · {slot.bookedKg}/{slot.capacityKg} kg booked
                  </p>
                </div>
              ))}
            </div>

            <div className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-5 space-y-3">
              <h3 className="text-xs font-bold">Recurring Kitchen Waste Pickups</h3>
              <div className="flex flex-col gap-2">
                <input
                  placeholder="Kitchen / Hotel name"
                  value={recForm.businessName}
                  onChange={(e) => setRecForm({ ...recForm, businessName: e.target.value })}
                  className="px-3 py-1.5 rounded-xl border border-[#D4E4D8] text-xs"
                />
                <input
                  placeholder="Schedule (e.g., Daily · 22:30 IST)"
                  value={recForm.scheduleLabel}
                  onChange={(e) => setRecForm({ ...recForm, scheduleLabel: e.target.value })}
                  className="px-3 py-1.5 rounded-xl border border-[#D4E4D8] text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!requireSignedIn() || !recForm.businessName.trim()) return;
                    void runAction(() => v42Api.addRecurringPickup(recForm), 'Recurring pickup saved.');
                    setRecForm((p) => ({ ...p, businessName: '' }));
                  }}
                  className="py-1.5 rounded-xl bg-[#146B45] text-white text-xs font-semibold cursor-pointer"
                >
                  Add Recurring Pickup
                </button>
              </div>
              {snapshot.recurringPickups.map((r) => (
                <div key={r.id} className="text-xs border-t border-[#D4E4D8] pt-2">
                  <span className="font-semibold">{r.businessName}</span> · {r.scheduleLabel} · {r.estimatedKg} kg
                </div>
              ))}
            </div>

            <div className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-5 space-y-3">
              <h3 className="text-xs font-bold">Compost / Slurry Loop-Back Pre-Orders</h3>
              <div className="flex flex-col gap-2">
                <input
                  placeholder="Farm / buyer name"
                  value={compostForm.buyerName}
                  onChange={(e) => setCompostForm({ ...compostForm, buyerName: e.target.value })}
                  className="px-3 py-1.5 rounded-xl border border-[#D4E4D8] text-xs"
                />
                <div className="flex gap-2">
                  <select
                    value={compostForm.productType}
                    onChange={(e) =>
                      setCompostForm({ ...compostForm, productType: e.target.value as 'Compost' | 'Organic Slurry' })
                    }
                    className="flex-1 px-2 py-1.5 rounded-xl border border-[#D4E4D8] text-xs"
                  >
                    <option value="Compost">Compost</option>
                    <option value="Organic Slurry">Organic Slurry</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    value={compostForm.quantityKg}
                    onChange={(e) => setCompostForm({ ...compostForm, quantityKg: Number(e.target.value) })}
                    className="w-20 px-2 py-1.5 rounded-xl border border-[#D4E4D8] text-xs tabular-nums"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!requireSignedIn() || !compostForm.buyerName.trim()) return;
                    void runAction(() => v42Api.addCompostPreOrder(compostForm), 'Loop-back pre-order logged.');
                    setCompostForm((p) => ({ ...p, buyerName: '' }));
                  }}
                  className="py-1.5 rounded-xl bg-[#20A66A] text-white text-xs font-semibold cursor-pointer"
                >
                  Place Pre-Order
                </button>
              </div>
              {snapshot.compostPreOrders.map((o) => (
                <div key={o.id} className="text-xs border-t border-[#D4E4D8] pt-2">
                  <span className="font-semibold">{o.buyerName}</span> · {o.quantityKg} kg {o.productType} ({o.status})
                </div>
              ))}
            </div>
          </div>

          {/* Complete 3-Tier Ledger Table */}
          <div className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-5 overflow-x-auto">
            <h3 className="font-display text-base font-bold mb-3">3-Tier Diversion Ledger ({snapshot.ledger.length})</h3>
            {snapshot.ledger.length === 0 ? (
              <p className="text-xs text-[#4B6054]">No receipts yet. Complete a batch or log one above.</p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#D4E4D8] text-[#4B6054]">
                    <th className="py-2 pr-3">ID</th>
                    <th className="py-2 pr-3">Title</th>
                    <th className="py-2 pr-3">Tier</th>
                    <th className="py-2 pr-3 text-right">Weight (kg)</th>
                    <th className="py-2 pr-3 text-right">Meals / Feed / m³</th>
                    <th className="py-2 pr-3 text-right">CO₂ Offset</th>
                    <th className="py-2 text-right">Credits</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D4E4D8]/60 tabular-nums">
                  {snapshot.ledger.map((e) => (
                    <tr key={e.id}>
                      <td className="py-2 pr-3 font-mono">{e.id}</td>
                      <td className="py-2 pr-3 font-medium">{e.title}</td>
                      <td className="py-2 pr-3">{e.tier.replace('_', ' ')}</td>
                      <td className="py-2 pr-3 text-right">{e.weightKg}</td>
                      <td className="py-2 pr-3 text-right">
                        {e.tier === 'human_rescue'
                          ? `${e.mealsCount} meals`
                          : e.tier === 'animal_feed'
                          ? `${e.feedKg} kg feed`
                          : `${e.biogasM3} m³ / ${e.compostKg} kg`}
                      </td>
                      <td className="py-2 pr-3 text-right">{e.co2OffsetKg} kg</td>
                      <td className="py-2 text-right font-mono font-bold text-[#146B45] dark:text-[#A8D96C]">
                        +{e.greenCreditsEarned}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* SECTION 3: COMMUNITY OPS (CRATES, NEED REQUESTS, PACKAGING, HUB PINS) */}
      {section === 'community' && snapshot && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Verified NGO Need Requests */}
          <div className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-5 space-y-3">
            <h3 className="inline-flex items-center gap-1.5 font-display text-base font-bold">
              <ClipboardCheck className="w-4 h-4 text-[#146B45]" />
              <span>Verified NGO Need Requests (Reverse Matching)</span>
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <input
                placeholder="NGO name"
                value={needForm.ngoName}
                onChange={(e) => setNeedForm({ ...needForm, ngoName: e.target.value })}
                className="px-3 py-1.5 rounded-xl border border-[#D4E4D8] text-xs"
              />
              <input
                type="number"
                min={1}
                placeholder="Meals needed"
                value={needForm.mealsNeeded}
                onChange={(e) => setNeedForm({ ...needForm, mealsNeeded: Number(e.target.value) })}
                className="px-3 py-1.5 rounded-xl border border-[#D4E4D8] text-xs tabular-nums"
              />
              <input
                placeholder="Neighborhood"
                value={needForm.neighborhood}
                onChange={(e) => setNeedForm({ ...needForm, neighborhood: e.target.value })}
                className="px-3 py-1.5 rounded-xl border border-[#D4E4D8] text-xs"
              />
              <select
                value={needForm.urgency}
                onChange={(e) => setNeedForm({ ...needForm, urgency: e.target.value as 'Normal' | 'High' | 'Urgent' })}
                className="px-3 py-1.5 rounded-xl border border-[#D4E4D8] text-xs"
              >
                <option value="Normal">Normal</option>
                <option value="High">High</option>
                <option value="Urgent">Urgent</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!requireSignedIn() || !needForm.ngoName.trim()) return;
                void runAction(() => v42Api.createNeedRequest(needForm), 'NGO Need Request posted.');
                setNeedForm((p) => ({ ...p, ngoName: '' }));
              }}
              className="px-3.5 py-2 rounded-xl bg-[#146B45] text-white text-xs font-semibold cursor-pointer"
            >
              Post Need Request
            </button>
            <div className="space-y-2 pt-2">
              {snapshot.needRequests.map((n) => (
                <div key={n.id} className="p-3 rounded-xl bg-[#F2F8F3] dark:bg-[#1C2D25] flex items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-semibold">{n.ngoName} · {n.mealsNeeded} meals</p>
                    <p className="text-[11px] text-[#4B6054] dark:text-[#B6CBC0]">
                      {n.neighborhood} · {n.urgency} · {n.status}
                    </p>
                  </div>
                  {n.status === 'Open' && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!requireSignedIn()) return;
                        void runAction(() => v42Api.updateNeedStatus(n.id, 'Matched'), 'Marked Need Request Matched.');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#20A66A] text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Match
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Reusable Crate QR Deposit Tracking */}
          <div className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-5 space-y-3">
            <h3 className="inline-flex items-center gap-1.5 font-display text-base font-bold">
              <Package className="w-4 h-4 text-[#146B45]" />
              <span>Reusable Crate QR Deposit Tracking</span>
            </h3>
            <div className="flex gap-2">
              <input
                placeholder="Holder / driver name"
                value={crateForm.holderName}
                onChange={(e) => setCrateForm({ ...crateForm, holderName: e.target.value })}
                className="flex-1 px-3 py-1.5 rounded-xl border border-[#D4E4D8] text-xs"
              />
              <input
                type="number"
                min={0}
                value={crateForm.depositInr}
                onChange={(e) => setCrateForm({ ...crateForm, depositInr: Number(e.target.value) })}
                className="w-24 px-3 py-1.5 rounded-xl border border-[#D4E4D8] text-xs tabular-nums"
              />
              <button
                type="button"
                onClick={() => {
                  if (!requireSignedIn() || !crateForm.holderName.trim()) return;
                  void runAction(
                    () => v42Api.issueCrate(crateForm.holderName, crateForm.depositInr),
                    'Reusable crate QR issued.'
                  );
                  setCrateForm({ holderName: '', depositInr: 250 });
                }}
                className="px-3 py-1.5 rounded-xl bg-[#146B45] text-white text-xs font-semibold cursor-pointer"
              >
                Issue
              </button>
            </div>
            <div className="space-y-2 pt-2">
              {snapshot.crates.map((c) => (
                <div key={c.id} className="p-3 rounded-xl bg-[#F2F8F3] dark:bg-[#1C2D25] flex items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-mono font-semibold">{c.qrCode}</p>
                    <p className="text-[11px] text-[#4B6054] dark:text-[#B6CBC0]">
                      {c.holderName} · ₹{c.depositInr} deposit · {c.status}
                    </p>
                  </div>
                  {c.status === 'Issued' && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!requireSignedIn()) return;
                        void runAction(() => v42Api.updateCrate(c.id, 'Returned'), 'Crate marked Returned.');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#20A66A] text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Return
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Packaging / Utensil Exchange */}
          <div className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-5 space-y-3">
            <h3 className="inline-flex items-center gap-1.5 font-display text-base font-bold">
              <Leaf className="w-4 h-4 text-[#20A66A]" />
              <span>Packaging &amp; Utensil Exchange</span>
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <input
                placeholder="Organization"
                value={pkgForm.ownerName}
                onChange={(e) => setPkgForm({ ...pkgForm, ownerName: e.target.value })}
                className="px-3 py-1.5 rounded-xl border border-[#D4E4D8] text-xs"
              />
              <input
                placeholder="Item (e.g., Leaf plates)"
                value={pkgForm.itemName}
                onChange={(e) => setPkgForm({ ...pkgForm, itemName: e.target.value })}
                className="px-3 py-1.5 rounded-xl border border-[#D4E4D8] text-xs"
              />
              <input
                type="number"
                min={1}
                value={pkgForm.quantity}
                onChange={(e) => setPkgForm({ ...pkgForm, quantity: Number(e.target.value) })}
                className="px-3 py-1.5 rounded-xl border border-[#D4E4D8] text-xs tabular-nums"
              />
              <select
                value={pkgForm.kind}
                onChange={(e) => setPkgForm({ ...pkgForm, kind: e.target.value as 'Offer' | 'Request' })}
                className="px-3 py-1.5 rounded-xl border border-[#D4E4D8] text-xs"
              >
                <option value="Offer">Offer</option>
                <option value="Request">Request</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!requireSignedIn() || !pkgForm.itemName.trim()) return;
                void runAction(() => v42Api.addPackagingItem(pkgForm), 'Exchange item posted.');
                setPkgForm((p) => ({ ...p, itemName: '' }));
              }}
              className="px-3.5 py-2 rounded-xl bg-[#146B45] text-white text-xs font-semibold cursor-pointer"
            >
              Post Item
            </button>
            {snapshot.packagingExchange.map((p) => (
              <div key={p.id} className="p-2.5 rounded-xl bg-[#F2F8F3] dark:bg-[#1C2D25] flex items-center justify-between text-xs">
                <span>
                  <strong>{p.kind}:</strong> {p.quantity} × {p.itemName} ({p.ownerName}) · {p.status}
                </span>
                {p.status === 'Open' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!requireSignedIn()) return;
                      void runAction(() => v42Api.claimPackagingItem(p.id), 'Item claimed.');
                    }}
                    className="px-2 py-1 rounded-lg bg-[#20A66A] text-white text-[11px] font-semibold cursor-pointer"
                  >
                    Claim
                  </button>
                )}
              </div>
            ))}
          </div>

          {/* Community Drop-off / Hub Pins */}
          <div className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-5 space-y-3">
            <h3 className="inline-flex items-center gap-1.5 font-display text-base font-bold">
              <MapPin className="w-4 h-4 text-[#146B45]" />
              <span>Community Drop-off &amp; Sharing Hub Pins</span>
            </h3>
            <div className="space-y-2">
              {snapshot.hubPins.map((pin) => (
                <div key={pin.id} className="p-3 rounded-xl bg-[#F2F8F3] dark:bg-[#1C2D25] text-xs">
                  <p className="font-semibold">{pin.name}</p>
                  <p className="text-[11px] text-[#4B6054] dark:text-[#B6CBC0]">
                    {pin.hubType} · {pin.neighborhood} · {pin.hours} · ({pin.lat.toFixed(4)}, {pin.lng.toFixed(4)})
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 4: VOICE DRAFTS, CALL LOGS & CALLBACKS */}
      {section === 'voice' && snapshot && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold">Human-Reviewed Voice Drafts &amp; Call Center Queue</h2>
              <p className="text-xs text-[#4B6054] dark:text-[#B6CBC0]">
                AI never publishes or certifies food safety independently—every voice/WhatsApp draft requires explicit human review.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenVoiceStudio}
              className="px-4 py-2 rounded-xl bg-[#146B45] text-white text-xs font-semibold cursor-pointer"
            >
              Launch Voice Calling Studio
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-5 space-y-3">
              <h3 className="text-xs font-bold">Voice-to-Draft Listings ({snapshot.voiceDrafts.length})</h3>
              {snapshot.voiceDrafts.length === 0 ? (
                <p className="text-xs text-[#4B6054]">No voice drafts queued yet. Open Voice Studio to create one.</p>
              ) : (
                snapshot.voiceDrafts.map((d) => (
                  <div key={d.id} className="p-3 rounded-xl bg-[#F2F8F3] dark:bg-[#1C2D25] space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">{d.parsedTitle}</span>
                      <span className="font-mono text-[10px]">{d.language.toUpperCase()} · {d.status}</span>
                    </div>
                    <p className="text-[11px] text-[#4B6054] dark:text-[#B6CBC0]">
                      {d.parsedMeals} meals · {d.parsedStorageClass} · {d.sourceChannel}
                    </p>
                    {d.status === 'Needs Human Review' && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (!requireSignedIn()) return;
                            void runAction(() => v42Api.reviewVoiceDraft(d.id, 'approve'), 'Draft approved & published to batch queue.');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[#146B45] text-white text-[11px] font-semibold cursor-pointer"
                        >
                          Approve to Listed
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!requireSignedIn()) return;
                            void runAction(() => v42Api.reviewVoiceDraft(d.id, 'reject'), 'Draft rejected.');
                          }}
                          className="px-2.5 py-1 rounded-lg border border-red-300 text-red-700 text-[11px] font-semibold cursor-pointer"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-5 space-y-3">
              <h3 className="text-xs font-bold">Dropped-Call Callback Queue ({snapshot.callbacks.length})</h3>
              {snapshot.callbacks.length === 0 ? (
                <p className="text-xs text-[#4B6054]">No queued callback tickets.</p>
              ) : (
                snapshot.callbacks.map((cb) => (
                  <div key={cb.id} className="p-3 rounded-xl bg-[#F2F8F3] dark:bg-[#1C2D25] flex items-center justify-between text-xs">
                    <div>
                      <p className="font-semibold">{cb.callerLabel}</p>
                      <p className="text-[11px] text-[#4B6054]">
                        {cb.reason} · {cb.language.toUpperCase()} · {cb.status}
                      </p>
                    </div>
                    {cb.status === 'Queued' && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!requireSignedIn()) return;
                          void runAction(() => v42Api.resolveCallback(cb.id), 'Callback marked Resolved.');
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#20A66A] text-white text-[11px] font-semibold cursor-pointer"
                      >
                        Resolve
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-5 space-y-2">
            <h3 className="text-xs font-bold">Auditable Call Lifecycle Logs ({snapshot.voiceCalls.length})</h3>
            {snapshot.voiceCalls.length === 0 ? (
              <p className="text-xs text-[#4B6054]">No voice calls recorded yet.</p>
            ) : (
              <div className="divide-y divide-[#D4E4D8] dark:divide-[#274035] text-xs">
                {snapshot.voiceCalls.map((c) => (
                  <div key={c.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-semibold">{c.id}</span> · {c.channel} · {c.language.toUpperCase()} · {c.status} · {c.durationSec}s
                      {c.dtmfDigits.length > 0 && <span className="ml-2 font-mono">DTMF: {c.dtmfDigits.join('')}</span>}
                    </div>
                    <span className="text-[11px] text-[#4B6054]">
                      {c.accuracyRating ? `Accuracy: ${c.accuracyRating}/5` : 'Unrated'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 5: GOVERNANCE, DUAL-ADMIN APPROVAL & SYSTEM HEALTH */}
      {section === 'governance' && snapshot && health && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-5 space-y-4">
            <h3 className="inline-flex items-center gap-1.5 font-display text-base font-bold">
              <ShieldAlert className="w-4 h-4 text-[#146B45]" />
              <span>Emergency Surge Toggle &amp; Dual-Admin Approval</span>
            </h3>

            <div className="p-3.5 rounded-xl bg-[#F2F8F3] dark:bg-[#1C2D25] space-y-2 text-xs">
              <p className="font-semibold">
                Surge Status: {snapshot.surgeMode.active ? `ACTIVE (${snapshot.surgeMode.radiusMultiplier}× radius)` : 'Inactive'}
              </p>
              <div className="flex gap-2">
                <input
                  value={surgeReason}
                  onChange={(e) => setSurgeReason(e.target.value)}
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-[#D4E4D8] text-xs"
                  placeholder="Surge reason"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!requireSignedIn()) return;
                    void runAction(
                      () => v42Api.setSurgeMode(!snapshot.surgeMode.active, surgeReason, 2),
                      `Surge mode ${!snapshot.surgeMode.active ? 'enabled' : 'disabled'}.`
                    );
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#146B45] text-white text-xs font-semibold cursor-pointer"
                >
                  {snapshot.surgeMode.active ? 'Disable' : 'Enable 2×'}
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold">Request High-Risk Dual-Admin Action</p>
              <div className="flex gap-2">
                <input
                  placeholder="Action summary (e.g., Override NGO verification)"
                  value={approvalSummary}
                  onChange={(e) => setApprovalSummary(e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded-xl border border-[#D4E4D8] text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!requireSignedIn() || !approvalSummary.trim()) return;
                    void runAction(
                      () => v42Api.requestDualApproval('ngo_verification_override', approvalSummary),
                      'Dual-Admin approval request created (requires second distinct admin).'
                    );
                    setApprovalSummary('');
                  }}
                  className="px-3 py-1.5 rounded-xl bg-[#202B25] text-white text-xs font-semibold cursor-pointer"
                >
                  Request
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {snapshot.dualApprovals.map((apr) => (
                <div key={apr.id} className="p-3 rounded-xl border border-[#D4E4D8] text-xs flex items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold">{apr.summary}</p>
                    <p className="text-[11px] text-[#4B6054]">
                      {apr.approvals.length}/2 approvals · {apr.status}
                    </p>
                  </div>
                  {apr.status === 'Pending' && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!requireSignedIn()) return;
                        void runAction(() => v42Api.approveDualAction(apr.id), 'Second admin sign-off attempted.');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#20A66A] text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Co-Sign
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* System Health & Webhook Tester */}
          <div className="rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="inline-flex items-center gap-1.5 font-display text-base font-bold">
                <ShieldCheck className="w-4 h-4 text-[#20A66A]" />
                <span>System Health &amp; Integration Diagnostics</span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  if (!requireSignedIn()) return;
                  void runAction(() => v42Api.webhookTest(), 'Internal webhook route validated safely.');
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[#D4E4D8] text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Test Webhook</span>
              </button>
            </div>
            <div className="space-y-2.5">
              {health.integrations.map((intg) => (
                <div
                  key={intg.id}
                  className="p-3 rounded-xl bg-[#F2F8F3] dark:bg-[#1C2D25] border border-[#D4E4D8] dark:border-[#274035] text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{intg.name}</span>
                    <span
                      className={`font-mono text-[11px] font-semibold ${
                        intg.configured ? 'text-[#146B45] dark:text-[#A8D96C]' : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {intg.statusLabel}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#4B6054] dark:text-[#B6CBC0] mt-1">{intg.note}</p>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-[#4B6054] dark:text-[#B6CBC0] font-mono">
              Disk Store: {health.storageOk ? 'OK' : 'Error'} · Firestore Config: {health.firestoreConfigPresent ? 'Present' : 'Missing'} · Mode: {health.mode}
            </p>
          </div>
        </div>
      )}
      {/* SECTION 6: ZERO-LOGIN QR VENUE STANDEES */}
      {section === 'standees' && snapshot && (
        <VenueStandeesTab
          standees={snapshot.venueStandees}
          submissions={snapshot.expressSubmissions}
          requireSignedIn={requireSignedIn}
          onRefresh={refresh}
          onNotice={setNotice}
          onError={setError}
        />
      )}
    </div>
  );
};
