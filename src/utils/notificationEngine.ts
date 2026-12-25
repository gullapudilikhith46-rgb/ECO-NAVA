import type { FoodListing, GeoPoint } from '../types/econova.ts';
import type {
  AppNotification,
  NotificationApiAdapter,
  NotificationLocale,
  NotificationPreferences,
  NotificationPriority,
  NotificationType,
  NotifyInput,
} from '../types/notifications.ts';
import { BHIMAVARAM_CENTER, haversineDistanceKm } from './distance.ts';
import { FOOD_SAFETY_RULES } from './safetyAndPriority.ts';

export const NOTIFICATIONS_STORAGE_KEY = 'econova.notifications.v2';
export const NOTIFICATION_PREFS_STORAGE_KEY = 'econova.notificationPrefs.v2';
export const NOTIFICATION_COOLDOWN_STORAGE_KEY = 'econova.notificationCooldowns.v2';
export const MAX_STORED_NOTIFICATIONS = 150;
export const MAX_VISIBLE_TOASTS = 3;

export { BHIMAVARAM_CENTER, haversineDistanceKm };

export function createNotificationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `notif-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Pluggable localStorage persistence adapter.
 * Swap this implementation with a Flask/REST/WebSocket/FCM adapter without changing UI components.
 */
export function createLocalStorageNotificationAdapter(
  storageKey: string = NOTIFICATIONS_STORAGE_KEY
): NotificationApiAdapter {
  return {
    async loadNotifications(): Promise<AppNotification[]> {
      if (typeof window === 'undefined') return [];
      try {
        const raw = window.localStorage.getItem(storageKey);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(
          (item): item is AppNotification =>
            Boolean(item && typeof item.id === 'string' && typeof item.title === 'string')
        );
      } catch {
        return [];
      }
    },
    async saveNotifications(items: AppNotification[]): Promise<void> {
      if (typeof window === 'undefined') return;
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(items.slice(0, MAX_STORED_NOTIFICATIONS)));
      } catch {
        // Ignore storage quota errors gracefully
      }
    },
  };
}

/**
 * Pluggable REST/Flask API adapter template.
 * Pass to <NotificationProvider adapter={createRestNotificationAdapter('/api/notifications')}>
 * when connecting to a backend service (Flask, Express, Web Push, or FCM).
 */
export function createRestNotificationAdapter(
  baseUrl: string,
  getHeaders?: () => Record<string, string>
): NotificationApiAdapter {
  const endpoint = baseUrl.replace(/\/+$/, '');
  const buildHeaders = (): Record<string, string> => ({
    'Content-Type': 'application/json',
    ...(getHeaders ? getHeaders() : {}),
  });

  return {
    async loadNotifications(): Promise<AppNotification[]> {
      const res = await fetch(endpoint, { headers: buildHeaders(), credentials: 'include' });
      if (!res.ok) return [];
      const data = await res.json();
      const list = Array.isArray(data) ? data : Array.isArray(data?.notifications) ? data.notifications : [];
      return list.filter(
        (item: unknown): item is AppNotification =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof (item as AppNotification).id === 'string' &&
              typeof (item as AppNotification).title === 'string'
          )
      );
    },
    async saveNotifications(items: AppNotification[]): Promise<void> {
      await fetch(`${endpoint}/sync`, {
        method: 'PUT',
        headers: buildHeaders(),
        credentials: 'include',
        body: JSON.stringify({ notifications: items.slice(0, MAX_STORED_NOTIFICATIONS) }),
      });
    },
    async markAsRead(id: string): Promise<void> {
      await fetch(`${endpoint}/${encodeURIComponent(id)}/read`, {
        method: 'PATCH',
        headers: buildHeaders(),
        credentials: 'include',
      });
    },
    async markAllAsRead(): Promise<void> {
      await fetch(`${endpoint}/read-all`, {
        method: 'PATCH',
        headers: buildHeaders(),
        credentials: 'include',
      });
    },
    async dismiss(id: string): Promise<void> {
      await fetch(`${endpoint}/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: buildHeaders(),
        credentials: 'include',
      });
    },
    async clearAll(): Promise<void> {
      await fetch(endpoint, {
        method: 'DELETE',
        headers: buildHeaders(),
        credentials: 'include',
      });
    },
  };
}

