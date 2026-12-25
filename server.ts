import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import firebaseConfig from './firebase-applet-config.json';
import { registerV42Routes } from './server/v42Routes.ts';
import { registerVoiceV2Routes } from './server/voiceV2Routes.ts';
import { v42Store } from './server/v42Store.ts';
import { maskPhoneNumber, normalizeLast10Digits } from './server/voiceV2Store.ts';
import { isSqlConfigured } from './src/db/index.ts';
import {
  deleteSqlListing,
  insertSqlAuditLog,
  insertSqlPasswordReset,
  loadOrSeedSqlDatabase,
  markSqlPasswordResetUsed,
  resetSqlDomainTables,
  setSqlUserDisabled,
  upsertSqlDonationRecord,
  upsertSqlListing,
  upsertSqlTrackingItem,
  upsertSqlUser,
  upsertSqlWasteRequest,
  updateSqlUserPassword,
} from './src/db/repository.ts';
import { WebSocketServer } from 'ws';
import {
  clearSessionCookie,
  createRateLimiter,
  extractTokenFromRequest,
  forgotPasswordSchema,
  hashPassword,
  hashResetToken,
  loginSchema,
  parseCookies,
  registerSchema,
  resetPasswordSchema,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  signSessionToken,
  verifyCsrfForCookieMutation,
  verifyFirebaseIdToken,
  verifyPassword,
  verifySessionToken,
  type AuthenticatedRequest,
} from './server/auth.ts';
import {
  connectEcoNovaLiveSession,
  listLiveVoices,
  runAnalyzePhoto,
  runContextChat,
  runDecisionTriage,
  runGroundedAdvisor,
  runImpactSummary,
  runSmartRecommendation,
  runSmartSearchParse,
  runWasteRecognition,
  runVoiceAssistantTurn,
  streamContextChat,
  summarizeVoiceCall,
  synthesizeVoiceSpeech,
  transcribeVoiceAudio,
  solveReasoningWithGemini,
  generatePracticeQuestionsWithGemini,
  generateManagementReportWithGemini,
  type EcoNovaChatMessage,
} from './server/gemini.ts';
import {
  classifyComplaintDeterministic,
  solveDeterministicStructured,
  tryDeterministicSolve,
  type DeterministicStructuredInput,
} from './server/reasoningEngine.ts';
import {
  buildHumanEscalationPrompt,
  buildLanguageSelectionPrompt,
  buildOpeningDisclosure,
  buildUnclearSpeechPrompt,
  clampToAllowedCallingWindowIst,
  computeNextAllowedWindowStartUtc,
  getExotelConfig,
  getIstClockParts,
  getVoiceProviderStatus,
  initiateExotelCall,
  isExotelConfigured,
  isSupportedVoiceLanguage,
  isWithinAllowedCallingWindowIst,
  logExotelConfigStatus,
  normalizeAndValidatePhone,
  parseSlotWindowIst,
  resolveVoiceLanguageOrFallback,
  verifyExotelWebhookAuth,
} from './server/exotel.ts';
import { scheduleAutoVoiceCallForBooking, VoiceCallScheduler } from './server/voiceScheduler.ts';
import { PlatformStore } from './server/platformStore.ts';
import { NgoStore } from './server/ngoStore.ts';
import {
  ApiValidationError,
  assertNoTemperaturePayload,
  createFreshSeedDatabase,
  EcoNovaStore,
} from './server/store.ts';
import type {
  BiogasStatus,
  DonationStatus,
  MealAllocationStatus,
  NgoDiscrepancyRecord,
  NgoStaffRole,
  NgoVerificationStatus,
  UploadedPhoto,
  UserRole,
  VoiceLanguage,
} from './src/types/econova.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_UPLOADS_DIR = path.resolve(process.cwd(), '.data', 'uploads');
const ADMIN_BOOTSTRAP_EMAIL = 'gullapudilikhith46@gmail.com';
const FIREBASE_PROJECT_ID =
  firebaseConfig.projectId || process.env.FIREBASE_PROJECT_ID || 'vocal-standard-tlhpf';

function detectImageTypeFromMagicBytes(buf: Buffer): {
  ext: 'jpg' | 'png' | 'webp';
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
} | null {
  if (buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mimeType: 'image/jpeg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: 'png', mimeType: 'image/png' };
  }
  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mimeType: 'image/webp' };
  }
  return null;
}

