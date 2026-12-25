/**
 * ECONOVA Multilingual AI Voice Calling Module (v2) — Express API Routes
 *
 * - /api/voice/session            (public-safe widget session bootstrap, repeat caller lookup, honest key check)
 * - /api/voice/v2/status          (honest provider status & budget usage, zero secret leakage)
 * - /api/voice/v2/intake          (parse & save Draft Donation Card after read-back confirmation, critical keyword check)
 * - /api/voice/v2/booking-status  (live database booking lookup for Scenario 4)
 * - /api/voice/v2/call-log        (log completed/failed/dropped/escalated/voicemail calls + auto callback ticket)
 * - /api/voice/v2/feedback        (post-call language accuracy rating)
 * - /api/voice/v2/outbound-hook   (30-min reminder & urgent <2h escalation hook with voicemail/busy handling & budget caps)
 * - /api/voice/v2/admin/*         (Admin Call Center dashboard, settings/guardrails, callback retry, draft review, sandbox transcript parser)
 */

import type { Express, NextFunction, Request, RequestHandler, Response } from 'express';
import { createRateLimiter, type AuthenticatedRequest } from './auth.ts';
import {
  VOICE_V2_LANGUAGES,
  type CallbackTicketStatus,
  type MatchedCallerProfile,
  type VoiceScenario,
  type VoiceV2CallStatus,
  type VoiceV2Lang,
  type VoiceV2RecordingMode,
  type VoiceV2StorageClass,
} from '../src/types/voiceV2.ts';
import {
  detectSpokenLanguage,
  isConfirmationInput,
  maskPhoneNumber,
  normalizeLast10Digits,
  parseMultilingualIntakeTranscript,
  voiceV2Store,
} from './voiceV2Store.ts';

const VALID_LANGS = new Set<VoiceV2Lang>(['en', 'te', 'hi', 'ta', 'kn']);
const VALID_STORAGE = new Set<VoiceV2StorageClass>(['dry', 'ambient', 'chilled', 'frozen']);
const VALID_STATUSES = new Set<VoiceV2CallStatus>([
  'Completed',
  'Failed',
  'Escalated',
  'Dropped',
  'Voicemail',
  'Busy',
  'NoAnswer',
]);
const VALID_SCENARIOS = new Set<VoiceScenario>([
  'urgent_intake',
  'pickup_reminder',
  'auto_escalation',
  'booking_status',
  'callback_rescue',
  'faq',
]);

function safeStr(val: unknown, maxLen = 300): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

export interface VoiceV2RouteDeps {
  requireAuth: RequestHandler;
  requireRole: (roles: ('donor' | 'receiver' | 'biogas-operator' | 'admin')[]) => RequestHandler;
  assertNoTemperaturePayload: (value: unknown) => void;
  lookupCallerByPhone: (phoneDigits10: string) => MatchedCallerProfile | null;
  lookupBookingStatus: (query: string) => {
    found: boolean;
    id?: string;
    status?: string;
    summary?: string;
    pickupWindow?: string;
  };
  listUrgentUnclaimedCount: () => number;
}