/**
 * Deduplication key combines listingId (if present) + event type.
 */
export function buildNotificationDedupKey(input: Pick<NotifyInput, 'type' | 'metadata' | 'title'>): string {
  const listingId = input.metadata?.listingId?.trim();
  if (listingId) {
    return `${listingId}::${input.type}`;
  }
  return `global::${input.type}::${input.title.trim().toLowerCase().slice(0, 48)}`;
}

/**
 * Returns true if the alert is allowed to fire (not deduplicated & outside cooldown window).
 */
export function canDispatchNotification(
  existing: AppNotification[],
  cooldownMap: Record<string, number>,
  input: NotifyInput,
  defaultCooldownMinutes: number,
  nowMs: number = Date.now()
): { allowed: boolean; reason?: 'duplicate' | 'cooldown'; dedupKey: string } {
  const dedupKey = buildNotificationDedupKey(input);
  if (input.bypassCooldown) {
    return { allowed: true, dedupKey };
  }

  // Exact listingId + type deduplication for active unread alerts
  if (input.metadata?.listingId) {
    const duplicateExists = existing.some(
      (n) =>
        n.metadata?.listingId === input.metadata?.listingId &&
        n.type === input.type &&
        (!n.read || (input.metadata?.remainingMinutes === undefined && n.metadata?.status === input.metadata?.status))
    );
    if (duplicateExists) {
      return { allowed: false, reason: 'duplicate', dedupKey };
    }
  }

  const cooldownMs = input.cooldownMs ?? Math.max(0, defaultCooldownMinutes) * 60_000;
  const lastSentAt = cooldownMap[dedupKey];
  if (typeof lastSentAt === 'number' && cooldownMs > 0 && nowMs - lastSentAt < cooldownMs) {
    return { allowed: false, reason: 'cooldown', dedupKey };
  }

  return { allowed: true, dedupKey };
}

export function buildNotificationFromInput(input: NotifyInput, nowMs: number = Date.now()): AppNotification {
  const priority: NotificationPriority =
    input.priority ??
    (input.type === 'urgent_rescue'
      ? 'high'
      : input.type === 'expiry_warning'
      ? 'high'
      : input.type === 'biogas_route'
      ? 'high'
      : input.type === 'pickup_status'
      ? 'medium'
      : 'low');

  return {
    id: input.id ?? createNotificationId(),
    title: input.title.trim(),
    message: input.message.trim(),
    type: input.type,
    priority,
    read: false,
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: input.expiresAt,
    actionUrl: input.actionUrl,
    metadata: input.metadata,
  };
}

/**
 * Formats an ISO timestamp into a concise relative string ("Just now", "2m ago", "3h ago").
 */
export function formatRelativeTime(isoString: string, locale: NotificationLocale = 'en', nowMs: number = Date.now()): string {
  const ts = Date.parse(isoString);
  if (Number.isNaN(ts)) return locale === 'te' ? 'ఇప్పుడే' : 'Just now';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 45) return locale === 'te' ? 'ఇప్పుడే' : 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return locale === 'te' ? `${diffMin}ని క్రితం` : `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return locale === 'te' ? `${diffHr}గం క్రితం` : `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return locale === 'te' ? `${diffDays}రో క్రితం` : `${diffDays}d ago`;
}

/**
 * Evaluates a newly posted food listing using category safe storage duration and Haversine radius.
 */
