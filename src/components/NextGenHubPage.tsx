import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Building2,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileBadge2,
  Gift,
  Layers,
  Loader2,
  MapPin,
  Radio,
  Recycle,
  RefreshCw,
  ShieldAlert,
  Truck,
  Users,
  Wrench,
  XCircle,
} from 'lucide-react';
import { econovaApi } from '../services/api.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import type {
  NextGenDashboardSnapshot,
  WasteRecognitionCategory,
} from '../types/econova.ts';

type HubTab = 'bins' | 'corporate' | 'dumping' | 'fleet' | 'plans';

const WASTE_CATEGORIES: WasteRecognitionCategory[] = [
  'Biodegradable',
  'Recyclable',
  'Plastic',
  'Paper',
  'Glass',
  'Metal',
  'Food waste',
  'Non-biodegradable',
  'Hazardous waste',
];

export const NextGenHubPage: React.FC = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [tab, setTab] = useState<HubTab>('bins');
  const [snapshot, setSnapshot] = useState<NextGenDashboardSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Forms state
  const [binForm, setBinForm] = useState({
    label: '',
    locationName: '',
    serviceArea: 'Bhimavaram Central',
    wasteStream: 'Biodegradable' as WasteRecognitionCategory,
    capacityLiters: 240,
    overflowThresholdPct: 80,
  });
  const [corpForm, setCorpForm] = useState({
    companyName: '',
    industry: 'Hospitality',
    contactEmail: '',
    contactPhone: '',
    estimatedMonthlyKg: 500,
    locationName: 'Main Branch',
    address: '',
    serviceArea: 'Bhimavaram Central',
  });
  const [certBookingId, setCertBookingId] = useState('');
  const [certPartnerName, setCertPartnerName] = useState('EcoNova Verified Recovery Partner');
  const [dumpForm, setDumpForm] = useState({
    title: '',
    description: '',
    locationLabel: '',
    serviceArea: 'Bhimavaram Central',
    severity: 'Medium' as 'Low' | 'Medium' | 'High',
  });
  const [dumpCoords, setDumpCoords] = useState<{ lat: number; lng: number } | undefined>(undefined);
  const [attNote, setAttNote] = useState('');
  const [mntForm, setMntForm] = useState({
    vehicleNumber: '',
    driverName: '',
    odometerKm: 12000,
    serviceType: 'Routine Brake & Tyre Check',
    nextServiceKm: 15000,
    nextServiceDate: new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10),
    notes: '',
  });
  const [saving, setSaving] = useState(false);

  const flash = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((p) => (p === msg ? null : p)), 3500);
  };

  const loadSnapshot = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await econovaApi.nextGen.snapshot();
      setSnapshot(res.snapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Next-Gen Hub.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSnapshot();
  }, []);

  const handleRegisterBin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await econovaApi.nextGen.registerBin(binForm);
      setBinForm({ ...binForm, label: '', locationName: '' });
      flash('Smart bin registered. Awaiting real IoT sensor telemetry.');
      await loadSnapshot();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to register bin.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateCorporate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await econovaApi.nextGen.createCorporate({
        companyName: corpForm.companyName,
        industry: corpForm.industry,
        contactEmail: corpForm.contactEmail,
        contactPhone: corpForm.contactPhone,
        estimatedMonthlyKg: corpForm.estimatedMonthlyKg,
        locations: [
          {
            name: corpForm.locationName,
            address: corpForm.address,
            serviceArea: corpForm.serviceArea,
            contactName: user?.fullName ?? 'Manager',
            contactPhone: corpForm.contactPhone,
          },
        ],
      });
      setCorpForm({ ...corpForm, companyName: '', address: '' });
      flash('Corporate multi-location account saved.');
      await loadSnapshot();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create corporate account.');
    } finally {
      setSaving(false);
    }
  };

  const handleIssueCert = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await econovaApi.nextGen.issueCertificate(certBookingId.trim(), certPartnerName);
      setCertBookingId('');
      flash('Verified recycling certificate issued from completed booking.');
      await loadSnapshot();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Certificate requires a real Completed booking ID.');
    } finally {
      setSaving(false);
    }
  };

  const downloadCertificateTxt = (cert: NextGenDashboardSnapshot['certificates'][number]) => {
    const content = [
      'ECONOVA DIGITAL RECYCLING CERTIFICATE',
      `Certificate No: ${cert.certificateNumber}`,
      `Verification Hash: ${cert.verificationHash}`,
      `Booking ID: ${cert.bookingId}`,
      `Issued To: ${cert.issuedToName}`,
      `Recycling Partner: ${cert.partnerName}`,
      `Waste Category: ${cert.wasteCategory}`,
      `Verified Quantity: ${cert.verifiedKg} kg`,
      `Pickup Date: ${cert.pickupDate}`,
      `Service Area: ${cert.serviceArea}`,
      `Issued At: ${cert.issuedAt}`,
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${cert.certificateNumber}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCaptureDumpGps = () => {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported in this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setDumpCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        flash('GPS location attached to report.');
      },
      () => setError('Could not access GPS location. Please allow location access.')
    );
  };

  const handleCreateDumpReport = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await econovaApi.nextGen.createDumpingReport({
        ...dumpForm,
        coords: dumpCoords,
      });
      setDumpForm({ ...dumpForm, title: '', description: '', locationLabel: '' });
      setDumpCoords(undefined);
      flash('Illegal dumping report submitted and admins notified.');
      await loadSnapshot();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit report.');
    } finally {
      setSaving(false);
    }
  };

  const handleClockAttendance = async (action: 'clock-in' | 'clock-out') => {
    setSaving(true);
    setError(null);
    try {
      await econovaApi.nextGen.clockAttendance(action, attNote);
      setAttNote('');
      flash(`Recorded staff ${action}.`);
      await loadSnapshot();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Attendance log failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleLogMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await econovaApi.nextGen.logMaintenance(mntForm);
      setMntForm({ ...mntForm, vehicleNumber: '', notes: '' });
      flash('Vehicle maintenance & predictive flag logged.');
      await loadSnapshot();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Maintenance log failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubscribe = async (planId: string) => {
    setSaving(true);
    setError(null);
    try {
      const res = await econovaApi.nextGen.subscribe(planId);
      flash(res.subscription.note);
      await loadSnapshot();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save plan request.');
    } finally {
      setSaving(false);
    }
  };

  const handleJoinCampaign = async (id: string) => {
    try {
      await econovaApi.nextGen.joinCampaign(id);
      flash('Joined eco challenge campaign!');
      await loadSnapshot();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join campaign.');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="rounded-3xl bg-gradient-to-br from-[#1B4332] via-[#2D6A4F] to-[#1B4332] text-white p-7 sm:p-8 shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 text-emerald-100 text-xs font-semibold">
              <Layers className="w-3.5 h-3.5" /> EcoNova Smart Ecosystem
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              Next-Generation Operations &amp; Community Hub
            </h1>
            <p className="text-emerald-100 text-sm sm:text-base">
              IoT smart bin monitoring, corporate bulk accounts, verified recycling certificates, illegal dumping reports, fleet logs, plans, referrals, and eco challenges — backed strictly by real database records.
            </p>
          </div>
          <button
            onClick={() => void loadSnapshot()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-sm font-semibold"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {[
          { id: 'bins' as HubTab, label: 'Smart Bins (IoT)', icon: Radio },
          { id: 'corporate' as HubTab, label: 'Corporate & Certificates', icon: Building2 },
          { id: 'dumping' as HubTab, label: 'Illegal Dumping', icon: ShieldAlert },
          { id: 'fleet' as HubTab, label: 'Fleet & Staff Ops', icon: Truck },
          { id: 'plans' as HubTab, label: 'Plans, Referrals & Campaigns', icon: Gift },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition ${
                tab === t.id
                  ? 'bg-[#1B4332] text-white'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Icon className="w-4 h-4" /> {t.label}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-4 py-3 text-sm text-red-700 dark:text-red-300 flex items-center gap-2">
          <XCircle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {notice}
        </div>
      )}

      {loading && !snapshot ? (
        <div className="flex items-center justify-center py-12 text-slate-500">
          <Loader2 className="w-6 h-6 animate-spin mr-2" /> Loading ecosystem data...
        </div>
      ) : (
        snapshot && (
          <>
            {/* SMART BINS */}
            {tab === 'bins' && (
              <div className="space-y-6">
                <div className="rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 text-sm text-amber-900 dark:text-amber-200">
                  <strong>Real Telemetry Only:</strong> EcoNova never simulates sensor readings. Bins stay in <em>Awaiting Data</em> until authenticated hardware pushes fill levels to <code>POST /api/nextgen/bins/:id/telemetry</code> ({snapshot.iotKeyConfigured ? 'IoT device key is configured' : 'IoT device key not yet set — admin session auth is still accepted'}).
                </div>

                {isAdmin && (
                  <form onSubmit={handleRegisterBin} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    <input required value={binForm.label} onChange={(e) => setBinForm({ ...binForm, label: e.target.value })} placeholder="Bin label (e.g. BIN-01)" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                    <input required value={binForm.locationName} onChange={(e) => setBinForm({ ...binForm, locationName: e.target.value })} placeholder="Location" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                    <input value={binForm.serviceArea} onChange={(e) => setBinForm({ ...binForm, serviceArea: e.target.value })} placeholder="Service area" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                    <select value={binForm.wasteStream} onChange={(e) => setBinForm({ ...binForm, wasteStream: e.target.value as WasteRecognitionCategory })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm">
                      {WASTE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <input type="number" value={binForm.overflowThresholdPct} onChange={(e) => setBinForm({ ...binForm, overflowThresholdPct: Number(e.target.value) })} placeholder="Alert %" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                    <button disabled={saving} className="rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] text-white text-sm font-bold px-4 py-2">
                      Register Bin
                    </button>
                  </form>
                )}

                {snapshot.bins.length === 0 ? (
                  <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-10 text-center text-slate-500 text-sm">
                    No smart bins registered yet. No sensor data received yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {snapshot.bins.map((b) => (
                      <div key={b.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-3">
                        <div className="flex items-start justify-between">
                          <div>
                            <div className="font-bold text-slate-900 dark:text-white">{b.label}</div>
                            <div className="text-xs text-slate-500">{b.locationName} · {b.serviceArea}</div>
                          </div>
                          <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                            b.status === 'overflow'
                              ? 'bg-red-100 text-red-700'
                              : b.status === 'warning'
                              ? 'bg-amber-100 text-amber-800'
                              : b.status === 'normal'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-100 text-slate-600'
                          }`}>
                            {b.status === 'awaiting-data' ? 'Awaiting Sensor' : b.status}
                          </span>
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-400">Stream: {b.wasteStream} · Alert threshold: {b.overflowThresholdPct}%</div>
                        {b.lastTelemetry ? (
                          <div className="space-y-1.5">
                            <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                              <div
                                className={`h-full ${b.status === 'overflow' ? 'bg-red-600' : b.status === 'warning' ? 'bg-amber-500' : 'bg-[#2D6A4F]'}`}
                                style={{ width: `${Math.min(100, b.lastTelemetry.fillPct)}%` }}
                              />
                            </div>
                            <div className="text-xs flex justify-between text-slate-600 dark:text-slate-300">
                              <span>Fill: <strong>{b.lastTelemetry.fillPct}%</strong></span>
                              <span>Device: {b.lastTelemetry.sourceDeviceId}</span>
                            </div>
                          </div>
                        ) : (
                          <div className="text-xs italic text-slate-500">No real sensor data received yet.</div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* CORPORATE & CERTIFICATES */}
            {tab === 'corporate' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-4">
                  <h2 className="text-lg font-bold flex items-center gap-2"><Building2 className="w-5 h-5 text-[#2D6A4F]" /> Corporate Multi-Location Accounts</h2>
                  <form onSubmit={handleCreateCorporate} className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input required value={corpForm.companyName} onChange={(e) => setCorpForm({ ...corpForm, companyName: e.target.value })} placeholder="Company name" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                      <input value={corpForm.industry} onChange={(e) => setCorpForm({ ...corpForm, industry: e.target.value })} placeholder="Industry" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                      <input required type="email" value={corpForm.contactEmail} onChange={(e) => setCorpForm({ ...corpForm, contactEmail: e.target.value })} placeholder="Contact email" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                      <input required value={corpForm.contactPhone} onChange={(e) => setCorpForm({ ...corpForm, contactPhone: e.target.value })} placeholder="Phone" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                      <input value={corpForm.address} onChange={(e) => setCorpForm({ ...corpForm, address: e.target.value })} placeholder="Primary branch address" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                      <input type="number" value={corpForm.estimatedMonthlyKg} onChange={(e) => setCorpForm({ ...corpForm, estimatedMonthlyKg: Number(e.target.value) })} placeholder="Est. monthly kg" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                    </div>
                    <button disabled={saving} className="px-4 py-2 rounded-xl bg-[#1B4332] text-white text-sm font-bold">Register Corporate Account</button>
                  </form>
                  <div className="space-y-2 pt-2">
                    {snapshot.corporateAccounts.map((c) => (
                      <div key={c.id} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 text-sm">
                        <div className="font-semibold">{c.companyName} <span className="text-xs text-slate-500">({c.industry})</span></div>
                        <div className="text-xs text-slate-500">{c.locations.length} location(s) · ~{c.estimatedMonthlyKg} kg/mo</div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-4">
                  <h2 className="text-lg font-bold flex items-center gap-2"><FileBadge2 className="w-5 h-5 text-[#2D6A4F]" /> Verified Digital Certificates</h2>
                  <form onSubmit={handleIssueCert} className="space-y-3">
                    <input required value={certBookingId} onChange={(e) => setCertBookingId(e.target.value)} placeholder="Completed Booking ID (e.g. ECO-1001-...)" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                    <input value={certPartnerName} onChange={(e) => setCertPartnerName(e.target.value)} placeholder="Recycling partner name" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                    <button disabled={saving} className="px-4 py-2 rounded-xl bg-[#2D6A4F] text-white text-sm font-bold">Issue Certificate</button>
                  </form>
                  <div className="space-y-2 pt-2">
                    {snapshot.certificates.length === 0 ? (
                      <p className="text-xs text-slate-500">Certificates are issued strictly from Completed waste pickup bookings.</p>
                    ) : (
                      snapshot.certificates.map((cert) => (
                        <div key={cert.id} className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20 p-3 flex items-center justify-between gap-2">
                          <div className="text-xs">
                            <div className="font-bold">{cert.certificateNumber}</div>
                            <div>{cert.wasteCategory} · {cert.verifiedKg} kg · Hash: <code>{cert.verificationHash}</code></div>
                          </div>
                          <button onClick={() => downloadCertificateTxt(cert)} className="p-2 rounded-lg bg-[#1B4332] text-white" title="Download certificate">
                            <Download className="w-4 h-4" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                    <h3 className="text-sm font-bold flex items-center gap-1.5 mb-2"><Recycle className="w-4 h-4 text-[#2D6A4F]" /> Recycling Partners ({snapshot.recyclingPartners.length})</h3>
                    {snapshot.recyclingPartners.map((p) => (
                      <div key={p.id} className="text-xs rounded-lg bg-slate-50 dark:bg-slate-800 px-3 py-2 mb-1.5">
                        <strong>{p.name}</strong> · {p.serviceArea} · {p.acceptedCategories.join(', ')}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* ILLEGAL DUMPING */}
            {tab === 'dumping' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <form onSubmit={handleCreateDumpReport} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-3 h-fit">
                  <h2 className="text-lg font-bold flex items-center gap-2"><ShieldAlert className="w-5 h-5 text-red-600" /> Report Illegal Dumping</h2>
                  <input required value={dumpForm.title} onChange={(e) => setDumpForm({ ...dumpForm, title: e.target.value })} placeholder="Short title (e.g. Roadside plastic dump)" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                  <input required value={dumpForm.locationLabel} onChange={(e) => setDumpForm({ ...dumpForm, locationLabel: e.target.value })} placeholder="Landmark / street address" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                  <div className="grid grid-cols-2 gap-3">
                    <input value={dumpForm.serviceArea} onChange={(e) => setDumpForm({ ...dumpForm, serviceArea: e.target.value })} placeholder="Service area" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                    <select value={dumpForm.severity} onChange={(e) => setDumpForm({ ...dumpForm, severity: e.target.value as 'Low' | 'Medium' | 'High' })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm">
                      <option value="Low">Low Severity</option>
                      <option value="Medium">Medium Severity</option>
                      <option value="High">High Severity</option>
                    </select>
                  </div>
                  <textarea value={dumpForm.description} onChange={(e) => setDumpForm({ ...dumpForm, description: e.target.value })} rows={3} placeholder="Describe waste type and approximate volume..." className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={handleCaptureDumpGps} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold">
                      <MapPin className="w-4 h-4" /> {dumpCoords ? `GPS Attached (${dumpCoords.lat.toFixed(4)}, ${dumpCoords.lng.toFixed(4)})` : 'Attach GPS Location'}
                    </button>
                    <button disabled={saving} className="px-5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold">Submit Report</button>
                  </div>
                </form>

                <div className="space-y-3">
                  <h3 className="font-bold text-slate-900 dark:text-white">Submitted Reports ({snapshot.dumpingReports.length})</h3>
                  {snapshot.dumpingReports.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">No dumping reports submitted yet.</div>
                  ) : (
                    snapshot.dumpingReports.map((r) => (
                      <div key={r.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 space-y-1.5 text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold">{r.title}</span>
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">{r.status}</span>
                        </div>
                        <div className="text-xs text-slate-500">{r.locationLabel} · {r.serviceArea} · Severity: {r.severity}</div>
                        {r.description && <p className="text-xs text-slate-700 dark:text-slate-300">{r.description}</p>}
                        {r.adminNote && <div className="text-xs text-emerald-700 dark:text-emerald-300">Admin note: {r.adminNote}</div>}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* FLEET & STAFF OPS */}
            {tab === 'fleet' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-4">
                  <h2 className="text-lg font-bold flex items-center gap-2"><Clock className="w-5 h-5 text-[#2D6A4F]" /> Staff Attendance Clock</h2>
                  <input value={attNote} onChange={(e) => setAttNote(e.target.value)} placeholder="Shift note (optional)" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                  <div className="flex gap-3">
                    <button disabled={saving} onClick={() => void handleClockAttendance('clock-in')} className="flex-1 py-2.5 rounded-xl bg-[#1B4332] text-white text-sm font-bold">Clock In</button>
                    <button disabled={saving} onClick={() => void handleClockAttendance('clock-out')} className="flex-1 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-bold">Clock Out</button>
                  </div>
                  <div className="space-y-2 max-h-60 overflow-y-auto">
                    {snapshot.attendanceLogs.map((a) => (
                      <div key={a.id} className="text-xs rounded-lg bg-slate-50 dark:bg-slate-800 px-3 py-2 flex justify-between">
                        <span><strong>{a.staffName}</strong> — {a.action}</span>
                        <span className="text-slate-500">{new Date(a.timestamp).toLocaleString()}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-4">
                  <h2 className="text-lg font-bold flex items-center gap-2"><Wrench className="w-5 h-5 text-[#D97706]" /> Predictive Vehicle Maintenance</h2>
                  <form onSubmit={handleLogMaintenance} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input required value={mntForm.vehicleNumber} onChange={(e) => setMntForm({ ...mntForm, vehicleNumber: e.target.value })} placeholder="Vehicle number (AP37...)" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                    <input value={mntForm.driverName} onChange={(e) => setMntForm({ ...mntForm, driverName: e.target.value })} placeholder="Driver name" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                    <input type="number" value={mntForm.odometerKm} onChange={(e) => setMntForm({ ...mntForm, odometerKm: Number(e.target.value) })} placeholder="Odometer km" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                    <input type="number" value={mntForm.nextServiceKm} onChange={(e) => setMntForm({ ...mntForm, nextServiceKm: Number(e.target.value) })} placeholder="Next service km" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                    <input type="date" value={mntForm.nextServiceDate} onChange={(e) => setMntForm({ ...mntForm, nextServiceDate: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                    <button disabled={saving} className="rounded-xl bg-[#1B4332] text-white text-sm font-bold px-4 py-2">Log Service</button>
                  </form>
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {snapshot.maintenanceLogs.map((m) => (
                      <div key={m.id} className={`rounded-xl border p-3 text-xs ${
                        m.predictiveFlag === 'overdue'
                          ? 'border-red-300 bg-red-50 dark:bg-red-950/30'
                          : m.predictiveFlag === 'due-soon'
                          ? 'border-amber-300 bg-amber-50 dark:bg-amber-950/30'
                          : 'border-emerald-200 bg-emerald-50/40 dark:bg-emerald-950/20'
                      }`}>
                        <div className="font-bold flex justify-between">
                          <span>{m.vehicleNumber} ({m.odometerKm} km)</span>
                          <span className="uppercase">{m.predictiveFlag}</span>
                        </div>
                        <div className="mt-1">{m.predictiveMessage}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* PLANS, REFERRALS & CAMPAIGNS */}
            {tab === 'plans' && (
              <div className="space-y-6">
                {!snapshot.paymentGatewayConfigured && (
                  <div className="rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 text-sm text-amber-900 dark:text-amber-200 flex gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <strong>Payment Gateway Not Configured:</strong> Live checkout requires a server-side payment gateway key. Plan requests are saved honestly without charging or simulating payment success.
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {snapshot.pricingPlans.filter((p) => p.active).map((plan) => (
                    <div key={plan.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 flex flex-col justify-between space-y-4">
                      <div className="space-y-2">
                        <div className="text-xs font-bold uppercase text-[#2D6A4F]">{plan.audience}</div>
                        <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">{plan.name}</h3>
                        <div className="text-3xl font-extrabold text-[#1B4332] dark:text-emerald-300">
                          ₹{plan.priceInrMonthly}<span className="text-xs font-medium text-slate-500"> / month</span>
                        </div>
                        <div className="text-xs text-slate-500">{plan.includedPickupsPerMonth} pickups / month</div>
                        <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300 pt-2">
                          {plan.features.map((f, i) => <li key={i}>• {f}</li>)}
                        </ul>
                      </div>
                      <button
                        disabled={saving}
                        onClick={() => void handleSubscribe(plan.id)}
                        className="w-full py-2.5 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] text-white text-sm font-bold"
                      >
                        Request Plan
                      </button>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {snapshot.referral && (
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-3">
                      <h3 className="font-bold flex items-center gap-2"><Award className="w-5 h-5 text-[#D97706]" /> Your Referral Code</h3>
                      <div className="flex items-center justify-between bg-slate-100 dark:bg-slate-800 rounded-xl px-4 py-3">
                        <code className="text-lg font-extrabold tracking-widest text-[#1B4332] dark:text-emerald-300">
                          {snapshot.referral.referralCode}
                        </code>
                        <button
                          onClick={() => {
                            void navigator.clipboard.writeText(snapshot.referral!.referralCode);
                            flash('Referral code copied!');
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#1B4332] dark:text-emerald-300"
                        >
                          <Copy className="w-4 h-4" /> Copy
                        </button>
                      </div>
                      <div className="text-xs text-slate-500">
                        Referred users: {snapshot.referral.referredUserIds.length} · Bonus points earned: {snapshot.referral.bonusPointsEarned}
                      </div>
                    </div>
                  )}

                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-3">
                    <h3 className="font-bold flex items-center gap-2"><Users className="w-5 h-5 text-[#2D6A4F]" /> Community Eco Challenges ({snapshot.campaigns.length})</h3>
                    {snapshot.campaigns.length === 0 ? (
                      <p className="text-xs text-slate-500">No active campaigns yet. Admins can launch campaigns from Admin Dashboard.</p>
                    ) : (
                      snapshot.campaigns.map((c) => {
                        const joined = user ? c.participantIds.includes(user.id) : false;
                        return (
                          <div key={c.id} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 flex items-center justify-between gap-3">
                            <div className="text-xs">
                              <div className="font-bold text-sm">{c.title}</div>
                              <div className="text-slate-500">{c.serviceArea} · Target {c.targetKg} kg · +{c.rewardPoints} pts · {c.participantIds.length} joined</div>
                            </div>
                            <button
                              onClick={() => void handleJoinCampaign(c.id)}
                              disabled={joined}
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${joined ? 'bg-emerald-100 text-emerald-800' : 'bg-[#2D6A4F] text-white'}`}
                            >
                              {joined ? 'Joined' : 'Join'}
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            )}
          </>
        )
      )}
    </div>
  );
};
