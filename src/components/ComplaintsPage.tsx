import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  MessageSquareWarning,
  RefreshCw,
  Send,
  Star,
} from 'lucide-react';
import { econovaApi } from '../services/api.ts';
import type { ComplaintRecord, UploadedPhoto, WasteBooking } from '../types/econova.ts';
import { PhotoUploader } from './PhotoUploader.tsx';

const COMPLAINT_CATEGORIES = [
  'Missed Pickup',
  'Delayed Collection',
  'Unprofessional Conduct',
  'Incorrect Weight / EcoPoints',
  'App / Technical Issue',
  'General Feedback',
];

const STATUS_BADGE: Record<ComplaintRecord['status'], string> = {
  Submitted: 'bg-stone-100 text-stone-700',
  'Under Review': 'bg-amber-100 text-amber-800',
  'In Progress': 'bg-blue-100 text-blue-800',
  Resolved: 'bg-emerald-100 text-emerald-800',
  Closed: 'bg-stone-200 text-stone-700',
};

export const ComplaintsPage: React.FC = () => {
  const [complaints, setComplaints] = useState<ComplaintRecord[]>([]);
  const [bookings, setBookings] = useState<WasteBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [category, setCategory] = useState(COMPLAINT_CATEGORIES[0]);
  const [bookingId, setBookingId] = useState('');
  const [description, setDescription] = useState('');
  const [photos, setPhotos] = useState<UploadedPhoto[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Rating state
  const [ratingTarget, setRatingTarget] = useState<string | null>(null);
  const [ratingValue, setRatingValue] = useState(5);
  const [ratingFeedback, setRatingFeedback] = useState('');
  const [savingRating, setSavingRating] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [compRes, bookRes] = await Promise.all([
        econovaApi.complaints.list(),
        econovaApi.bookings.list(),
      ]);
      setComplaints(compRes.complaints);
      setBookings(bookRes.bookings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load complaints.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (description.trim().length < 10) {
      setError('Please describe the issue in at least 10 characters.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await econovaApi.complaints.create({
        category,
        description: description.trim(),
        bookingId: bookingId || undefined,
        photos,
      });
      setComplaints((prev) => [res.complaint, ...prev]);
      setDescription('');
      setBookingId('');
      setPhotos([]);
      setSuccessMsg(`Complaint submitted with reference ID ${res.complaint.id}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit complaint.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRate = async (id: string) => {
    setSavingRating(true);
    setError(null);
    try {
      const res = await econovaApi.complaints.rate(id, ratingValue, ratingFeedback.trim() || undefined);
      setComplaints((prev) => prev.map((c) => (c.id === id ? res.complaint : c)));
      setRatingTarget(null);
      setRatingFeedback('');
      setSuccessMsg(`Thank you for rating resolution of ${id}!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit rating.');
    } finally {
      setSavingRating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-stone-900">Complaints &amp; Support</h1>
          <p className="mt-1 text-sm text-stone-600">
            Report missed pickups, track resolution status, and rate completed support responses.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex items-center gap-2 rounded-lg border border-stone-200 bg-white px-3.5 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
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

      {successMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#1B4332]" />
          <span>{successMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        {/* Submit Form */}
        <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm lg:col-span-2">
          <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900">
            <MessageSquareWarning className="h-5 w-5 text-[#D97706]" />
            Submit New Ticket
          </h2>
          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <div>
              <label className="text-xs font-medium text-stone-700">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
              >
                {COMPLAINT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-medium text-stone-700">
                Linked Booking (optional)
              </label>
              <select
                value={bookingId}
                onChange={(e) => setBookingId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">None / General</option>
                {bookings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.id} — {b.wasteCategory} ({b.pickupDate})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-medium text-stone-700">Description</label>
              <textarea
                required
                rows={4}
                maxLength={1200}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Tell us what happened so our operations team can resolve it quickly..."
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
              />
              <p className="mt-1 text-right text-[11px] text-stone-400">
                {description.length} / 1200
              </p>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-stone-700">
                Instant Photo Evidence (optional)
              </label>
              <PhotoUploader photos={photos} onChange={setPhotos} maxPhotos={2} />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#1B4332] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#143326] disabled:opacity-60"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Submit Complaint
            </button>
          </form>
        </section>

        {/* Complaint Tracker */}
        <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm lg:col-span-3">
          <h2 className="text-base font-semibold text-stone-900">Your Support Tickets</h2>

          {loading && complaints.length === 0 ? (
            <div className="flex items-center justify-center py-12 text-stone-500">
              <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#1B4332]" />
              Loading tickets...
            </div>
          ) : complaints.length === 0 ? (
            <div className="mt-4 rounded-lg border border-dashed border-stone-200 p-8 text-center text-sm text-stone-500">
              You have not submitted any complaints or feedback tickets yet.
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {complaints.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-stone-200 bg-stone-50/50 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-stone-900">{item.id}</span>
                      <span
                        className={`rounded-md px-2 py-0.5 text-xs font-medium ${STATUS_BADGE[item.status]}`}
                      >
                        {item.status}
                      </span>
                      <span className="text-xs font-medium text-stone-600">{item.category}</span>
                    </div>
                    <span className="text-xs text-stone-500">
                      {new Date(item.createdAt).toLocaleDateString()}
                    </span>
                  </div>

                  {item.bookingId && (
                    <p className="mt-1 text-xs text-stone-500">
                      Booking ref: <span className="font-mono">{item.bookingId}</span>
                    </p>
                  )}

                  <p className="mt-2 text-sm text-stone-800">{item.description}</p>

                  {item.adminResponse && (
                    <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-sm text-emerald-950">
                      <p className="text-xs font-semibold uppercase tracking-wide text-[#1B4332]">
                        Admin Response {item.assignedStaff ? `· ${item.assignedStaff}` : ''}
                      </p>
                      <p className="mt-1">{item.adminResponse}</p>
                    </div>
                  )}

                  {item.rating ? (
                    <div className="mt-3 flex items-center gap-1.5 text-xs text-stone-700">
                      <div className="flex items-center">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <Star
                            key={n}
                            className={`h-3.5 w-3.5 ${
                              n <= item.rating! ? 'fill-amber-400 text-amber-400' : 'text-stone-300'
                            }`}
                          />
                        ))}
                      </div>
                      <span>Rated {item.rating}/5</span>
                      {item.ratingFeedback && (
                        <span className="text-stone-500">— &ldquo;{item.ratingFeedback}&rdquo;</span>
                      )}
                    </div>
                  ) : (
                    (item.status === 'Resolved' || item.status === 'Closed') && (
                      <div className="mt-3">
                        {ratingTarget === item.id ? (
                          <div className="space-y-2 rounded-lg border border-stone-200 bg-white p-3">
                            <p className="text-xs font-medium text-stone-700">
                              Rate our resolution
                            </p>
                            <div className="flex items-center gap-1">
                              {[1, 2, 3, 4, 5].map((n) => (
                                <button
                                  key={n}
                                  type="button"
                                  onClick={() => setRatingValue(n)}
                                  className="p-0.5"
                                >
                                  <Star
                                    className={`h-5 w-5 ${
                                      n <= ratingValue
                                        ? 'fill-amber-400 text-amber-400'
                                        : 'text-stone-300'
                                    }`}
                                  />
                                </button>
                              ))}
                            </div>
                            <input
                              type="text"
                              value={ratingFeedback}
                              onChange={(e) => setRatingFeedback(e.target.value)}
                              placeholder="Optional feedback..."
                              className="w-full rounded-lg border border-stone-300 px-3 py-1.5 text-sm"
                            />
                            <div className="flex gap-2">
                              <button
                                type="button"
                                disabled={savingRating}
                                onClick={() => void handleRate(item.id)}
                                className="rounded-lg bg-[#1B4332] px-3 py-1.5 text-xs font-medium text-white"
                              >
                                Save Rating
                              </button>
                              <button
                                type="button"
                                onClick={() => setRatingTarget(null)}
                                className="rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-600"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setRatingTarget(item.id);
                              setRatingValue(5);
                              setRatingFeedback('');
                            }}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D97706] hover:underline"
                          >
                            <Star className="h-3.5 w-3.5" />
                            Rate Resolution
                          </button>
                        )}
                      </div>
                    )
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