export function evaluateNewListingNotification(
  listing: FoodListing,
  referenceCoords: GeoPoint,
  prefs: NotificationPreferences,
  nowMs: number = Date.now()
): NotifyInput | null {
  const coords = listing.coords ?? BHIMAVARAM_CENTER;
  const distanceKm = haversineDistanceKm(referenceCoords, coords);
  if (prefs.radiusAlerts && distanceKm > prefs.radiusKm) {
    return null;
  }

  const rule = FOOD_SAFETY_RULES[listing.category];
  const remainingMinutes = Math.max(0, Math.round((listing.expiresAtMs - nowMs) / 60_000));
  const safeHours = rule?.maxSafeHours ?? listing.maxSafeHours;
  const isUrgent = remainingMinutes <= 120 || listing.preparedHoursAgo >= safeHours * 0.65;

  const isTe = prefs.language === 'te';
  const title = isUrgent
    ? isTe
      ? `అత్యవసర ఆహార రెస్క్యూ: ${listing.title}`
      : `Urgent Rescue: ${listing.title}`
    : isTe
    ? `కొత్త ఆహార లిస్టింగ్: ${listing.title}`
    : `New Surplus Listing: ${listing.title}`;

  const message = isTe
    ? `${listing.donorName} నుండి ${listing.estimatedMeals} భోజనాలు (${distanceKm.toFixed(1)} km). సురక్షిత సమయం: ${remainingMinutes} నిమిషాలు.`
    : `${listing.estimatedMeals} meals from ${listing.donorName} (${distanceKm.toFixed(1)} km away). Safe window: ${remainingMinutes} min remaining (${safeHours}h limit).`;

  return {
    title,
    message,
    type: isUrgent ? 'urgent_rescue' : 'pickup_status',
    priority: remainingMinutes <= 60 ? 'critical' : isUrgent ? 'high' : 'medium',
    expiresAt: new Date(listing.expiresAtMs).toISOString(),
    actionUrl: listing.trackingId
      ? `/tracking-map?trackingId=${encodeURIComponent(listing.trackingId)}`
      : `/food-donation?listingId=${encodeURIComponent(listing.id)}`,
    metadata: {
      listingId: listing.id,
      trackingId: listing.trackingId,
      distanceKm,
      category: listing.category,
      remainingMinutes,
      status: listing.status,
    },
  };
}

/**
 * Scans active listings for:
 * - Expiry warnings (< 60 min high, < 30 min critical)
 * - Unclaimed escalation -> wider radius alert or automatic "Route to Biogas" recommendation
 */
