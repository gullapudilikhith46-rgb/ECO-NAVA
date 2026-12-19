import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  DistanceNotification,
  DistanceRadiusKm,
  FoodListing,
  GeoPoint,
  NotificationPreferences,
  TrackingItem,
} from '../types/econova.ts';
import { formatDistance, haversineDistanceKm } from '../utils/distance.ts';

const PREFS_KEY = 'econova_notif_prefs_v1';
const ITEMS_KEY = 'econova_notif_items_v1';
const DEDUP_KEY = 'econova_notif_dedup_v1';

const DEFAULT_PREFS: NotificationPreferences = {
  radiusKm: 2,
  soundEnabled: false,
  browserAlertsEnabled: false,
  quietHoursEnabled: false,
  quietStartHour: 22,
  quietEndHour: 7,
};

const THRESHOLD_LADDER: DistanceRadiusKm[] = [0.2, 0.5, 2, 5];

function safeReadJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, val: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Ignore storage quota errors
  }
}

function isWithinQuietHours(prefs: NotificationPreferences): boolean {
  if (!prefs.quietHoursEnabled) return false;
  const hour = new Date().getHours();
  if (prefs.quietStartHour <= prefs.quietEndHour) {
    return hour >= prefs.quietStartHour && hour < prefs.quietEndHour;
  }
  return hour >= prefs.quietStartHour || hour < prefs.quietEndHour;
}

function playGentleChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
  } catch {
    // Ignore audio context autoplay blocks
  }
}

