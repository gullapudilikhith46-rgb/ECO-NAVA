import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { econovaApi } from '../services/api.ts';
import type {
  DumpingReportStatus,
  NextGenDashboardSnapshot,
  OperationalDecisionResult,
  ReasoningFeedbackRecord,
  WasteRecognitionCategory,
} from '../types/econova.ts';

export const AdminNextGenSection: React.FC = () => {
  const [snapshot, setSnapshot] = useState<NextGenDashboardSnapshot | null>(null);
  const [intelOverview, setIntelOverview] = useState<{
    totalSolved: number;
    totalQuestionBank: number;
    totalMockTests: number;
    totalTestAttempts: number;
    openFeedbackCount: number;
    categoryCounts: Record<string, number>;
    recentFeedback: ReasoningFeedbackRecord[];
  } | null>(null);
  const [suspicious, setSuspicious] = useState<OperationalDecisionResult | null>(null);
  const [aiReport, setAiReport] = useState<{
    headline: string;
    executiveSummary: string;
    strengths: string[];
    risks: string[];
    actionPlan: string[];
    model: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [reportLoading, setReportLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [partnerForm, setPartnerForm] = useState({
    name: '',
    serviceArea: 'Bhimavaram Central',
    contactEmail: '',
    contactPhone: '',
    authorizationRef: '',
    acceptedCategories: ['Plastic', 'Paper', 'Metal'] as WasteRecognitionCategory[],
  });
  const [campaignForm, setCampaignForm] = useState({
    title: '',
    description: '',
    serviceArea: 'All Areas',
    targetKg: 250,
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
    rewardPoints: 100,
  });

  const flash = (m: string) => {
    setNotice(m);
    setTimeout(() => setNotice((p) => (p === m ? null : p)), 3500);
  };

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [snapRes, intelRes, suspRes] = await Promise.all([
        econovaApi.nextGen.snapshot(),
        econovaApi.intelligence.adminOverview(),
        econovaApi.intelligence.runDecision({ type: 'suspicious-activity' }),
      ]);
      setSnapshot(snapRes.snapshot);
      setIntelOverview(intelRes.overview);
      setSuspicious(suspRes.decision);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load governance metrics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleFeedbackStatus = async (id: string, status: 'reviewed' | 'resolved') => {
    try {
      await econovaApi.intelligence.updateFeedback(id, status, `Marked ${status} by admin.`);
      flash(`AI feedback marked ${status}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleDumpingStatus = async (id: string, status: DumpingReportStatus) => {
    try {
      await econovaApi.nextGen.updateDumpingReport(id, status, `Updated to ${status}`);
      flash(`Dumping report marked ${status}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleAddPartner = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await econovaApi.nextGen.createPartner({ ...partnerForm, verified: true });
      setPartnerForm({ ...partnerForm, name: '', contactEmail: '', contactPhone: '', authorizationRef: '' });
      flash('Verified recycling partner added.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add partner.');
    }
  };

  const handleAddCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await econovaApi.nextGen.createCampaign(campaignForm);
      setCampaignForm({ ...campaignForm, title: '', description: '' });
      flash('Community eco challenge published.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create campaign.');
    }
  };

  const handleGenerateAiReport = async () => {
    setReportLoading(true);
    setError(null);
    try {
      const res = await econovaApi.nextGen.generateAdminReport();
      setAiReport(res.report);
      flash('Generated honest AI executive summary from real database metrics.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI report generation unavailable.');
    } finally {
      setReportLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Brain className="w-5 h-5 text-[#2D6A4F]" /> AI Intelligence &amp; Next-Gen Governance
          </h2>
          <p className="text-xs text-slate-500">Review reported AI answers, illegal dumping tickets, recycling partners, campaigns, suspicious activity, and AI executive reports.</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => void handleGenerateAiReport()}
            disabled={reportLoading}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] text-white text-xs font-bold"
          >
            {reportLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            Generate AI Report
          </button>
          <button
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 px-4 py-2.5 text-xs text-red-700 flex items-center gap-2">
          <XCircle className="w-4 h-4" /> {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 px-4 py-2.5 text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" /> {notice}
        </div>
      )}

      {intelOverview && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[
            ['Solved Questions', intelOverview.totalSolved],
            ['Question Bank', intelOverview.totalQuestionBank],
            ['Mock Tests', intelOverview.totalMockTests],
            ['Test Attempts', intelOverview.totalTestAttempts],
            ['Open AI Flags', intelOverview.openFeedbackCount],
          ].map(([k, v]) => (
            <div key={String(k)} className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4">
              <div className="text-[11px] uppercase font-semibold text-slate-500">{k}</div>
              <div className="text-2xl font-extrabold text-[#1B4332] dark:text-emerald-300">{v}</div>
            </div>
          ))}
        </div>
      )}

      {aiReport && (
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/20 p-5 space-y-3 text-sm">
          <div className="font-bold text-[#1B4332] dark:text-emerald-300">{aiReport.headline}</div>
          <p className="text-slate-700 dark:text-slate-200">{aiReport.executiveSummary}</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div><strong className="text-emerald-800 dark:text-emerald-300">Strengths:</strong><ul className="list-disc pl-4 mt-1">{aiReport.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul></div>
            <div><strong className="text-amber-800 dark:text-amber-300">Risks:</strong><ul className="list-disc pl-4 mt-1">{aiReport.risks.map((s, i) => <li key={i}>{s}</li>)}</ul></div>
            <div><strong className="text-slate-800 dark:text-slate-200">Action Plan:</strong><ul className="list-disc pl-4 mt-1">{aiReport.actionPlan.map((s, i) => <li key={i}>{s}</li>)}</ul></div>
          </div>
        </div>
      )}

      {suspicious && (
        <div className="rounded-2xl border border-amber-200 dark:border-amber-800 bg-white dark:bg-slate-900 p-5 space-y-2">
          <h3 className="text-sm font-bold flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-amber-600" /> {suspicious.summary}</h3>
          {suspicious.items.map((item, idx) => (
            <div key={idx} className="text-xs rounded-lg bg-amber-50 dark:bg-amber-950/30 px-3 py-2">
              <strong>{String(item.kind)}</strong>: {String(item.detail)} ({String(item.userName)})
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Reported AI Answers */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h3 className="text-sm font-bold">Reported AI Answers ({intelOverview?.recentFeedback.length ?? 0})</h3>
          {(intelOverview?.recentFeedback ?? []).length === 0 ? (
            <p className="text-xs text-slate-500">No flagged AI answers pending review.</p>
          ) : (
            intelOverview?.recentFeedback.map((fb) => (
              <div key={fb.id} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <strong>{fb.userName}</strong>
                  <span className="uppercase font-semibold text-amber-700">{fb.status}</span>
                </div>
                <div className="text-slate-600 dark:text-slate-300">Q: {fb.questionText}</div>
                <div className="text-red-700 dark:text-red-300">Issue: {fb.reportedIssue}</div>
                {fb.status !== 'resolved' && (
                  <div className="flex gap-2 pt-1">
                    <button onClick={() => void handleFeedbackStatus(fb.id, 'reviewed')} className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 font-semibold">Mark Reviewed</button>
                    <button onClick={() => void handleFeedbackStatus(fb.id, 'resolved')} className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 font-semibold">Resolve</button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {/* Illegal Dumping Management */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h3 className="text-sm font-bold flex items-center gap-1.5"><ShieldAlert className="w-4 h-4 text-red-600" /> Illegal Dumping Reports ({snapshot?.dumpingReports.length ?? 0})</h3>
          {(snapshot?.dumpingReports ?? []).length === 0 ? (
            <p className="text-xs text-slate-500">No illegal dumping reports submitted.</p>
          ) : (
            snapshot?.dumpingReports.map((r) => (
              <div key={r.id} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 text-xs space-y-2">
                <div className="flex justify-between">
                  <strong>{r.title} ({r.severity})</strong>
                  <span className="font-semibold text-amber-700">{r.status}</span>
                </div>
                <div className="text-slate-500">{r.locationLabel} · {r.serviceArea}</div>
                <div className="flex flex-wrap gap-1.5">
                  {(['Reported', 'Under Investigation', 'Cleaned Up'] as DumpingReportStatus[]).map((st) => (
                    <button
                      key={st}
                      onClick={() => void handleDumpingStatus(r.id, st)}
                      className={`px-2.5 py-1 rounded-lg font-semibold ${r.status === st ? 'bg-[#1B4332] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'}`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={handleAddPartner} className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h3 className="text-sm font-bold flex items-center gap-1.5"><Plus className="w-4 h-4" /> Register Verified Recycling Partner</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input required value={partnerForm.name} onChange={(e) => setPartnerForm({ ...partnerForm, name: e.target.value })} placeholder="Partner name" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs" />
            <input value={partnerForm.serviceArea} onChange={(e) => setPartnerForm({ ...partnerForm, serviceArea: e.target.value })} placeholder="Service area" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs" />
            <input value={partnerForm.contactEmail} onChange={(e) => setPartnerForm({ ...partnerForm, contactEmail: e.target.value })} placeholder="Email" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs" />
            <input value={partnerForm.authorizationRef} onChange={(e) => setPartnerForm({ ...partnerForm, authorizationRef: e.target.value })} placeholder="Auth / PCB ref #" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs" />
          </div>
          <button className="px-4 py-1.5 rounded-lg bg-[#2D6A4F] text-white text-xs font-bold">Save Partner</button>
        </form>

        <form onSubmit={handleAddCampaign} className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h3 className="text-sm font-bold flex items-center gap-1.5"><Plus className="w-4 h-4" /> Launch Community Eco Challenge</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input required value={campaignForm.title} onChange={(e) => setCampaignForm({ ...campaignForm, title: e.target.value })} placeholder="Campaign title" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs" />
            <input value={campaignForm.serviceArea} onChange={(e) => setCampaignForm({ ...campaignForm, serviceArea: e.target.value })} placeholder="Area" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs" />
            <input type="number" value={campaignForm.targetKg} onChange={(e) => setCampaignForm({ ...campaignForm, targetKg: Number(e.target.value) })} placeholder="Target kg" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs" />
            <input type="number" value={campaignForm.rewardPoints} onChange={(e) => setCampaignForm({ ...campaignForm, rewardPoints: Number(e.target.value) })} placeholder="Reward points" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs" />
          </div>
          <button className="px-4 py-1.5 rounded-lg bg-[#1B4332] text-white text-xs font-bold">Publish Campaign</button>
        </form>
      </div>
    </div>
  );
};
