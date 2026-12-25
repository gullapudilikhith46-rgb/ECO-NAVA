import type { PlatformStore } from './platformStore.ts';
import {
  buildOpeningDisclosure,
  clampToAllowedCallingWindowIst,
  computeNextAllowedWindowStartUtc,
  getExotelConfig,
  getIstClockParts,
  initiateExotelCall,
  isDateWithinCallingWindowIst,
  isExotelConfigured,
  normalizeAndValidatePhone,
  parseSlotWindowIst,
} from './exotel.ts';
import type {
  VoiceCallRecord,
  VoiceCallType,
  VoiceSchedulerRunSummary,
  VoiceSchedulerStatus,
  WasteBooking,
} from '../src/types/econova.ts';

function isCallTypeAllowedByPrefs(
  callType: VoiceCallType,
  prefs: ReturnType<PlatformStore['getVoiceConsentPrefs']>
): boolean {
  if (prefs.optedOut || !prefs.voiceCallConsent) return false;
  switch (callType) {
    case 'booking-confirmation':
      return prefs.allowBookingConfirmation;
    case 'appointment-reminder':
    case 'missed-pickup':
    case 'reschedule-followup':
      return prefs.allowReminders;
    case 'driver-approaching':
      return prefs.allowDriverAlerts;
    case 'satisfaction-survey':
      return prefs.allowSurveys;
    case 'admin-test':
      return true;
  }
}

export interface AutoScheduleResult {
  scheduled: boolean;
  adjustedForCallingWindow: boolean;
  call?: VoiceCallRecord;
  reason: string;
}

/**
 * Schedules a single automated voice call for a booking, strictly respecting
 * consent, opt-out rules, phone validation, duplicate prevention, and IST calling hours.
 */
export function scheduleAutoVoiceCallForBooking(
  platformStore: PlatformStore,
  params: {
    booking: WasteBooking;
    callType: Exclude<VoiceCallType, 'admin-test' | 'driver-approaching'>;
    targetTime: Date;
    scheduleReason: string;
    allowDuplicate?: boolean;
  }
): AutoScheduleResult {
  const { booking, callType, targetTime, scheduleReason } = params;
  if (!params.allowDuplicate && platformStore.hasActiveOrCompletedCallForBooking(booking.id, callType)) {
    return { scheduled: false, adjustedForCallingWindow: false, reason: 'Call already scheduled or recorded.' };
  }

  const prefs = platformStore.getVoiceConsentPrefs(booking.customerId);
  if (!isCallTypeAllowedByPrefs(callType, prefs)) {
    return { scheduled: false, adjustedForCallingWindow: false, reason: 'Customer has not consented to this call type.' };
  }

  const rawPhone = booking.customerPhone || prefs.phone;
  let norm: { e164: string; masked: string; last4: string };
  try {
    norm = normalizeAndValidatePhone(rawPhone);
  } catch {
    return { scheduled: false, adjustedForCallingWindow: false, reason: 'No valid phone number on booking/profile.' };
  }

  const schedCfg = platformStore.getVoiceScheduleConfig();
  const cfg = getExotelConfig();
  const { scheduledAt, adjusted } = clampToAllowedCallingWindowIst(
    targetTime,
    schedCfg.allowedWindowStartIst,
    schedCfg.allowedWindowEndIst
  );

  const disclosure = buildOpeningDisclosure({
    language: prefs.preferredLanguage,
    callType,
    customerName: booking.customerName,
    bookingId: booking.id,
    pickupDate: booking.pickupDate,
    timeSlot: booking.timeSlot,
    driverName: booking.assignedDriverName,
    recordingAllowed: cfg.allowRecording && prefs.allowCallRecording,
  });

  const targetLabel = getIstClockParts(scheduledAt).label;
  const exotelReady = isExotelConfigured(cfg);
  const statusDetail = exotelReady
    ? adjusted
      ? `Scheduled for ${targetLabel} (adjusted to permitted calling hours ${schedCfg.allowedWindowStartIst}–${schedCfg.allowedWindowEndIst} IST).`
      : `Scheduled for ${targetLabel}.`
    : `Scheduled for ${targetLabel}; paused until Exotel credentials are configured on the server.`;

  const call = platformStore.createVoiceCall({
    userId: booking.customerId,
    customerName: booking.customerName,
    phoneMasked: norm.masked,
    phoneLast4: norm.last4,
    bookingId: booking.id,
    callType,
    language: prefs.preferredLanguage,
    status: 'queued',
    statusDetail,
    scheduledFor: scheduledAt.toISOString(),
    autoScheduled: true,
    scheduleReason,
    recordingAllowed: cfg.allowRecording && prefs.allowCallRecording,
    disclosurePlayed: false,
    dltEntityIdConfigured: Boolean(cfg.dltEntityId),
    isTestCall: false,
    initialTranscript: [
      {
        id: `vt-sched-${Date.now()}`,
        speaker: 'system',
        text: `Scheduled disclosure (${prefs.preferredLanguage}) for ${targetLabel}: ${disclosure}`,
        language: prefs.preferredLanguage,
        timestamp: new Date().toISOString(),
      },
    ],
  });

  return {
    scheduled: true,
    adjustedForCallingWindow: adjusted,
    call,
    reason: statusDetail,
  };
}