export function scanListingsForAlerts(
  listings: FoodListing[],
  referenceCoords: GeoPoint,
  prefs: NotificationPreferences,
  nowMs: number = Date.now()
): NotifyInput[] {
  const candidates: NotifyInput[] = [];
  const isTe = prefs.language === 'te';

  for (const listing of listings) {
    if (listing.status === 'Delivered' || listing.status === 'Picked Up') continue;

    const coords = listing.coords ?? BHIMAVARAM_CENTER;
    const distanceKm = haversineDistanceKm(referenceCoords, coords);
    const remainingMinutes = Math.round((listing.expiresAtMs - nowMs) / 60_000);
    const ageMinutes = Math.max(0, Math.round((nowMs - listing.createdAtMs) / 60_000));
    const isUnclaimed =
      listing.status === 'Listed' ||
      (typeof listing.remainingMeals === 'number' && listing.remainingMeals > 0);

    // 1. Expired -> Automatic Route to Biogas recommendation (fallback escalation)
    if (remainingMinutes <= 0) {
      candidates.push({
        title: isTe ? `బయోగ్యాస్ రూట్ సిఫార్సు: ${listing.title}` : `Route to Biogas: ${listing.title}`,
        message: isTe
          ? `${listing.donorName} వద్ద ఉన్న ఆహార సురక్షిత సమయం ముగిసింది. బయోగ్యాస్ కన్వర్షన్‌కు మళ్లించండి.`
          : `Safe storage window expired for ${listing.title} (${listing.estimatedMeals} meals). Route immediately to biogas recovery.`,
        type: 'biogas_route',
        priority: 'critical',
        actionUrl: `/waste-to-biogas?listingId=${encodeURIComponent(listing.id)}`,
        metadata: {
          listingId: listing.id,
          trackingId: listing.trackingId,
          distanceKm,
          category: listing.category,
          remainingMinutes: 0,
          escalated: true,
        },
      });
      continue;
    }

    // 2. Expiry warnings (< 30m critical, < 60m high)
    if (prefs.expiryWarnings && remainingMinutes <= 60) {
      if (prefs.radiusAlerts && distanceKm > prefs.radiusKm * 2 && !isUnclaimed) {
        continue;
      }
      const isCritical = remainingMinutes <= 30;
      candidates.push({
        title: isCritical
          ? isTe
            ? `30 నిమిషాల్లో ముగుస్తుంది: ${listing.title}`
            : `Expiring in ${remainingMinutes} min: ${listing.title}`
          : isTe
          ? `సమయం ముగింపు హెచ్చరిక: ${listing.title}`
          : `Expiry Warning (${remainingMinutes} min left): ${listing.title}`,
        message: isTe
          ? `${listing.neighborhood} లో ${listing.estimatedMeals} భోజనాలకు కేవలం ${remainingMinutes} నిమిషాలు మాత్రమే ఉన్నాయి.`
          : `${listing.estimatedMeals} meals at ${listing.donorName} (${distanceKm.toFixed(1)} km) have ${remainingMinutes} min left in the safe window.`,
        type: 'expiry_warning',
        priority: isCritical ? 'critical' : 'high',
        expiresAt: new Date(listing.expiresAtMs).toISOString(),
        actionUrl: listing.trackingId
          ? `/tracking-map?trackingId=${encodeURIComponent(listing.trackingId)}`
          : `/food-donation?listingId=${encodeURIComponent(listing.id)}`,
        metadata: {
          listingId: listing.id,
          trackingId: listing.trackingId,
          distanceKm,
          category: listing.category,
          remainingMinutes,
        },
      });
    }

    // 3. Fallback escalation: unclaimed past threshold -> escalate wider radius or biogas recommendation
    if (isUnclaimed && ageMinutes >= prefs.unclaimedEscalationMinutes && remainingMinutes <= 120) {
      const expandedRadiusKm = Math.min(25, Math.max(10, prefs.radiusKm * 2));
      candidates.push({
        title: isTe
          ? `విస్తృత పరిధి అలర్ట్ (${expandedRadiusKm} km): ${listing.title}`
          : `Escalated Rescue (${expandedRadiusKm} km): ${listing.title}`,
        message: isTe
          ? `${listing.title} ఇంకా క్లెయిమ్ కాలేదు (${ageMinutes} ని). ${expandedRadiusKm} km పరిధికి విస్తరించబడింది; త్వరలో బయోగ్యాస్‌కు మళ్లించండి.`
          : `Unclaimed for ${ageMinutes} min (${remainingMinutes} min left). Expanded alert radius to ${expandedRadiusKm} km; consider routing to biogas if unclaimed.`,
        type: remainingMinutes <= 45 ? 'biogas_route' : 'urgent_rescue',
        priority: remainingMinutes <= 45 ? 'critical' : 'high',
        actionUrl:
          remainingMinutes <= 45
            ? `/waste-to-biogas?listingId=${encodeURIComponent(listing.id)}`
            : `/food-donation?listingId=${encodeURIComponent(listing.id)}`,
        metadata: {
          listingId: listing.id,
          distanceKm,
          category: listing.category,
          remainingMinutes,
          escalated: true,
        },
      });
    }
  }

  return candidates;
}

/**
 * Plays a subtle non-intrusive ping sound using Web Audio API (no external audio assets required).
 */
export function playSubtleNotificationPing(priority: NotificationPriority = 'medium'): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = priority === 'critical' ? 'triangle' : 'sine';
    const baseFreq = priority === 'critical' ? 740 : priority === 'high' ? 620 : 520;
    osc.frequency.setValueAtTime(baseFreq, ctx.currentTime);
    if (priority === 'critical') {
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.11);
    }
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.06, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (priority === 'critical' ? 0.34 : 0.22));
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 500);
  } catch {
    // Ignore autoplay / audio context restrictions
  }
}

/**
 * Triggers subtle mobile vibration if supported by device.
 */
export function triggerVibrationCue(priority: NotificationPriority = 'medium'): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    if (priority === 'critical') {
      navigator.vibrate([120, 60, 120]);
    } else if (priority === 'high') {
      navigator.vibrate([80]);
    }
  } catch {
    // Ignore unsupported vibration API errors
  }
}