export function registerVoiceV2Routes(app: Express, deps: VoiceV2RouteDeps): void {
  const {
    requireAuth,
    requireRole,
    assertNoTemperaturePayload,
    lookupCallerByPhone,
    lookupBookingStatus,
    listUrgentUnclaimedCount,
  } = deps;

  const publicVoiceLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 40,
    message: 'Too many voice requests. Please wait a minute.',
  });

  // 1. Public-safe provider status & guardrail snapshot (zero secrets)
  app.get('/api/voice/v2/status', (_req: Request, res: Response) => {
    res.json({
      status: voiceV2Store.getProviderStatus(),
      settings: voiceV2Store.getSettings(),
      urgentUnclaimedCount: listUrgentUnclaimedCount(),
    });
  });

  // 2. Secure /api/voice/session bootstrap (checks consent, offline/phone, repeat caller, honest API key state)
  app.post('/api/voice/session', publicVoiceLimiter, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      assertNoTemperaturePayload(body);

      const languageRaw = safeStr(body.language, 5) as VoiceV2Lang;
      const language: VoiceV2Lang = VALID_LANGS.has(languageRaw) ? languageRaw : 'en';
      const scenarioRaw = safeStr(body.scenario, 32) as VoiceScenario;
      const scenario: VoiceScenario = VALID_SCENARIOS.has(scenarioRaw) ? scenarioRaw : 'urgent_intake';
      const consentGiven = Boolean(body.consentGiven);
      const rawPhone = safeStr(body.callerPhone, 24);
      const digits10 = normalizeLast10Digits(rawPhone);

      if (rawPhone && digits10.length < 10) {
        res.status(400).json({ error: 'Invalid phone number. Enter a 10-digit mobile number or leave blank.' });
        return;
      }

      const matchedProfile = digits10.length >= 10 ? lookupCallerByPhone(digits10) : null;
      const status = voiceV2Store.getProviderStatus();
      const settings = voiceV2Store.getSettings();

      const greetingMap: Record<VoiceV2Lang, string> = {
        en: matchedProfile
          ? `Welcome back, ${matchedProfile.name}. I have your address at ${matchedProfile.neighborhood} ready. Say your surplus details or press 1 for pickup, 2 for biogas, 3 to switch language, 0 for Admin.`
          : 'Hello from EcoNova Food Rescue. Share food item, approx kg, storage type (Dry, Ambient, Chilled, or Frozen), and pickup window. Press 1 for pickup, 2 for biogas, 3 for language, 0 for Admin.',
        te: matchedProfile
          ? `తిరిగి స్వాగతం, ${matchedProfile.name}. మీ ప్రాంతం ${matchedProfile.neighborhood} సిద్ధంగా ఉంది. ఆహార వివరాలు చెప్పండి లేదా 1 పికప్, 2 బయోగ్యాస్, 3 భాష, 0 అడ్మిన్ నొక్కండి.`
          : 'నమస్కారం, EcoNova ఫుడ్ రెస్క్యూ. ఆహార రకం, సుమారు కేజీలు, స్టోరేజ్ మరియు సమయం చెప్పండి. 1 పికప్, 2 బయోగ్యాస్, 3 భాష, 0 అడ్మిన్.',
        hi: matchedProfile
          ? `वापस स्वागत है, ${matchedProfile.name}। आपका पता ${matchedProfile.neighborhood} तैयार है। विवरण बताएं या 1 पिकअप, 2 बायोगैस, 3 भाषा, 0 एडमिन दबाएँ।`
          : 'नमस्ते, EcoNova फ़ूड रेस्क्यू। भोजन, लगभग किलो, स्टोरेज प्रकार और समय बताएं। 1 पिकअप, 2 बायोगैस, 3 भाषा, 0 एडमिन।',
        ta: matchedProfile
          ? `மீண்டும் வருக, ${matchedProfile.name}. உங்கள் பகுதி ${matchedProfile.neighborhood} தயாராக உள்ளது. விவரம் சொல்லவும் அல்லது 1 பிக்கப், 2 பயோகேஸ், 3 மொழி, 0 அட்மின்.`
          : 'வணக்கம், EcoNova உணவு மீட்பு. உணவு வகை, கிலோ, சேமிப்பு வகை மற்றும் நேரம் சொல்லவும். 1 பிக்கப், 2 பயோகேஸ், 3 மொழி, 0 அட்மின்.',
        kn: matchedProfile
          ? `ಮರಳಿ ಸ್ವಾಗತ, ${matchedProfile.name}. ನಿಮ್ಮ ಸ್ಥಳ ${matchedProfile.neighborhood} ಸಿದ್ಧವಾಗಿದೆ. ವಿವರ ತಿಳಿಸಿ ಅಥವಾ 1 ಪಿಕಪ್, 2 ಬಯೋಗ್ಯಾಸ್, 3 ಭಾಷೆ, 0 ಅಡ್ಮಿನ್.`
          : 'ನಮಸ್ಕಾರ, EcoNova ಆಹಾರ ರಕ್ಷಣೆ. ಆಹಾರದ ವಿವರ, ಕೆಜಿ, ಶೇಖರಣಾ ವಿಧ ಮತ್ತು ಸಮಯ ತಿಳಿಸಿ. 1 ಪಿಕಪ್, 2 ಬಯೋಗ್ಯಾಸ್, 3 ಭಾಷೆ, 0 ಅಡ್ಮಿನ್.',
      };

      res.json({
        sessionMode: status.telephonyConfigured && status.geminiConfigured ? 'live_ready' : 'fallback_browser',
        statusBadge: status.overallStatusLabel,
        liveTelephonyAvailable: status.telephonyConfigured,
        geminiAvailable: status.geminiConfigured,
        recordingMode: settings.voiceRecordingMode,
        maxDurationSec: settings.voiceMaxDurationSec,
        consentRequired: true,
        consentGiven,
        consentNotice: 'This call may be logged to coordinate your food rescue.',
        language: matchedProfile?.preferredLanguage ?? language,
        scenario,
        matchedProfile,
        greeting: greetingMap[matchedProfile?.preferredLanguage ?? language],
        urgentUnclaimedCount: listUrgentUnclaimedCount(),
        supportPhoneNumber: status.supportPhoneNumber,
        supportPhoneDisplay: status.supportPhoneDisplay,
        supportTelHref: status.supportTelHref,
        supportWhatsappHref: status.supportWhatsappHref,
      });
    } catch (err) {
      next(err);
    }
  });

  // 3. Parse intake transcript + read-back confirmation loop + critical keyword halt + zero-thermal rejection
  app.post('/api/voice/v2/intake', publicVoiceLimiter, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      assertNoTemperaturePayload(body);

      const transcript = safeStr(body.transcript, 1500);
      if (transcript.length < 3) {
        res.status(400).json({ error: 'Please provide a spoken or typed surplus description.' });
        return;
      }

      const rawLang = safeStr(body.language, 5) as VoiceV2Lang;
      const hintLang = VALID_LANGS.has(rawLang) ? rawLang : undefined;
      const rawStorage = safeStr(body.storageClass, 16) as VoiceV2StorageClass;
      const storageOverride = VALID_STORAGE.has(rawStorage) ? rawStorage : undefined;
      const callerPhone = safeStr(body.callerPhone, 24);
      const digits10 = normalizeLast10Digits(callerPhone);
      const matchedProfile = digits10.length >= 10 ? lookupCallerByPhone(digits10) : null;

      const parsed = parseMultilingualIntakeTranscript({
        transcript,
        languageHint: hintLang,
        callerName: safeStr(body.callerName, 80) || matchedProfile?.name,
        callerPhone,
        savedLocation: safeStr(body.location, 180) || matchedProfile?.savedAddress,
        storageOverride,
      });

      // Strictly reject thermal phrases (e.g., Celsius/degrees/thermometer)
      if (parsed.rejectedThermalTerm) {
        res.status(400).json({
          error: parsed.thermalRejectionReason,
          rejectedThermalTerm: true,
        });
        return;
      }

      const consentGiven = Boolean(body.consentGiven);
      const confirmInput = safeStr(body.confirmationReply, 40);
      const confirmedByInput = body.confirmedBy === 'dtmf' ? 'dtmf' : confirmInput ? 'verbal' : 'none';
      const confirmationState =
        body.confirmed === true
          ? 'confirmed'
          : isConfirmationInput(confirmInput, parsed.language);
      const durationSec = Math.max(0, Number(body.durationSec) || 0);
      const dtmfDigits = Array.isArray(body.dtmfDigits)
        ? body.dtmfDigits.map((d) => safeStr(d, 2)).slice(0, 20)
        : [];

      // Rule 5: Critical escalation keyword trigger halts normal intake & routes to Admin queue
      if (parsed.criticalDetected) {
        const logged = voiceV2Store.recordCall({
          status: 'Escalated',
          callerName: parsed.callerName,
          callerPhone,
          matchedProfile,
          language: parsed.language,
          direction: 'inbound',
          scenario: 'urgent_intake',
          durationSec,
          priority: 'critical',
          consentGiven,
          confirmationStatus: 'not_required',
          callMode: 'live',
          summary: `CRITICAL ESCALATION: Detected urgent safety/emergency keyword(s): ${parsed.escalationKeywords.join(', ')}. Normal intake halted.`,
          escalationKeywords: parsed.escalationKeywords,
          transcriptText: transcript,
          dtmfDigits,
        });
        res.status(200).json({
          action: 'critical_escalation',
          priority: 'critical',
          escalationKeywords: parsed.escalationKeywords,
          message:
            'Normal intake halted immediately due to urgent safety/emergency keywords. Routed to Admin human escalation queue.',
          call: logged.call,
          callbackTicket: logged.callbackTicket,
        });
        return;
      }

      // Rule 1: Read-Back Confirmation Loop before saving Draft Donation Card
      if (confirmationState !== 'confirmed') {
        res.status(200).json({
          action: 'confirm_readback',
          parsed,
          matchedProfile,
          message: parsed.readBackPrompt,
        });
        return;
      }

      const draftResult = voiceV2Store.saveDraftDonation({
        callId: 'PENDING',
        parsed,
        callerPhone,
        matchedProfile,
        confirmed: true,
        callMode: 'live',
      });

      const logged = voiceV2Store.recordCall({
        status: 'Completed',
        callerName: parsed.callerName,
        callerPhone,
        matchedProfile,
        language: parsed.language,
        direction: 'inbound',
        scenario: 'urgent_intake',
        durationSec,
        priority: parsed.pickupWindow.toLowerCase().includes('urgent') ? 'high' : 'normal',
        consentGiven,
        confirmationStatus: 'confirmed',
        callMode: 'live',
        summary: draftResult.duplicate
          ? `Duplicate draft prevented (${draftResult.draft.id}) for ${parsed.approxKg} kg ${parsed.foodCategory}.`
          : `Confirmed Draft ${draftResult.draft.id}: ${parsed.approxKg} kg ${parsed.foodCategory} (${parsed.storageClass}) at ${parsed.location}. Human review required.`,
        linkedRecordType: 'draft_donation',
        linkedRecordId: draftResult.draft.id,
        dtmfDigits,
        transcriptText: transcript,
        readBackPrompt: parsed.readBackPrompt,
        confirmedBy: confirmedByInput,
      });

      res.status(draftResult.duplicate ? 200 : 201).json({
        action: draftResult.duplicate ? 'duplicate_prevented' : 'draft_saved',
        duplicate: draftResult.duplicate,
        draft: draftResult.draft,
        call: logged.call,
        message: draftResult.duplicate
          ? `Duplicate record prevented — matching Draft Donation Card ${draftResult.draft.id} already exists.`
          : `Draft Donation Card ${draftResult.draft.id} saved for human review before dispatch.`,
      });
    } catch (err) {
      next(err);
    }
  });

  // 4. Scenario 4: Live Booking Status & FAQ (reads real database records)
  app.get('/api/voice/v2/booking-status', publicVoiceLimiter, (req: Request, res: Response) => {
    const query = safeStr(req.query.q, 80);
    if (query.length < 2) {
      res.status(400).json({ error: 'Enter a booking ID or listing ID to look up live status.' });
      return;
    }
    const result = lookupBookingStatus(query);
    if (!result.found) {
      res.json({
        found: false,
        message: `No active booking or rescue listing matched "${query}". Press 0 to escalate to a human Admin.`,
      });
      return;
    }
    res.json(result);
  });

  // 5. Log call outcome (Completed, Failed, Dropped, Escalated, Voicemail, Busy, NoAnswer) + auto callback rescue
  app.post('/api/voice/v2/call-log', publicVoiceLimiter, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      assertNoTemperaturePayload(body);

      const statusRaw = safeStr(body.status, 20) as VoiceV2CallStatus;
      const status: VoiceV2CallStatus = VALID_STATUSES.has(statusRaw) ? statusRaw : 'Dropped';
      const langRaw = safeStr(body.language, 5) as VoiceV2Lang;
      const transcriptText = safeStr(body.transcriptText, 1500);
      const language: VoiceV2Lang = VALID_LANGS.has(langRaw) ? langRaw : detectSpokenLanguage(transcriptText, 'en');
      const scenarioRaw = safeStr(body.scenario, 32) as VoiceScenario;
      const scenario: VoiceScenario = VALID_SCENARIOS.has(scenarioRaw) ? scenarioRaw : 'callback_rescue';
      const callerPhone = safeStr(body.callerPhone, 24);
      const digits10 = normalizeLast10Digits(callerPhone);
      const matchedProfile = digits10.length >= 10 ? lookupCallerByPhone(digits10) : null;

      const escalationKeywords = body.escalationKeywords
        ? (Array.isArray(body.escalationKeywords) ? body.escalationKeywords.map((k) => safeStr(k, 40)) : [])
        : [];
      const priorityRaw = safeStr(body.priority, 16);
      const priority =
        priorityRaw === 'critical' || escalationKeywords.length > 0
          ? 'critical'
          : priorityRaw === 'high'
          ? 'high'
          : 'normal';

      const logged = voiceV2Store.recordCall({
        status,
        callerName: safeStr(body.callerName, 80) || matchedProfile?.name || 'Voice Caller',
        callerPhone,
        matchedProfile,
        language,
        direction: body.direction === 'outbound' ? 'outbound' : 'inbound',
        scenario,
        durationSec: Number(body.durationSec) || 0,
        priority,
        consentGiven: Boolean(body.consentGiven),
        confirmationStatus:
          body.confirmationStatus === 'confirmed' || body.confirmationStatus === 'rejected'
            ? body.confirmationStatus
            : 'not_required',
        callMode: 'live',
        summary: safeStr(body.summary, 350) || `Call logged with status ${status}.`,
        errorCode: safeStr(body.errorCode, 80) || undefined,
        escalationKeywords,
        dtmfDigits: Array.isArray(body.dtmfDigits) ? body.dtmfDigits.map((d) => safeStr(d, 2)) : [],
        transcriptText,
      });

      res.status(201).json(logged);
    } catch (err) {
      next(err);
    }
  });

  // 6. Post-Call Language & Accuracy Rating ("Did the AI understand your language?")
  app.post('/api/voice/v2/feedback', publicVoiceLimiter, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      assertNoTemperaturePayload(body);

      const callId = safeStr(body.callId, 80);
      if (!callId) {
        res.status(400).json({ error: 'callId is required.' });
        return;
      }
      const langRaw = safeStr(body.language, 5) as VoiceV2Lang;
      const language: VoiceV2Lang = VALID_LANGS.has(langRaw) ? langRaw : 'en';
      const entry = voiceV2Store.recordFeedback({
        callId,
        language,
        understoodBoolean: Boolean(body.understoodBoolean),
      });
      res.status(201).json({ feedback: entry, accuracyByLanguage: voiceV2Store.getAccuracyByLanguage() });
    } catch (err) {
      next(err);
    }
  });

  // 7. Scenario 2 & 3: Outbound Reminder / Auto-Escalation Hook (checks caps + honest telephony gate + voicemail handling)
  app.post(
    '/api/voice/v2/outbound-hook',
    requireAuth,
    requireRole(['admin', 'donor', 'receiver', 'biogas-operator']),
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        assertNoTemperaturePayload(body);

        const scenario: VoiceScenario =
          body.scenario === 'auto_escalation' ? 'auto_escalation' : 'pickup_reminder';
        const targetPhone = safeStr(body.targetPhone, 24);
        const digits10 = normalizeLast10Digits(targetPhone);
        if (digits10.length < 10) {
          res.status(400).json({ error: 'Valid 10-digit recipient phone number is required.' });
          return;
        }
        const languageRaw = safeStr(body.language, 5) as VoiceV2Lang;
        const language: VoiceV2Lang = VALID_LANGS.has(languageRaw) ? languageRaw : 'en';
        const providerStatus = voiceV2Store.getProviderStatus();

        // Guardrail 7: Daily outbound cap
        if (providerStatus.usage.dailyCapReached) {
          res.status(429).json({
            error: `Daily outbound call cap reached (${providerStatus.usage.outboundCallsToday}/${providerStatus.usage.dailyOutboundCap}).`,
          });
          return;
        }

        // Never fake live outbound calls when telephony creds are absent
        if (!providerStatus.telephonyConfigured) {
          const ticket = voiceV2Store.createCallbackTicket({
            callerName: safeStr(body.recipientName, 80) || 'Partner Contact',
            callerPhone: targetPhone,
            language,
            priority: scenario === 'auto_escalation' ? 'high' : 'normal',
            reason:
              scenario === 'auto_escalation'
                ? 'Requires Telephony API Key — manual backup NGO / biogas escalation queued.'
                : 'Requires Telephony API Key — 30-min pickup reminder queued for manual follow-up.',
          });
          res.status(503).json({
            error: 'Requires Telephony API Key — Fallback Form Active. Queued callback ticket instead of faking an outbound call.',
            statusLabel: providerStatus.outboundStatusLabel,
            callbackTicket: ticket,
          });
          return;
        }

        // Optional voicemail / busy-tone detection webhook outcome passed by telephony provider
        const outcomeRaw = safeStr(body.detectedOutcome, 20) as VoiceV2CallStatus;
        if (outcomeRaw === 'Voicemail' || outcomeRaw === 'Busy' || outcomeRaw === 'NoAnswer') {
          const logged = voiceV2Store.recordCall({
            status: outcomeRaw,
            callerName: safeStr(body.recipientName, 80) || 'Partner Contact',
            callerPhone: targetPhone,
            language,
            direction: 'outbound',
            scenario,
            durationSec: 6,
            priority: scenario === 'auto_escalation' ? 'high' : 'normal',
            consentGiven: true,
            confirmationStatus: 'not_required',
            callMode: 'live',
            summary: `Outbound ${scenario} reached ${outcomeRaw}; hung up cleanly & queued SMS/callback fallback (${maskPhoneNumber(targetPhone)}).`,
            errorCode: `DETECTED_${outcomeRaw.toUpperCase()}`,
          });
          res.json({
            status: outcomeRaw,
            message: `${outcomeRaw} detected — call ended cleanly and callback ticket created.`,
            ...logged,
          });
          return;
        }

        // Configured credentials present: confirm queued dispatch honestly (actual dial runs via /api/voice/calls/trigger)
        res.status(200).json({
          status: 'ready_for_provider_dispatch',
          provider: providerStatus.outboundProvider,
          scenario,
          message: `Outbound ${scenario} authorized via ${providerStatus.outboundProvider.toUpperCase()}. Dispatch live PSTN calls via Admin AI Voice Calls trigger.`,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // Admin AI Call Center (v2) Protected Routes
  // ---------------------------------------------------------------------------
  app.get(
    '/api/voice/v2/admin/dashboard',
    requireAuth,
    requireRole(['admin']),
    (_req: Request, res: Response) => {
      res.json(voiceV2Store.getDashboardSnapshot());
    }
  );

  app.patch(
    '/api/voice/v2/admin/settings',
    requireAuth,
    requireRole(['admin']),
    (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        assertNoTemperaturePayload(body);

        const recordingMode = safeStr(body.voiceRecordingMode, 20) as VoiceV2RecordingMode;
        const rawSupportPhone =
          body.supportPhoneNumber !== undefined ? safeStr(body.supportPhoneNumber, 24) : undefined;
        if (rawSupportPhone !== undefined) {
          const d = rawSupportPhone.replace(/\D/g, '');
          if (d.length < 10 || d.length > 15) {
            res.status(400).json({ error: 'Support phone number must contain 10 to 15 digits (e.g., +91 9059242364).' });
            return;
          }
        }
        const updated = voiceV2Store.updateSettings(
          {
            voiceMaxDurationSec:
              body.voiceMaxDurationSec !== undefined ? Number(body.voiceMaxDurationSec) : undefined,
            voiceDailyOutboundCap:
              body.voiceDailyOutboundCap !== undefined ? Number(body.voiceDailyOutboundCap) : undefined,
            voiceMonthlyMinuteBudget:
              body.voiceMonthlyMinuteBudget !== undefined
                ? Number(body.voiceMonthlyMinuteBudget)
                : undefined,
            budgetAlertPercent:
              body.budgetAlertPercent !== undefined ? Number(body.budgetAlertPercent) : undefined,
            voiceRecordingMode: ['full', 'transcript_only', 'off'].includes(recordingMode)
              ? recordingMode
              : undefined,
            supportPhoneNumber: rawSupportPhone,
          },
          req.authUser?.fullName || 'Admin'
        );
        res.json({ settings: updated, status: voiceV2Store.getProviderStatus() });
      } catch (err) {
        next(err);
      }
    }
  );

  app.patch(
    '/api/voice/v2/admin/callbacks/:id',
    requireAuth,
    requireRole(['admin']),
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        assertNoTemperaturePayload(body);

        const statusRaw = safeStr(body.status, 16) as CallbackTicketStatus;
        const updated = voiceV2Store.updateCallbackTicket(String(req.params.id), {
          status: ['Pending', 'Retried', 'Resolved'].includes(statusRaw) ? statusRaw : undefined,
          notes: body.notes !== undefined ? safeStr(body.notes, 300) : undefined,
          incrementRetry: Boolean(body.incrementRetry),
        });
        if (!updated) {
          res.status(404).json({ error: 'Callback ticket not found.' });
          return;
        }
        res.json({ callback: updated });
      } catch (err) {
        next(err);
      }
    }
  );

  app.patch(
    '/api/voice/v2/admin/drafts/:id',
    requireAuth,
    requireRole(['admin']),
    (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        assertNoTemperaturePayload(body);
        const decision = body.decision === 'Approved' ? 'Approved' : body.decision === 'Rejected' ? 'Rejected' : null;
        if (!decision) {
          res.status(400).json({ error: 'Decision must be Approved or Rejected.' });
          return;
        }
        const updated = voiceV2Store.reviewDraftDonation(
          String(req.params.id),
          decision,
          req.authUser?.fullName || 'Admin Reviewer'
        );
        if (!updated) {
          res.status(404).json({ error: 'Draft donation card not found.' });
          return;
        }
        res.json({ draft: updated });
      } catch (err) {
        next(err);
      }
    }
  );

  // Rule 8: [SANDBOX TEST — Transcript Only] Parser — NEVER fakes a live phone call
  app.post(
    '/api/voice/v2/admin/sandbox-parse',
    requireAuth,
    requireRole(['admin']),
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const isPolicyCheck = body.runPolicyCheck === true;
        if (!isPolicyCheck) assertNoTemperaturePayload(body);

        const transcript = isPolicyCheck
          ? '20 kg cooked rice stored at 4°C celsius thermometer reading'
          : safeStr(body.transcript, 1500);
        if (transcript.length < 3) {
          res.status(400).json({ error: 'Enter a sample transcript to test parsing.' });
          return;
        }
        const rawLang = safeStr(body.language, 5) as VoiceV2Lang;
        const callerPhone = safeStr(body.callerPhone, 24);
        const digits10 = normalizeLast10Digits(callerPhone);
        const matchedProfile = digits10.length >= 10 ? lookupCallerByPhone(digits10) : null;

        const parsed = parseMultilingualIntakeTranscript({
          transcript,
          languageHint: VALID_LANGS.has(rawLang) ? rawLang : undefined,
          callerName: safeStr(body.callerName, 80) || '[SANDBOX TEST] Kitchen Caller',
          callerPhone,
          savedLocation: matchedProfile?.savedAddress,
        });

        // Verify strict zero-thermal rejection inside sandbox parser
        if (parsed.rejectedThermalTerm) {
          const logged = voiceV2Store.recordCall({
            status: 'Failed',
            callerName: '[SANDBOX TEST] Parser Check',
            callerPhone,
            matchedProfile,
            language: parsed.language,
            direction: 'inbound',
            scenario: 'urgent_intake',
            durationSec: 0,
            priority: 'normal',
            consentGiven: true,
            confirmationStatus: 'rejected',
            callMode: 'sandbox_transcript_test',
            summary: `[SANDBOX TEST — Transcript Only] Correctly rejected prohibited thermal term: ${parsed.thermalRejectionReason}`,
            errorCode: 'THERMAL_POLICY_BLOCKED',
            transcriptText: transcript,
          });
          res.status(400).json({
            label: '[SANDBOX TEST — Transcript Only]',
            rejectedThermalTerm: true,
            error: parsed.thermalRejectionReason,
            call: logged.call,
          });
          return;
        }

        if (parsed.criticalDetected) {
          const logged = voiceV2Store.recordCall({
            status: 'Escalated',
            callerName: '[SANDBOX TEST] Critical Check',
            callerPhone,
            matchedProfile,
            language: parsed.language,
            direction: 'inbound',
            scenario: 'urgent_intake',
            durationSec: 0,
            priority: 'critical',
            consentGiven: true,
            confirmationStatus: 'not_required',
            callMode: 'sandbox_transcript_test',
            summary: `[SANDBOX TEST — Transcript Only] Critical keyword trigger verified: ${parsed.escalationKeywords.join(', ')}.`,
            escalationKeywords: parsed.escalationKeywords,
            transcriptText: transcript,
          });
          res.status(200).json({
            label: '[SANDBOX TEST — Transcript Only]',
            action: 'critical_escalation',
            parsed,
            call: logged.call,
          });
          return;
        }

        const saveDraft = Boolean(body.createDraft);
        let draftResult = null;
        if (saveDraft) {
          draftResult = voiceV2Store.saveDraftDonation({
            callId: 'SANDBOX-PARSE',
            parsed,
            callerPhone,
            matchedProfile,
            confirmed: false,
            callMode: 'sandbox_transcript_test',
          });
        }

        const logged = voiceV2Store.recordCall({
          status: 'Completed',
          callerName: parsed.callerName,
          callerPhone,
          matchedProfile,
          language: parsed.language,
          direction: 'inbound',
          scenario: 'urgent_intake',
          durationSec: 0,
          priority: 'normal',
          consentGiven: true,
          confirmationStatus: saveDraft ? 'pending' : 'not_required',
          callMode: 'sandbox_transcript_test',
          summary: `[SANDBOX TEST — Transcript Only] Parsed ${VOICE_V2_LANGUAGES[parsed.language].englishName} transcript (${parsed.approxKg} kg ${parsed.foodCategory}, ${parsed.storageClass}).`,
          linkedRecordType: draftResult ? 'draft_donation' : 'none',
          linkedRecordId: draftResult?.draft.id,
          transcriptText: transcript,
          readBackPrompt: parsed.readBackPrompt,
        });

        res.status(200).json({
          label: '[SANDBOX TEST — Transcript Only]',
          action: draftResult?.duplicate ? 'duplicate_prevented' : saveDraft ? 'draft_saved' : 'parsed_only',
          parsed,
          draft: draftResult?.draft ?? null,
          duplicate: draftResult?.duplicate ?? false,
          call: logged.call,
        });
      } catch (err) {
        next(err);
      }
    }
  );
}