export function useDistanceNotifications(params: {
  trackingItems: TrackingItem[];
  listings: FoodListing[];
  referenceCoords: GeoPoint;
  liveTrackingCoords: Record<string, GeoPoint>;
  nowMs: number;
}) {
  const { trackingItems, listings, referenceCoords, liveTrackingCoords, nowMs } = params;

  const [preferences, setPreferences] = useState<NotificationPreferences>(() =>
    safeReadJson<NotificationPreferences>(PREFS_KEY, DEFAULT_PREFS)
  );
  const [notifications, setNotifications] = useState<DistanceNotification[]>(() =>
    safeReadJson<DistanceNotification[]>(ITEMS_KEY, [])
  );
  const dedupRef = useRef<Record<string, number>>(
    safeReadJson<Record<string, number>>(DEDUP_KEY, {})
  );

  const [browserPermission, setBrowserPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return window.Notification.permission;
  });

  useEffect(() => {
    safeWriteJson(PREFS_KEY, preferences);
  }, [preferences]);

  useEffect(() => {
    safeWriteJson(ITEMS_KEY, notifications);
  }, [notifications]);

  const requestBrowserPermission = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setBrowserPermission('unsupported');
      return;
    }
    try {
      const perm = await window.Notification.requestPermission();
      setBrowserPermission(perm);
      if (perm === 'granted') {
        setPreferences((p) => ({ ...p, browserAlertsEnabled: true }));
      }
    } catch {
      setBrowserPermission('denied');
    }
  }, []);

  // Evaluate geofence thresholds and urgent pickup proximity rules
  useEffect(() => {
    const cooldownMs = 5 * 60 * 1000;
    const activeThresholds = THRESHOLD_LADDER.filter((t) => t <= preferences.radiusKm);
    const createdAlerts: DistanceNotification[] = [];

    for (const item of trackingItems) {
      if (
        item.status === 'Completed / Delivered' ||
        item.status === 'Cancelled / Rerouted'
      ) {
        continue;
      }

      const driverPos = liveTrackingCoords[item.trackingId] ?? item.currentCoords;
      const targetPos =
        item.status === 'In Transit / Picked Up' ? item.destCoords : item.originCoords;

      // Check both driver-to-stop distance (for live transit) and user-to-pickup distance
      const distToStop = haversineDistanceKm(driverPos, targetPos);
      const distFromUser = haversineDistanceKm(referenceCoords, item.originCoords);
      const effectiveDist =
        item.status === 'In Transit / Picked Up'
          ? Math.min(distToStop, distFromUser)
          : distFromUser;

      // Find tightest crossed threshold
      const matchedThreshold = activeThresholds.find((t) => effectiveDist <= t);
      if (matchedThreshold !== undefined) {
        const dedupKey = `${item.trackingId}:dist:${matchedThreshold}`;
        const lastFired = dedupRef.current[dedupKey] ?? 0;

        if (nowMs - lastFired > cooldownMs) {
          dedupRef.current[dedupKey] = nowMs;
          const isArrived = matchedThreshold <= 0.2;
          const isNear = matchedThreshold <= 0.5;
          createdAlerts.push({
            id: `notif-${item.trackingId}-${matchedThreshold}-${nowMs}`,
            trackingId: item.trackingId,
            linkedEntityId: item.linkedEntityId,
            pathway: item.pathway,
            title: isArrived
              ? `Arrived within 200 m · ${item.trackingId}`
              : isNear
              ? `500 m Arrival Approach · ${item.trackingId}`
              : `Within ${matchedThreshold} km · ${item.trackingId}`,
            message: `${item.title} (${formatDistance(effectiveDist)} from ${
              item.status === 'In Transit / Picked Up'
                ? item.destinationName
                : item.donorOrGenerator
            }).`,
            distanceKm: effectiveDist,
            thresholdKm: matchedThreshold,
            severity: isArrived ? 'arrived' : isNear ? 'proximity' : 'info',
            createdAt: new Date(nowMs).toISOString(),
            read: false,
            dismissed: false,
            coords: targetPos,
          });
        }
      }

      // Smart time-plus-distance urgency reminder for Pathway 1 food items < 95 mins left
      if (item.pathway === 'Food Donation') {
        const linkedListing = listings.find((l) => l.id === item.linkedEntityId);
        if (linkedListing && linkedListing.status !== 'Delivered') {
          const minsLeft = (linkedListing.expiresAtMs - nowMs) / 60000;
          if (minsLeft > 0 && minsLeft <= 95 && distFromUser <= 5) {
            const urgentKey = `${item.trackingId}:urgent-window`;
            const lastUrgent = dedupRef.current[urgentKey] ?? 0;
            if (nowMs - lastUrgent > 15 * 60 * 1000) {
              dedupRef.current[urgentKey] = nowMs;
              createdAlerts.push({
                id: `notif-urg-${item.trackingId}-${nowMs}`,
                trackingId: item.trackingId,
                linkedEntityId: item.linkedEntityId,
                pathway: item.pathway,
                title: `Urgent Time + Distance Alert · ${item.trackingId}`,
                message: `${Math.round(minsLeft)} min safe window left and ${formatDistance(
                  distFromUser
                )} away at ${item.donorOrGenerator}. Dispatch or reroute soon.`,
                distanceKm: distFromUser,
                thresholdKm: preferences.radiusKm,
                severity: 'urgent',
                createdAt: new Date(nowMs).toISOString(),
                read: false,
                dismissed: false,
                coords: item.originCoords,
              });
            }
          }
        }
      }
    }

    if (createdAlerts.length > 0) {
      safeWriteJson(DEDUP_KEY, dedupRef.current);
      setNotifications((prev) => [...createdAlerts, ...prev].slice(0, 40));

      if (!isWithinQuietHours(preferences)) {
        if (preferences.soundEnabled) {
          playGentleChime();
        }
        if (
          preferences.browserAlertsEnabled &&
          typeof window !== 'undefined' &&
          'Notification' in window &&
          window.Notification.permission === 'granted'
        ) {
          const top = createdAlerts[0];
          try {
            new window.Notification(top.title, { body: top.message });
          } catch {
            // Ignore browser notification errors
          }
        }
      }
    }
  }, [trackingItems, listings, referenceCoords, liveTrackingCoords, nowMs, preferences]);

  const visibleNotifications = useMemo(
    () =>
      notifications.filter(
        (n) => !n.dismissed && (!n.snoozedUntilMs || n.snoozedUntilMs <= nowMs)
      ),
    [notifications, nowMs]
  );

  const unreadCount = useMemo(
    () => visibleNotifications.filter((n) => !n.read).length,
    [visibleNotifications]
  );

  const markAsRead = useCallback((id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  }, []);

  const markAllRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  const dismissAlert = useCallback((id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, dismissed: true } : n)));
  }, []);

  const snoozeAlert = useCallback((id: string, minutes = 15) => {
    const until = Date.now() + minutes * 60 * 1000;
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, snoozedUntilMs: until, read: true } : n))
    );
  }, []);

  const resetDemoAlerts = useCallback(() => {
    dedupRef.current = {};
    safeWriteJson(DEDUP_KEY, {});
    setNotifications([]);
  }, []);

  const updatePreferences = useCallback(
    (patch: Partial<NotificationPreferences>) => {
      setPreferences((prev) => ({ ...prev, ...patch }));
    },
    []
  );

  return {
    notifications: visibleNotifications,
    unreadCount,
    preferences,
    browserPermission,
    updatePreferences,
    requestBrowserPermission,
    markAsRead,
    markAllRead,
    dismissAlert,
    snoozeAlert,
    resetDemoAlerts,
  };
}
