import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Award,
  BarChart3,
  Brain,
  Building2,
  CheckCircle2,
  ClipboardList,
  Download,
  Flag,
  Headphones,
  Loader2,
  MapPin,
  Megaphone,
  MessageSquareWarning,
  PhoneCall,
  Printer,
  RefreshCw,
  Shield,
  Truck,
  Users,
} from 'lucide-react';
import { AdminVoiceCallingSection } from './AdminVoiceCallingSection.tsx';
import { AdminAiCallCenterV2 } from './AdminAiCallCenterV2.tsx';
import { AdminNextGenSection } from './AdminNextGenSection.tsx';
import { AdminNgoManagementSection } from './AdminNgoManagementSection.tsx';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { econovaApi } from '../services/api.ts';
import type {
  AuthUser,
  ComplaintPriority,
  ComplaintRecord,
  ComplaintStatus,
  DriverProfile,
  ImpactAnalyticsResponse,
  PlatformAnnouncement,
  PointTransaction,
  RewardRules,
  ServiceArea,
  WasteBooking,
  WasteBookingStatus,
} from '../types/econova.ts';

type AdminTab =
  | 'overview'
  | 'bookings'
  | 'users-drivers'
  | 'complaints'
  | 'ecopoints'
  | 'voice-calls'
  | 'voice-center-v2'
  | 'nextgen-admin'
  | 'ngos'
  | 'zones';

const COMPLAINT_STATUSES: ComplaintStatus[] = [
  'Submitted',
  'Under Review',
  'In Progress',
  'Resolved',
  'Closed',
];

const COMPLAINT_PRIORITIES: ComplaintPriority[] = ['Low', 'Normal', 'High', 'Urgent'];