export class VoiceCallScheduler {
  private readonly platformStore: PlatformStore;
  private timer: NodeJS.Timeout | null = null;
  private currentIntervalMs = 60_000;
  private running = false;
  private inFlight = false;
  private lastRunAt?: string;
  private lastRunSummary?: VoiceSchedulerRunSummary;

  constructor(platformStore: PlatformStore) {
    this.platformStore = platformStore;
  }

  start(): void {
    const cfg = this.platformStore.getVoiceScheduleConfig();
    this.currentIntervalMs = Math.max(15, cfg.pollIntervalSeconds) * 1000;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.running = true;
    this.timer = setInterval(() => {
      void this.runOnce().catch((err) => {
        console.error('[VoiceScheduler] Tick failed:', err instanceof Error ? err.message : err);
      });
    }, this.currentIntervalMs);
    this.timer.unref?.();
    console.info(
      `[VoiceScheduler] Started (enabled: ${cfg.enabled}, window: ${cfg.allowedWindowStartIst}–${cfg.allowedWindowEndIst} IST, interval: ${Math.round(
        this.currentIntervalMs / 1000
      )}s).`
    );
  }

  restartIfNeeded(): void {
    if (!this.running) return;
    const cfg = this.platformStore.getVoiceScheduleConfig();
    const desiredMs = Math.max(15, cfg.pollIntervalSeconds) * 1000;
    if (desiredMs !== this.currentIntervalMs) {
      this.start();
    }
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.running = false;
  }

  getStatus(now: Date = new Date()): VoiceSchedulerStatus {
    const schedCfg = this.platformStore.getVoiceScheduleConfig();
    const nowMs = now.getTime();
    const calls = this.platformStore.listVoiceCalls({ isAdmin: true });
    let pendingDueCount = 0;
    let scheduledFutureCount = 0;

    for (const c of calls) {
      if (c.status !== 'queued') continue;
      if (!c.scheduledFor) {
        pendingDueCount += 1;
        continue;
      }
      const t = Date.parse(c.scheduledFor);
      if (Number.isNaN(t) || t <= nowMs) {
        pendingDueCount += 1;
      } else {
        scheduledFutureCount += 1;
      }
    }

    return {
      running: this.running && schedCfg.enabled,
      currentlyWithinAllowedWindow: isDateWithinCallingWindowIst(
        now,
        schedCfg.allowedWindowStartIst,
        schedCfg.allowedWindowEndIst
      ),
      currentIstTime: getIstClockParts(now).label,
      nextAllowedWindowStartIso: computeNextAllowedWindowStartUtc(
        now,
        schedCfg.allowedWindowStartIst,
        schedCfg.allowedWindowEndIst
      ).toISOString(),
      pendingDueCount,
      scheduledFutureCount,
      lastRunAt: this.lastRunAt,
      lastRunSummary: this.lastRunSummary,
    };
  }