export function createApiApp(
  storeArg?: EcoNovaStore,
  uploadsDir: string = DEFAULT_UPLOADS_DIR,
  options?: { enableSql?: boolean }
) {
  const store = storeArg ?? new EcoNovaStore();
  const platformStore = new PlatformStore(
    storeArg ? path.resolve(uploadsDir, '..', 'platform-db.json') : undefined
  );
  const voiceScheduler = new VoiceCallScheduler(platformStore);
  const ngoStore = new NgoStore(
    storeArg
      ? path.resolve(uploadsDir, '..', 'ngo-db.json')
      : path.resolve(process.cwd(), '.data', 'econova-ngo.json')
  );
  const syncVerifiedNgoToReceivers = (ngoId: string) => {
    const ngo = ngoStore.getNgoById(ngoId);
    if (!ngo || ngo.verificationStatus !== 'Verified') return;
    store.registerVerifiedNgoReceiver({
      id: ngo.id,
      name: ngo.organizationName,
      type: ngo.organizationType,
      neighborhood: ngo.operatingAreas[0] || ngo.city,
      distanceKm: 2.0,
      coords: { lat: 16.5449, lng: 81.5212 },
      dailyCapacityMeals: Math.max(50, ngo.dailyMealCapacity || 100),
      verified: true,
      preferredCategories: ['cooked-meals', 'baked-goods', 'fresh-produce', 'packaged-items'],
      contactPerson: ngo.contactPerson,
    });
  };
  for (const p of ngoStore.listAllNgos()) {
    if (p.verificationStatus === 'Verified') {
      syncVerifiedNgoToReceivers(p.id);
    }
  }
  const enableSql = options?.enableSql ?? (!storeArg && isSqlConfigured());
  let sqlHydrated = false;
  let hydrationPromise: Promise<void> | null = null;

  const ensureSqlHydrated = async (): Promise<void> => {
    if (!enableSql || sqlHydrated) return;
    if (!hydrationPromise) {
      hydrationPromise = loadOrSeedSqlDatabase(createFreshSeedDatabase)
        .then((snapshot) => {
          store.replaceStateFromSql(snapshot);
          sqlHydrated = true;
        })
        .catch((err) => {
          hydrationPromise = null;
          throw err;
        });
    }
    await hydrationPromise;
  };

  const resolvedUploadsDir = path.resolve(uploadsDir);
  if (!fs.existsSync(resolvedUploadsDir)) {
    fs.mkdirSync(resolvedUploadsDir, { recursive: true });
  }

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: 5 * 1024 * 1024, // 5 MB max per photo
      files: 5,
    },
    fileFilter: (_req, file, cb) => {
      if (['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
        cb(null, true);
      } else {
        cb(new ApiValidationError('Only JPEG, PNG, and WebP images are allowed.', 400));
      }
    },
  });

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  const defaultJsonParser = express.json({ limit: '1mb' });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (
      req.path === '/api/ai/analyze-photo' ||
      req.path === '/api/ai/waste-scan' ||
      req.path === '/api/intelligence/solve' ||
      req.path === '/api/voice/stt' ||
      req.path.startsWith('/api/voice/webhooks/')
    ) {
      next();
      return;
    }
    defaultJsonParser(req, res, next);
  });

  app.use('/api', async (req: Request, _res: Response, next: NextFunction) => {
    if (req.path === '/health') {
      next();
      return;
    }
    try {
      await ensureSqlHydrated();
      next();
    } catch (err) {
      next(err);
    }
  });

  const authLoginLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxRequests: 15,
    message: 'Too many authentication attempts. Please wait a few minutes and try again.',
  });

  const authResetLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxRequests: 10,
    message: 'Too many password reset requests. Please try again later.',
  });

  const aiRateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 30,
    message: 'Too many AI requests. Please wait a moment and try again.',
  });

  const requireAuth = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { token, source } = extractTokenFromRequest(req);
      if (!token) {
        res.status(401).json({ error: 'Authentication required. Please sign in.' });
        return;
      }

      if (source === 'cookie' && !verifyCsrfForCookieMutation(req)) {
        res.status(403).json({ error: 'Security check failed for request origin.' });
        return;
      }

      const decoded = verifySessionToken(token);
      if (decoded) {
        const storedUser = store.findUserById(decoded.sub);
        if (!storedUser) {
          res.status(401).json({ error: 'Session account no longer exists. Please sign in again.' });
          return;
        }
        if (storedUser.disabled) {
          res.status(403).json({ error: 'This account has been disabled. Contact an administrator.' });
          return;
        }
        (req as AuthenticatedRequest).authUser = store.sanitizeUser(storedUser);
        next();
        return;
      }

      if (source === 'bearer') {
        const verified = await verifyFirebaseIdToken(token, FIREBASE_PROJECT_ID);
        if (!verified) {
          res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
          return;
        }

        let storedUser = store.findUserByEmail(verified.email);
        if (!storedUser) {
          const isAdminSeed =
            verified.email === ADMIN_BOOTSTRAP_EMAIL || !store.hasUsers();
          const randomSecret = await hashPassword(crypto.randomBytes(24).toString('hex'));
          const created = store.createUser({
            fullName: verified.name || verified.email.split('@')[0] || 'EcoNova User',
            email: verified.email,
            passwordHash: randomSecret,
            role: isAdminSeed ? 'admin' : 'donor',
          });
          storedUser = store.findUserById(created.id);
        }

        if (!storedUser) {
          res.status(500).json({ error: 'Unable to initialize user account.' });
          return;
        }
        if (storedUser.disabled) {
          res.status(403).json({ error: 'This account has been disabled. Contact an administrator.' });
          return;
        }

        if (enableSql) {
          await upsertSqlUser(storedUser, verified.uid);
        }
        (req as AuthenticatedRequest).authUser = store.sanitizeUser(storedUser);
        next();
        return;
      }

      res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    } catch (err) {
      next(err);
    }
  };

  const requireRole = (allowedRoles: UserRole[]) => {
    return (req: Request, res: Response, next: NextFunction): void => {
      const authUser = (req as AuthenticatedRequest).authUser;
      if (!authUser) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (!allowedRoles.includes(authUser.role)) {
        res.status(403).json({
          error: `Permission denied. Required role: ${allowedRoles.join(' or ')}.`,
        });
        return;
      }
      next();
    };
  };

  // Health check
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'econova-backend', timestamp: Date.now() });
  });

  // Authentication & Session Endpoints
  app.get('/api/auth/bootstrap-status', (_req: Request, res: Response) => {
    res.json({ hasUsers: store.hasUsers() });
  });

  app.post(
    '/api/auth/register',
    authLoginLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        assertNoTemperaturePayload(req.body);
        const parsed = registerSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          throw new ApiValidationError(
            parsed.error.issues[0]?.message ?? 'Invalid registration details.',
            400
          );
        }

        const { fullName, email, password, role, organization, preferredLanguage } = parsed.data;
        if (role === 'admin' && store.hasUsers()) {
          throw new ApiValidationError(
            'Admin self-registration is disabled once a workspace administrator exists. Please select Donor, Receiver, or Biogas Operator.',
            403
          );
        }
        if (store.findUserByEmail(email)) {
          throw new ApiValidationError('An account with this email already exists.', 409);
        }

        const passwordHash = await hashPassword(password);
        const user = store.createUser({
          fullName,
          email,
          passwordHash,
          role,
          organization,
        });
        platformStore.updateVoiceConsentPrefs(user.id, {
          preferredLanguage: preferredLanguage ?? 'en',
        });
        const storedUser = store.findUserById(user.id);
        if (enableSql && storedUser) {
          await upsertSqlUser(storedUser);
        }

        const token = signSessionToken(user, true);
        setSessionCookie(req, res, token, true);
        res.status(201).json({ user, preferredLanguage: preferredLanguage ?? 'en' });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/auth/firebase-session',
    authLoginLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        assertNoTemperaturePayload(req.body);
        const body = (req.body ?? {}) as { idToken?: unknown; requestedRole?: unknown };
        const idToken = typeof body.idToken === 'string' ? body.idToken.trim() : '';
        if (!idToken) {
          throw new ApiValidationError('Firebase ID token is required.', 400);
        }

        const verified = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
        if (!verified) {
          throw new ApiValidationError('Unable to verify Google/Firebase sign-in token.', 401);
        }

        let storedUser = store.findUserByEmail(verified.email);
        if (!storedUser) {
          const isAdminSeed =
            verified.email === ADMIN_BOOTSTRAP_EMAIL || !store.hasUsers();
          const requestedRole = String(body.requestedRole ?? 'donor') as UserRole;
          const safeRole: UserRole = isAdminSeed
            ? 'admin'
            : ['donor', 'receiver', 'biogas-operator'].includes(requestedRole)
            ? requestedRole
            : 'donor';

          const randomSecret = await hashPassword(crypto.randomBytes(24).toString('hex'));
          const created = store.createUser({
            fullName: verified.name || verified.email.split('@')[0] || 'EcoNova User',
            email: verified.email,
            passwordHash: randomSecret,
            role: safeRole,
          });
          storedUser = store.findUserById(created.id);
        }

        if (!storedUser) {
          throw new ApiValidationError('Unable to initialize user session.', 500);
        }
        if (storedUser.disabled) {
          throw new ApiValidationError(
            'This account has been disabled. Contact an administrator.',
            403
          );
        }

        const user = store.recordUserLogin(storedUser.id) ?? store.sanitizeUser(storedUser);
        const updatedRecord = store.findUserById(user.id);
        if (enableSql && updatedRecord) {
          await upsertSqlUser(updatedRecord, verified.uid);
        }
        const token = signSessionToken(user, true);
        setSessionCookie(req, res, token, true);
        res.json({ user });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/auth/login',
    authLoginLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        assertNoTemperaturePayload(req.body);
        const parsed = loginSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          throw new ApiValidationError(
            parsed.error.issues[0]?.message ?? 'Invalid email or password.',
            400
          );
        }

        const { email, password, rememberMe } = parsed.data;
        const storedUser = store.findUserByEmail(email);
        if (!storedUser) {
          throw new ApiValidationError('Invalid email or password.', 401);
        }

        const passwordOk = await verifyPassword(password, storedUser.passwordHash);
        if (!passwordOk) {
          throw new ApiValidationError('Invalid email or password.', 401);
        }

        if (storedUser.disabled) {
          throw new ApiValidationError(
            'This account has been disabled. Contact an administrator.',
            403
          );
        }

        const user = store.recordUserLogin(storedUser.id) ?? store.sanitizeUser(storedUser);
        const updatedRecord = store.findUserById(user.id);
        if (enableSql && updatedRecord) {
          await upsertSqlUser(updatedRecord);
        }
        const token = signSessionToken(user, rememberMe);
        setSessionCookie(req, res, token, rememberMe);
        res.json({ user });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    clearSessionCookie(req, res);
    res.json({ success: true });
  });

  app.get('/api/auth/me', requireAuth, (req: Request, res: Response) => {
    const authUser = (req as AuthenticatedRequest).authUser;
    res.json({ user: authUser });
  });

  app.post(
    '/api/auth/forgot-password',
    authResetLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        assertNoTemperaturePayload(req.body);
        const parsed = forgotPasswordSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          throw new ApiValidationError(
            parsed.error.issues[0]?.message ?? 'Please enter a valid email address.',
            400
          );
        }

        const { email } = parsed.data;
        const user = store.findUserByEmail(email);
        if (user && !user.disabled) {
          const rawToken = crypto.randomBytes(32).toString('hex');
          const tokenHash = hashResetToken(rawToken);
          store.createPasswordReset(user.id, tokenHash, Date.now() + 15 * 60 * 1000);
          if (enableSql) {
            const latestReset = store.getLatestPasswordResetForUser(user.id);
            if (latestReset) {
              await insertSqlPasswordReset(user.id, latestReset);
            }
          }
          if (process.env.NODE_ENV !== 'production') {
            console.info(
              `[EcoNova Auth] Password reset requested for ${email}. Token: ${rawToken} | Path: /reset-password?token=${rawToken}`
            );
          }
        }

        // Generic response prevents email enumeration
        res.json({
          message:
            'If an account matches that email, password reset instructions have been prepared.',
        });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/auth/reset-password',
    authResetLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        assertNoTemperaturePayload(req.body);
        const parsed = resetPasswordSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          throw new ApiValidationError(
            parsed.error.issues[0]?.message ?? 'Invalid password reset request.',
            400
          );
        }

        const { token, password } = parsed.data;
        const tokenHash = hashResetToken(token);
        const newPasswordHash = await hashPassword(password);
        const updatedUser = store.consumePasswordReset(tokenHash, newPasswordHash);
        if (enableSql) {
          await updateSqlUserPassword(updatedUser.id, newPasswordHash);
          await markSqlPasswordResetUsed(tokenHash);
        }

        res.json({
          message: 'Your password has been updated successfully. Please sign in.',
        });
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/auth/users',
    requireAuth,
    requireRole(['admin']),
    (_req: Request, res: Response) => {
      res.json({ users: store.listUsersSanitized() });
    }
  );

  app.patch(
    '/api/auth/users/:id/status',
    requireAuth,
    requireRole(['admin']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const disabled = Boolean((req.body as { disabled?: unknown })?.disabled);
        const user = store.setUserDisabled(String(req.params.id ?? ''), disabled, actor.id);
        if (enableSql) {
          await setSqlUserDisabled(user.id, disabled);
        }
        res.json({ user, users: store.listUsersSanitized() });
      } catch (err) {
        next(err);
      }
    }
  );

  // Full application state & live computed KPIs
  app.get('/api/state', (_req: Request, res: Response) => {
    res.json(store.getState());
  });

  // Secure image upload endpoint (JPEG, PNG, WebP up to 5MB each, max 5 files)
  app.post(
    '/api/uploads',
    requireAuth,
    (req: Request, res: Response, next: NextFunction) => {
      upload.array('photos', 5)(req, res, (err: unknown) => {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            next(new ApiValidationError('Each photo must be 5 MB or smaller.', 400));
            return;
          }
          next(new ApiValidationError(err.message, 400));
          return;
        }
        if (err) {
          next(err);
          return;
        }
        next();
      });
    },
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const files = (req.files as Express.Multer.File[] | undefined) ?? [];
        if (files.length === 0) {
          throw new ApiValidationError('Please select at least one photo to upload.', 400);
        }

        const rawCaptions = req.body?.captions;
        let captions: string[] = [];
        if (typeof rawCaptions === 'string') {
          try {
            const parsed = JSON.parse(rawCaptions);
            if (Array.isArray(parsed)) {
              captions = parsed.map((c) => String(c ?? ''));
            }
          } catch {
            captions = [rawCaptions];
          }
        } else if (Array.isArray(rawCaptions)) {
          captions = rawCaptions.map((c) => String(c ?? ''));
        }

        assertNoTemperaturePayload(captions);

        const uploaded: UploadedPhoto[] = [];
        for (let i = 0; i < files.length; i++) {
          const file = files[i];
          const detected = detectImageTypeFromMagicBytes(file.buffer);
          if (!detected) {
            throw new ApiValidationError(
              `File "${file.originalname}" is not a valid JPEG, PNG, or WebP image.`,
              400
            );
          }

          const id = crypto.randomUUID();
          const filename = `${id}.${detected.ext}`;
          const targetPath = path.resolve(resolvedUploadsDir, filename);
          if (!targetPath.startsWith(resolvedUploadsDir + path.sep)) {
            throw new ApiValidationError('Invalid upload path.', 400);
          }

          fs.writeFileSync(targetPath, file.buffer);
          const captionText = captions[i]?.trim();

          uploaded.push({
            id: `ph-${id.slice(0, 8)}`,
            url: `/api/uploads/${filename}`,
            caption: captionText ? captionText.slice(0, 140) : undefined,
            uploadedAt: new Date().toISOString(),
            sizeBytes: file.size,
            mimeType: detected.mimeType,
          });
        }

        res.status(201).json({ photos: uploaded });
      } catch (err) {
        next(err);
      }
    }
  );

  // Safe uploaded image serving with strict path confinement
  app.get('/api/uploads/:filename', (req: Request, res: Response, next: NextFunction) => {
    try {
      const base = path.basename(String(req.params.filename ?? ''));
      if (!/^[a-f0-9-]+\.(jpg|png|webp)$/.test(base)) {
        res.status(404).json({ error: 'Uploaded image not found.' });
        return;
      }
      const targetPath = path.resolve(resolvedUploadsDir, base);
      if (!targetPath.startsWith(resolvedUploadsDir + path.sep) || !fs.existsSync(targetPath)) {
        res.status(404).json({ error: 'Uploaded image not found.' });
        return;
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.sendFile(targetPath);
    } catch (err) {
      next(err);
    }
  });

  // Pathway 1: Create safety-verified surplus food listing
  app.post(
    '/api/listings',
    requireAuth,
    requireRole(['donor', 'admin']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const created = store.createListing((req.body ?? {}) as Record<string, unknown>);
        const auditEntry = store.appendAuditLog({
          actorUid: actor.id,
          actorName: actor.fullName,
          actorRole: actor.role,
          action: 'LISTING_CREATED',
          targetId: created.trackingId ?? created.id,
          pathway: 'Food Donation',
          note: `Logged ${created.title} (${created.estimatedMeals} meals, ${created.maxSafeHours}h safe window).`,
          coords: created.coords,
        });
        if (enableSql) {
          await upsertSqlListing(created, actor.id);
          const tracking = created.trackingId ? store.getTrackingById(created.trackingId) : null;
          if (tracking) await upsertSqlTrackingItem(tracking);
          await insertSqlAuditLog(auditEntry);
        }
        res.status(201).json({
          listing: created,
          auditLog: auditEntry,
          auditLogs: store.queryAuditLogs({}),
          trackingItems: store.queryTracking({}),
          impact: store.computeImpact(),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Pathway 1: Claim listing & assign verified NGO / Community Kitchen
  app.patch(
    '/api/listings/:id/claim',
    requireAuth,
    requireRole(['receiver', 'admin']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const listingId = String(req.params.id);
        const { receiverId, scheduledPickupTime } = (req.body ?? {}) as {
          receiverId?: string;
          scheduledPickupTime?: string;
        };
        const updated = store.claimListing(
          listingId,
          String(receiverId ?? ''),
          String(scheduledPickupTime ?? '')
        );
        const auditEntry = store.appendAuditLog({
          actorUid: actor.id,
          actorName: actor.fullName,
          actorRole: actor.role,
          action: 'LISTING_CLAIMED',
          targetId: updated.trackingId ?? updated.id,
          pathway: 'Food Donation',
          note: `Matched ${updated.title} to ${updated.matchedReceiverName ?? 'Verified NGO'}.`,
          coords: updated.coords,
        });
        if (enableSql) {
          await upsertSqlListing(updated);
          const tracking = updated.trackingId ? store.getTrackingById(updated.trackingId) : null;
          if (tracking) await upsertSqlTrackingItem(tracking);
          await insertSqlAuditLog(auditEntry);
        }
        res.json({
          listing: updated,
          auditLog: auditEntry,
          auditLogs: store.queryAuditLogs({}),
          trackingItems: store.queryTracking({}),
          impact: store.computeImpact(),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Pathway 1 (P0): Fetch meal allocation summary for a listing
  app.get(
    '/api/listings/:id/allocations',
    requireAuth,
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const listingId = String(req.params.id);
        res.json(store.getListingAllocations(listingId));
      } catch (err) {
        next(err);
      }
    }
  );

  // Pathway 1 (P0): Smart partial meal allocation to a verified NGO
  app.post(
    '/api/listings/:id/allocations',
    requireAuth,
    requireRole(['receiver', 'admin']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const listingId = String(req.params.id);
        const body = (req.body ?? {}) as {
          receiverId?: unknown;
          requestedMeals?: unknown;
          scheduledPickupTime?: unknown;
          idempotencyKey?: unknown;
          notes?: unknown;
        };
        const result = store.allocateMeals(listingId, body, actor.id);
        const auditEntry = store.appendAuditLog({
          actorUid: actor.id,
          actorName: actor.fullName,
          actorRole: actor.role,
          action: 'MEAL_ALLOCATION_CREATED',
          targetId: result.listing.trackingId ?? result.listing.id,
          pathway: 'Food Donation',
          note: `Allocated ${result.allocation.allocatedMeals} meals to ${result.allocation.receiverName}. Remaining: ${result.remainingMeals}/${result.totalMeals}.`,
          coords: result.listing.coords,
        });
        if (enableSql) {
          await upsertSqlListing(result.listing);
          const tracking = result.listing.trackingId
            ? store.getTrackingById(result.listing.trackingId)
            : null;
          if (tracking) await upsertSqlTrackingItem(tracking);
          await insertSqlAuditLog(auditEntry);
        }
        res.status(201).json({
          ...result,
          auditLog: auditEntry,
          auditLogs: store.queryAuditLogs({}),
          trackingItems: store.queryTracking({}),
          impact: store.computeImpact(),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Pathway 1 (P0): Atomic multi-NGO batch meal allocation (all-or-nothing)
  app.post(
    '/api/listings/:id/allocations/batch',
    requireAuth,
    requireRole(['receiver', 'admin']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const listingId = String(req.params.id);
        const body = (req.body ?? {}) as {
          requests?: unknown;
          scheduledPickupTime?: unknown;
          idempotencyKey?: unknown;
        };
        const result = store.batchAllocateMeals(listingId, body, actor.id);
        const summaryLabel = result.allocations
          .map((a) => `${a.receiverName}:${a.allocatedMeals}`)
          .join(', ');
        const auditEntry = store.appendAuditLog({
          actorUid: actor.id,
          actorName: actor.fullName,
          actorRole: actor.role,
          action: 'MEAL_ALLOCATION_BATCH_CREATED',
          targetId: result.listing.trackingId ?? result.listing.id,
          pathway: 'Food Donation',
          note: `Split ${result.allocatedMeals}/${result.totalMeals} meals (${summaryLabel}). Remaining: ${result.remainingMeals}.`,
          coords: result.listing.coords,
        });
        if (enableSql) {
          await upsertSqlListing(result.listing);
          const tracking = result.listing.trackingId
            ? store.getTrackingById(result.listing.trackingId)
            : null;
          if (tracking) await upsertSqlTrackingItem(tracking);
          await insertSqlAuditLog(auditEntry);
        }
        res.status(201).json({
          ...result,
          auditLog: auditEntry,
          auditLogs: store.queryAuditLogs({}),
          trackingItems: store.queryTracking({}),
          impact: store.computeImpact(),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Pathway 1 (P0): Update an individual NGO allocation status (Picked Up / Delivered / Cancelled)
  app.patch(
    '/api/listings/:id/allocations/:allocationId/status',
    requireAuth,
    requireRole(['donor', 'receiver', 'admin']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const listingId = String(req.params.id);
        const allocationId = String(req.params.allocationId);
        const { nextStatus } = (req.body ?? {}) as { nextStatus?: MealAllocationStatus };
        const result = store.advanceAllocationStatus(
          listingId,
          allocationId,
          nextStatus as MealAllocationStatus
        );
        const auditEntry = store.appendAuditLog({
          actorUid: actor.id,
          actorName: actor.fullName,
          actorRole: actor.role,
          action: 'MEAL_ALLOCATION_STATUS_UPDATED',
          targetId: result.listing.trackingId ?? result.listing.id,
          pathway: 'Food Donation',
          note: `Allocation ${allocationId} (${result.allocation.receiverName}, ${result.allocation.allocatedMeals} meals) -> ${result.allocation.status}. Remaining: ${result.remainingMeals}/${result.totalMeals}.`,
          coords: result.listing.coords,
        });
        if (enableSql) {
          await upsertSqlListing(result.listing);
          const tracking = result.listing.trackingId
            ? store.getTrackingById(result.listing.trackingId)
            : null;
          if (tracking) await upsertSqlTrackingItem(tracking);
          if (result.createdRecord) await upsertSqlDonationRecord(result.createdRecord);
          await insertSqlAuditLog(auditEntry);
        }
        res.json({
          ...result,
          auditLog: auditEntry,
          auditLogs: store.queryAuditLogs({}),
          trackingItems: store.queryTracking({}),
          impact: store.computeImpact(),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Pathway 1: Advance lifecycle (Matched -> Picked Up -> Delivered)
  app.patch(
    '/api/listings/:id/status',
    requireAuth,
    requireRole(['donor', 'receiver', 'admin']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const listingId = String(req.params.id);
        const { nextStatus } = (req.body ?? {}) as { nextStatus?: DonationStatus };
        const result = store.advanceListingStatus(listingId, nextStatus as DonationStatus);
        const auditEntry = store.appendAuditLog({
          actorUid: actor.id,
          actorName: actor.fullName,
          actorRole: actor.role,
          action: 'LISTING_STATUS_UPDATED',
          targetId: result.listing.trackingId ?? result.listing.id,
          pathway: 'Food Donation',
          note: `${result.listing.title} moved to ${result.listing.status}.`,
          coords: result.listing.coords,
        });
        if (enableSql) {
          await upsertSqlListing(result.listing);
          const tracking = result.listing.trackingId
            ? store.getTrackingById(result.listing.trackingId)
            : null;
          if (tracking) await upsertSqlTrackingItem(tracking);
          if (result.createdRecord) await upsertSqlDonationRecord(result.createdRecord);
          await insertSqlAuditLog(auditEntry);
        }
        res.json({
          ...result,
          auditLog: auditEntry,
          auditLogs: store.queryAuditLogs({}),
          trackingItems: store.queryTracking({}),
          impact: store.computeImpact(),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // One-click fallback routing: Pathway 1 -> Pathway 2
  app.post(
    '/api/listings/:id/reroute-biogas',
    requireAuth,
    requireRole(['donor', 'receiver', 'biogas-operator', 'admin']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const listingId = String(req.params.id);
        const result = store.rerouteListingToBiogas(listingId);
        const auditEntry = store.appendAuditLog({
          actorUid: actor.id,
          actorName: actor.fullName,
          actorRole: actor.role,
          action: 'REROUTED_TO_BIOGAS',
          targetId: result.wasteRequest.trackingId ?? result.wasteRequest.id,
          pathway: 'Waste-to-Biogas',
          note: `Rerouted ${listingId} to ${result.wasteRequest.facilityName} (${result.wasteRequest.weightKg} kg).`,
          coords: result.wasteRequest.coords,
        });
        if (enableSql) {
          await deleteSqlListing(result.removedListingId);
          await upsertSqlWasteRequest(result.wasteRequest, actor.id);
          const tracking = result.wasteRequest.trackingId
            ? store.getTrackingById(result.wasteRequest.trackingId)
            : null;
          if (tracking) await upsertSqlTrackingItem(tracking);
          await insertSqlAuditLog(auditEntry);
        }
        res.status(201).json({
          ...result,
          auditLog: auditEntry,
          auditLogs: store.queryAuditLogs({}),
          trackingItems: store.queryTracking({}),
          impact: store.computeImpact(),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Pathway 2: Create organic waste pickup request
  app.post(
    '/api/waste-requests',
    requireAuth,
    requireRole(['donor', 'biogas-operator', 'admin']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const created = store.createWasteRequest((req.body ?? {}) as Record<string, unknown>);
        const auditEntry = store.appendAuditLog({
          actorUid: actor.id,
          actorName: actor.fullName,
          actorRole: actor.role,
          action: 'WASTE_REQUEST_CREATED',
          targetId: created.trackingId ?? created.id,
          pathway: 'Waste-to-Biogas',
          note: `Scheduled ${created.weightKg} kg ${created.wasteType} to ${created.facilityName}.`,
          coords: created.coords,
        });
        if (enableSql) {
          await upsertSqlWasteRequest(created, actor.id);
          const tracking = created.trackingId ? store.getTrackingById(created.trackingId) : null;
          if (tracking) await upsertSqlTrackingItem(tracking);
          await insertSqlAuditLog(auditEntry);
        }
        res.status(201).json({
          wasteRequest: created,
          auditLog: auditEntry,
          auditLogs: store.queryAuditLogs({}),
          trackingItems: store.queryTracking({}),
          impact: store.computeImpact(),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Pathway 2: Advance waste lifecycle (Collection Scheduled -> Collected -> Processing -> Biogas Verified)
  app.patch(
    '/api/waste-requests/:id/status',
    requireAuth,
    requireRole(['biogas-operator', 'admin']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const requestId = String(req.params.id);
        const { nextStatus } = (req.body ?? {}) as { nextStatus?: BiogasStatus };
        const result = store.advanceWasteStatus(requestId, nextStatus as BiogasStatus);
        const auditEntry = store.appendAuditLog({
          actorUid: actor.id,
          actorName: actor.fullName,
          actorRole: actor.role,
          action: 'WASTE_STATUS_UPDATED',
          targetId: result.wasteRequest.trackingId ?? result.wasteRequest.id,
          pathway: 'Waste-to-Biogas',
          note: `${result.wasteRequest.wasteType} moved to ${result.wasteRequest.status}.`,
          coords: result.wasteRequest.coords,
        });
        if (enableSql) {
          await upsertSqlWasteRequest(result.wasteRequest);
          const tracking = result.wasteRequest.trackingId
            ? store.getTrackingById(result.wasteRequest.trackingId)
            : null;
          if (tracking) await upsertSqlTrackingItem(tracking);
          if (result.createdRecord) await upsertSqlDonationRecord(result.createdRecord);
          await insertSqlAuditLog(auditEntry);
        }
        res.json({
          ...result,
          auditLog: auditEntry,
          auditLogs: store.queryAuditLogs({}),
          trackingItems: store.queryTracking({}),
          impact: store.computeImpact(),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Real-Time Tracking System: List / Filter / Sort
  app.get('/api/tracking', (req: Request, res: Response) => {
    const trackingItems = store.queryTracking({
      pathway: typeof req.query.pathway === 'string' ? req.query.pathway : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      sort: typeof req.query.sort === 'string' ? req.query.sort : undefined,
    });
    res.json({ trackingItems });
  });

  // Real-Time Tracking System: CSV export (placed BEFORE :trackingId param route)
  app.get('/api/tracking/export', requireAuth, (req: Request, res: Response) => {
    const rows = store.queryTracking({
      pathway: typeof req.query.pathway === 'string' ? req.query.pathway : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      sort: typeof req.query.sort === 'string' ? req.query.sort : undefined,
    });
    const csv = store.trackingToCsv(rows);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="econova-tracking-logs.csv"');
    res.send(csv);
  });

  // Real-Time Tracking System: Lookup single tracking ID
  app.get('/api/tracking/:trackingId', (req: Request, res: Response) => {
    const item = store.getTrackingById(String(req.params.trackingId ?? ''));
    if (!item) {
      res.status(404).json({ error: 'No tracking ID found.' });
      return;
    }
    res.json({ trackingItem: item });
  });

  // Real-Time Tracking System: Admin / Operator status updater
  app.patch(
    '/api/tracking/:trackingId/status',
    requireAuth,
    requireRole(['receiver', 'biogas-operator', 'admin']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const result = store.updateTrackingStatus(
          String(req.params.trackingId ?? ''),
          (req.body ?? {}) as Record<string, unknown>
        );
        const auditEntry = store.appendAuditLog({
          actorUid: actor.id,
          actorName: actor.fullName,
          actorRole: actor.role,
          action: 'TRACKING_STATUS_UPDATED',
          targetId: result.trackingItem.trackingId,
          pathway: result.trackingItem.pathway,
          note: `${result.trackingItem.status} at ${(req.body as { location?: string })?.location || result.trackingItem.originLabel}`,
          coords: result.trackingItem.currentCoords,
        });
        if (enableSql) {
          await upsertSqlTrackingItem(result.trackingItem);
          if (result.updatedListing) await upsertSqlListing(result.updatedListing);
          if (result.updatedWasteRequest) await upsertSqlWasteRequest(result.updatedWasteRequest);
          if (result.createdRecord) await upsertSqlDonationRecord(result.createdRecord);
          await insertSqlAuditLog(auditEntry);
        }
        res.json({
          ...result,
          auditLog: auditEntry,
          auditLogs: store.queryAuditLogs({}),
          trackingItems: store.queryTracking({}),
          impact: store.computeImpact(),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Unified Donation & Biogas Records query
  app.get('/api/records', (req: Request, res: Response) => {
    const records = store.queryRecords({
      pathway: typeof req.query.pathway === 'string' ? req.query.pathway : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      date: typeof req.query.date === 'string' ? req.query.date : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
    });
    res.json({ records });
  });

  // Server-generated CSV export for filtered records
  app.get('/api/records/export', requireAuth, (req: Request, res: Response) => {
    const records = store.queryRecords({
      pathway: typeof req.query.pathway === 'string' ? req.query.pathway : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      date: typeof req.query.date === 'string' ? req.query.date : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
    });
    const csv = store.recordsToCsv(records);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="econova-records-export.csv"');
    res.send(csv);
  });

  // Immutable Audit Logs (authenticated access)
  app.get('/api/audit-logs', requireAuth, (req: Request, res: Response) => {
    const auditLogs = store.queryAuditLogs({
      pathway: typeof req.query.pathway === 'string' ? req.query.pathway : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
    });
    res.json({ auditLogs });
  });

  app.post(
    '/api/audit-logs',
    requireAuth,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const body = (req.body ?? {}) as {
          action?: string;
          targetId?: string;
          pathway?: 'Food Donation' | 'Waste-to-Biogas' | 'System';
          note?: string;
          coords?: { lat: number; lng: number };
        };
        const entry = store.appendAuditLog({
          actorUid: actor.id,
          actorName: actor.fullName,
          actorRole: actor.role,
          action: String(body.action ?? 'CLIENT_EVENT'),
          targetId: String(body.targetId ?? 'Bhimavaram-Hub'),
          pathway:
            body.pathway === 'Food Donation' || body.pathway === 'Waste-to-Biogas'
              ? body.pathway
              : 'System',
          note: String(body.note ?? 'Operator activity logged.'),
          coords: body.coords,
        });
        if (enableSql) {
          await insertSqlAuditLog(entry);
        }
        res.status(201).json({ auditLog: entry, auditLogs: store.queryAuditLogs({}) });
      } catch (err) {
        next(err);
      }
    }
  );

  // Reset demo dataset (Admin only)
  app.post(
    '/api/reset',
    requireAuth,
    requireRole(['admin']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const state = store.resetDemoData();
        const auditEntry = store.appendAuditLog({
          actorUid: actor.id,
          actorName: actor.fullName,
          actorRole: actor.role,
          action: 'DEMO_DATA_RESET',
          targetId: 'Bhimavaram-Hub',
          pathway: 'System',
          note: 'Workspace reset to verified baseline demo dataset.',
        });
        if (enableSql) {
          await resetSqlDomainTables(store.getSnapshot());
        }
        res.json({ ...state, auditLog: auditEntry, auditLogs: store.queryAuditLogs({}) });
      } catch (err) {
        next(err);
      }
    }
  );

  // Gemini AI Grounding (Google Search & Google Maps via gemini-4-hydrogen)
  app.post(
    '/api/ai/grounded-advisor',
    requireAuth,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = (req.body ?? {}) as {
          query?: unknown;
          mode?: unknown;
          latitude?: unknown;
          longitude?: unknown;
        };
        const mode = body.mode === 'maps' ? 'maps' : 'search';
        const query = typeof body.query === 'string' ? body.query : '';
        const latitude =
          typeof body.latitude === 'number' && Number.isFinite(body.latitude)
            ? body.latitude
            : undefined;
        const longitude =
          typeof body.longitude === 'number' && Number.isFinite(body.longitude)
            ? body.longitude
            : undefined;

        const result = await runGroundedAdvisor({ query, mode, latitude, longitude });
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // Gemini Decisions API (Calibrated zero-token triage via gemini-decision-2)
  app.post(
    '/api/ai/decision-triage',
    requireAuth,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = (req.body ?? {}) as {
          title?: unknown;
          category?: unknown;
          donorName?: unknown;
          quantityLabel?: unknown;
          preparedHoursAgo?: unknown;
          maxSafeHours?: unknown;
          checklistVerified?: unknown;
          notes?: unknown;
          photoUrl?: unknown;
        };

        let imageBase64: string | undefined;
        let imageMimeType: 'image/jpeg' | 'image/png' | 'image/webp' | undefined;

        if (typeof body.photoUrl === 'string' && body.photoUrl.startsWith('/api/uploads/')) {
          const filename = path.basename(body.photoUrl);
          if (/^[a-f0-9-]+\.(jpg|png|webp)$/.test(filename)) {
            const targetPath = path.resolve(resolvedUploadsDir, filename);
            if (targetPath.startsWith(resolvedUploadsDir + path.sep) && fs.existsSync(targetPath)) {
              const fileBytes = fs.readFileSync(targetPath);
              const detected = detectImageTypeFromMagicBytes(fileBytes);
              if (detected) {
                imageBase64 = fileBytes.toString('base64');
                imageMimeType = detected.mimeType;
              }
            }
          }
        }

        const result = await runDecisionTriage({
          title: typeof body.title === 'string' ? body.title : '',
          category: typeof body.category === 'string' ? body.category : 'cooked-meals',
          donorName: typeof body.donorName === 'string' ? body.donorName : undefined,
          quantityLabel: typeof body.quantityLabel === 'string' ? body.quantityLabel : undefined,
          preparedHoursAgo:
            typeof body.preparedHoursAgo === 'number' ? body.preparedHoursAgo : undefined,
          maxSafeHours: typeof body.maxSafeHours === 'number' ? body.maxSafeHours : undefined,
          checklistVerified: Boolean(body.checklistVerified),
          notes: typeof body.notes === 'string' ? body.notes : undefined,
          imageBase64,
          imageMimeType,
        });

        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // Gemini Live Voices preset list (v1beta /voices)
  app.get('/api/ai/voices', requireAuth, async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const voices = await listLiveVoices();
      res.json({ voices });
    } catch (err) {
      next(err);
    }
  });

  // EcoNova AI Assistant — Context-aware chat (supports JSON & SSE streaming)
  app.post(
    '/api/ai/chat',
    requireAuth,
    aiRateLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = (req.body ?? {}) as {
          message?: unknown;
          history?: unknown;
          locale?: unknown;
          context?: unknown;
          stream?: unknown;
        };

        const message = typeof body.message === 'string' ? body.message : '';
        const locale: 'en' | 'te' = body.locale === 'te' ? 'te' : 'en';
        const history: EcoNovaChatMessage[] = Array.isArray(body.history)
          ? body.history
              .filter(
                (item): item is EcoNovaChatMessage =>
                  Boolean(item) &&
                  typeof item === 'object' &&
                  ((item as { role?: unknown }).role === 'user' ||
                    (item as { role?: unknown }).role === 'assistant') &&
                  typeof (item as { content?: unknown }).content === 'string'
              )
              .slice(-8)
          : [];
        const contextSnapshot =
          body.context && typeof body.context === 'object' && !Array.isArray(body.context)
            ? (body.context as Record<string, unknown>)
            : {};

        if (body.stream === true) {
          res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache, no-transform');
          res.setHeader('Connection', 'keep-alive');
          if (typeof res.flushHeaders === 'function') {
            res.flushHeaders();
          }

          try {
            const fullText = await streamContextChat({
              message,
              history,
              locale,
              contextSnapshot,
              onDelta: (delta) => {
                if (!res.writableEnded) {
                  res.write(`data: ${JSON.stringify({ delta })}\n\n`);
                }
              },
            });
            if (!res.writableEnded) {
              res.write(`data: ${JSON.stringify({ done: true, reply: fullText, model: 'gemini-4-hydrogen' })}\n\n`);
              res.end();
            }
          } catch (streamErr) {
            const status = streamErr instanceof ApiValidationError ? streamErr.statusCode : 500;
            const errMsg =
              streamErr instanceof Error ? streamErr.message : 'AI assistant streaming failed.';
            if (!res.writableEnded) {
              res.write(`data: ${JSON.stringify({ error: errMsg, status })}\n\n`);
              res.end();
            }
          }
          return;
        }

        const result = await runContextChat({
          message,
          history,
          locale,
          contextSnapshot,
        });
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // EcoNova AI Vision — Photo analysis for surplus food & organic waste
  app.post(
    '/api/ai/analyze-photo',
    express.json({ limit: '8mb' }),
    requireAuth,
    aiRateLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = (req.body ?? {}) as {
          photoUrl?: unknown;
          imageDataUrl?: unknown;
          hintText?: unknown;
        };

        let imageBase64 = '';
        let mimeType: 'image/jpeg' | 'image/png' | 'image/webp' = 'image/jpeg';

        if (typeof body.photoUrl === 'string' && body.photoUrl.startsWith('/api/uploads/')) {
          const filename = path.basename(body.photoUrl);
          if (!/^[a-f0-9-]+\.(jpg|png|webp)$/.test(filename)) {
            throw new ApiValidationError('Invalid uploaded photo reference.', 400);
          }
          const targetPath = path.resolve(resolvedUploadsDir, filename);
          if (!targetPath.startsWith(resolvedUploadsDir + path.sep) || !fs.existsSync(targetPath)) {
            throw new ApiValidationError('Uploaded photo file was not found.', 404);
          }
          const fileBytes = fs.readFileSync(targetPath);
          const detected = detectImageTypeFromMagicBytes(fileBytes);
          if (!detected) {
            throw new ApiValidationError('Unsupported image format.', 400);
          }
          imageBase64 = fileBytes.toString('base64');
          mimeType = detected.mimeType;
        } else if (
          typeof body.imageDataUrl === 'string' &&
          /^data:image\/(jpeg|png|webp);base64,/.test(body.imageDataUrl)
        ) {
          const match = body.imageDataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
          if (!match) {
            throw new ApiValidationError('Invalid image data URL.', 400);
          }
          const rawBuf = Buffer.from(match[2], 'base64');
          if (rawBuf.length === 0 || rawBuf.length > 5 * 1024 * 1024) {
            throw new ApiValidationError('Image must be 5 MB or smaller for AI analysis.', 400);
          }
          const detected = detectImageTypeFromMagicBytes(rawBuf);
          if (!detected) {
            throw new ApiValidationError('Image bytes do not match JPEG, PNG, or WebP.', 400);
          }
          imageBase64 = rawBuf.toString('base64');
          mimeType = detected.mimeType;
        } else {
          throw new ApiValidationError('Provide a valid uploaded photo URL or image data URL.', 400);
        }

        const result = await runAnalyzePhoto({
          imageBase64,
          mimeType,
          hintText: typeof body.hintText === 'string' ? body.hintText : undefined,
        });
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // EcoNova AI Dispatch — Smart matching & priority recommendation
  app.post(
    '/api/ai/recommend',
    requireAuth,
    aiRateLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = (req.body ?? {}) as {
          entry?: unknown;
          candidates?: unknown;
          locale?: unknown;
        };
        if (!body.entry || typeof body.entry !== 'object' || Array.isArray(body.entry)) {
          throw new ApiValidationError('Entry details are required for recommendations.', 400);
        }
        const candidates =
          body.candidates && typeof body.candidates === 'object' && !Array.isArray(body.candidates)
            ? (body.candidates as Record<string, unknown>)
            : {};
        const locale: 'en' | 'te' = body.locale === 'te' ? 'te' : 'en';

        const result = await runSmartRecommendation({
          entry: body.entry as Record<string, unknown>,
          candidates,
          locale,
        });
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // EcoNova AI Summaries — One-click dashboard & tracking summaries
  app.post(
    '/api/ai/summarize',
    requireAuth,
    aiRateLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = (req.body ?? {}) as {
          scope?: unknown;
          metricsSnapshot?: unknown;
          locale?: unknown;
        };
        const scope: 'dashboard' | 'tracking' =
          body.scope === 'tracking' ? 'tracking' : 'dashboard';
        if (
          !body.metricsSnapshot ||
          typeof body.metricsSnapshot !== 'object' ||
          Array.isArray(body.metricsSnapshot)
        ) {
          throw new ApiValidationError('Metrics snapshot is required to generate a summary.', 400);
        }
        const locale: 'en' | 'te' = body.locale === 'te' ? 'te' : 'en';
        const result = await runImpactSummary({
          scope,
          metricsSnapshot: body.metricsSnapshot as Record<string, unknown>,
          locale,
        });
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // EcoNova AI Smart Search — Natural-language tracking filter parser
  app.post(
    '/api/ai/smart-search',
    requireAuth,
    aiRateLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = (req.body ?? {}) as { query?: unknown };
        const query = typeof body.query === 'string' ? body.query : '';
        const result = await runSmartSearchParse(query);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // ========================================================================
  // EcoNova Smart Waste Platform APIs
  // (AI Waste Scanner, Smart Bookings, Drivers, EcoPoints, Complaints,
  //  Notifications, Service Areas, Announcements, Reports, Profile, Chat History)
  // ========================================================================

  const locationBroadcaster = new Set<{
    send: (msg: string) => void;
    userId: string;
    isAdmin: boolean;
  }>();

  const emitLiveLocationEvent = (payload: Record<string, unknown>, targetCustomerId?: string) => {
    const serialized = JSON.stringify(payload);
    for (const client of locationBroadcaster) {
      if (client.isAdmin || !targetCustomerId || client.userId === targetCustomerId) {
        try {
          client.send(serialized);
        } catch {
          // Ignore disconnected socket
        }
      }
    }
  };

  // Profile Management
  app.get('/api/profile', requireAuth, (req: Request, res: Response) => {
    const actor = (req as AuthenticatedRequest).authUser!;
    const prefs = platformStore.getNotificationPrefs(actor.id);
    const driverProfile = platformStore.getDriverByUserId(actor.id) ?? null;
    res.json({ user: actor, notificationPrefs: prefs, driverProfile });
  });

  app.patch('/api/profile', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = (req as AuthenticatedRequest).authUser!;
      const body = (req.body ?? {}) as {
        fullName?: unknown;
        organization?: unknown;
        notificationPrefs?: Record<string, unknown>;
      };
      const updatedUser = store.updateUserProfile(actor.id, {
        fullName: typeof body.fullName === 'string' ? body.fullName : undefined,
        organization: typeof body.organization === 'string' ? body.organization : undefined,
      });
      const updatedPrefs = body.notificationPrefs
        ? platformStore.updateNotificationPrefs(actor.id, body.notificationPrefs)
        : platformStore.getNotificationPrefs(actor.id);
      res.json({ user: updatedUser, notificationPrefs: updatedPrefs });
    } catch (err) {
      next(err);
    }
  });

  // Saved Chat History (per authenticated user)
  app.get('/api/ai/chat/history', requireAuth, (req: Request, res: Response) => {
    const actor = (req as AuthenticatedRequest).authUser!;
    res.json({ history: platformStore.getChatHistory(actor.id) });
  });

  app.post('/api/ai/chat/history', requireAuth, (req: Request, res: Response) => {
    const actor = (req as AuthenticatedRequest).authUser!;
    const body = (req.body ?? {}) as { userText?: unknown; assistantText?: unknown };
    const userText = typeof body.userText === 'string' ? body.userText.trim().slice(0, 1000) : '';
    const assistantText =
      typeof body.assistantText === 'string' ? body.assistantText.trim().slice(0, 2500) : '';
    if (!userText || !assistantText) {
      res.status(400).json({ error: 'Both userText and assistantText are required.' });
      return;
    }
    const history = platformStore.appendChatTurn(actor.id, userText, assistantText);
    res.status(201).json({ history });
  });

  app.delete('/api/ai/chat/history', requireAuth, (req: Request, res: Response) => {
    const actor = (req as AuthenticatedRequest).authUser!;
    platformStore.clearChatHistory(actor.id);
    res.json({ history: [] });
  });

  // AI Waste Recognition Scanner (9 Categories — Real Gemini Vision)
  app.post(
    '/api/ai/waste-scan',
    express.json({ limit: '8mb' }),
    requireAuth,
    aiRateLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const body = (req.body ?? {}) as {
          photoUrl?: unknown;
          imageDataUrl?: unknown;
          note?: unknown;
        };

        let imageBase64 = '';
        let mimeType: 'image/jpeg' | 'image/png' | 'image/webp' = 'image/jpeg';
        let savedPhotoUrl: string | undefined;

        if (typeof body.photoUrl === 'string' && body.photoUrl.startsWith('/api/uploads/')) {
          const filename = path.basename(body.photoUrl);
          if (!/^[a-f0-9-]+\.(jpg|png|webp)$/.test(filename)) {
            throw new ApiValidationError('Invalid photo reference.', 400);
          }
          const targetPath = path.resolve(resolvedUploadsDir, filename);
          if (!targetPath.startsWith(resolvedUploadsDir + path.sep) || !fs.existsSync(targetPath)) {
            throw new ApiValidationError('Uploaded photo not found.', 404);
          }
          const fileBytes = fs.readFileSync(targetPath);
          const detected = detectImageTypeFromMagicBytes(fileBytes);
          if (!detected) throw new ApiValidationError('Unsupported image format.', 400);
          imageBase64 = fileBytes.toString('base64');
          mimeType = detected.mimeType;
          savedPhotoUrl = body.photoUrl;
        } else if (
          typeof body.imageDataUrl === 'string' &&
          /^data:image\/(jpeg|png|webp);base64,/.test(body.imageDataUrl)
        ) {
          const match = body.imageDataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
          if (!match) throw new ApiValidationError('Invalid image data URL.', 400);
          const rawBuf = Buffer.from(match[2], 'base64');
          if (rawBuf.length === 0 || rawBuf.length > 5 * 1024 * 1024) {
            throw new ApiValidationError('Image must be 5 MB or smaller.', 400);
          }
          const detected = detectImageTypeFromMagicBytes(rawBuf);
          if (!detected) {
            throw new ApiValidationError('Image bytes must be valid JPEG, PNG, or WebP.', 400);
          }
          imageBase64 = rawBuf.toString('base64');
          mimeType = detected.mimeType;
          // Persist thumbnail photo for account scan history
          const filename = `${crypto.randomUUID()}.${detected.ext}`;
          fs.writeFileSync(path.resolve(resolvedUploadsDir, filename), rawBuf);
          savedPhotoUrl = `/api/uploads/${filename}`;
        } else {
          throw new ApiValidationError('Provide a valid camera capture or uploaded image.', 400);
        }

        const result = await runWasteRecognition({
          imageBase64,
          mimeType,
          note: typeof body.note === 'string' ? body.note : undefined,
        });

        const scanRecord = platformStore.saveWasteScan({
          userId: actor.id,
          userName: actor.fullName,
          photoUrl: savedPhotoUrl,
          ...result,
        });

        res.status(201).json({ scan: scanRecord });
      } catch (err) {
        next(err);
      }
    }
  );

  app.get('/api/ai/waste-scans', requireAuth, (req: Request, res: Response) => {
    const actor = (req as AuthenticatedRequest).authUser!;
    res.json({ scans: platformStore.listWasteScans(actor.id, actor.role === 'admin') });
  });

  // Service Areas & Announcements
  app.get('/api/service-areas', (_req: Request, res: Response) => {
    res.json({ serviceAreas: platformStore.listServiceAreas() });
  });

  app.post(
    '/api/service-areas',
    requireAuth,
    requireRole(['admin']),
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = (req.body ?? {}) as {
          id?: string;
          name?: string;
          pincode?: string;
          dailySlotCapacity?: number;
          active?: boolean;
        };
        const area = platformStore.upsertServiceArea({
          id: body.id,
          name: String(body.name ?? ''),
          pincode: String(body.pincode ?? ''),
          dailySlotCapacity: Number(body.dailySlotCapacity ?? 3),
          active: body.active,
        });
        res.status(201).json({ serviceArea: area, serviceAreas: platformStore.listServiceAreas() });
      } catch (err) {
        next(err);
      }
    }
  );

  app.get('/api/announcements', (_req: Request, res: Response) => {
    res.json({ announcements: platformStore.listAnnouncements() });
  });

  app.post(
    '/api/announcements',
    requireAuth,
    requireRole(['admin']),
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const body = (req.body ?? {}) as { title?: string; message?: string };
        const created = platformStore.publishAnnouncement(
          actor.fullName,
          String(body.title ?? ''),
          String(body.message ?? '')
        );
        res.status(201).json({ announcement: created, announcements: platformStore.listAnnouncements() });
      } catch (err) {
        next(err);
      }
    }
  );

  // Smart Waste Pickup Bookings
  app.get('/api/bookings/slots', (req: Request, res: Response) => {
    const date =
      typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : new Date().toISOString().slice(0, 10);
    const area = typeof req.query.area === 'string' ? req.query.area : undefined;
    res.json(platformStore.getSlotAvailability(date, area));
  });

  app.get('/api/bookings', requireAuth, (req: Request, res: Response) => {
    const actor = (req as AuthenticatedRequest).authUser!;
    const driverProfile = platformStore.getDriverByUserId(actor.id);
    const bookings = platformStore.listBookings({
      userId: actor.id,
      isAdmin: actor.role === 'admin',
      driverId: driverProfile?.id,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
    });
    res.json({ bookings });
  });

  app.post('/api/bookings', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = (req as AuthenticatedRequest).authUser!;
      const booking = platformStore.createBooking(
        { id: actor.id, fullName: actor.fullName, email: actor.email },
        (req.body ?? {}) as Record<string, unknown>
      );
      store.appendAuditLog({
        actorUid: actor.id,
        actorName: actor.fullName,
        actorRole: actor.role,
        action: 'BOOKING_CREATED',
        targetId: booking.id,
        pathway: booking.wasteCategory === 'Food waste' ? 'Waste-to-Biogas' : 'System',
        note: `Created booking ${booking.id} (${booking.wasteCategory}, ${booking.estimatedQtyKg} kg) for ${booking.pickupDate}.`,
        coords: booking.pickupCoords,
      });

      // Automatically evaluate & attempt compliant confirmation call (never fakes success)
      let voiceOutcome: { status: string; callId?: string; note: string } = {
        status: 'not-called',
        note: 'No phone number provided.',
      };
      const customerPhone = booking.customerPhone || platformStore.getVoiceConsentPrefs(actor.id).phone;
      if (customerPhone) {
        try {
          const prefs = platformStore.getVoiceConsentPrefs(actor.id);
          const norm = normalizeAndValidatePhone(customerPhone);
          const cfg = getExotelConfig();
          const disclosure = buildOpeningDisclosure({
            language: prefs.preferredLanguage,
            callType: 'booking-confirmation',
            customerName: actor.fullName,
            bookingId: booking.id,
            pickupDate: booking.pickupDate,
            timeSlot: booking.timeSlot,
            recordingAllowed: cfg.allowRecording && prefs.allowCallRecording,
          });

          const schedCfg = platformStore.getVoiceScheduleConfig();
          const winOverride = {
            start: schedCfg.allowedWindowStartIst,
            end: schedCfg.allowedWindowEndIst,
          };
          const inWindowNow = isWithinAllowedCallingWindowIst(cfg, new Date(), winOverride);
          const nextWin = computeNextAllowedWindowStartUtc(
            new Date(),
            schedCfg.allowedWindowStartIst,
            schedCfg.allowedWindowEndIst
          );

          if (prefs.optedOut || !prefs.voiceCallConsent || !prefs.allowBookingConfirmation) {
            const rec = platformStore.createVoiceCall({
              userId: actor.id,
              customerName: actor.fullName,
              phoneMasked: norm.masked,
              phoneLast4: norm.last4,
              bookingId: booking.id,
              callType: 'booking-confirmation',
              language: prefs.preferredLanguage,
              status: 'opted-out',
              statusDetail: 'Customer has not opted in to automated AI voice calls.',
              recordingAllowed: false,
              disclosurePlayed: false,
              dltEntityIdConfigured: Boolean(cfg.dltEntityId),
              isTestCall: false,
            });
            platformStore.applyVoiceBookingOutcome({
              bookingId: booking.id,
              callId: rec.id,
              voiceStatus: 'opted-out',
              note: `Confirmation call skipped for ${booking.id}: awaiting customer voice consent.`,
              notifyAdmin: true,
            });
            voiceOutcome = { status: 'opted-out', callId: rec.id, note: 'Awaiting voice consent.' };
          } else if (!isExotelConfigured(cfg)) {
            const rec = platformStore.createVoiceCall({
              userId: actor.id,
              customerName: actor.fullName,
              phoneMasked: norm.masked,
              phoneLast4: norm.last4,
              bookingId: booking.id,
              callType: 'booking-confirmation',
              language: prefs.preferredLanguage,
              status: 'blocked-unconfigured',
              statusDetail: 'Exotel provider credentials are not configured on the server.',
              scheduledFor: inWindowNow ? undefined : nextWin.toISOString(),
              autoScheduled: !inWindowNow,
              scheduleReason: inWindowNow
                ? undefined
                : `Deferred to ${getIstClockParts(nextWin).label} (awaiting Exotel credentials)`,
              recordingAllowed: cfg.allowRecording && prefs.allowCallRecording,
              disclosurePlayed: false,
              dltEntityIdConfigured: Boolean(cfg.dltEntityId),
              isTestCall: false,
              initialTranscript: [
                {
                  id: `vt-init-${Date.now()}`,
                  speaker: 'system',
                  text: `Prepared disclosure (${prefs.preferredLanguage}): ${disclosure}`,
                  language: prefs.preferredLanguage,
                  timestamp: new Date().toISOString(),
                },
              ],
            });
            platformStore.applyVoiceBookingOutcome({
              bookingId: booking.id,
              callId: rec.id,
              voiceStatus: 'provider-unconfigured',
              note: `Booking ${booking.id} saved. Automated confirmation call not placed because Exotel is not configured.`,
              notifyAdmin: true,
            });
            voiceOutcome = {
              status: 'provider-unconfigured',
              callId: rec.id,
              note: 'Exotel voice provider is not configured on the server.',
            };
          } else if (!inWindowNow) {
            const nextLabel = getIstClockParts(nextWin).label;
            const rec = platformStore.createVoiceCall({
              userId: actor.id,
              customerName: actor.fullName,
              phoneMasked: norm.masked,
              phoneLast4: norm.last4,
              bookingId: booking.id,
              callType: 'booking-confirmation',
              language: prefs.preferredLanguage,
              status: 'queued',
              statusDetail: `Queued outside permitted calling hours (${schedCfg.allowedWindowStartIst}–${schedCfg.allowedWindowEndIst} IST). Scheduled for ${nextLabel}.`,
              scheduledFor: nextWin.toISOString(),
              autoScheduled: true,
              scheduleReason: `Deferred to next permitted IST calling window (${schedCfg.allowedWindowStartIst}–${schedCfg.allowedWindowEndIst} IST)`,
              recordingAllowed: cfg.allowRecording && prefs.allowCallRecording,
              disclosurePlayed: false,
              dltEntityIdConfigured: Boolean(cfg.dltEntityId),
              isTestCall: false,
            });
            platformStore.applyVoiceBookingOutcome({
              bookingId: booking.id,
              callId: rec.id,
              voiceStatus: 'queued',
              note: `Confirmation call scheduled for ${nextLabel} for ${booking.id}.`,
              notifyAdmin: true,
            });
            voiceOutcome = {
              status: 'queued',
              callId: rec.id,
              note: `Scheduled for next permitted calling window (${nextLabel}).`,
            };
          } else {
            const rec = platformStore.createVoiceCall({
              userId: actor.id,
              customerName: actor.fullName,
              phoneMasked: norm.masked,
              phoneLast4: norm.last4,
              bookingId: booking.id,
              callType: 'booking-confirmation',
              language: prefs.preferredLanguage,
              status: 'queued',
              recordingAllowed: cfg.allowRecording && prefs.allowCallRecording,
              disclosurePlayed: true,
              dltEntityIdConfigured: Boolean(cfg.dltEntityId),
              isTestCall: false,
              initialTranscript: [
                {
                  id: `vt-open-${Date.now()}`,
                  speaker: 'ai',
                  text: disclosure,
                  language: prefs.preferredLanguage,
                  timestamp: new Date().toISOString(),
                },
              ],
            });
            const callbackBase = process.env.APP_URL?.trim() || `${req.protocol}://${req.get('host')}`;
            void initiateExotelCall({
              toE164: norm.e164,
              callRecordId: rec.id,
              statusCallbackUrl: `${callbackBase}/api/voice/webhooks/exotel/status`,
              recordingAllowed: prefs.allowCallRecording,
              customField: rec.id,
            })
              .then((exRes) => {
                platformStore.updateVoiceCallById(rec.id, {
                  providerCallSid: exRes.providerCallSid,
                  status: 'ringing',
                  statusDetail: `Exotel accepted call (${exRes.providerStatus}).`,
                  startedAt: new Date().toISOString(),
                });
              })
              .catch((callErr) => {
                platformStore.updateVoiceCallById(rec.id, {
                  status: 'failed',
                  statusDetail: callErr instanceof Error ? callErr.message : 'Exotel call failed.',
                });
              });
            platformStore.applyVoiceBookingOutcome({
              bookingId: booking.id,
              callId: rec.id,
              voiceStatus: 'queued',
              note: `Confirmation call dispatched via Exotel for ${booking.id}.`,
              notifyAdmin: true,
            });
            voiceOutcome = { status: 'queued', callId: rec.id, note: 'Confirmation call dispatched.' };
          }

          // Auto-schedule pre-pickup appointment reminder at the required timeline
          if (schedCfg.enabled) {
            const slot = parseSlotWindowIst(booking.pickupDate, booking.timeSlot);
            if (slot && slot.endUtc.getTime() > Date.now()) {
              const reminderTarget = new Date(
                slot.startUtc.getTime() - schedCfg.reminderLeadMinutes * 60_000
              );
              const nowDate = new Date();
              const effectiveTarget =
                reminderTarget.getTime() > nowDate.getTime() ? reminderTarget : nowDate;
              scheduleAutoVoiceCallForBooking(platformStore, {
                booking,
                callType: 'appointment-reminder',
                targetTime: effectiveTarget,
                scheduleReason: `Auto reminder (${schedCfg.reminderLeadMinutes}m before ${booking.pickupDate} ${booking.timeSlot})`,
              });
            }
          }
        } catch (voiceErr) {
          voiceOutcome = {
            status: 'failed',
            note: voiceErr instanceof Error ? voiceErr.message : 'Invalid phone number for voice call.',
          };
        }
      }

      res.status(201).json({ booking: platformStore.getBookingById(booking.id) ?? booking, voiceCall: voiceOutcome });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/bookings/:id/manage', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = (req as AuthenticatedRequest).authUser!;
      const body = (req.body ?? {}) as {
        action: 'cancel' | 'reschedule';
        pickupDate?: string;
        timeSlot?: string;
        reason?: string;
      };
      const booking = platformStore.cancelOrRescheduleBooking(
        String(req.params.id),
        { id: actor.id, isAdmin: actor.role === 'admin' },
        body
      );
      if (body.action === 'cancel') {
        platformStore.cancelScheduledVoiceCallsForBooking(
          booking.id,
          `Cancelled automatically because booking ${booking.id} was cancelled.`
        );
      } else if (body.action === 'reschedule') {
        platformStore.cancelScheduledVoiceCallsForBooking(
          booking.id,
          `Superseded by reschedule of ${booking.id} to ${booking.pickupDate} (${booking.timeSlot}).`,
          ['appointment-reminder', 'missed-pickup', 'reschedule-followup']
        );
        const schedCfg = platformStore.getVoiceScheduleConfig();
        if (schedCfg.enabled) {
          const followupAt = new Date(Date.now() + schedCfg.rescheduleFollowupDelayMinutes * 60_000);
          scheduleAutoVoiceCallForBooking(platformStore, {
            booking,
            callType: 'reschedule-followup',
            targetTime: followupAt,
            scheduleReason: `Reschedule confirmation (${booking.pickupDate} ${booking.timeSlot})`,
            allowDuplicate: true,
          });
          const newSlot = parseSlotWindowIst(booking.pickupDate, booking.timeSlot);
          if (newSlot && newSlot.endUtc.getTime() > Date.now()) {
            const reminderTarget = new Date(
              newSlot.startUtc.getTime() - schedCfg.reminderLeadMinutes * 60_000
            );
            const effectiveTarget =
              reminderTarget.getTime() > Date.now() ? reminderTarget : new Date();
            scheduleAutoVoiceCallForBooking(platformStore, {
              booking,
              callType: 'appointment-reminder',
              targetTime: effectiveTarget,
              scheduleReason: `Auto reminder (${schedCfg.reminderLeadMinutes}m before ${booking.pickupDate} ${booking.timeSlot})`,
              allowDuplicate: true,
            });
          }
        }
      }
      res.json({ booking });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/bookings/:id/assign-driver',
    requireAuth,
    requireRole(['admin']),
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const body = (req.body ?? {}) as { driverId?: string };
        const booking = platformStore.assignDriverToBooking(
          String(req.params.id),
          String(body.driverId ?? '')
        );
        store.appendAuditLog({
          actorUid: actor.id,
          actorName: actor.fullName,
          actorRole: actor.role,
          action: 'DRIVER_ASSIGNED',
          targetId: booking.id,
          pathway: 'System',
          note: `Assigned ${booking.assignedDriverName} (${booking.assignedVehicleNumber}) to ${booking.id}.`,
        });
        res.json({ booking });
      } catch (err) {
        next(err);
      }
    }
  );

  app.patch(
    '/api/bookings/:id/status',
    requireAuth,
    requireRole(['biogas-operator', 'admin']),
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const driverProfile = platformStore.getDriverByUserId(actor.id);
        const result = platformStore.updateBookingLifecycle(
          String(req.params.id),
          { id: actor.id, isAdmin: actor.role === 'admin', driverProfile },
          (req.body ?? {}) as Parameters<PlatformStore['updateBookingLifecycle']>[2]
        );
        emitLiveLocationEvent(
          { type: 'booking_updated', booking: result.booking },
          result.booking.customerId
        );

        const schedCfgForStatus = platformStore.getVoiceScheduleConfig();
        const winOverrideForStatus = {
          start: schedCfgForStatus.allowedWindowStartIst,
          end: schedCfgForStatus.allowedWindowEndIst,
        };

        // Cancel stale pre-pickup calls & auto-schedule post-pickup satisfaction survey on completion
        if (result.booking.status === 'Completed') {
          platformStore.cancelScheduledVoiceCallsForBooking(
            result.booking.id,
            `Cancelled automatically because booking ${result.booking.id} was completed.`,
            ['booking-confirmation', 'appointment-reminder', 'missed-pickup', 'driver-approaching']
          );
          if (schedCfgForStatus.enabled) {
            const surveyAt = new Date(Date.now() + schedCfgForStatus.surveyDelayMinutes * 60_000);
            scheduleAutoVoiceCallForBooking(platformStore, {
              booking: result.booking,
              callType: 'satisfaction-survey',
              targetTime: surveyAt,
              scheduleReason: `Auto satisfaction survey (${schedCfgForStatus.surveyDelayMinutes}m after completion)`,
            });
          }
        }

        // Automatically dispatch driver-approaching voice alert if consented & provider configured
        if (result.booking.trackingStage === 'Driver on the way') {
          try {
            const prefs = platformStore.getVoiceConsentPrefs(result.booking.customerId);
            const rawPhone = result.booking.customerPhone || prefs.phone;
            const cfg = getExotelConfig();
            if (
              rawPhone &&
              prefs.voiceCallConsent &&
              !prefs.optedOut &&
              prefs.allowDriverAlerts &&
              isExotelConfigured(cfg) &&
              isWithinAllowedCallingWindowIst(cfg, new Date(), winOverrideForStatus)
            ) {
              const norm = normalizeAndValidatePhone(rawPhone);
              const disclosure = buildOpeningDisclosure({
                language: prefs.preferredLanguage,
                callType: 'driver-approaching',
                customerName: result.booking.customerName,
                bookingId: result.booking.id,
                driverName: result.booking.assignedDriverName,
                recordingAllowed: cfg.allowRecording && prefs.allowCallRecording,
              });
              const callRec = platformStore.createVoiceCall({
                userId: result.booking.customerId,
                customerName: result.booking.customerName,
                phoneMasked: norm.masked,
                phoneLast4: norm.last4,
                bookingId: result.booking.id,
                callType: 'driver-approaching',
                language: prefs.preferredLanguage,
                status: 'queued',
                recordingAllowed: cfg.allowRecording && prefs.allowCallRecording,
                disclosurePlayed: true,
                dltEntityIdConfigured: Boolean(cfg.dltEntityId),
                isTestCall: false,
                initialTranscript: [
                  {
                    id: `vt-drv-${Date.now()}`,
                    speaker: 'ai',
                    text: disclosure,
                    language: prefs.preferredLanguage,
                    timestamp: new Date().toISOString(),
                  },
                ],
              });
              const callbackBase = process.env.APP_URL?.trim() || `${req.protocol}://${req.get('host')}`;
              void initiateExotelCall({
                toE164: norm.e164,
                callRecordId: callRec.id,
                statusCallbackUrl: `${callbackBase}/api/voice/webhooks/exotel/status`,
                recordingAllowed: prefs.allowCallRecording,
                customField: callRec.id,
              })
                .then((exRes) => {
                  platformStore.updateVoiceCallById(callRec.id, {
                    providerCallSid: exRes.providerCallSid,
                    status: 'ringing',
                    statusDetail: `Driver-approaching alert accepted (${exRes.providerStatus}).`,
                    startedAt: new Date().toISOString(),
                  });
                })
                .catch((err) => {
                  platformStore.updateVoiceCallById(callRec.id, {
                    status: 'failed',
                    statusDetail: err instanceof Error ? err.message : 'Exotel driver alert failed.',
                  });
                });
            }
          } catch {
            // Non-blocking: booking status update succeeds even if optional voice alert fails validation
          }
        }

        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // Driver Profiles & Live GPS Update (HTTP fallback paired with /api/live-location WS)
  app.get('/api/drivers', requireAuth, requireRole(['admin', 'biogas-operator']), (_req: Request, res: Response) => {
    res.json({ drivers: platformStore.listDrivers() });
  });

  app.post(
    '/api/drivers',
    requireAuth,
    requireRole(['admin']),
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = (req.body ?? {}) as Parameters<PlatformStore['upsertDriver']>[0];
        const driver = platformStore.upsertDriver(body);
        res.status(201).json({ driver, drivers: platformStore.listDrivers() });
      } catch (err) {
        next(err);
      }
    }
  );

  app.patch(
    '/api/drivers/me/profile',
    requireAuth,
    requireRole(['biogas-operator', 'admin']),
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const body = (req.body ?? {}) as {
          fullName?: string;
          phone?: string;
          vehicleNumber?: string;
          vehicleType?: string;
          zone?: string;
        };
        const driver = platformStore.upsertDriver({
          userId: actor.id,
          fullName: body.fullName || actor.fullName,
          email: actor.email,
          phone: body.phone || 'Not provided',
          vehicleNumber: body.vehicleNumber || 'AP-37-PENDING',
          vehicleType: body.vehicleType,
          zone: body.zone,
        });
        res.json({ driver });
      } catch (err) {
        next(err);
      }
    }
  );

  app.patch(
    '/api/drivers/me/status',
    requireAuth,
    requireRole(['biogas-operator', 'admin']),
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const body = (req.body ?? {}) as { status?: string };
        const driver = platformStore.updateDriverStatus(
          actor.id,
          String(body.status ?? 'Available') as Parameters<PlatformStore['updateDriverStatus']>[1]
        );
        res.json({ driver });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/drivers/me/location',
    requireAuth,
    requireRole(['biogas-operator', 'admin']),
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const body = (req.body ?? {}) as {
          bookingId?: string;
          lat?: number;
          lng?: number;
          accuracy?: number;
          active?: boolean;
        };
        const result = platformStore.recordDriverLiveLocation({
          driverId: actor.id,
          bookingId: body.bookingId,
          lat: Number(body.lat),
          lng: Number(body.lng),
          accuracy: body.accuracy !== undefined ? Number(body.accuracy) : undefined,
          active: Boolean(body.active),
        });
        emitLiveLocationEvent(
          {
            type: 'driver_location',
            bookingId: result.booking?.id,
            driverId: result.driver.id,
            coords: result.driver.lastLocation,
            updatedAt: result.driver.lastLocationAt,
            active: result.driver.locationSharingActive,
            accuracy: result.driver.lastAccuracyMeters,
          },
          result.booking?.customerId
        );
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // EcoPoints & Environmental Rewards
  app.get('/api/ecopoints', requireAuth, (req: Request, res: Response) => {
    const actor = (req as AuthenticatedRequest).authUser!;
    res.json(platformStore.getEcoPointsSummary(actor.id));
  });

  app.get(
    '/api/ecopoints/admin',
    requireAuth,
    requireRole(['admin']),
    (_req: Request, res: Response) => {
      res.json({
        transactions: platformStore.getAllPointTransactions(),
        rules: platformStore.getEcoPointsSummary('__rules__').rules,
      });
    }
  );

  app.patch(
    '/api/ecopoints/rules',
    requireAuth,
    requireRole(['admin']),
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const rules = platformStore.updateRewardRules((req.body ?? {}) as Record<string, unknown>);
        res.json({ rules });
      } catch (err) {
        next(err);
      }
    }
  );

  app.patch(
    '/api/ecopoints/transactions/:id/flag',
    requireAuth,
    requireRole(['admin']),
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const tx = platformStore.flagPointTransaction(
          String(req.params.id),
          Boolean((req.body as { flagged?: boolean })?.flagged)
        );
        res.json({ transaction: tx });
      } catch (err) {
        next(err);
      }
    }
  );

  // Complaints & Feedback Management
  app.get('/api/complaints', requireAuth, (req: Request, res: Response) => {
    const actor = (req as AuthenticatedRequest).authUser!;
    res.json({ complaints: platformStore.listComplaints(actor.id, actor.role === 'admin') });
  });

  app.post('/api/complaints', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = (req as AuthenticatedRequest).authUser!;
      const complaint = platformStore.createComplaint(
        { id: actor.id, fullName: actor.fullName, email: actor.email },
        (req.body ?? {}) as Record<string, unknown>
      );
      res.status(201).json({ complaint });
    } catch (err) {
      next(err);
    }
  });

  app.patch(
    '/api/complaints/:id',
    requireAuth,
    requireRole(['admin']),
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const complaint = platformStore.updateComplaint(
          String(req.params.id),
          (req.body ?? {}) as Parameters<PlatformStore['updateComplaint']>[1]
        );
        res.json({ complaint });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/complaints/:id/rate',
    requireAuth,
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const body = (req.body ?? {}) as { rating?: number; feedback?: string };
        const complaint = platformStore.rateComplaint(
          String(req.params.id),
          actor.id,
          Number(body.rating),
          body.feedback
        );
        res.json({ complaint });
      } catch (err) {
        next(err);
      }
    }
  );

  // Real-Time Notifications (Backend-event driven)
  app.get('/api/notifications', requireAuth, (req: Request, res: Response) => {
    const actor = (req as AuthenticatedRequest).authUser!;
    const notifications = platformStore.listNotificationsForUser(actor.id, actor.role === 'admin');
    const prefs = platformStore.getNotificationPrefs(actor.id);
    res.json({
      notifications,
      unreadCount: notifications.filter((n) => !n.read).length,
      preferences: prefs,
      deliveryProviders: {
        emailConfigured: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER),
        smsConfigured: Boolean(process.env.SMS_API_KEY),
      },
    });
  });

  app.patch('/api/notifications/:id/read', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = (req as AuthenticatedRequest).authUser!;
      const notification = platformStore.markNotificationRead(
        actor.id,
        actor.role === 'admin',
        String(req.params.id)
      );
      res.json({ notification });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/notifications/read-all', requireAuth, (req: Request, res: Response) => {
    const actor = (req as AuthenticatedRequest).authUser!;
    const updated = platformStore.markAllNotificationsRead(actor.id, actor.role === 'admin');
    res.json({ updated });
  });

  // Real-Time Environmental Impact & Admin Reports / Analytics
  app.get('/api/impact', (req: Request, res: Response) => {
    const analytics = platformStore.computeImpactAnalytics({
      startDate: typeof req.query.startDate === 'string' ? req.query.startDate : undefined,
      endDate: typeof req.query.endDate === 'string' ? req.query.endDate : undefined,
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
    });
    res.json(analytics);
  });

  app.get('/api/impact/me', requireAuth, (req: Request, res: Response) => {
    const actor = (req as AuthenticatedRequest).authUser!;
    res.json(platformStore.computeImpactAnalytics({ userId: actor.id }));
  });

  app.get('/api/reports/overview', requireAuth, requireRole(['admin']), (req: Request, res: Response) => {
    const analytics = platformStore.computeImpactAnalytics({
      startDate: typeof req.query.startDate === 'string' ? req.query.startDate : undefined,
      endDate: typeof req.query.endDate === 'string' ? req.query.endDate : undefined,
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
    });
    const users = store.listUsersSanitized();
    const drivers = platformStore.listDrivers();
    const complaints = platformStore.listComplaints('', true);
    res.json({
      analytics,
      totalUsers: users.length,
      totalDrivers: drivers.length,
      activeDrivers: drivers.filter((d) => d.active && d.status !== 'Offline').length,
      complaintStats: {
        total: complaints.length,
        open: complaints.filter((c) => c.status !== 'Resolved' && c.status !== 'Closed').length,
        resolved: complaints.filter((c) => c.status === 'Resolved' || c.status === 'Closed').length,
      },
      driverPerformance: drivers.map((d) => ({
        id: d.id,
        fullName: d.fullName,
        vehicleNumber: d.vehicleNumber,
        status: d.status,
        active: d.active,
        totalCompleted: d.totalCompleted,
        locationSharingActive: d.locationSharingActive,
      })),
    });
  });

  app.get('/api/reports/bookings.csv', requireAuth, requireRole(['admin']), (req: Request, res: Response) => {
    const rows = platformStore.listBookings({
      userId: '',
      isAdmin: true,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
    });
    const csv = platformStore.bookingsToCsv(rows);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="econova-bookings-report.csv"');
    res.send(csv);
  });

  // =====================================================================
  // EcoNova AI Voice Assistant (Exotel PSTN + Gemini Multilingual Voice)
  // =====================================================================
  app.get('/api/voice/status', requireAuth, (req: Request, res: Response) => {
    // Returns safe boolean configuration flags + timeline scheduler status only — never secrets or tokens
    const actor = (req as AuthenticatedRequest).authUser!;
    const schedCfg = platformStore.getVoiceScheduleConfig();
    const base = getVoiceProviderStatus();
    res.json({
      ...base,
      allowedCallingWindowIst: `${schedCfg.allowedWindowStartIst} – ${schedCfg.allowedWindowEndIst} IST`,
      scheduleConfig: schedCfg,
      scheduler: actor.role === 'admin' ? voiceScheduler.getStatus() : undefined,
    });
  });

  app.get('/api/voice/schedule', requireAuth, (req: Request, res: Response) => {
    const actor = (req as AuthenticatedRequest).authUser!;
    const scheduleConfig = platformStore.getVoiceScheduleConfig();
    const scheduler = voiceScheduler.getStatus();
    if (actor.role === 'admin') {
      res.json({ scheduleConfig, scheduler });
      return;
    }
    res.json({
      scheduleConfig: {
        enabled: scheduleConfig.enabled,
        allowedWindowStartIst: scheduleConfig.allowedWindowStartIst,
        allowedWindowEndIst: scheduleConfig.allowedWindowEndIst,
        reminderLeadMinutes: scheduleConfig.reminderLeadMinutes,
        missedPickupGraceMinutes: scheduleConfig.missedPickupGraceMinutes,
        surveyDelayMinutes: scheduleConfig.surveyDelayMinutes,
      },
      scheduler: {
        currentlyWithinAllowedWindow: scheduler.currentlyWithinAllowedWindow,
        currentIstTime: scheduler.currentIstTime,
        nextAllowedWindowStartIso: scheduler.nextAllowedWindowStartIso,
      },
    });
  });

  app.patch(
    '/api/voice/schedule',
    requireAuth,
    requireRole(['admin']),
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        assertNoTemperaturePayload(body);
        const updated = platformStore.updateVoiceScheduleConfig({
          enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
          allowedWindowStartIst:
            typeof body.allowedWindowStartIst === 'string' ? body.allowedWindowStartIst : undefined,
          allowedWindowEndIst:
            typeof body.allowedWindowEndIst === 'string' ? body.allowedWindowEndIst : undefined,
          reminderLeadMinutes: body.reminderLeadMinutes !== undefined ? Number(body.reminderLeadMinutes) : undefined,
          missedPickupGraceMinutes:
            body.missedPickupGraceMinutes !== undefined ? Number(body.missedPickupGraceMinutes) : undefined,
          surveyDelayMinutes: body.surveyDelayMinutes !== undefined ? Number(body.surveyDelayMinutes) : undefined,
          rescheduleFollowupDelayMinutes:
            body.rescheduleFollowupDelayMinutes !== undefined
              ? Number(body.rescheduleFollowupDelayMinutes)
              : undefined,
          pollIntervalSeconds: body.pollIntervalSeconds !== undefined ? Number(body.pollIntervalSeconds) : undefined,
          maxRetries: body.maxRetries !== undefined ? Number(body.maxRetries) : undefined,
          retryDelayMinutes: body.retryDelayMinutes !== undefined ? Number(body.retryDelayMinutes) : undefined,
        });
        voiceScheduler.restartIfNeeded();
        res.json({ scheduleConfig: updated, scheduler: voiceScheduler.getStatus() });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/voice/scheduler/run',
    requireAuth,
    requireRole(['admin']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const callbackBase = process.env.APP_URL?.trim() || `${req.protocol}://${req.get('host')}`;
        const summary = await voiceScheduler.runOnce(new Date(), { callbackBase, force: true });
        res.json({ summary, scheduler: voiceScheduler.getStatus() });
      } catch (err) {
        next(err);
      }
    }
  );

  app.patch(
    '/api/voice/calls/:id/schedule',
    requireAuth,
    requireRole(['admin']),
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const call = platformStore.getVoiceCallById(String(req.params.id));
        if (!call) {
          throw new ApiValidationError('Voice call record not found.', 404);
        }
        if (call.status !== 'queued' && call.status !== 'blocked-unconfigured') {
          throw new ApiValidationError(`Cannot reschedule a call with status "${call.status}".`, 400);
        }
        const rawTime = String((req.body ?? {}).scheduledFor ?? '').trim();
        const parsed = new Date(rawTime);
        if (!rawTime || Number.isNaN(parsed.getTime())) {
          throw new ApiValidationError('Provide a valid ISO timestamp for scheduledFor.', 400);
        }
        const schedCfg = platformStore.getVoiceScheduleConfig();
        const { scheduledAt, adjusted } = clampToAllowedCallingWindowIst(
          parsed,
          schedCfg.allowedWindowStartIst,
          schedCfg.allowedWindowEndIst
        );
        const label = getIstClockParts(scheduledAt).label;
        const updated = platformStore.updateVoiceCallById(call.id, {
          status: 'queued',
          scheduledFor: scheduledAt.toISOString(),
          scheduleReason: adjusted
            ? `Rescheduled by admin (adjusted to ${schedCfg.allowedWindowStartIst}–${schedCfg.allowedWindowEndIst} IST)`
            : 'Rescheduled by admin',
          statusDetail: adjusted
            ? `Rescheduled to ${label} (clamped to permitted IST calling hours).`
            : `Rescheduled to ${label}.`,
        });
        res.json({ call: updated, adjustedForCallingWindow: adjusted });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/voice/calls/:id/cancel',
    requireAuth,
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const call = platformStore.getVoiceCallById(String(req.params.id));
        if (!call) {
          throw new ApiValidationError('Voice call record not found.', 404);
        }
        if (actor.role !== 'admin' && call.userId !== actor.id) {
          throw new ApiValidationError('Not authorized to cancel this call.', 403);
        }
        if (call.status !== 'queued' && call.status !== 'blocked-unconfigured') {
          throw new ApiValidationError(`Cannot cancel a call with status "${call.status}".`, 400);
        }
        const reason =
          typeof (req.body ?? {}).reason === 'string' && String((req.body ?? {}).reason).trim()
            ? String((req.body ?? {}).reason).trim()
            : `Cancelled by ${actor.role === 'admin' ? 'admin' : 'customer'}.`;
        const updated = platformStore.updateVoiceCallById(call.id, {
          status: 'cancelled',
          statusDetail: reason,
          cancelledAt: new Date().toISOString(),
        });
        res.json({ call: updated });
      } catch (err) {
        next(err);
      }
    }
  );

  app.get('/api/voice/consent', requireAuth, (req: Request, res: Response) => {
    const actor = (req as AuthenticatedRequest).authUser!;
    res.json({ preferences: platformStore.getVoiceConsentPrefs(actor.id) });
  });

  app.patch('/api/voice/consent', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = (req as AuthenticatedRequest).authUser!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      assertNoTemperaturePayload(body);

      if (typeof body.phone === 'string' && body.phone.trim()) {
        normalizeAndValidatePhone(body.phone);
      }

      if (body.preferredLanguage !== undefined && !isSupportedVoiceLanguage(body.preferredLanguage)) {
        res.status(400).json({
          error: buildLanguageSelectionPrompt(String(body.preferredLanguage)),
          supportedLanguages: ['te', 'hi', 'ta', 'kn', 'en'],
        });
        return;
      }

      const prefs = platformStore.updateVoiceConsentPrefs(actor.id, {
        preferredLanguage: isSupportedVoiceLanguage(body.preferredLanguage)
          ? body.preferredLanguage
          : undefined,
        phone: typeof body.phone === 'string' ? body.phone : undefined,
        voiceCallConsent: typeof body.voiceCallConsent === 'boolean' ? body.voiceCallConsent : undefined,
        optedOut: typeof body.optedOut === 'boolean' ? body.optedOut : undefined,
        allowBookingConfirmation:
          typeof body.allowBookingConfirmation === 'boolean' ? body.allowBookingConfirmation : undefined,
        allowReminders: typeof body.allowReminders === 'boolean' ? body.allowReminders : undefined,
        allowDriverAlerts: typeof body.allowDriverAlerts === 'boolean' ? body.allowDriverAlerts : undefined,
        allowSurveys: typeof body.allowSurveys === 'boolean' ? body.allowSurveys : undefined,
        allowCallRecording: typeof body.allowCallRecording === 'boolean' ? body.allowCallRecording : undefined,
      });
      res.json({ preferences: prefs });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/voice/calls', requireAuth, (req: Request, res: Response) => {
    const actor = (req as AuthenticatedRequest).authUser!;
    const calls = platformStore.listVoiceCalls({
      userId: actor.id,
      isAdmin: actor.role === 'admin',
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      language: typeof req.query.language === 'string' ? req.query.language : undefined,
      callType: typeof req.query.callType === 'string' ? req.query.callType : undefined,
    });
    res.json({
      calls,
      stats: platformStore.computeVoiceCallStats(calls),
    });
  });

  app.get('/api/voice/calls/:id', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = (req as AuthenticatedRequest).authUser!;
      const call = platformStore.getVoiceCallById(String(req.params.id));
      if (!call) {
        throw new ApiValidationError('Voice call record not found.', 404);
      }
      if (actor.role !== 'admin' && call.userId !== actor.id) {
        throw new ApiValidationError('Not authorized to view this call record.', 403);
      }
      res.json({ call });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/voice/calls/trigger',
    requireAuth,
    requireRole(['admin']),
    aiRateLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = (req.body ?? {}) as {
          userId?: string;
          bookingId?: string;
          phone?: string;
          customerName?: string;
          callType?: string;
          language?: string;
        };
        assertNoTemperaturePayload(body);

        const booking = body.bookingId ? platformStore.getBookingById(body.bookingId) : undefined;
        if (body.bookingId && !booking) {
          throw new ApiValidationError('Referenced booking not found.', 404);
        }
        const targetUserId = body.userId || booking?.customerId;
        if (!targetUserId) {
          throw new ApiValidationError('Provide a valid userId or bookingId.', 400);
        }

        const prefs = platformStore.getVoiceConsentPrefs(targetUserId);
        if (prefs.optedOut || !prefs.voiceCallConsent) {
          throw new ApiValidationError(
            'Customer has opted out or has not granted outbound AI voice calling consent.',
            403
          );
        }

        const rawPhone = body.phone || booking?.customerPhone || prefs.phone;
        const norm = normalizeAndValidatePhone(rawPhone);
        const langCheck =
          body.language !== undefined && body.language !== ''
            ? resolveVoiceLanguageOrFallback(body.language)
            : { language: prefs.preferredLanguage, wasFallback: false, requested: undefined };
        if (langCheck.wasFallback) {
          res.status(400).json({
            error: buildLanguageSelectionPrompt(langCheck.requested),
            supportedLanguages: ['te', 'hi', 'ta', 'kn', 'en'],
          });
          return;
        }
        const language: VoiceLanguage = langCheck.language;
        const validTypes = [
          'booking-confirmation',
          'appointment-reminder',
          'driver-approaching',
          'missed-pickup',
          'satisfaction-survey',
          'reschedule-followup',
        ] as const;
        const callType = validTypes.includes(body.callType as (typeof validTypes)[number])
          ? (body.callType as (typeof validTypes)[number])
          : 'appointment-reminder';

        const typeAllowed =
          callType === 'booking-confirmation'
            ? prefs.allowBookingConfirmation
            : callType === 'appointment-reminder' || callType === 'missed-pickup' || callType === 'reschedule-followup'
            ? prefs.allowReminders
            : callType === 'driver-approaching'
            ? prefs.allowDriverAlerts
            : callType === 'satisfaction-survey'
            ? prefs.allowSurveys
            : true;
        if (!typeAllowed) {
          throw new ApiValidationError(
            `Customer has opted out of "${callType}" AI voice calls.`,
            403
          );
        }

        const cfg = getExotelConfig();
        const schedCfg = platformStore.getVoiceScheduleConfig();
        const winOverride = {
          start: schedCfg.allowedWindowStartIst,
          end: schedCfg.allowedWindowEndIst,
        };
        const rawScheduledFor = typeof (req.body as { scheduledFor?: unknown }).scheduledFor === 'string'
          ? (req.body as { scheduledFor: string }).scheduledFor.trim()
          : '';
        const queueForNextWindow = Boolean(
          (req.body as { queueForNextWindow?: unknown }).queueForNextWindow
        );

        const customerName = body.customerName || booking?.customerName || 'Customer';
        const disclosure = buildOpeningDisclosure({
          language,
          callType,
          customerName,
          bookingId: booking?.id,
          pickupDate: booking?.pickupDate,
          timeSlot: booking?.timeSlot,
          driverName: booking?.assignedDriverName,
          recordingAllowed: cfg.allowRecording && prefs.allowCallRecording,
        });

        // Handle explicit scheduled call or queue-for-next-window request
        if (rawScheduledFor || (queueForNextWindow && !isWithinAllowedCallingWindowIst(cfg, new Date(), winOverride))) {
          let desiredDate: Date;
          if (rawScheduledFor) {
            desiredDate = new Date(rawScheduledFor);
            if (Number.isNaN(desiredDate.getTime())) {
              throw new ApiValidationError('Invalid scheduledFor timestamp. Provide a valid ISO date/time.', 400);
            }
          } else {
            desiredDate = new Date();
          }
          const { scheduledAt, adjusted } = clampToAllowedCallingWindowIst(
            desiredDate,
            schedCfg.allowedWindowStartIst,
            schedCfg.allowedWindowEndIst
          );
          const targetLabel = getIstClockParts(scheduledAt).label;
          const rec = platformStore.createVoiceCall({
            userId: targetUserId,
            customerName,
            phoneMasked: norm.masked,
            phoneLast4: norm.last4,
            bookingId: booking?.id,
            callType,
            language,
            status: 'queued',
            statusDetail: isExotelConfigured(cfg)
              ? adjusted
                ? `Scheduled for ${targetLabel} (adjusted to permitted hours ${schedCfg.allowedWindowStartIst}–${schedCfg.allowedWindowEndIst} IST).`
                : `Scheduled for ${targetLabel}.`
              : `Scheduled for ${targetLabel}; paused until Exotel credentials are configured.`,
            scheduledFor: scheduledAt.toISOString(),
            autoScheduled: false,
            scheduleReason: adjusted
              ? `Admin scheduled (clamped to ${schedCfg.allowedWindowStartIst}–${schedCfg.allowedWindowEndIst} IST)`
              : 'Admin scheduled call',
            recordingAllowed: cfg.allowRecording && prefs.allowCallRecording,
            disclosurePlayed: false,
            dltEntityIdConfigured: Boolean(cfg.dltEntityId),
            isTestCall: false,
            initialTranscript: [
              {
                id: `vt-${Date.now()}`,
                speaker: 'system',
                text: `Scheduled disclosure (${language}) for ${targetLabel}: ${disclosure}`,
                language,
                timestamp: new Date().toISOString(),
              },
            ],
          });
          res.status(201).json({ call: rec, scheduled: true, adjustedForCallingWindow: adjusted });
          return;
        }

        if (!isWithinAllowedCallingWindowIst(cfg, new Date(), winOverride)) {
          throw new ApiValidationError(
            `Outbound customer calls are restricted to ${schedCfg.allowedWindowStartIst}–${schedCfg.allowedWindowEndIst} IST per calling policy. Enable "queueForNextWindow" or specify "scheduledFor" to schedule it.`,
            400
          );
        }

        const rec = platformStore.createVoiceCall({
          userId: targetUserId,
          customerName,
          phoneMasked: norm.masked,
          phoneLast4: norm.last4,
          bookingId: booking?.id,
          callType,
          language,
          status: isExotelConfigured(cfg) ? 'queued' : 'blocked-unconfigured',
          statusDetail: isExotelConfigured(cfg)
            ? 'Submitting to Exotel voice provider...'
            : 'Exotel credentials are not configured on the server.',
          recordingAllowed: cfg.allowRecording && prefs.allowCallRecording,
          disclosurePlayed: false,
          dltEntityIdConfigured: Boolean(cfg.dltEntityId),
          isTestCall: false,
          initialTranscript: [
            {
              id: `vt-${Date.now()}`,
              speaker: 'ai',
              text: disclosure,
              language,
              timestamp: new Date().toISOString(),
            },
          ],
        });

        const callbackBase = process.env.APP_URL?.trim() || `${req.protocol}://${req.get('host')}`;
        try {
          const exRes = await initiateExotelCall({
            toE164: norm.e164,
            callRecordId: rec.id,
            statusCallbackUrl: `${callbackBase}/api/voice/webhooks/exotel/status`,
            recordingAllowed: prefs.allowCallRecording,
            customField: rec.id,
          });
          const updated = platformStore.updateVoiceCallById(rec.id, {
            providerCallSid: exRes.providerCallSid,
            status: 'ringing',
            statusDetail: `Exotel confirmed dispatch (${exRes.providerStatus}).`,
            startedAt: new Date().toISOString(),
          });
          res.status(201).json({ call: updated });
        } catch (err) {
          platformStore.updateVoiceCallById(rec.id, {
            status: err instanceof ApiValidationError && err.statusCode === 503 ? 'blocked-unconfigured' : 'failed',
            statusDetail: err instanceof Error ? err.message : 'Exotel call failed.',
          });
          throw err;
        }
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/voice/calls/test',
    requireAuth,
    requireRole(['admin']),
    aiRateLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const body = (req.body ?? {}) as { phone?: string; language?: string };
        const norm = normalizeAndValidatePhone(String(body.phone ?? ''));
        const langCheck = resolveVoiceLanguageOrFallback(body.language ?? 'en');
        if (langCheck.wasFallback) {
          res.status(400).json({
            error: buildLanguageSelectionPrompt(langCheck.requested),
            supportedLanguages: ['te', 'hi', 'ta', 'kn', 'en'],
          });
          return;
        }
        const language: VoiceLanguage = langCheck.language;
        const cfg = getExotelConfig();
        const disclosure = buildOpeningDisclosure({
          language,
          callType: 'admin-test',
          customerName: actor.fullName,
          recordingAllowed: false,
        });

        const rec = platformStore.createVoiceCall({
          userId: actor.id,
          customerName: `${actor.fullName} (Admin Test)`,
          phoneMasked: norm.masked,
          phoneLast4: norm.last4,
          callType: 'admin-test',
          language,
          status: isExotelConfigured(cfg) ? 'queued' : 'blocked-unconfigured',
          statusDetail: isExotelConfigured(cfg)
            ? 'Placing authorized admin connectivity test call...'
            : 'Exotel credentials are not configured on the server.',
          recordingAllowed: false,
          disclosurePlayed: false,
          dltEntityIdConfigured: Boolean(cfg.dltEntityId),
          isTestCall: true,
          initialTranscript: [
            {
              id: `vt-${Date.now()}`,
              speaker: 'ai',
              text: disclosure,
              language,
              timestamp: new Date().toISOString(),
            },
          ],
        });

        const callbackBase = process.env.APP_URL?.trim() || `${req.protocol}://${req.get('host')}`;
        try {
          const exRes = await initiateExotelCall({
            toE164: norm.e164,
            callRecordId: rec.id,
            statusCallbackUrl: `${callbackBase}/api/voice/webhooks/exotel/status`,
            recordingAllowed: false,
            customField: rec.id,
          });
          const updated = platformStore.updateVoiceCallById(rec.id, {
            providerCallSid: exRes.providerCallSid,
            status: 'ringing',
            statusDetail: `Exotel accepted admin test call (${exRes.providerStatus}).`,
            startedAt: new Date().toISOString(),
          });
          res.status(201).json({ call: updated });
        } catch (err) {
          platformStore.updateVoiceCallById(rec.id, {
            status: err instanceof ApiValidationError && err.statusCode === 503 ? 'blocked-unconfigured' : 'failed',
            statusDetail: err instanceof Error ? err.message : 'Exotel test call failed.',
          });
          throw err;
        }
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/voice/calls/:id/summarize',
    requireAuth,
    requireRole(['admin']),
    aiRateLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const call = platformStore.getVoiceCallById(String(req.params.id));
        if (!call) throw new ApiValidationError('Voice call not found.', 404);
        const result = await summarizeVoiceCall({
          language: call.language,
          callType: call.callType,
          bookingId: call.bookingId,
          transcript: call.transcript,
        });
        const updated = platformStore.updateVoiceCallById(call.id, {
          aiSummary: result.summaryEnglish,
          aiSummaryEnglish: result.summaryEnglish,
          aiSummaryOriginal: result.summaryOriginal,
          aiActionItems: result.actionItems,
        });
        res.json({ call: updated });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/voice/tts',
    requireAuth,
    aiRateLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = (req.body ?? {}) as { text?: string; language?: string; voice?: string };
        const langCheck = resolveVoiceLanguageOrFallback(body.language ?? 'en');
        if (langCheck.wasFallback) {
          res.status(400).json({
            error: buildLanguageSelectionPrompt(langCheck.requested),
            supportedLanguages: ['te', 'hi', 'ta', 'kn', 'en'],
          });
          return;
        }
        const language: VoiceLanguage = langCheck.language;
        const sample =
          typeof body.text === 'string' && body.text.trim()
            ? body.text.trim()
            : buildOpeningDisclosure({
                language,
                callType: 'booking-confirmation',
                customerName: (req as AuthenticatedRequest).authUser?.fullName || 'Customer',
                recordingAllowed: false,
              });
        const speech = await synthesizeVoiceSpeech({
          text: sample,
          language,
          voice: body.voice,
        });
        res.json(speech);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/voice/stt',
    express.json({ limit: '8mb' }),
    requireAuth,
    aiRateLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = (req.body ?? {}) as { audioBase64?: string; mimeType?: string; language?: string };
        const language: VoiceLanguage | undefined = isSupportedVoiceLanguage(body.language)
          ? body.language
          : undefined;
        const result = await transcribeVoiceAudio({
          audioBase64: String(body.audioBase64 ?? ''),
          mimeType: String(body.mimeType ?? 'audio/wav'),
          language,
        });
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/voice/conversation/turn',
    requireAuth,
    aiRateLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const body = (req.body ?? {}) as {
          language?: string;
          utterance?: string;
          bookingId?: string;
          callType?: string;
          consecutiveUnclearCount?: number;
          history?: { speaker: 'ai' | 'customer' | 'system'; text: string }[];
        };
        const langCheck = resolveVoiceLanguageOrFallback(body.language ?? 'en');
        if (langCheck.wasFallback) {
          res.json({
            replyText: buildLanguageSelectionPrompt(langCheck.requested),
            detectedLanguage: 'en',
            switchedLanguage: false,
            unclearSpeech: false,
            intent: 'language-switch',
            intentConfirmed: false,
            confidence: 100,
            escalateToHuman: false,
            optedOut: false,
            endCall: false,
            languageUnavailable: true,
            supportedLanguages: ['te', 'hi', 'ta', 'kn', 'en'],
          });
          return;
        }
        const language: VoiceLanguage = langCheck.language;
        const booking = body.bookingId ? platformStore.getBookingById(body.bookingId) : undefined;
        if (booking && actor.role !== 'admin' && booking.customerId !== actor.id) {
          throw new ApiValidationError('Not authorized to access this booking context.', 403);
        }
        const turn = await runVoiceAssistantTurn({
          language,
          customerUtterance: String(body.utterance ?? ''),
          customerName: actor.fullName,
          callType: String(body.callType ?? 'booking-confirmation'),
          consecutiveUnclearCount: Number(body.consecutiveUnclearCount ?? 0),
          bookingContext: booking
            ? {
                id: booking.id,
                wasteCategory: booking.wasteCategory,
                pickupDate: booking.pickupDate,
                timeSlot: booking.timeSlot,
                serviceArea: booking.serviceArea,
                status: booking.status,
                assignedDriverName: booking.assignedDriverName,
              }
            : undefined,
          history: Array.isArray(body.history) ? body.history.slice(-10) : [],
        });
        res.json(turn);
      } catch (err) {
        next(err);
      }
    }
  );

  // Exotel Status Callback Webhook (signature / secret verified, fail-closed)
  app.post(
    '/api/voice/webhooks/exotel/status',
    express.raw({ type: '*/*', limit: '1mb' }),
    (req: Request, res: Response) => {
      const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body ?? '');
      const ok = verifyExotelWebhookAuth({
        rawBody,
        providedSecretHeader: req.get('x-exotel-webhook-secret') ?? req.get('x-webhook-secret') ?? undefined,
        providedSignatureHeader: req.get('x-exotel-signature') ?? undefined,
      });
      if (!ok) {
        res.status(401).json({ error: 'Invalid or unconfigured webhook signature.' });
        return;
      }

      let payload: Record<string, unknown> = {};
      try {
        payload = rawBody.trim().startsWith('{')
          ? (JSON.parse(rawBody) as Record<string, unknown>)
          : Object.fromEntries(new URLSearchParams(rawBody).entries());
      } catch {
        res.status(400).json({ error: 'Invalid webhook payload.' });
        return;
      }

      const sid = String(payload.CallSid ?? payload.Sid ?? '').trim();
      const customField = String(payload.CustomField ?? '').trim();
      const call =
        (sid ? platformStore.getVoiceCallBySid(sid) : undefined) ||
        (customField ? platformStore.getVoiceCallById(customField) : undefined);

      if (!call) {
        res.status(404).json({ error: 'Referenced call record not found.' });
        return;
      }

      const rawStatus = String(payload.Status ?? payload.CallStatus ?? '').toLowerCase();
      const mappedStatus: Parameters<PlatformStore['updateVoiceCallById']>[1]['status'] =
        rawStatus === 'completed'
          ? 'completed'
          : rawStatus === 'no-answer' || rawStatus === 'busy' || rawStatus === 'missed'
          ? 'missed'
          : rawStatus === 'failed' || rawStatus === 'canceled' || rawStatus === 'cancelled'
          ? 'failed'
          : rawStatus === 'in-progress' || rawStatus === 'answered'
          ? 'in-progress'
          : 'ringing';

      const durationSec = Number(payload.Duration ?? payload.ConversationDuration ?? call.durationSec);
      const recordingUrlRaw = String(payload.RecordingUrl ?? '').trim();
      const safeRecordingUrl =
        call.recordingAllowed && /^https:\/\/[a-z0-9.-]*exotel\.(com|in)\//i.test(recordingUrlRaw)
          ? recordingUrlRaw
          : undefined;

      platformStore.updateVoiceCallById(call.id, {
        providerCallSid: sid || call.providerCallSid,
        status: mappedStatus,
        statusDetail: `Provider status: ${rawStatus || mappedStatus}`,
        durationSec: Number.isFinite(durationSec) ? durationSec : call.durationSec,
        endedAt: ['completed', 'missed', 'failed'].includes(mappedStatus)
          ? new Date().toISOString()
          : undefined,
        recordingUrl: safeRecordingUrl,
      });

      res.json({ received: true, callId: call.id, status: mappedStatus });
    }
  );

  // Exotel Real-Time Conversational Gather Webhook (signature / secret verified, fail-closed)
  app.post(
    '/api/voice/webhooks/exotel/gather',
    express.raw({ type: '*/*', limit: '1mb' }),
    async (req: Request, res: Response) => {
      const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body ?? '');
      const ok = verifyExotelWebhookAuth({
        rawBody,
        providedSecretHeader: req.get('x-exotel-webhook-secret') ?? req.get('x-webhook-secret') ?? undefined,
        providedSignatureHeader: req.get('x-exotel-signature') ?? undefined,
      });
      if (!ok) {
        res.status(401).json({ error: 'Invalid or unconfigured webhook signature.' });
        return;
      }

      let payload: Record<string, unknown> = {};
      try {
        payload = rawBody.trim().startsWith('{')
          ? (JSON.parse(rawBody) as Record<string, unknown>)
          : Object.fromEntries(new URLSearchParams(rawBody).entries());
      } catch {
        res.status(400).json({ error: 'Invalid gather payload.' });
        return;
      }

      const sid = String(payload.CallSid ?? payload.Sid ?? '').trim();
      const customField = String(payload.CustomField ?? '').trim();
      const call =
        (sid ? platformStore.getVoiceCallBySid(sid) : undefined) ||
        (customField ? platformStore.getVoiceCallById(customField) : undefined);

      if (!call) {
        res.status(404).json({ error: 'Referenced call record not found.' });
        return;
      }

      const utterance = String(payload.SpeechResult ?? payload.Utterance ?? payload.digits ?? '').trim();
      const booking = call.bookingId ? platformStore.getBookingById(call.bookingId) : undefined;

      // Empty or unintelligible audio -> retry in customer's language, escalate to human after repeated failures
      if (!utterance) {
        const nextUnclear = (call.consecutiveUnclearCount ?? 0) + 1;
        const shouldEscalate = nextUnclear >= 2;
        const replyText = shouldEscalate
          ? buildHumanEscalationPrompt(call.language)
          : buildUnclearSpeechPrompt(call.language);

        platformStore.updateVoiceCallById(call.id, {
          consecutiveUnclearCount: nextUnclear,
          escalatedToHuman: shouldEscalate ? true : call.escalatedToHuman,
          detectedIntent: shouldEscalate ? 'human-handoff' : 'unclear',
          intentConfirmed: false,
        });
        platformStore.appendVoiceCallTurn(call.id, {
          speaker: 'ai',
          text: replyText,
          language: call.language,
          unclearSpeech: true,
          intent: shouldEscalate ? 'human-handoff' : 'unclear',
          intentConfirmed: false,
        });
        if (shouldEscalate) {
          platformStore.addNotification({
            userId: 'ALL_ADMINS',
            type: 'admin',
            title: `Human Support Escalation (${call.id})`,
            message: `AI could not understand audio clearly after ${nextUnclear} attempts for ${call.customerName}${booking ? ` (${booking.id})` : ''}.`,
            referenceId: call.id,
          });
        }
        res.json({
          replyText,
          language: call.language,
          detectedLanguage: call.language,
          switchedLanguage: false,
          unclearSpeech: true,
          intent: shouldEscalate ? 'human-handoff' : 'unclear',
          intentConfirmed: false,
          consecutiveUnclearCount: nextUnclear,
          escalateToHuman: shouldEscalate,
          optedOut: false,
          endCall: shouldEscalate,
        });
        return;
      }

      platformStore.appendVoiceCallTurn(call.id, {
        speaker: 'customer',
        text: utterance,
        language: call.language,
      });

      try {
        const aiTurn = await runVoiceAssistantTurn({
          language: call.language,
          customerUtterance: utterance,
          customerName: call.customerName,
          callType: call.callType,
          consecutiveUnclearCount: call.consecutiveUnclearCount ?? 0,
          bookingContext: booking
            ? {
                id: booking.id,
                wasteCategory: booking.wasteCategory,
                pickupDate: booking.pickupDate,
                timeSlot: booking.timeSlot,
                serviceArea: booking.serviceArea,
                status: booking.status,
                assignedDriverName: booking.assignedDriverName,
              }
            : undefined,
          history: call.transcript,
        });

        // Switch call language automatically if the customer spoke or requested another supported language
        const activeLanguage: VoiceLanguage = aiTurn.detectedLanguage || call.language;
        if (aiTurn.switchedLanguage && activeLanguage !== call.language) {
          platformStore.updateVoiceCallById(call.id, {
            language: activeLanguage,
            statusDetail: `Switched conversation language to ${activeLanguage.toUpperCase()}`,
          });
        }

        // Track consecutive unclear attempts and reset on clear speech
        const nextUnclear = aiTurn.unclearSpeech ? (call.consecutiveUnclearCount ?? 0) + 1 : 0;
        const escalateNow = aiTurn.escalateToHuman || nextUnclear >= 2;
        const replyText =
          aiTurn.unclearSpeech && nextUnclear >= 2
            ? buildHumanEscalationPrompt(activeLanguage)
            : aiTurn.replyText;

        const shouldCloseCall = Boolean(aiTurn.endCall || (escalateNow && aiTurn.unclearSpeech));
        const finalIntent = escalateNow && aiTurn.unclearSpeech ? 'human-handoff' : aiTurn.intent;
        const nowIso = new Date().toISOString();
        const computedDurationSec =
          shouldCloseCall && call.startedAt
            ? Math.max(call.durationSec || 0, Math.round((Date.now() - new Date(call.startedAt).getTime()) / 1000))
            : undefined;

        platformStore.updateVoiceCallById(call.id, {
          consecutiveUnclearCount: nextUnclear,
          intentConfirmed: aiTurn.intentConfirmed,
          detectedIntent: finalIntent,
          customerResponse: utterance,
          ...(shouldCloseCall && !aiTurn.optedOut
            ? {
                status: 'completed' as const,
                endedAt: nowIso,
                ...(computedDurationSec !== undefined ? { durationSec: computedDurationSec } : {}),
              }
            : {}),
        });

        platformStore.appendVoiceCallTurn(call.id, {
          speaker: 'ai',
          text: replyText,
          language: activeLanguage,
          detectedLanguage: activeLanguage,
          switchedLanguage: aiTurn.switchedLanguage,
          unclearSpeech: aiTurn.unclearSpeech,
          intent: finalIntent,
          intentConfirmed: aiTurn.intentConfirmed,
        });

        if (aiTurn.optedOut) {
          platformStore.updateVoiceConsentPrefs(call.userId, { optedOut: true, voiceCallConsent: false });
          platformStore.updateVoiceCallById(call.id, {
            detectedIntent: 'opt-out',
            intentConfirmed: true,
            status: 'completed',
            endedAt: new Date().toISOString(),
          });
          if (booking) {
            platformStore.applyVoiceBookingOutcome({
              bookingId: booking.id,
              callId: call.id,
              voiceStatus: 'opted-out',
              note: `Customer opted out of AI voice calls during ${call.id}.`,
              notifyAdmin: true,
            });
          }
        } else if (aiTurn.intentConfirmed && aiTurn.intent === 'confirm' && booking) {
          // STRICT GUARD: only update booking after explicit, confirmed customer intent
          platformStore.applyVoiceBookingOutcome({
            bookingId: booking.id,
            callId: call.id,
            voiceStatus: 'confirmed',
            intent: 'confirm',
            note: `Customer confirmed availability for ${booking.id} (${activeLanguage.toUpperCase()}) via EcoNova AI Voice Assistant.`,
            notifyAdmin: true,
          });
        } else if (aiTurn.intentConfirmed && aiTurn.intent === 'reschedule' && booking) {
          platformStore.applyVoiceBookingOutcome({
            bookingId: booking.id,
            callId: call.id,
            voiceStatus: 'reschedule-requested',
            intent: 'reschedule',
            note: `Customer requested rescheduling for ${booking.id}: ${aiTurn.proposedDate || ''} ${aiTurn.proposedSlot || ''}`.trim(),
            notifyAdmin: true,
          });
        } else if (aiTurn.intentConfirmed && aiTurn.intent === 'cancel' && booking) {
          platformStore.applyVoiceBookingOutcome({
            bookingId: booking.id,
            callId: call.id,
            voiceStatus: 'declined',
            intent: 'cancel',
            note: `Customer requested cancellation for ${booking.id} via AI Voice call.`,
            notifyAdmin: true,
          });
        }

        if (escalateNow) {
          platformStore.updateVoiceCallById(call.id, {
            escalatedToHuman: true,
            detectedIntent: 'human-handoff',
          });
          platformStore.addNotification({
            userId: 'ALL_ADMINS',
            type: 'admin',
            title: `Human Support Requested (${call.id})`,
            message: `${call.customerName} requires human assistance (${activeLanguage.toUpperCase()})${booking ? ` regarding ${booking.id}` : ''}.`,
            referenceId: call.id,
          });
        }

        if (aiTurn.surveyRating) {
          platformStore.updateVoiceCallById(call.id, {
            surveyRating: aiTurn.surveyRating,
            detectedIntent: 'survey-response',
          });
        }

        res.json({
          replyText,
          language: activeLanguage,
          detectedLanguage: activeLanguage,
          switchedLanguage: aiTurn.switchedLanguage,
          unclearSpeech: aiTurn.unclearSpeech,
          intent: escalateNow && aiTurn.unclearSpeech ? 'human-handoff' : aiTurn.intent,
          intentConfirmed: aiTurn.intentConfirmed,
          consecutiveUnclearCount: nextUnclear,
          escalateToHuman: escalateNow,
          optedOut: aiTurn.optedOut,
          endCall: aiTurn.endCall || (escalateNow && aiTurn.unclearSpeech),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to process AI voice turn.';
        platformStore.updateVoiceCallById(call.id, {
          escalatedToHuman: true,
          statusDetail: `AI turn fallback to human support: ${msg.slice(0, 180)}`,
        });
        res.status(503).json({
          error: msg,
          escalateToHuman: true,
        });
      }
    }
  );

  // =========================================================================
  // EcoNova AI Intelligence Center (/api/intelligence/*)
  // =========================================================================

  // Deterministic math & number-series lab (works offline, zero eval/code exec)
  app.post('/api/intelligence/deterministic', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as { mode?: DeterministicStructuredInput['mode']; params?: Record<string, unknown> };
      assertNoTemperaturePayload(body);
      if (!body.mode) {
        throw new ApiValidationError('Calculation mode is required.', 400);
      }
      const solution = solveDeterministicStructured({
        mode: body.mode,
        params: body.params ?? {},
      });
      const authReq = req as AuthenticatedRequest;
      const record = platformStore.saveSolvedQuestion({
        userId: authReq.authUser!.id,
        userName: authReq.authUser!.fullName,
        question: solution.question,
        solution,
        language: 'en',
        hasImage: false,
      });
      res.json({ solution, record });
    } catch (err) {
      if (err instanceof ApiValidationError) return next(err);
      next(new ApiValidationError(err instanceof Error ? err.message : 'Unable to solve calculation.', 400));
    }
  });

  // Unified AI problem solver (deterministic math check first, then Gemini 4 Hydrogen / Vision)
  app.post(
    '/api/intelligence/solve',
    express.json({ limit: '8mb' }),
    requireAuth,
    aiRateLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as {
        question?: string;
        language?: VoiceLanguage;
        explanationStyle?: 'concise' | 'detailed';
        categoryHint?: string;
        followUpContext?: string;
        imageDataUrl?: string;
      };
      assertNoTemperaturePayload(body);
      const authReq = req as AuthenticatedRequest;
      const question = String(body.question ?? '').trim();
      const lang: VoiceLanguage = ['en', 'te', 'hi', 'ta', 'kn'].includes(String(body.language))
        ? (body.language as VoiceLanguage)
        : 'en';

      let imageBase64: string | undefined;
      let imageMimeType: string | undefined;
      if (typeof body.imageDataUrl === 'string' && body.imageDataUrl.startsWith('data:image/')) {
        const match = body.imageDataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/i);
        if (!match) {
          throw new ApiValidationError('Only JPEG, PNG, or WebP image data URLs are supported.', 400);
        }
        imageMimeType = match[1];
        imageBase64 = match[2];
        if (imageBase64.length > 7_000_000) {
          throw new ApiValidationError('Uploaded image is too large (max ~5 MB).', 400);
        }
      }

      if (!question && !imageBase64) {
        throw new ApiValidationError('Please enter a problem or upload an image.', 400);
      }

      // Use deterministic solver immediately for pure English math/series queries without images/follow-ups
      let solution =
        !imageBase64 && !body.followUpContext && lang === 'en'
          ? tryDeterministicSolve(question, lang)
          : null;

      if (!solution) {
        solution = await solveReasoningWithGemini({
          question,
          language: lang,
          explanationStyle: body.explanationStyle === 'concise' ? 'concise' : 'detailed',
          categoryHint: body.categoryHint as Parameters<typeof solveReasoningWithGemini>[0]['categoryHint'],
          followUpContext: typeof body.followUpContext === 'string' ? body.followUpContext : undefined,
          imageBase64,
          imageMimeType,
        });
      }

      const record = platformStore.saveSolvedQuestion({
        userId: authReq.authUser!.id,
        userName: authReq.authUser!.fullName,
        question: question || 'Image question',
        solution,
        language: lang,
        hasImage: Boolean(imageBase64),
      });
      res.json({ solution, record });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/intelligence/dashboard', requireAuth, (req: Request, res: Response) => {
    const authReq = req as AuthenticatedRequest;
    res.json({
      dashboard: platformStore.getReasoningDashboard(authReq.authUser!.id),
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    });
  });

  app.get('/api/intelligence/history', requireAuth, (req: Request, res: Response) => {
    const authReq = req as AuthenticatedRequest;
    const savedOnly = req.query.saved === 'true';
    res.json({
      history: platformStore.listSolvedQuestions(authReq.authUser!.id, authReq.authUser!.role === 'admin', savedOnly),
    });
  });

  app.post('/api/intelligence/history/:id/save', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const record = platformStore.toggleSaveSolvedQuestion(
        String(req.params.id),
        authReq.authUser!.id,
        authReq.authUser!.role === 'admin'
      );
      res.json({ record });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/intelligence/feedback', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as {
        solvedQuestionId?: string;
        questionText?: string;
        reportedIssue?: string;
      };
      assertNoTemperaturePayload(body);
      if (!String(body.reportedIssue ?? '').trim()) {
        throw new ApiValidationError('Please describe the issue with the AI answer.', 400);
      }
      const authReq = req as AuthenticatedRequest;
      const feedback = platformStore.addReasoningFeedback({
        userId: authReq.authUser!.id,
        userName: authReq.authUser!.fullName,
        solvedQuestionId: body.solvedQuestionId,
        questionText: String(body.questionText ?? ''),
        reportedIssue: String(body.reportedIssue ?? ''),
      });
      res.status(201).json({ feedback });
    } catch (err) {
      next(err);
    }
  });

  // Question Generator & Mock Test runner (no fake questions — 503 if Gemini key unset)
  app.post('/api/intelligence/generate-questions', requireAuth, aiRateLimiter, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as {
        title?: string;
        subject?: string;
        topic?: string;
        difficulty?: 'Beginner' | 'Intermediate' | 'Advanced' | 'Expert';
        types?: Array<'mcq' | 'true-false' | 'fill-blank' | 'short-answer' | 'puzzle' | 'math-problem'>;
        count?: number;
        durationMinutes?: number;
        language?: VoiceLanguage;
      };
      assertNoTemperaturePayload(body);
      const authReq = req as AuthenticatedRequest;
      const subject = String(body.subject ?? 'Quantitative Aptitude').trim();
      const topic = String(body.topic ?? 'Percentages & Ratios').trim();
      const difficulty = (['Beginner', 'Intermediate', 'Advanced', 'Expert'].includes(String(body.difficulty))
        ? body.difficulty
        : 'Intermediate') as 'Beginner' | 'Intermediate' | 'Advanced' | 'Expert';
      const types =
        Array.isArray(body.types) && body.types.length > 0
          ? body.types
          : (['mcq', 'true-false'] as Array<'mcq' | 'true-false'>);
      const count = Math.min(12, Math.max(1, Math.round(Number(body.count) || 5)));
      const lang: VoiceLanguage = ['en', 'te', 'hi', 'ta', 'kn'].includes(String(body.language))
        ? (body.language as VoiceLanguage)
        : 'en';

      const drafts = await generatePracticeQuestionsWithGemini({
        subject,
        topic,
        difficulty,
        types,
        count,
        language: lang,
      });

      const created = platformStore.createGeneratedQuestionsAndTest({
        userId: authReq.authUser!.id,
        title: String(body.title ?? ''),
        subject,
        topic,
        difficulty,
        durationMinutes: Number(body.durationMinutes) || count * 2,
        drafts,
      });
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/intelligence/mock-tests', requireAuth, (req: Request, res: Response) => {
    const authReq = req as AuthenticatedRequest;
    res.json({
      tests: platformStore.listMockTests(authReq.authUser!.id, authReq.authUser!.role === 'admin'),
    });
  });

  app.get('/api/intelligence/mock-tests/:id', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const authReq = req as AuthenticatedRequest;
      // Public projection: strictly omits correctAnswer and explanation before submission
      const data = platformStore.getMockTestPublic(
        String(req.params.id),
        authReq.authUser!.id,
        authReq.authUser!.role === 'admin'
      );
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/intelligence/mock-tests/:id/submit', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as {
        answers?: Array<{ questionId: string; answer: string; markedForReview?: boolean }>;
        timeTakenSec?: number;
      };
      assertNoTemperaturePayload(body);
      const authReq = req as AuthenticatedRequest;
      const attempt = platformStore.submitMockTestAttempt({
        testId: String(req.params.id),
        userId: authReq.authUser!.id,
        userName: authReq.authUser!.fullName,
        answers: Array.isArray(body.answers) ? body.answers : [],
        timeTakenSec: Number(body.timeTakenSec) || 0,
        isAdmin: authReq.authUser!.role === 'admin',
      });
      res.status(201).json({ attempt });
    } catch (err) {
      next(err);
    }
  });

  // Live EcoNova operational decisions backed strictly by real platformStore records
  app.post('/api/intelligence/decisions', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as {
        type?: Parameters<typeof platformStore.computeOperationalDecision>[0];
        serviceArea?: string;
        pickupDate?: string;
        coords?: { lat: number; lng: number };
        complaintText?: string;
      };
      assertNoTemperaturePayload(body);
      const validTypes = [
        'slot-availability',
        'driver-assignment',
        'route-optimization',
        'missed-pickups',
        'suspicious-activity',
        'complaint-analysis',
      ];
      if (!body.type || !validTypes.includes(body.type)) {
        throw new ApiValidationError('Invalid operational decision type.', 400);
      }
      const decision = platformStore.computeOperationalDecision(body.type, {
        serviceArea: body.serviceArea,
        pickupDate: body.pickupDate,
        coords: body.coords,
      });
      const complaintClassification =
        body.type === 'complaint-analysis' && body.complaintText
          ? classifyComplaintDeterministic(body.complaintText)
          : undefined;
      res.json({ decision, complaintClassification });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/intelligence/admin/overview', requireAuth, requireRole(['admin']), (_req: Request, res: Response) => {
    res.json({ overview: platformStore.getIntelligenceAdminOverview() });
  });

  app.patch('/api/intelligence/admin/feedback/:id', requireAuth, requireRole(['admin']), (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as { status?: 'open' | 'reviewed' | 'resolved'; adminNote?: string };
      assertNoTemperaturePayload(body);
      const status = ['open', 'reviewed', 'resolved'].includes(String(body.status))
        ? (body.status as 'open' | 'reviewed' | 'resolved')
        : 'reviewed';
      const feedback = platformStore.updateReasoningFeedback(String(req.params.id), status, body.adminNote);
      res.json({ feedback });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // EcoNova Next-Generation Smart Ecosystem (/api/nextgen/*)
  // =========================================================================

  const isPaymentGatewayConfigured = () =>
    Boolean(process.env.STRIPE_SECRET_KEY?.trim() || process.env.RAZORPAY_KEY_SECRET?.trim());

  const isIotKeyConfigured = () => Boolean(process.env.IOT_INGEST_KEY?.trim());

  app.get('/api/nextgen/snapshot', requireAuth, (req: Request, res: Response) => {
    const authReq = req as AuthenticatedRequest;
    const isAdmin = authReq.authUser!.role === 'admin';
    const isStaff = isAdmin || authReq.authUser!.role === 'biogas-operator';
    res.json({
      snapshot: platformStore.getNextGenSnapshot(
        authReq.authUser!.id,
        isAdmin,
        isIotKeyConfigured(),
        isPaymentGatewayConfigured(),
        isStaff
      ),
    });
  });

  app.post('/api/nextgen/bins', requireAuth, requireRole(['admin']), (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Parameters<typeof platformStore.registerSmartBin>[0];
      assertNoTemperaturePayload(body);
      const bin = platformStore.registerSmartBin(body);
      res.status(201).json({ bin });
    } catch (err) {
      next(err);
    }
  });

  // Real authenticated IoT telemetry ingestion (fail-closed: admin session OR matching IOT_INGEST_KEY)
  app.post('/api/nextgen/bins/:id/telemetry', (req: Request, res: Response, next: NextFunction) => {
    try {
      const configuredKey = process.env.IOT_INGEST_KEY?.trim() ?? '';
      const providedKey = String(req.header('x-iot-api-key') ?? '').trim();
      let authorized = false;

      if (configuredKey && providedKey && configuredKey.length === providedKey.length) {
        authorized = crypto.timingSafeEqual(Buffer.from(configuredKey), Buffer.from(providedKey));
      }

      if (!authorized) {
        // Also permit authenticated admin cookie session (with CSRF protection)
        const cookieToken = parseCookies(req)[SESSION_COOKIE_NAME];
        const sessionUser = cookieToken ? verifySessionToken(cookieToken) : null;
        if (sessionUser && sessionUser.role === 'admin' && verifyCsrfForCookieMutation(req)) {
          authorized = true;
        }
      }

      if (!authorized) {
        res.status(401).json({
          error: 'Unauthorized IoT telemetry request. Configure IOT_INGEST_KEY and pass x-iot-api-key, or authenticate as admin.',
        });
        return;
      }

      const body = (req.body ?? {}) as {
        fillPct?: number;
        weightKg?: number;
        batteryPct?: number;
        sourceDeviceId?: string;
      };
      assertNoTemperaturePayload(body);
      const bin = platformStore.ingestBinTelemetry({
        binId: String(req.params.id),
        fillPct: Number(body.fillPct),
        weightKg: body.weightKg,
        batteryPct: body.batteryPct,
        sourceDeviceId: String(body.sourceDeviceId ?? 'iot-sensor'),
      });
      res.json({ bin });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/nextgen/corporate', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Omit<Parameters<typeof platformStore.createCorporateAccount>[0], 'ownerUserId'>;
      assertNoTemperaturePayload(body);
      const authReq = req as AuthenticatedRequest;
      const account = platformStore.createCorporateAccount({
        ...body,
        ownerUserId: authReq.authUser!.id,
      });
      res.status(201).json({ account });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/nextgen/partners', requireAuth, requireRole(['admin']), (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Parameters<typeof platformStore.createRecyclingPartner>[0];
      assertNoTemperaturePayload(body);
      const partner = platformStore.createRecyclingPartner(body);
      res.status(201).json({ partner });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/nextgen/certificates', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as { bookingId?: string; partnerName?: string };
      assertNoTemperaturePayload(body);
      const authReq = req as AuthenticatedRequest;
      const certificate = platformStore.issueDigitalCertificate({
        bookingId: String(body.bookingId ?? ''),
        partnerName: String(body.partnerName ?? 'EcoNova Verified Recovery Partner'),
        requestingUserId: authReq.authUser!.id,
        isAdmin: authReq.authUser!.role === 'admin',
      });
      res.status(201).json({ certificate });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/nextgen/dumping-reports', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Omit<
        Parameters<typeof platformStore.createDumpingReport>[0],
        'reporterUserId' | 'reporterName'
      >;
      assertNoTemperaturePayload(body);
      const authReq = req as AuthenticatedRequest;
      const report = platformStore.createDumpingReport({
        ...body,
        reporterUserId: authReq.authUser!.id,
        reporterName: authReq.authUser!.fullName,
      });
      res.status(201).json({ report });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/nextgen/dumping-reports/:id', requireAuth, requireRole(['admin']), (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as { status?: 'Reported' | 'Under Investigation' | 'Cleaned Up'; adminNote?: string };
      assertNoTemperaturePayload(body);
      const valid = ['Reported', 'Under Investigation', 'Cleaned Up'];
      if (!body.status || !valid.includes(body.status)) {
        throw new ApiValidationError('Status must be Reported, Under Investigation, or Cleaned Up.', 400);
      }
      const report = platformStore.updateDumpingReportStatus(String(req.params.id), body.status, body.adminNote);
      res.json({ report });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/nextgen/attendance', requireAuth, requireRole(['biogas-operator', 'admin']), (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as { action?: 'clock-in' | 'clock-out'; note?: string; coords?: { lat: number; lng: number } };
      assertNoTemperaturePayload(body);
      const authReq = req as AuthenticatedRequest;
      const action = body.action === 'clock-out' ? 'clock-out' : 'clock-in';
      const entry = platformStore.clockStaffAttendance({
        userId: authReq.authUser!.id,
        staffName: authReq.authUser!.fullName,
        role: authReq.authUser!.role,
        action,
        note: body.note,
        coords: body.coords,
      });
      res.status(201).json({ entry });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/nextgen/maintenance', requireAuth, requireRole(['biogas-operator', 'admin']), (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Omit<Parameters<typeof platformStore.logVehicleMaintenance>[0], 'loggedByUserId'>;
      assertNoTemperaturePayload(body);
      const authReq = req as AuthenticatedRequest;
      const log = platformStore.logVehicleMaintenance({
        ...body,
        loggedByUserId: authReq.authUser!.id,
      });
      res.status(201).json({ log });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/nextgen/pricing', requireAuth, requireRole(['admin']), (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Parameters<typeof platformStore.upsertPricingPlan>[0];
      assertNoTemperaturePayload(body);
      const plan = platformStore.upsertPricingPlan(body);
      res.status(201).json({ plan });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/nextgen/subscriptions', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as { planId?: string };
      assertNoTemperaturePayload(body);
      const authReq = req as AuthenticatedRequest;
      const subscription = platformStore.selectSubscription({
        userId: authReq.authUser!.id,
        userName: authReq.authUser!.fullName,
        planId: String(body.planId ?? ''),
        paymentGatewayConfigured: isPaymentGatewayConfigured(),
      });
      res.status(201).json({
        subscription,
        paymentGatewayConfigured: isPaymentGatewayConfigured(),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/nextgen/campaigns', requireAuth, requireRole(['admin']), (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Omit<Parameters<typeof platformStore.createCampaign>[0], 'createdByUserId'>;
      assertNoTemperaturePayload(body);
      const authReq = req as AuthenticatedRequest;
      const campaign = platformStore.createCampaign({
        ...body,
        createdByUserId: authReq.authUser!.id,
      });
      res.status(201).json({ campaign });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/nextgen/campaigns/:id/join', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const campaign = platformStore.joinCampaign(String(req.params.id), authReq.authUser!.id);
      res.json({ campaign });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/nextgen/admin/report', requireAuth, requireRole(['admin']), aiRateLimiter, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const impact = platformStore.computeImpactAnalytics({});
      const decisionAlerts = platformStore.computeOperationalDecision('suspicious-activity');
      const missed = platformStore.computeOperationalDecision('missed-pickups');
      const snap = platformStore.getNextGenSnapshot(
        authReq.authUser!.id,
        true,
        isIotKeyConfigured(),
        isPaymentGatewayConfigured(),
        true
      );
      const metricsJson = JSON.stringify({
        completedCollections: impact.measured.completedCollections,
        pendingCollections: impact.measured.pendingCollections,
        totalWasteKg: impact.measured.totalWasteKg,
        recyclableKg: impact.measured.recyclableKg,
        missedPickupsCount: missed.items.length,
        suspiciousAlertsCount: decisionAlerts.items.length,
        smartBinsCount: snap.bins.length,
        overflowBinsCount: snap.bins.filter((b) => b.status === 'overflow').length,
        solvedQuestionsCount: platformStore.getIntelligenceAdminOverview().totalSolved,
      });
      const report = await generateManagementReportWithGemini({ metricsJson });
      res.json({ report, generatedAt: new Date().toISOString() });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // EcoNova NGO Receiver Portal API
  // =========================================================================

  const resolveActorNgo = (req: AuthenticatedRequest) => {
    const actor = req.authUser!;
    const ngo = ngoStore.getNgoByUserId(actor.id);
    if (!ngo) {
      throw new ApiValidationError(
        'No NGO organization profile is linked to this account. Complete NGO registration first.',
        404
      );
    }
    const staffRole: NgoStaffRole =
      actor.role === 'admin'
        ? 'NGO Owner'
        : ngoStore.getStaffRoleForUser(ngo.id, actor.id) ?? 'Read-only Staff';
    return { actor, ngo, staffRole };
  };

  const canManageTeam = (role: NgoStaffRole) =>
    role === 'NGO Owner' || role === 'NGO Administrator';
  const canRequestDonations = (role: NgoStaffRole) =>
    ['NGO Owner', 'NGO Administrator', 'Donation Coordinator'].includes(role);
  const canManagePickups = (role: NgoStaffRole) =>
    ['NGO Owner', 'NGO Administrator', 'Pickup Coordinator'].includes(role);
  const canManageDistribution = (role: NgoStaffRole) =>
    ['NGO Owner', 'NGO Administrator', 'Distribution Manager'].includes(role);

  // Public NGO Registration (creates receiver account + pending NGO profile atomically)
  app.post('/api/ngo/register', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      assertNoTemperaturePayload(body);

      const email = String(body.officialEmail ?? body.email ?? '').trim().toLowerCase();
      const password = String(body.password ?? '');
      const confirmPassword = String(body.confirmPassword ?? password);
      const contactPerson = String(body.contactPerson ?? '').trim();
      const orgName = String(body.organizationName ?? '').trim();
      const regNumber = String(body.registrationNumber ?? '').trim().toUpperCase();

      if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        throw new ApiValidationError('A valid official email address is required.', 400);
      }
      if (!orgName || orgName.length < 3) {
        throw new ApiValidationError('Organization name must be at least 3 characters.', 400);
      }
      if (!regNumber || regNumber.length < 4) {
        throw new ApiValidationError('A valid NGO registration number is required.', 400);
      }
      if (!contactPerson) {
        throw new ApiValidationError('Contact person name is required.', 400);
      }
      const phone = String(body.phone ?? '').trim();
      if (!phone || phone.replace(/\D/g, '').length < 10) {
        throw new ApiValidationError('A valid phone number (at least 10 digits) is required.', 400);
      }
      const address = String(body.address ?? '').trim();
      const city = String(body.city ?? '').trim();
      const state = String(body.state ?? '').trim();
      const postalCode = String(body.postalCode ?? '').trim();
      if (!address || !city || !state || !postalCode) {
        throw new ApiValidationError('Full address, city, state, and postal code are required.', 400);
      }
      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        throw new ApiValidationError(
          'Password must be at least 8 characters and include at least one letter and one number.',
          400
        );
      }
      if (password !== confirmPassword) {
        throw new ApiValidationError('Passwords do not match.', 400);
      }
      if (store.findUserByEmail(email)) {
        throw new ApiValidationError('An EcoNova account with this email already exists.', 409);
      }
      if (
        ngoStore
          .listAllNgos()
          .some((p) => p.registrationNumber.toLowerCase() === regNumber.toLowerCase())
      ) {
        throw new ApiValidationError(
          `An NGO with registration number "${regNumber}" is already registered.`,
          409
        );
      }

      const passwordHash = await hashPassword(password);
      const user = store.createUser({
        fullName: contactPerson || orgName,
        email,
        passwordHash,
        role: 'receiver',
        organization: orgName,
      });

      let profile;
      try {
        profile = ngoStore.createNgoProfile(user.id, {
          ...body,
          officialEmail: email,
          contactPerson: contactPerson || user.fullName,
        });
      } catch (err) {
        throw err;
      }

      const token = signSessionToken(user, true);
      setSessionCookie(req, res, token, true);
      store.appendAuditLog({
        actorUid: user.id,
        actorName: user.fullName,
        actorRole: user.role,
        action: 'NGO_REGISTERED',
        targetId: profile.id,
        pathway: 'Food Donation',
        note: `NGO "${profile.organizationName}" registered (${profile.registrationNumber}) — Pending verification.`,
      });

      res.status(201).json({ user, ngo: profile });
    } catch (err) {
      next(err);
    }
  });

  // Fetch current user's NGO dashboard snapshot
  app.get('/api/ngo/me', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const { ngo, staffRole } = resolveActorNgo(req as AuthenticatedRequest);
      const listings = store.getState().listings;
      res.json({
        ngo,
        staffRole,
        documents: ngoStore.getDocuments(ngo.id),
        serviceAreas: ngoStore.getServiceAreas(ngo.id),
        staff: ngoStore.listStaff(ngo.id),
        notifications: ngoStore.listNotifications(ngo.id),
        notificationPrefs: ngoStore.getNotificationPrefs(ngo.id),
        activityLogs: ngoStore.listActivityLogs(ngo.id).slice(0, 40),
        analytics: ngoStore.computeAnalytics(ngo.id, listings),
      });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/ngo/me', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const { actor, ngo, staffRole } = resolveActorNgo(req as AuthenticatedRequest);
      if (!canManageTeam(staffRole) && actor.role !== 'admin') {
        throw new ApiValidationError('Only NGO Owner or Administrator can edit organization profile.', 403);
      }
      const updated = ngoStore.updateNgoProfile(
        ngo.id,
        actor.id,
        actor.fullName,
        (req.body ?? {}) as Record<string, unknown>
      );
      if (updated.verificationStatus === 'Verified') {
        syncVerifiedNgoToReceivers(updated.id);
      }
      res.json({ ngo: updated });
    } catch (err) {
      next(err);
    }
  });

  // Verification Documents
  app.post('/api/ngo/documents', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const { actor, ngo, staffRole } = resolveActorNgo(req as AuthenticatedRequest);
      if (!canManageTeam(staffRole) && actor.role !== 'admin') {
        throw new ApiValidationError('Only NGO Owner or Administrator can upload verification documents.', 403);
      }
      const doc = ngoStore.addDocument(
        ngo.id,
        actor.id,
        actor.fullName,
        (req.body ?? {}) as Record<string, unknown>
      );
      res.status(201).json({
        document: doc,
        documents: ngoStore.getDocuments(ngo.id),
        ngo: ngoStore.getNgoById(ngo.id),
      });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/ngo/documents/:docId', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const { actor, ngo, staffRole } = resolveActorNgo(req as AuthenticatedRequest);
      if (!canManageTeam(staffRole) && actor.role !== 'admin') {
        throw new ApiValidationError('Forbidden.', 403);
      }
      ngoStore.deleteDocument(ngo.id, String(req.params.docId), actor.id, actor.fullName);
      res.json({
        documents: ngoStore.getDocuments(ngo.id),
        ngo: ngoStore.getNgoById(ngo.id),
      });
    } catch (err) {
      next(err);
    }
  });

  // Service Areas
  app.post('/api/ngo/service-areas', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const { ngo, staffRole, actor } = resolveActorNgo(req as AuthenticatedRequest);
      if (!canManageTeam(staffRole) && actor.role !== 'admin') {
        throw new ApiValidationError('Forbidden.', 403);
      }
      const area = ngoStore.addServiceArea(ngo.id, (req.body ?? {}) as Record<string, unknown>);
      res.status(201).json({ serviceArea: area, serviceAreas: ngoStore.getServiceAreas(ngo.id) });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/ngo/service-areas/:id', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const { ngo, staffRole, actor } = resolveActorNgo(req as AuthenticatedRequest);
      if (!canManageTeam(staffRole) && actor.role !== 'admin') {
        throw new ApiValidationError('Forbidden.', 403);
      }
      ngoStore.removeServiceArea(ngo.id, String(req.params.id));
      res.json({ serviceAreas: ngoStore.getServiceAreas(ngo.id) });
    } catch (err) {
      next(err);
    }
  });

  // Live Marketplace
  app.get('/api/ngo/marketplace', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const listings = store.getState().listings;
      const result = ngoStore.buildMarketplace(listings, {
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
        category: typeof req.query.category === 'string' ? req.query.category : undefined,
        minMeals: req.query.minMeals ? Number(req.query.minMeals) : undefined,
        maxDistanceKm: req.query.maxDistanceKm ? Number(req.query.maxDistanceKm) : undefined,
        deadlineHours: req.query.deadlineHours ? Number(req.query.deadlineHours) : undefined,
        sort: typeof req.query.sort === 'string' ? req.query.sort : undefined,
        page: req.query.page ? Number(req.query.page) : 1,
        pageSize: req.query.pageSize ? Number(req.query.pageSize) : 12,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/ngo/marketplace/:listingId', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const listing = store.getListingById(String(req.params.listingId));
      if (!listing) throw new ApiValidationError('Donation listing not found.', 404);
      const result = ngoStore.buildMarketplace([listing], { pageSize: 1 });
      if (result.items.length === 0) {
        throw new ApiValidationError(
          'This donation listing is expired, delivered, or fully allocated.',
          404
        );
      }
      res.json({ item: result.items[0] });
    } catch (err) {
      next(err);
    }
  });

  // Donation Requests
  app.get('/api/ngo/requests', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = (req as AuthenticatedRequest).authUser!;
      if (actor.role === 'admin' || actor.role === 'donor') {
        res.json({ requests: ngoStore.listRequests() });
        return;
      }
      const { ngo } = resolveActorNgo(req as AuthenticatedRequest);
      res.json({ requests: ngoStore.listRequests(ngo.id) });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/ngo/requests', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const { actor, ngo, staffRole } = resolveActorNgo(req as AuthenticatedRequest);
      if (!canRequestDonations(staffRole)) {
        throw new ApiValidationError('Your staff role does not have permission to request donations.', 403);
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const listingId = String(body.listingId ?? '').trim();
      const listing = store.getListingById(listingId);
      if (!listing) throw new ApiValidationError(`Food listing "${listingId}" not found.`, 404);
      const created = ngoStore.createDonationRequest(ngo.id, actor.id, actor.fullName, listing, body);
      res.status(201).json({
        request: created,
        requests: ngoStore.listRequests(ngo.id),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/ngo/requests/:id/cancel', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const { actor, ngo, staffRole } = resolveActorNgo(req as AuthenticatedRequest);
      if (!canRequestDonations(staffRole)) {
        throw new ApiValidationError('Forbidden.', 403);
      }
      const updated = ngoStore.cancelRequest(String(req.params.id), ngo.id, actor.id, actor.fullName);
      res.json({ request: updated, requests: ngoStore.listRequests(ngo.id) });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/ngo/requests/:id/review',
    requireAuth,
    requireRole(['donor', 'admin']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const requestId = String(req.params.id);
        const body = (req.body ?? {}) as {
          decision?: 'approve' | 'partial' | 'reject';
          approvedMeals?: unknown;
          reviewNote?: string;
        };
        const decision = body.decision;
        if (decision !== 'approve' && decision !== 'partial' && decision !== 'reject') {
          throw new ApiValidationError('Decision must be approve, partial, or reject.', 400);
        }

        const existingReq = ngoStore.listRequests().find((r) => r.id === requestId);
        if (!existingReq) throw new ApiValidationError('Donation request not found.', 404);
        if (existingReq.status !== 'Pending') {
          throw new ApiValidationError(`Request ${requestId} is already ${existingReq.status}.`, 409);
        }

        if (decision === 'reject') {
          const result = ngoStore.finalizeRequestReview(requestId, actor.id, actor.fullName, 'reject', {
            reviewNote: body.reviewNote,
          });
          res.json(result);
          return;
        }

        const approvedMeals =
          decision === 'partial'
            ? Number(body.approvedMeals)
            : existingReq.requestedMeals;
        if (
          !Number.isInteger(approvedMeals) ||
          approvedMeals < 1 ||
          approvedMeals > existingReq.requestedMeals
        ) {
          throw new ApiValidationError(
            `Approved meals must be a whole number between 1 and ${existingReq.requestedMeals}.`,
            400
          );
        }

        // Ensure verified NGO exists inside EcoNovaStore.receivers and allocate atomically
        syncVerifiedNgoToReceivers(existingReq.ngoId);
        const allocResult = store.allocateMeals(
          existingReq.listingId,
          {
            receiverId: existingReq.ngoId,
            requestedMeals: approvedMeals,
            scheduledPickupTime: `${existingReq.requiredPickupDate} · ${existingReq.preferredPickupTime}`,
            idempotencyKey: `ngo-req-${existingReq.id}`,
            notes: body.reviewNote,
          },
          actor.id
        );

        const finalized = ngoStore.finalizeRequestReview(
          requestId,
          actor.id,
          actor.fullName,
          decision,
          {
            approvedMeals,
            reviewNote: body.reviewNote,
            allocationId: allocResult.allocation.id,
            listingLocation: allocResult.listing.location,
            listingCoords: allocResult.listing.coords,
          }
        );

        store.appendAuditLog({
          actorUid: actor.id,
          actorName: actor.fullName,
          actorRole: actor.role,
          action: decision === 'partial' ? 'NGO_REQUEST_PARTIAL_APPROVED' : 'NGO_REQUEST_APPROVED',
          targetId: existingReq.listingId,
          pathway: 'Food Donation',
          note: `Approved ${approvedMeals} meals for ${existingReq.ngoName}. Remaining: ${allocResult.remainingMeals}/${allocResult.totalMeals}.`,
          coords: allocResult.listing.coords,
        });

        res.json({
          ...finalized,
          allocation: allocResult.allocation,
          listing: allocResult.listing,
          remainingMeals: allocResult.remainingMeals,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Pickups
  app.get('/api/ngo/pickups', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = (req as AuthenticatedRequest).authUser!;
      if (actor.role === 'admin' || actor.role === 'biogas-operator') {
        res.json({ pickups: ngoStore.listPickups() });
        return;
      }
      const { ngo } = resolveActorNgo(req as AuthenticatedRequest);
      res.json({ pickups: ngoStore.listPickups(ngo.id) });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/ngo/pickups/:id/status', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = (req as AuthenticatedRequest).authUser!;
      const pickupId = String(req.params.id);
      const existing = ngoStore.getPickupById(pickupId);
      if (!existing) throw new ApiValidationError('Pickup not found.', 404);

      if (actor.role !== 'admin' && actor.role !== 'biogas-operator') {
        const { ngo, staffRole } = resolveActorNgo(req as AuthenticatedRequest);
        if (existing.ngoId !== ngo.id) throw new ApiValidationError('Unauthorized pickup access.', 403);
        if (!canManagePickups(staffRole)) throw new ApiValidationError('Forbidden.', 403);
      }

      const updated = ngoStore.updatePickupStatus(
        pickupId,
        actor.id,
        actor.fullName,
        (req.body ?? {}) as Record<string, unknown>
      );
      if (updated.status === 'Pickup completed' && updated.allocationId) {
        try {
          store.advanceAllocationStatus(updated.listingId, updated.allocationId, 'Picked Up');
        } catch {
          // already picked up or legacy
        }
      }
      res.json({ pickup: updated });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/ngo/pickups/:id/confirm-delivery', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const { actor, ngo, staffRole } = resolveActorNgo(req as AuthenticatedRequest);
      if (!canManagePickups(staffRole) && !canManageDistribution(staffRole)) {
        throw new ApiValidationError('Forbidden.', 403);
      }
      const result = ngoStore.confirmDelivery(
        String(req.params.id),
        ngo.id,
        actor.id,
        actor.fullName,
        (req.body ?? {}) as Record<string, unknown>
      );
      if (result.pickup.allocationId) {
        try {
          store.advanceAllocationStatus(
            result.pickup.listingId,
            result.pickup.allocationId,
            'Picked Up'
          );
        } catch {
          // already Picked Up
        }
        try {
          store.advanceAllocationStatus(
            result.pickup.listingId,
            result.pickup.allocationId,
            'Delivered'
          );
        } catch {
          // already Delivered
        }
      }
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/ngo/pickups/:id/issue', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const { actor, ngo } = resolveActorNgo(req as AuthenticatedRequest);
      const discrepancy = ngoStore.reportPickupIssue(
        String(req.params.id),
        ngo.id,
        actor.id,
        actor.fullName,
        (req.body ?? {}) as Record<string, unknown>
      );
      res.status(201).json({ discrepancy });
    } catch (err) {
      next(err);
    }
  });

  // Deliveries & Distributions
  app.get('/api/ngo/deliveries', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = (req as AuthenticatedRequest).authUser!;
      if (actor.role === 'admin') {
        res.json({ deliveries: ngoStore.listDeliveries() });
        return;
      }
      const { ngo } = resolveActorNgo(req as AuthenticatedRequest);
      res.json({ deliveries: ngoStore.listDeliveries(ngo.id) });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/ngo/distributions', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = (req as AuthenticatedRequest).authUser!;
      if (actor.role === 'admin') {
        res.json({ distributions: ngoStore.listDistributions() });
        return;
      }
      const { ngo } = resolveActorNgo(req as AuthenticatedRequest);
      res.json({ distributions: ngoStore.listDistributions(ngo.id) });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/ngo/distributions', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const { actor, ngo, staffRole } = resolveActorNgo(req as AuthenticatedRequest);
      if (!canManageDistribution(staffRole)) {
        throw new ApiValidationError('Your role cannot record food distributions.', 403);
      }
      const rec = ngoStore.recordDistribution(
        ngo.id,
        actor.id,
        actor.fullName,
        (req.body ?? {}) as Record<string, unknown>
      );
      res.status(201).json({
        distribution: rec,
        distributions: ngoStore.listDistributions(ngo.id),
      });
    } catch (err) {
      next(err);
    }
  });

  // Analytics & Report Export
  app.get('/api/ngo/analytics', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const { ngo } = resolveActorNgo(req as AuthenticatedRequest);
      res.json({ analytics: ngoStore.computeAnalytics(ngo.id, store.getState().listings) });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/ngo/reports/export.csv', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const { ngo } = resolveActorNgo(req as AuthenticatedRequest);
      const csv = ngoStore.exportNgoReportCsv(ngo.id);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="econova-ngo-${ngo.id}-report.csv"`);
      res.send(csv);
    } catch (err) {
      next(err);
    }
  });

  // Notifications
  app.get('/api/ngo/notifications', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const { ngo } = resolveActorNgo(req as AuthenticatedRequest);
      res.json({
        notifications: ngoStore.listNotifications(ngo.id),
        prefs: ngoStore.getNotificationPrefs(ngo.id),
      });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/ngo/notifications/:id/read', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const { ngo } = resolveActorNgo(req as AuthenticatedRequest);
      ngoStore.markNotificationRead(ngo.id, String(req.params.id));
      res.json({ notifications: ngoStore.listNotifications(ngo.id) });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/ngo/notifications/read-all', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const { ngo } = resolveActorNgo(req as AuthenticatedRequest);
      ngoStore.markAllNotificationsRead(ngo.id);
      res.json({ notifications: ngoStore.listNotifications(ngo.id) });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/ngo/notification-prefs', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const { ngo } = resolveActorNgo(req as AuthenticatedRequest);
      const prefs = ngoStore.updateNotificationPrefs(ngo.id, (req.body ?? {}) as Record<string, unknown>);
      res.json({ prefs });
    } catch (err) {
      next(err);
    }
  });

  // Team Management
  app.get('/api/ngo/staff', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const { ngo } = resolveActorNgo(req as AuthenticatedRequest);
      res.json({ staff: ngoStore.listStaff(ngo.id) });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/ngo/staff', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const { actor, ngo, staffRole } = resolveActorNgo(req as AuthenticatedRequest);
      if (!canManageTeam(staffRole)) {
        throw new ApiValidationError('Only NGO Owner or Administrator can add staff members.', 403);
      }
      const member = ngoStore.addStaffMember(
        ngo.id,
        actor.id,
        actor.fullName,
        (req.body ?? {}) as Record<string, unknown>
      );
      res.status(201).json({ member, staff: ngoStore.listStaff(ngo.id) });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/ngo/staff/:staffId', requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      const { actor, ngo, staffRole } = resolveActorNgo(req as AuthenticatedRequest);
      if (!canManageTeam(staffRole)) {
        throw new ApiValidationError('Only NGO Owner or Administrator can modify staff roles.', 403);
      }
      const member = ngoStore.updateStaffMember(
        ngo.id,
        String(req.params.staffId),
        actor.id,
        actor.fullName,
        (req.body ?? {}) as Record<string, unknown>
      );
      res.json({ member, staff: ngoStore.listStaff(ngo.id) });
    } catch (err) {
      next(err);
    }
  });

  // Admin NGO Verification & Management
  app.get(
    '/api/admin/ngos',
    requireAuth,
    requireRole(['admin']),
    (_req: Request, res: Response) => {
      const ngos = ngoStore.listAllNgos().map((p) => ({
        ...p,
        documents: ngoStore.getDocuments(p.id),
      }));
      res.json({
        ngos,
        requests: ngoStore.listRequests(),
        pickups: ngoStore.listPickups(),
        discrepancies: ngoStore.listDiscrepancies(),
        activityLogs: ngoStore.listActivityLogs().slice(0, 80),
      });
    }
  );

  app.patch(
    '/api/admin/ngos/:ngoId/status',
    requireAuth,
    requireRole(['admin']),
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const ngoId = String(req.params.ngoId);
        const body = (req.body ?? {}) as { status?: NgoVerificationStatus; reason?: string };
        const updated = ngoStore.adminUpdateNgoStatus(
          ngoId,
          actor.id,
          actor.fullName,
          body.status as NgoVerificationStatus,
          body.reason
        );
        if (updated.verificationStatus === 'Verified') {
          syncVerifiedNgoToReceivers(updated.id);
        }
        store.appendAuditLog({
          actorUid: actor.id,
          actorName: actor.fullName,
          actorRole: actor.role,
          action: 'ADMIN_NGO_STATUS_UPDATED',
          targetId: ngoId,
          pathway: 'Food Donation',
          note: `Set NGO "${updated.organizationName}" to ${updated.verificationStatus}.`,
        });
        res.json({ ngo: updated });
      } catch (err) {
        next(err);
      }
    }
  );

  app.patch(
    '/api/admin/ngos/discrepancies/:id',
    requireAuth,
    requireRole(['admin']),
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = (req as AuthenticatedRequest).authUser!;
        const body = (req.body ?? {}) as {
          status?: NgoDiscrepancyRecord['status'];
          adminNote?: string;
        };
        const updated = ngoStore.adminUpdateDiscrepancy(
          String(req.params.id),
          actor.id,
          actor.fullName,
          body.status as NgoDiscrepancyRecord['status'],
          body.adminNote
        );
        res.json({ discrepancy: updated });
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/admin/ngos/export.csv',
    requireAuth,
    requireRole(['admin']),
    (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="econova-admin-ngos-report.csv"');
      res.send(ngoStore.exportAdminNgosCsv());
    }
  );

  // ECONOVA v4.2 Platform Hub, 3-Tier Ledger, Governance & Voice Routes
  registerV42Routes(app, {
    requireAuth,
    requireRole,
    assertNoTemperaturePayload,
  });

  // Multilingual AI Voice Calling Module (v2) — /api/voice/session & Admin Call Center
  registerVoiceV2Routes(app, {
    requireAuth,
    requireRole,
    assertNoTemperaturePayload,
    lookupCallerByPhone: (digits10: string) => {
      // 1. Check verified NGO profiles
      const ngo = ngoStore
        .listAllNgos()
        .find((n) => normalizeLast10Digits(n.phone) === digits10);
      if (ngo) {
        return {
          profileId: ngo.id,
          profileType: 'ngo',
          name: ngo.organizationName,
          phoneMasked: maskPhoneNumber(ngo.phone),
          savedAddress: ngo.address,
          neighborhood: ngo.city || ngo.district || 'Bhimavaram',
          preferredLanguage: 'en',
        };
      }
      // 2. Check Venue QR Standees
      const venue = v42Store.findVenueByPhone(digits10);
      if (venue) {
        return {
          profileId: venue.id,
          profileType: 'venue',
          name: venue.venueName,
          phoneMasked: venue.managerPhoneMasked,
          savedAddress: venue.pickupAddress,
          neighborhood: venue.neighborhood,
          preferredLanguage: 'en',
        };
      }
      // 3. Check Donor waste bookings
      const booking = platformStore
        .listBookings({ userId: 'system', isAdmin: true })
        .find((b) => normalizeLast10Digits(b.customerPhone) === digits10);
      if (booking) {
        return {
          profileId: booking.customerId,
          profileType: 'donor',
          name: booking.customerName,
          phoneMasked: maskPhoneNumber(booking.customerPhone),
          savedAddress: booking.pickupAddress,
          neighborhood: booking.serviceArea || 'Bhimavaram Central',
          preferredLanguage: 'en',
        };
      }
      return null;
    },
    lookupBookingStatus: (query: string) => {
      const q = query.trim().toUpperCase();
      const booking = platformStore
        .listBookings({ userId: 'system', isAdmin: true })
        .find((b) => b.id.toUpperCase() === q || b.id.toUpperCase().includes(q));
      if (booking) {
        return {
          found: true,
          id: booking.id,
          status: booking.status,
          summary: `${booking.wasteCategory} (${booking.estimatedQtyKg} kg) — ${booking.trackingStage || booking.status}`,
          pickupWindow: `${booking.pickupDate} · ${booking.timeSlot}`,
        };
      }
      const snap = store.getState();
      const listing = snap.listings.find(
        (l) => l.id.toUpperCase() === q || (l.trackingId ?? '').toUpperCase() === q
      );
      if (listing) {
        return {
          found: true,
          id: listing.id,
          status: listing.status,
          summary: `${listing.title} (${listing.estimatedMeals} meals) at ${listing.neighborhood}`,
          pickupWindow: listing.pickupWindow,
        };
      }
      const v42Batch = v42Store
        .getSnapshot()
        .batches.find((b) => b.id.toUpperCase() === q || b.qrToken.toUpperCase() === q);
      if (v42Batch) {
        return {
          found: true,
          id: v42Batch.id,
          status: v42Batch.state,
          summary: `${v42Batch.title} (${v42Batch.remainingMeals} meals remaining, ${v42Batch.storageClass})`,
          pickupWindow: v42Batch.neighborhood,
        };
      }
      return { found: false };
    },
    listUrgentUnclaimedCount: () => {
      const now = Date.now();
      const twoHoursMs = 2 * 3_600_000;
      const listingCount = store
        .getState()
        .listings.filter(
          (l) => l.status === 'Listed' && l.expiresAtMs > now && l.expiresAtMs - now <= twoHoursMs
        ).length;
      const batchCount = v42Store
        .getSnapshot()
        .batches.filter(
          (b) =>
            b.state === 'Listed' &&
            Date.parse(b.expiresAt) > now &&
            Date.parse(b.expiresAt) - now <= twoHoursMs
        ).length;
      return listingCount + batchCount;
    },
  });

  // Unknown API route fallback
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Centralized error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ApiValidationError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    if (err instanceof Error && err.message === 'Database query failed. Please try again later.') {
      res.status(500).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Unexpected server error while processing request.' });
  });

  app.locals.store = store;
  app.locals.platformStore = platformStore;
  app.locals.ngoStore = ngoStore;
  app.locals.voiceScheduler = voiceScheduler;
  app.locals.locationBroadcaster = locationBroadcaster;
  return app;
}

async function startServer() {
  const app = createApiApp();
  const store = app.locals.store as EcoNovaStore;
  const isProd = process.env.NODE_ENV === 'production';
  const httpServer = http.createServer(app);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: false,
        ws: {
          server: httpServer,
          path: '/__vite_ws',
        },
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  const voiceScheduler = app.locals.voiceScheduler as VoiceCallScheduler;
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`EcoNova server listening on http://0.0.0.0:${port}`);
    logExotelConfigStatus();
    voiceScheduler.start();
  });

  const liveWss = new WebSocketServer({ noServer: true });
  const locationWss = new WebSocketServer({ noServer: true });
  const locationBroadcaster = app.locals.locationBroadcaster as Set<{
    send: (msg: string) => void;
    userId: string;
    isAdmin: boolean;
  }>;
  const platformStore = app.locals.platformStore as PlatformStore;

  httpServer.on('upgrade', async (req, socket, head) => {
    try {
      const reqUrl = new URL(req.url || '/', 'http://localhost');
      const isVoice = reqUrl.pathname === '/api/live-voice';
      const isLocation = reqUrl.pathname === '/api/live-location';
      if (!isVoice && !isLocation) {
        return;
      }

      const cookies = parseCookies(req as unknown as Request);
      const cookieToken = cookies[SESSION_COOKIE_NAME];
      const bearerParam = reqUrl.searchParams.get('idToken')?.trim() ?? '';

      let authUserId: string | null = null;
      let authRole: UserRole = 'donor';
      if (cookieToken) {
        const decoded = verifySessionToken(cookieToken);
        if (decoded) {
          authUserId = decoded.sub;
          authRole = decoded.role;
        }
      } else if (bearerParam) {
        const verified = await verifyFirebaseIdToken(bearerParam, FIREBASE_PROJECT_ID);
        if (verified) {
          const matched = store.findUserByEmail(verified.email ?? '');
          authUserId = matched?.id ?? verified.uid;
          authRole = matched?.role ?? 'donor';
        }
      }

      if (!authUserId) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      if (isVoice) {
        liveWss.handleUpgrade(req, socket, head, (clientWs) => {
          liveWss.emit('connection', clientWs, req);
        });
      } else {
        locationWss.handleUpgrade(req, socket, head, (clientWs) => {
          const entry = {
            send: (msg: string) => {
              if (clientWs.readyState === 1) clientWs.send(msg);
            },
            userId: authUserId!,
            isAdmin: authRole === 'admin',
          };
          locationBroadcaster.add(entry);
          clientWs.send(JSON.stringify({ ready: true, role: authRole }));

          clientWs.on('message', (raw) => {
            if (authRole !== 'biogas-operator' && authRole !== 'admin') return;
            try {
              const msg = JSON.parse(raw.toString()) as {
                type?: string;
                bookingId?: string;
                lat?: number;
                lng?: number;
                accuracy?: number;
                active?: boolean;
              };
              if (msg.type === 'location') {
                const result = platformStore.recordDriverLiveLocation({
                  driverId: authUserId!,
                  bookingId: msg.bookingId,
                  lat: Number(msg.lat),
                  lng: Number(msg.lng),
                  accuracy: msg.accuracy !== undefined ? Number(msg.accuracy) : undefined,
                  active: Boolean(msg.active),
                });
                const payload = JSON.stringify({
                  type: 'driver_location',
                  bookingId: result.booking?.id,
                  driverId: result.driver.id,
                  coords: result.driver.lastLocation,
                  updatedAt: result.driver.lastLocationAt,
                  active: result.driver.locationSharingActive,
                  accuracy: result.driver.lastAccuracyMeters,
                });
                const customerId = result.booking?.customerId;
                for (const c of locationBroadcaster) {
                  if (c.isAdmin || !customerId || c.userId === customerId) {
                    c.send(payload);
                  }
                }
              }
            } catch {
              // Ignore malformed location packet
            }
          });

          clientWs.on('close', () => {
            locationBroadcaster.delete(entry);
          });
        });
      }
    } catch {
      socket.destroy();
    }
  });

  liveWss.on('connection', async (clientWs, req) => {
    const reqUrl = new URL(req.url || '/', 'http://localhost');
    const voiceName = reqUrl.searchParams.get('voice') || 'Zephyr';
    let liveSession: Awaited<ReturnType<typeof connectEcoNovaLiveSession>> | null = null;
    let closed = false;

    const getSnapshot = () => {
      const state = store.getState();
      const activeListings = state.listings.filter((l) => l.status !== 'Delivered').slice(0, 5);
      const activeTracking = state.trackingItems
        .filter(
          (t) =>
            t.status !== 'Completed / Delivered' && t.status !== 'Cancelled / Rerouted'
        )
        .slice(0, 5);
      const activeBiogas = state.wasteRequests
        .filter((w) => w.status !== 'Biogas Verified')
        .slice(0, 5);

      return {
        impact: store.computeImpact(),
        activeFoodDonations: activeListings.map((l) => ({
          id: l.id,
          trackingId: l.trackingId,
          title: l.title,
          donorName: l.donorName,
          meals: l.estimatedMeals,
          status: l.status,
          neighborhood: l.neighborhood,
        })),
        activePickups: activeTracking.map((t) => ({
          trackingId: t.trackingId,
          pathway: t.pathway,
          title: t.title,
          status: t.status,
          destination: t.destinationName,
        })),
        activeBiogasBatches: activeBiogas.map((w) => ({
          id: w.id,
          trackingId: w.trackingId,
          wasteType: w.wasteType,
          weightKg: w.weightKg,
          facilityName: w.facilityName,
          status: w.status,
        })),
      };
    };

    try {
      const summary = getSnapshot();
      liveSession = await connectEcoNovaLiveSession({
        voiceName,
        liveSummaryText: JSON.stringify(summary),
        onAudioChunk: (audio) => {
          if (!closed && clientWs.readyState === 1) {
            clientWs.send(JSON.stringify({ audio }));
          }
        },
        onInputTranscript: (inputTranscript) => {
          if (!closed && clientWs.readyState === 1) {
            clientWs.send(JSON.stringify({ inputTranscript }));
          }
        },
        onOutputTranscript: (outputTranscript) => {
          if (!closed && clientWs.readyState === 1) {
            clientWs.send(JSON.stringify({ outputTranscript }));
          }
        },
        onInterrupted: () => {
          if (!closed && clientWs.readyState === 1) {
            clientWs.send(JSON.stringify({ interrupted: true }));
          }
        },
        onError: (msg) => {
          if (!closed && clientWs.readyState === 1) {
            clientWs.send(JSON.stringify({ error: msg }));
          }
        },
        onClose: () => {
          if (!closed && clientWs.readyState === 1) {
            clientWs.send(JSON.stringify({ closed: true }));
            clientWs.close();
          }
        },
        onGetLiveSnapshot: getSnapshot,
      });

      if (clientWs.readyState === 1) {
        clientWs.send(JSON.stringify({ ready: true, voice: voiceName }));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to connect Gemini Live voice.';
      if (clientWs.readyState === 1) {
        clientWs.send(JSON.stringify({ error: msg }));
        clientWs.close();
      }
      return;
    }

    clientWs.on('message', (raw) => {
      if (!liveSession || closed) return;
      try {
        const msg = JSON.parse(raw.toString()) as { audio?: string; text?: string };
        if (typeof msg.audio === 'string' && msg.audio.length > 0) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (typeof msg.text === 'string' && msg.text.trim().length > 0) {
          liveSession.sendRealtimeInput({ text: msg.text.trim() });
        }
      } catch {
        // Ignore malformed frame
      }
    });

    clientWs.on('close', () => {
      closed = true;
      try {
        liveSession?.close();
      } catch {
        // Ignore close error
      }
    });
  });
}

// Start HTTP server only when executed directly as entrypoint
const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMainModule) {
  startServer().catch((err) => {
    console.error('Failed to start EcoNova server:', err);
    process.exit(1);
  });
}