export const AdminDashboardPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Overview / Reports
  const [reportFilter, setReportFilter] = useState({ startDate: '', endDate: '', category: '' });
  const [overview, setOverview] = useState<{
    analytics: ImpactAnalyticsResponse;
    totalUsers: number;
    totalDrivers: number;
    activeDrivers: number;
    complaintStats: { total: number; open: number; resolved: number };
    driverPerformance: {
      id: string;
      fullName: string;
      vehicleNumber: string;
      status: string;
      active: boolean;
      totalCompleted: number;
      locationSharingActive: boolean;
    }[];
  } | null>(null);

  // Bookings
  const [bookings, setBookings] = useState<WasteBooking[]>([]);
  const [bookingStatusFilter, setBookingStatusFilter] = useState('');

  // Users & Drivers
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [drivers, setDrivers] = useState<DriverProfile[]>([]);
  const [driverForm, setDriverForm] = useState({
    fullName: '',
    phone: '',
    email: '',
    vehicleNumber: '',
    vehicleType: 'Electric Waste Van',
    zone: 'Bhimavaram Central',
  });

  // Complaints
  const [complaints, setComplaints] = useState<ComplaintRecord[]>([]);
  const [complaintEdits, setComplaintEdits] = useState<
    Record<string, { status: ComplaintStatus; priority: ComplaintPriority; assignedStaff: string; adminResponse: string }>
  >({});

  // EcoPoints rules & transactions
  const [rules, setRules] = useState<RewardRules | null>(null);
  const [transactions, setTransactions] = useState<PointTransaction[]>([]);

  // Zones & Announcements
  const [serviceAreas, setServiceAreas] = useState<ServiceArea[]>([]);
  const [areaForm, setAreaForm] = useState({ name: '', pincode: '', dailySlotCapacity: 20, active: true });
  const [announcements, setAnnouncements] = useState<PlatformAnnouncement[]>([]);
  const [announceForm, setAnnounceForm] = useState({ title: '', message: '' });

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rep, bookRes, usersRes, drvRes, compRes, ecoRes, areaRes, annRes] = await Promise.all([
        econovaApi.reports.overview({
          startDate: reportFilter.startDate || undefined,
          endDate: reportFilter.endDate || undefined,
          category: reportFilter.category || undefined,
        }),
        econovaApi.bookings.list(),
        econovaApi.auth.listUsers(),
        econovaApi.drivers.list(),
        econovaApi.complaints.list(),
        econovaApi.ecopoints.adminList(),
        econovaApi.serviceAreas.list(),
        econovaApi.announcements.list(),
      ]);
      setOverview(rep);
      setBookings(bookRes.bookings);
      setUsers(usersRes.users);
      setDrivers(drvRes.drivers);
      setComplaints(compRes.complaints);
      setRules(ecoRes.rules);
      setTransactions(ecoRes.transactions);
      setServiceAreas(areaRes.serviceAreas);
      setAnnouncements(annRes.announcements);

      const editMap: typeof complaintEdits = {};
      compRes.complaints.forEach((c) => {
        editMap[c.id] = {
          status: c.status,
          priority: c.priority,
          assignedStaff: c.assignedStaff || '',
          adminResponse: c.adminResponse || '',
        };
      });
      setComplaintEdits(editMap);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin console.');
    } finally {
      setLoading(false);
    }
  }, [reportFilter.category, reportFilter.endDate, reportFilter.startDate]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleExcelDownload = () => {
    const header = ['Booking ID', 'Customer', 'Category', 'Est kg', 'Actual kg', 'Status', 'Date', 'Slot', 'Driver', 'Points'];
    const rows = bookings.map((b) => [
      b.id,
      b.customerName,
      b.wasteCategory,
      b.estimatedQtyKg,
      b.actualQuantityKg ?? '',
      b.status,
      b.pickupDate,
      b.timeSlot,
      b.assignedDriverName ?? '',
      b.pointsAmount,
    ]);
    const tsv = [header, ...rows].map((r) => r.map((cell) => String(cell).replaceAll('\t', ' ')).join('\t')).join('\n');
    const blob = new Blob([tsv], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'econova-bookings-report.xls';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleAssignDriver = async (bookingId: string, driverId: string) => {
    if (!driverId) return;
    setError(null);
    setNotice(null);
    try {
      const res = await econovaApi.bookings.assignDriver(bookingId, driverId);
      setBookings((prev) => prev.map((b) => (b.id === bookingId ? res.booking : b)));
      setNotice(`Assigned driver to ${bookingId}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to assign driver.');
    }
  };

  const handleBookingStatus = async (bookingId: string, status: WasteBookingStatus) => {
    setError(null);
    setNotice(null);
    try {
      const res = await econovaApi.bookings.updateStatus(bookingId, {
        status,
        note: `Admin set status to ${status}`,
      });
      setBookings((prev) => prev.map((b) => (b.id === bookingId ? res.booking : b)));
      setNotice(`Booking ${bookingId} updated to ${status}.`);
      if (status === 'Completed') void loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update booking.');
    }
  };

  const handleToggleUser = async (userId: string, disabled: boolean) => {
    setError(null);
    try {
      const res = await econovaApi.auth.setUserDisabled(userId, disabled);
      setUsers(res.users);
      setNotice(`User account ${disabled ? 'disabled' : 'enabled'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to change user status.');
    }
  };

  const handleCreateDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await econovaApi.drivers.upsert({ ...driverForm, active: true, status: 'Available' });
      setDrivers(res.drivers);
      setDriverForm({
        fullName: '',
        phone: '',
        email: '',
        vehicleNumber: '',
        vehicleType: 'Electric Waste Van',
        zone: 'Bhimavaram Central',
      });
      setNotice(`Driver ${res.driver.fullName} saved.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save driver.');
    }
  };

  const handleToggleDriverActive = async (d: DriverProfile) => {
    setError(null);
    try {
      const res = await econovaApi.drivers.upsert({
        id: d.id,
        fullName: d.fullName,
        phone: d.phone,
        email: d.email,
        vehicleNumber: d.vehicleNumber,
        vehicleType: d.vehicleType,
        zone: d.zone,
        active: !d.active,
        status: d.status,
      });
      setDrivers(res.drivers);
      setNotice(`Driver ${d.fullName} ${!d.active ? 'activated' : 'deactivated'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update driver.');
    }
  };

  const handleSaveComplaint = async (id: string) => {
    const edit = complaintEdits[id];
    if (!edit) return;
    setError(null);
    setNotice(null);
    try {
      const res = await econovaApi.complaints.update(id, edit);
      setComplaints((prev) => prev.map((c) => (c.id === id ? res.complaint : c)));
      setNotice(`Complaint ${id} updated.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update complaint.');
    }
  };

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rules) return;
    setError(null);
    setNotice(null);
    try {
      const res = await econovaApi.ecopoints.updateRules({
        pointsPerKg: Number(rules.pointsPerKg),
        segregationBonusPoints: Number(rules.segregationBonusPoints),
        recyclableBonusPoints: Number(rules.recyclableBonusPoints),
        minKgForBonus: Number(rules.minKgForBonus),
        maxDailyBookingsPerUser: Number(rules.maxDailyBookingsPerUser),
      });
      setRules(res.rules);
      setNotice('EcoPoints reward rules updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update reward rules.');
    }
  };

  const handleFlagTx = async (tx: PointTransaction) => {
    setError(null);
    try {
      const res = await econovaApi.ecopoints.flagTransaction(tx.id, !tx.flaggedSuspicious);
      setTransactions((prev) => prev.map((t) => (t.id === tx.id ? res.transaction : t)));
      setNotice(`Transaction ${tx.id} ${res.transaction.flaggedSuspicious ? 'flagged' : 'unflagged'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update flag.');
    }
  };

  const handleAddArea = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await econovaApi.serviceAreas.upsert({
        ...areaForm,
        dailySlotCapacity: Number(areaForm.dailySlotCapacity),
      });
      setServiceAreas(res.serviceAreas);
      setAreaForm({ name: '', pincode: '', dailySlotCapacity: 20, active: true });
      setNotice(`Service area "${res.serviceArea.name}" saved.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save service area.');
    }
  };

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await econovaApi.announcements.publish(announceForm.title, announceForm.message);
      setAnnouncements(res.announcements);
      setAnnounceForm({ title: '', message: '' });
      setNotice('Announcement published and users notified.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish announcement.');
    }
  };

  const filteredBookings = bookingStatusFilter
    ? bookings.filter((b) => b.status === bookingStatusFilter)
    : bookings;

  const filteredUsers = userSearch.trim()
    ? users.filter(
        (u) =>
          u.fullName.toLowerCase().includes(userSearch.toLowerCase()) ||
          u.email.toLowerCase().includes(userSearch.toLowerCase())
      )
    : users;

  const navTabs: { id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'overview', label: 'Overview & Reports', icon: BarChart3 },
    { id: 'bookings', label: 'Bookings & Dispatch', icon: ClipboardList },
    { id: 'users-drivers', label: 'Users & Drivers', icon: Users },
    { id: 'complaints', label: 'Complaints', icon: MessageSquareWarning },
    { id: 'ecopoints', label: 'EcoPoints & Rules', icon: Award },
    { id: 'voice-calls', label: 'AI Voice Calls', icon: PhoneCall },
    { id: 'voice-center-v2', label: 'AI Call Center (v2)', icon: Headphones },
    { id: 'nextgen-admin', label: 'AI Intel & Next-Gen', icon: Brain },
    { id: 'ngos', label: 'NGO Verification', icon: Building2 },
    { id: 'zones', label: 'Zones & Alerts', icon: MapPin },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-stone-900">
            <Shield className="h-6 w-6 text-[#1B4332]" />
            Admin Control Center
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            Operations, dispatch, user access, complaints, EcoPoints rules, and exportable reports.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="inline-flex items-center gap-2 rounded-lg border border-stone-200 bg-white px-3.5 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 print:hidden"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#1B4332]" />
          <span>{notice}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Sidebar */}
        <aside className="flex gap-1.5 overflow-x-auto pb-1 lg:col-span-3 lg:flex-col lg:overflow-visible print:hidden">
          {navTabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`flex shrink-0 items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-sm font-medium transition-colors ${
                  active
                    ? 'border-[#1B4332] bg-[#1B4332] text-white'
                    : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {t.label}
              </button>
            );
          })}
        </aside>

        {/* Main Content */}
        <div className="space-y-5 lg:col-span-9">
          {loading && !overview ? (
            <div className="flex items-center justify-center rounded-xl border border-stone-200 bg-white py-16 text-stone-500">
              <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#1B4332]" />
              Loading admin dashboard...
            </div>
          ) : activeTab === 'overview' && overview ? (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-stone-200 bg-white p-4">
                  <p className="text-xs font-medium text-stone-500">Registered Users</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-stone-900">{overview.totalUsers}</p>
                </div>
                <div className="rounded-xl border border-stone-200 bg-white p-4">
                  <p className="text-xs font-medium text-stone-500">Active Drivers</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-[#1B4332]">
                    {overview.activeDrivers} / {overview.totalDrivers}
                  </p>
                </div>
                <div className="rounded-xl border border-stone-200 bg-white p-4">
                  <p className="text-xs font-medium text-stone-500">Total Collected</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-stone-900">
                    {overview.analytics.measured.totalWasteKg.toFixed(1)} kg
                  </p>
                  <p className="text-xs text-stone-500">
                    {overview.analytics.measured.recyclingPct.toFixed(1)}% recyclable
                  </p>
                </div>
                <div className="rounded-xl border border-stone-200 bg-white p-4">
                  <p className="text-xs font-medium text-stone-500">Open Complaints</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-[#D97706]">
                    {overview.complaintStats.open}
                  </p>
                  <p className="text-xs text-stone-500">
                    {overview.complaintStats.resolved} resolved
                  </p>
                </div>
              </div>

              {/* Filter & Exports */}
              <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-stone-200 bg-white p-4">
                <div className="flex flex-wrap gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-stone-500">Start Date</label>
                    <input
                      type="date"
                      value={reportFilter.startDate}
                      onChange={(e) => setReportFilter((p) => ({ ...p, startDate: e.target.value }))}
                      className="mt-0.5 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-stone-500">End Date</label>
                    <input
                      type="date"
                      value={reportFilter.endDate}
                      onChange={(e) => setReportFilter((p) => ({ ...p, endDate: e.target.value }))}
                      className="mt-0.5 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 print:hidden">
                  <button
                    type="button"
                    onClick={() => void econovaApi.reports.downloadBookingsCsv()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B4332] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#143326]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export CSV
                  </button>
                  <button
                    type="button"
                    onClick={handleExcelDownload}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Excel (.xls)
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Print / PDF
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <section className="rounded-xl border border-stone-200 bg-white p-5">
                  <h3 className="text-sm font-semibold text-stone-900">Collections by Category (kg)</h3>
                  {overview.analytics.byCategory.length === 0 ? (
                    <p className="mt-4 text-sm text-stone-500">No completed collections yet.</p>
                  ) : (
                    <div className="mt-3 h-64 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={overview.analytics.byCategory}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                          <XAxis dataKey="category" tick={{ fontSize: 10 }} />
                          <YAxis tick={{ fontSize: 10 }} />
                          <Tooltip />
                          <Bar dataKey="kg" fill="#1B4332" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </section>

                <section className="rounded-xl border border-stone-200 bg-white p-5">
                  <h3 className="text-sm font-semibold text-stone-900">Driver Performance</h3>
                  {overview.driverPerformance.length === 0 ? (
                    <p className="mt-4 text-sm text-stone-500">No drivers registered yet.</p>
                  ) : (
                    <div className="mt-3 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-stone-200 text-stone-500">
                            <th className="py-2 pr-2">Driver</th>
                            <th className="py-2 pr-2">Vehicle</th>
                            <th className="py-2 pr-2">Status</th>
                            <th className="py-2 text-right">Completed</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100">
                          {overview.driverPerformance.map((d) => (
                            <tr key={d.id}>
                              <td className="py-2 pr-2 font-medium text-stone-900">{d.fullName}</td>
                              <td className="py-2 pr-2 font-mono text-stone-600">{d.vehicleNumber}</td>
                              <td className="py-2 pr-2 text-stone-700">{d.status}</td>
                              <td className="py-2 text-right font-semibold tabular-nums text-[#1B4332]">
                                {d.totalCompleted}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </div>
            </>
          ) : activeTab === 'bookings' ? (
            <section className="rounded-xl border border-stone-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-stone-900">
                  Bookings &amp; Driver Dispatch ({filteredBookings.length})
                </h2>
                <select
                  value={bookingStatusFilter}
                  onChange={(e) => setBookingStatusFilter(e.target.value)}
                  className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs"
                >
                  <option value="">All statuses</option>
                  <option value="Pending">Pending</option>
                  <option value="Confirmed">Confirmed</option>
                  <option value="Assigned">Assigned</option>
                  <option value="In Progress">In Progress</option>
                  <option value="Completed">Completed</option>
                  <option value="Cancelled">Cancelled</option>
                </select>
              </div>

              {filteredBookings.length === 0 ? (
                <p className="mt-6 text-sm text-stone-500">No bookings match this filter.</p>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-stone-200 uppercase text-stone-500">
                        <th className="py-2 pr-3">Booking</th>
                        <th className="py-2 pr-3">Customer</th>
                        <th className="py-2 pr-3">Category / Qty</th>
                        <th className="py-2 pr-3">Schedule</th>
                        <th className="py-2 pr-3">Assign Driver</th>
                        <th className="py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {filteredBookings.map((b) => (
                        <tr key={b.id}>
                          <td className="py-3 pr-3 font-mono font-semibold text-stone-900">{b.id}</td>
                          <td className="py-3 pr-3">
                            <p className="font-medium text-stone-900">{b.customerName}</p>
                            <p className="text-stone-500">{b.serviceArea}</p>
                          </td>
                          <td className="py-3 pr-3">
                            <p className="text-stone-800">{b.wasteCategory}</p>
                            <p className="tabular-nums text-stone-500">
                              Est {b.estimatedQtyKg} kg
                              {b.actualQuantityKg ? ` / Act ${b.actualQuantityKg} kg` : ''}
                            </p>
                          </td>
                          <td className="py-3 pr-3 text-stone-700">
                            {b.pickupDate}
                            <br />
                            {b.timeSlot}
                          </td>
                          <td className="py-3 pr-3">
                            <select
                              value={b.assignedDriverId || ''}
                              onChange={(e) => void handleAssignDriver(b.id, e.target.value)}
                              className="rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs"
                            >
                              <option value="">Select driver...</option>
                              {drivers
                                .filter((d) => d.active)
                                .map((d) => (
                                  <option key={d.id} value={d.id}>
                                    {d.fullName} ({d.vehicleNumber})
                                  </option>
                                ))}
                            </select>
                          </td>
                          <td className="py-3">
                            <select
                              value={b.status}
                              onChange={(e) =>
                                void handleBookingStatus(b.id, e.target.value as WasteBookingStatus)
                              }
                              className="rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs"
                            >
                              <option value="Pending">Pending</option>
                              <option value="Confirmed">Confirmed</option>
                              <option value="Assigned">Assigned</option>
                              <option value="In Progress">In Progress</option>
                              <option value="Completed">Completed</option>
                              <option value="Cancelled">Cancelled</option>
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : activeTab === 'users-drivers' ? (
            <div className="space-y-5">
              <section className="rounded-xl border border-stone-200 bg-white p-5">
                <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900">
                  <Truck className="h-5 w-5 text-[#1B4332]" />
                  Add Collection Driver
                </h2>
                <form onSubmit={handleCreateDriver} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <input
                    required
                    placeholder="Driver full name"
                    value={driverForm.fullName}
                    onChange={(e) => setDriverForm((p) => ({ ...p, fullName: e.target.value }))}
                    className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
                  />
                  <input
                    required
                    placeholder="Phone number"
                    value={driverForm.phone}
                    onChange={(e) => setDriverForm((p) => ({ ...p, phone: e.target.value }))}
                    className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
                  />
                  <input
                    required
                    placeholder="Vehicle number"
                    value={driverForm.vehicleNumber}
                    onChange={(e) => setDriverForm((p) => ({ ...p, vehicleNumber: e.target.value }))}
                    className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
                  />
                  <input
                    placeholder="Email (optional)"
                    value={driverForm.email}
                    onChange={(e) => setDriverForm((p) => ({ ...p, email: e.target.value }))}
                    className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
                  />
                  <input
                    placeholder="Zone"
                    value={driverForm.zone}
                    onChange={(e) => setDriverForm((p) => ({ ...p, zone: e.target.value }))}
                    className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-[#1B4332] px-4 py-2 text-sm font-medium text-white hover:bg-[#143326]"
                  >
                    Save Driver
                  </button>
                </form>

                {drivers.length > 0 && (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-stone-200 uppercase text-stone-500">
                          <th className="py-2 pr-3">Name</th>
                          <th className="py-2 pr-3">Phone</th>
                          <th className="py-2 pr-3">Vehicle</th>
                          <th className="py-2 pr-3">Status</th>
                          <th className="py-2 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {drivers.map((d) => (
                          <tr key={d.id}>
                            <td className="py-2.5 pr-3 font-medium text-stone-900">{d.fullName}</td>
                            <td className="py-2.5 pr-3 text-stone-600">{d.phone}</td>
                            <td className="py-2.5 pr-3 font-mono text-stone-700">{d.vehicleNumber}</td>
                            <td className="py-2.5 pr-3">{d.active ? d.status : 'Inactive'}</td>
                            <td className="py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => void handleToggleDriverActive(d)}
                                className="rounded border border-stone-300 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-50"
                              >
                                {d.active ? 'Deactivate' : 'Activate'}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="rounded-xl border border-stone-200 bg-white p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-stone-900">User Accounts ({users.length})</h2>
                  <input
                    type="search"
                    placeholder="Search name or email..."
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-stone-200 uppercase text-stone-500">
                        <th className="py-2 pr-3">Name</th>
                        <th className="py-2 pr-3">Email</th>
                        <th className="py-2 pr-3">Role</th>
                        <th className="py-2 text-right">Access</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {filteredUsers.map((u) => (
                        <tr key={u.id}>
                          <td className="py-2.5 pr-3 font-medium text-stone-900">{u.fullName}</td>
                          <td className="py-2.5 pr-3 text-stone-600">{u.email}</td>
                          <td className="py-2.5 pr-3 uppercase text-stone-700">{u.role}</td>
                          <td className="py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => void handleToggleUser(u.id, !u.disabled)}
                              className={`rounded border px-2.5 py-1 text-xs font-medium ${
                                u.disabled
                                  ? 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                                  : 'border-red-200 text-red-700 hover:bg-red-50'
                              }`}
                            >
                              {u.disabled ? 'Enable' : 'Disable'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          ) : activeTab === 'complaints' ? (
            <section className="space-y-4 rounded-xl border border-stone-200 bg-white p-5">
              <h2 className="text-base font-semibold text-stone-900">
                Manage Complaints ({complaints.length})
              </h2>
              {complaints.length === 0 ? (
                <p className="text-sm text-stone-500">No complaints submitted yet.</p>
              ) : (
                complaints.map((c) => {
                  const edit = complaintEdits[c.id];
                  if (!edit) return null;
                  return (
                    <div key={c.id} className="rounded-xl border border-stone-200 bg-stone-50/50 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-mono text-sm font-bold text-stone-900">{c.id}</span>
                          <span className="ml-2 text-xs font-medium text-stone-600">{c.category}</span>
                          <span className="ml-2 text-xs text-stone-500">by {c.customerName}</span>
                        </div>
                        <span className="text-xs text-stone-500">
                          {new Date(c.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                      <p className="text-sm text-stone-800">{c.description}</p>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <select
                          value={edit.status}
                          onChange={(e) =>
                            setComplaintEdits((p) => ({
                              ...p,
                              [c.id]: { ...edit, status: e.target.value as ComplaintStatus },
                            }))
                          }
                          className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                        >
                          {COMPLAINT_STATUSES.map((s) => (
                            <option key={s} value={s}>{s}</option>
                          ))}
                        </select>
                        <select
                          value={edit.priority}
                          onChange={(e) =>
                            setComplaintEdits((p) => ({
                              ...p,
                              [c.id]: { ...edit, priority: e.target.value as ComplaintPriority },
                            }))
                          }
                          className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                        >
                          {COMPLAINT_PRIORITIES.map((p) => (
                            <option key={p} value={p}>{p}</option>
                          ))}
                        </select>
                        <input
                          placeholder="Assigned staff name"
                          value={edit.assignedStaff}
                          onChange={(e) =>
                            setComplaintEdits((p) => ({
                              ...p,
                              [c.id]: { ...edit, assignedStaff: e.target.value },
                            }))
                          }
                          className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <textarea
                        rows={2}
                        placeholder="Write resolution response for the customer..."
                        value={edit.adminResponse}
                        onChange={(e) =>
                          setComplaintEdits((p) => ({
                            ...p,
                            [c.id]: { ...edit, adminResponse: e.target.value },
                          }))
                        }
                        className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveComplaint(c.id)}
                        className="rounded-lg bg-[#1B4332] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#143326]"
                      >
                        Update Ticket
                      </button>
                    </div>
                  );
                })
              )}
            </section>
          ) : activeTab === 'ecopoints' && rules ? (
            <div className="space-y-5">
              <section className="rounded-xl border border-stone-200 bg-white p-5">
                <h2 className="text-base font-semibold text-stone-900">EcoPoints Rules Configuration</h2>
                <form onSubmit={handleSaveRules} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <label className="text-xs text-stone-600">
                    Points per kg
                    <input
                      type="number"
                      min="1"
                      value={rules.pointsPerKg}
                      onChange={(e) => setRules({ ...rules, pointsPerKg: Number(e.target.value) })}
                      className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm tabular-nums"
                    />
                  </label>
                  <label className="text-xs text-stone-600">
                    Segregation bonus (pts)
                    <input
                      type="number"
                      min="0"
                      value={rules.segregationBonusPoints}
                      onChange={(e) =>
                        setRules({ ...rules, segregationBonusPoints: Number(e.target.value) })
                      }
                      className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm tabular-nums"
                    />
                  </label>
                  <label className="text-xs text-stone-600">
                    Recyclable bonus (pts)
                    <input
                      type="number"
                      min="0"
                      value={rules.recyclableBonusPoints}
                      onChange={(e) =>
                        setRules({ ...rules, recyclableBonusPoints: Number(e.target.value) })
                      }
                      className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm tabular-nums"
                    />
                  </label>
                  <label className="text-xs text-stone-600">
                    Min kg for bonus
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={rules.minKgForBonus}
                      onChange={(e) => setRules({ ...rules, minKgForBonus: Number(e.target.value) })}
                      className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm tabular-nums"
                    />
                  </label>
                  <label className="text-xs text-stone-600">
                    Max daily bookings / user
                    <input
                      type="number"
                      min="1"
                      value={rules.maxDailyBookingsPerUser}
                      onChange={(e) =>
                        setRules({ ...rules, maxDailyBookingsPerUser: Number(e.target.value) })
                      }
                      className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm tabular-nums"
                    />
                  </label>
                  <div className="flex items-end">
                    <button
                      type="submit"
                      className="w-full rounded-lg bg-[#1B4332] px-4 py-2 text-sm font-medium text-white hover:bg-[#143326]"
                    >
                      Save Rules
                    </button>
                  </div>
                </form>
              </section>

              <section className="rounded-xl border border-stone-200 bg-white p-5">
                <h2 className="text-base font-semibold text-stone-900">
                  Points Transactions Audit ({transactions.length})
                </h2>
                {transactions.length === 0 ? (
                  <p className="mt-3 text-sm text-stone-500">No point transactions yet.</p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-stone-200 uppercase text-stone-500">
                          <th className="py-2 pr-3">User</th>
                          <th className="py-2 pr-3">Booking</th>
                          <th className="py-2 pr-3 text-right">Kg</th>
                          <th className="py-2 pr-3 text-right">Pts</th>
                          <th className="py-2 text-right">Flag</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {transactions.map((tx) => (
                          <tr key={tx.id}>
                            <td className="py-2 pr-3 font-medium text-stone-900">{tx.userName}</td>
                            <td className="py-2 pr-3 font-mono text-stone-600">{tx.bookingId}</td>
                            <td className="py-2 pr-3 text-right tabular-nums">{tx.verifiedKg}</td>
                            <td className="py-2 pr-3 text-right font-semibold tabular-nums text-[#1B4332]">
                              +{tx.points}
                            </td>
                            <td className="py-2 text-right">
                              <button
                                type="button"
                                onClick={() => void handleFlagTx(tx)}
                                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs ${
                                  tx.flaggedSuspicious
                                    ? 'border-red-300 bg-red-50 text-red-700'
                                    : 'border-stone-200 text-stone-600 hover:bg-stone-50'
                                }`}
                              >
                                <Flag className="h-3 w-3" />
                                {tx.flaggedSuspicious ? 'Flagged' : 'Flag'}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          ) : activeTab === 'voice-calls' ? (
            <AdminVoiceCallingSection bookings={bookings} />
          ) : activeTab === 'voice-center-v2' ? (
            <AdminAiCallCenterV2 />
          ) : activeTab === 'nextgen-admin' ? (
            <AdminNextGenSection />
          ) : activeTab === 'ngos' ? (
            <AdminNgoManagementSection />
          ) : (
            <div className="space-y-5">
              <section className="rounded-xl border border-stone-200 bg-white p-5">
                <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900">
                  <MapPin className="h-5 w-5 text-[#1B4332]" />
                  Service Areas
                </h2>
                <form onSubmit={handleAddArea} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <input
                    required
                    placeholder="Area name"
                    value={areaForm.name}
                    onChange={(e) => setAreaForm((p) => ({ ...p, name: e.target.value }))}
                    className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
                  />
                  <input
                    required
                    placeholder="Pincode"
                    value={areaForm.pincode}
                    onChange={(e) => setAreaForm((p) => ({ ...p, pincode: e.target.value }))}
                    className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
                  />
                  <input
                    type="number"
                    min="1"
                    placeholder="Slot capacity"
                    value={areaForm.dailySlotCapacity}
                    onChange={(e) =>
                      setAreaForm((p) => ({ ...p, dailySlotCapacity: Number(e.target.value) }))
                    }
                    className="rounded-lg border border-stone-300 px-3 py-2 text-sm tabular-nums"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-[#1B4332] px-4 py-2 text-sm font-medium text-white"
                  >
                    Save Area
                  </button>
                </form>
                <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {serviceAreas.map((a) => (
                    <div key={a.id} className="rounded-lg border border-stone-200 bg-stone-50 p-3 text-sm">
                      <p className="font-semibold text-stone-900">{a.name}</p>
                      <p className="text-xs text-stone-600">
                        PIN {a.pincode} · {a.dailySlotCapacity} pickups/slot ·{' '}
                        {a.active ? 'Active' : 'Inactive'}
                      </p>
                    </div>
                  ))}
                </div>
              </section>

              <section className="rounded-xl border border-stone-200 bg-white p-5">
                <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900">
                  <Megaphone className="h-5 w-5 text-[#D97706]" />
                  Publish Announcement
                </h2>
                <form onSubmit={handlePublishAnnouncement} className="mt-3 space-y-3">
                  <input
                    required
                    placeholder="Announcement title"
                    value={announceForm.title}
                    onChange={(e) => setAnnounceForm((p) => ({ ...p, title: e.target.value }))}
                    className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                  />
                  <textarea
                    required
                    rows={3}
                    placeholder="Write announcement message (broadcasts to in-app notifications)..."
                    value={announceForm.message}
                    onChange={(e) => setAnnounceForm((p) => ({ ...p, message: e.target.value }))}
                    className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-[#D97706] px-4 py-2 text-sm font-medium text-white hover:bg-[#B45309]"
                  >
                    Publish &amp; Notify Users
                  </button>
                </form>

                {announcements.length > 0 && (
                  <div className="mt-4 space-y-2">
                    {announcements.map((ann) => (
                      <div key={ann.id} className="rounded-lg border border-stone-200 bg-stone-50 p-3">
                        <p className="text-sm font-semibold text-stone-900">{ann.title}</p>
                        <p className="mt-0.5 text-xs text-stone-600">{ann.message}</p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