  /**
   * Executes one scheduling & dispatch cycle:
   * 1. Auto-schedules due appointment-reminder and missed-pickup calls for active bookings.
   * 2. Dispatches queued calls whose scheduledFor <= now inside the permitted IST window.
   * Never fakes calls when Exotel credentials are absent.
   */
  async runOnce(
    now: Date = new Date(),
    options?: { callbackBase?: string; force?: boolean }
  ): Promise<VoiceSchedulerRunSummary> {
    const summary: VoiceSchedulerRunSummary = {
      dispatched: 0,
      deferred: 0,
      remindersScheduled: 0,
      missedScheduled: 0,
      cancelledStale: 0,
      skippedUnconfigured: 0,
      skippedOptedOut: 0,
      retried: 0,
      failed: 0,
    };

    if (this.inFlight) return summary;
    const schedCfg = this.platformStore.getVoiceScheduleConfig();
    if (!schedCfg.enabled && !options?.force) {
      return summary;
    }

    this.inFlight = true;
    try {
      const nowMs = now.getTime();
      const bookings = this.platformStore.listBookings({ userId: '', isAdmin: true });

      // 1. Scan active bookings to ensure reminder & missed-pickup calls are queued at required timeline
      for (const booking of bookings) {
        if (booking.status === 'Cancelled' || booking.status === 'Completed') continue;
        const slot = parseSlotWindowIst(booking.pickupDate, booking.timeSlot);
        if (!slot) continue;

        const reminderTarget = new Date(slot.startUtc.getTime() - schedCfg.reminderLeadMinutes * 60_000);
        // Only schedule a reminder if pickup slot has not already ended
        if (nowMs < slot.endUtc.getTime()) {
          const effectiveReminderTime =
            reminderTarget.getTime() < nowMs ? now : reminderTarget;
          // Only enqueue when we are inside the booking window or upcoming within 24h
          if (reminderTarget.getTime() - nowMs <= 24 * 60 * 60_000) {
            const res = scheduleAutoVoiceCallForBooking(this.platformStore, {
              booking,
              callType: 'appointment-reminder',
              targetTime: effectiveReminderTime,
              scheduleReason: `Auto reminder (${schedCfg.reminderLeadMinutes}m before ${booking.pickupDate} ${booking.timeSlot})`,
            });
            if (res.scheduled) summary.remindersScheduled += 1;
          }
        }

        const missedTarget = new Date(slot.endUtc.getTime() + schedCfg.missedPickupGraceMinutes * 60_000);
        if (nowMs >= missedTarget.getTime()) {
          const res = scheduleAutoVoiceCallForBooking(this.platformStore, {
            booking,
            callType: 'missed-pickup',
            targetTime: now,
            scheduleReason: `Auto missed-pickup follow-up (${schedCfg.missedPickupGraceMinutes}m after ${booking.pickupDate} ${booking.timeSlot})`,
          });
          if (res.scheduled) summary.missedScheduled += 1;
        }
      }

      // 2. Process queued calls that are due now
      const exotelCfg = getExotelConfig();
      const exotelReady = isExotelConfigured(exotelCfg);
      const inWindow = isDateWithinCallingWindowIst(
        now,
        schedCfg.allowedWindowStartIst,
        schedCfg.allowedWindowEndIst
      );
      const nextWindowStart = computeNextAllowedWindowStartUtc(
        now,
        schedCfg.allowedWindowStartIst,
        schedCfg.allowedWindowEndIst
      );
      const callbackBase = (
        options?.callbackBase ||
        process.env.APP_URL?.trim() ||
        'http://127.0.0.1:3000'
      ).replace(/\/+$/, '');

      const calls = this.platformStore.listVoiceCalls({ isAdmin: true });
      for (const call of calls) {
        if (call.status !== 'queued' && !(call.status === 'blocked-unconfigured' && exotelReady && call.scheduledFor)) {
          continue;
        }
        if (call.scheduledFor) {
          const dueMs = Date.parse(call.scheduledFor);
          if (!Number.isNaN(dueMs) && dueMs > nowMs) {
            continue;
          }
        }

        // Re-check linked booking lifecycle before placing call
        const booking = call.bookingId ? this.platformStore.getBookingById(call.bookingId) : undefined;
        if (call.bookingId && !booking) {
          this.platformStore.updateVoiceCallById(call.id, {
            status: 'cancelled',
            statusDetail: 'Cancelled automatically because linked booking no longer exists.',
            cancelledAt: now.toISOString(),
          });
          summary.cancelledStale += 1;
          continue;
        }
        if (booking) {
          if (booking.status === 'Cancelled') {
            this.platformStore.updateVoiceCallById(call.id, {
              status: 'cancelled',
              statusDetail: `Cancelled automatically because booking ${booking.id} was cancelled.`,
              cancelledAt: now.toISOString(),
            });
            summary.cancelledStale += 1;
            continue;
          }
          if (
            booking.status === 'Completed' &&
            (call.callType === 'booking-confirmation' ||
              call.callType === 'appointment-reminder' ||
              call.callType === 'missed-pickup' ||
              call.callType === 'driver-approaching')
          ) {
            this.platformStore.updateVoiceCallById(call.id, {
              status: 'cancelled',
              statusDetail: `Cancelled automatically because booking ${booking.id} is already completed.`,
              cancelledAt: now.toISOString(),
            });
            summary.cancelledStale += 1;
            continue;
          }
        }

        // Re-check consent & opt-out immediately before dialing
        const prefs = this.platformStore.getVoiceConsentPrefs(call.userId);
        if (!call.isTestCall && !isCallTypeAllowedByPrefs(call.callType, prefs)) {
          this.platformStore.updateVoiceCallById(call.id, {
            status: 'opted-out',
            statusDetail: 'Skipped at dispatch time: customer opted out or withdrew voice consent.',
          });
          summary.skippedOptedOut += 1;
          continue;
        }

        // Enforce IST calling window strictly for customer calls
        if (!call.isTestCall && !inWindow) {
          const nextIso = nextWindowStart.toISOString();
          if (call.scheduledFor !== nextIso) {
            this.platformStore.updateVoiceCallById(call.id, {
              scheduledFor: nextIso,
              statusDetail: `Deferred outside permitted hours (${schedCfg.allowedWindowStartIst}–${schedCfg.allowedWindowEndIst} IST). Next attempt at ${getIstClockParts(nextWindowStart).label}.`,
            });
          }
          summary.deferred += 1;
          continue;
        }

        // Never fake calls if Exotel is unconfigured
        if (!exotelReady) {
          this.platformStore.updateVoiceCallById(call.id, {
            status: 'blocked-unconfigured',
            statusDetail: 'Due now, but paused because Exotel provider credentials are not configured on the server.',
          });
          summary.skippedUnconfigured += 1;
          continue;
        }

        const rawPhone = booking?.customerPhone || prefs.phone;
        let norm: { e164: string; masked: string; last4: string };
        try {
          norm = normalizeAndValidatePhone(rawPhone);
        } catch (err) {
          this.platformStore.updateVoiceCallById(call.id, {
            status: 'failed',
            statusDetail: err instanceof Error ? err.message : 'Invalid phone number at dispatch time.',
          });
          summary.failed += 1;
          continue;
        }

        try {
          const exRes = await initiateExotelCall({
            toE164: norm.e164,
            callRecordId: call.id,
            statusCallbackUrl: `${callbackBase}/api/voice/webhooks/exotel/status`,
            recordingAllowed: prefs.allowCallRecording,
            customField: call.id,
          });
          this.platformStore.updateVoiceCallById(call.id, {
            providerCallSid: exRes.providerCallSid,
            status: 'ringing',
            statusDetail: `Scheduler dispatched call via Exotel (${exRes.providerStatus}).`,
            startedAt: now.toISOString(),
          });
          if (booking && call.callType === 'booking-confirmation') {
            this.platformStore.applyVoiceBookingOutcome({
              bookingId: booking.id,
              callId: call.id,
              voiceStatus: 'queued',
              note: `Scheduled confirmation call dispatched via Exotel for ${booking.id}.`,
              notifyAdmin: true,
            });
          }
          summary.dispatched += 1;
        } catch (err) {
          const currentRetries = call.retryCount ?? 0;
          const msg = err instanceof Error ? err.message : 'Exotel dispatch failed.';
          if (currentRetries < schedCfg.maxRetries) {
            const retryAtRaw = new Date(nowMs + schedCfg.retryDelayMinutes * 60_000);
            const { scheduledAt: retryAt } = clampToAllowedCallingWindowIst(
              retryAtRaw,
              schedCfg.allowedWindowStartIst,
              schedCfg.allowedWindowEndIst
            );
            this.platformStore.updateVoiceCallById(call.id, {
              status: 'queued',
              retryCount: currentRetries + 1,
              scheduledFor: retryAt.toISOString(),
              statusDetail: `Attempt ${currentRetries + 1} failed (${msg}). Retry scheduled for ${getIstClockParts(retryAt).label}.`,
            });
            summary.retried += 1;
          } else {
            this.platformStore.updateVoiceCallById(call.id, {
              status: 'failed',
              retryCount: currentRetries + 1,
              statusDetail: `Failed after ${currentRetries + 1} attempts: ${msg}`,
            });
            summary.failed += 1;
          }
        }
      }

      this.lastRunAt = now.toISOString();
      this.lastRunSummary = summary;
      return summary;
    } finally {
      this.inFlight = false;
    }
  }
}
