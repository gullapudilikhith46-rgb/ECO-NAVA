import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { FoodListing, GeoPoint } from '../types/econova.ts';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  NOTIFICATION_I18N,
  type AppNotification,
  type NotificationApiAdapter,
  type NotificationDictionary,
  type NotificationPreferences,
  type NotifyInput,
} from '../types/notifications.ts';
import {
  BHIMAVARAM_CENTER,
  MAX_STORED_NOTIFICATIONS,
  MAX_VISIBLE_TOASTS,
  NOTIFICATION_COOLDOWN_STORAGE_KEY,
  NOTIFICATION_PREFS_STORAGE_KEY,
  buildNotificationFromInput,
  canDispatchNotification,
  createLocalStorageNotificationAdapter,
  playSubtleNotificationPing,
  scanListingsForAlerts,
  triggerVibrationCue,
} from '../utils/notificationEngine.ts';

export interface NotificationContextValue {
  notifications: AppNotification[];
  unreadCount: number;
  hasCriticalUnread: boolean;
  visibleToasts: AppNotification[];
  queuedToastCount: number;
  preferences: NotificationPreferences;
  browserPermission: NotificationPermission | 'unsupported';
  userLocation: GeoPoint;
  locationSource: 'default-bhimavaram' | 'gps';
  isDrawerOpen: boolean;
  isSettingsOpen: boolean;
  dict: NotificationDictionary;
  setDrawerOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  notify: (input: NotifyInput) => AppNotification | null;
  markAsRead: (id: string) => void;
  markAllAsRead: () => void;
  dismiss: (id: string) => void;
  clearAll: () => void;
  dismissToast: (id: string) => void;
  updatePreferences: (patch: Partial<NotificationPreferences>) => void;
  requestBrowserPermission: () => Promise<NotificationPermission | 'unsupported'>;
  requestUserLocation: () => Promise<boolean>;
  sendTestNotification: () => void;
  simulateNotification: (kind: 'urgent_rescue' | 'expiry_warning' | 'biogas_route') => void;
  scanListings: (listings: FoodListing[], nowMs?: number) => number;
  setMonitoredListings: (listings: FoodListing[]) => void;
  registerActionHandler: (handler: (actionUrl: string, notification: AppNotification) => void) => void;
  triggerAction: (notification: AppNotification) => void;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

function loadStoredPreferences(): NotificationPreferences {
  if (typeof window === 'undefined') return DEFAULT_NOTIFICATION_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(NOTIFICATION_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_NOTIFICATION_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<NotificationPreferences>;
    return {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      ...parsed,
      radiusKm:
        parsed.radiusKm === 2 || parsed.radiusKm === 5 || parsed.radiusKm === 10 || parsed.radiusKm === 25
          ? parsed.radiusKm
          : DEFAULT_NOTIFICATION_PREFERENCES.radiusKm,
      language: parsed.language === 'te' ? 'te' : 'en',
    };
  } catch {
    return DEFAULT_NOTIFICATION_PREFERENCES;
  }
}

function loadCooldownMap(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(NOTIFICATION_COOLDOWN_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function getBrowserPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.permission;
}

interface NotificationProviderProps {
  children: React.ReactNode;
  /** Optional custom adapter for Flask/REST/WebSocket/Firebase Cloud Messaging integration. */
  adapter?: NotificationApiAdapter;
}

export const NotificationProvider: React.FC<NotificationProviderProps> = ({ children, adapter }) => {
  const storageAdapter = useMemo(
    () => adapter ?? createLocalStorageNotificationAdapter(),
    [adapter]
  );

  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [toastQueue, setToastQueue] = useState<AppNotification[]>([]);
  const [preferences, setPreferences] = useState<NotificationPreferences>(loadStoredPreferences);
  const [browserPermission, setBrowserPermission] = useState<NotificationPermission | 'unsupported'>(
    getBrowserPermission
  );
  const [userLocation, setUserLocation] = useState<GeoPoint>(BHIMAVARAM_CENTER);
  const [locationSource, setLocationSource] = useState<'default-bhimavaram' | 'gps'>('default-bhimavaram');
  const [isDrawerOpen, setDrawerOpen] = useState(false);
  const [isSettingsOpen, setSettingsOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  const notificationsRef = useRef<AppNotification[]>([]);
  const cooldownRef = useRef<Record<string, number>>(loadCooldownMap());
  const prefsRef = useRef<NotificationPreferences>(preferences);
  const locationRef = useRef<GeoPoint>(userLocation);
  const monitoredListingsRef = useRef<FoodListing[]>([]);
  const actionHandlerRef = useRef<((actionUrl: string, notification: AppNotification) => void) | null>(null);

  useEffect(() => {
    notificationsRef.current = notifications;
  }, [notifications]);

  useEffect(() => {
    prefsRef.current = preferences;
  }, [preferences]);

  useEffect(() => {
    locationRef.current = userLocation;
  }, [userLocation]);

  // Initial load from pluggable adapter (localStorage by default)
  useEffect(() => {
    let active = true;
    void storageAdapter.loadNotifications().then((items) => {
      if (!active) return;
      setNotifications(items.slice(0, MAX_STORED_NOTIFICATIONS));
      notificationsRef.current = items.slice(0, MAX_STORED_NOTIFICATIONS);
      setHydrated(true);
    });
    return () => {
      active = false;
    };
  }, [storageAdapter]);

  // Persist notifications whenever updated after hydration
  useEffect(() => {
    if (!hydrated) return;
    void storageAdapter.saveNotifications(notifications);
  }, [hydrated, notifications, storageAdapter]);

  // Persist preferences
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(NOTIFICATION_PREFS_STORAGE_KEY, JSON.stringify(preferences));
    } catch {
      // Ignore quota errors
    }
  }, [preferences]);

  const persistCooldowns = useCallback(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        NOTIFICATION_COOLDOWN_STORAGE_KEY,
        JSON.stringify(cooldownRef.current)
      );
    } catch {
      // Ignore quota errors
    }
  }, []);

  const dispatchBrowserPush = useCallback((notification: AppNotification) => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (window.Notification.permission !== 'granted') return;
    if (!prefsRef.current.browserPush) return;

    try {
      const n = new window.Notification(notification.title, {
        body: notification.message,
        tag: notification.metadata?.listingId
          ? `${notification.metadata.listingId}-${notification.type}`
          : notification.id,
        requireInteraction: notification.priority === 'critical',
      });
      n.onclick = () => {
        window.focus();
        if (notification.actionUrl && actionHandlerRef.current) {
          actionHandlerRef.current(notification.actionUrl, notification);
        }
        n.close();
      };
    } catch {
      // Gracefully ignore restricted Notification API contexts (e.g., certain mobile WebViews)
    }
  }, []);

  const notify = useCallback(
    (input: NotifyInput): AppNotification | null => {
      const nowMs = Date.now();
      const check = canDispatchNotification(
        notificationsRef.current,
        cooldownRef.current,
        input,
        prefsRef.current.cooldownMinutes,
        nowMs
      );
      if (!check.allowed) {
        return null;
      }

      const created = buildNotificationFromInput(input, nowMs);
      cooldownRef.current[check.dedupKey] = nowMs;
      persistCooldowns();

      setNotifications((prev) => {
        const next = [created, ...prev].slice(0, MAX_STORED_NOTIFICATIONS);
        notificationsRef.current = next;
        return next;
      });

      if (prefsRef.current.inAppToasts) {
        setToastQueue((prev) => [...prev, created]);
      }

      if (prefsRef.current.soundEnabled) {
        playSubtleNotificationPing(created.priority);
      }

      if (prefsRef.current.vibrationEnabled) {
        triggerVibrationCue(created.priority);
      }

      dispatchBrowserPush(created);
      return created;
    },
    [dispatchBrowserPush, persistCooldowns]
  );

  const markAsRead = useCallback(
    (id: string) => {
      setNotifications((prev) =>
        prev.map((item) => (item.id === id ? { ...item, read: true } : item))
      );
      void storageAdapter.markAsRead?.(id)?.catch(() => {});
    },
    [storageAdapter]
  );

  const markAllAsRead = useCallback(() => {
    setNotifications((prev) => prev.map((item) => (item.read ? item : { ...item, read: true })));
    void storageAdapter.markAllAsRead?.()?.catch(() => {});
  }, [storageAdapter]);

  const dismiss = useCallback(
    (id: string) => {
      setNotifications((prev) => prev.filter((item) => item.id !== id));
      setToastQueue((prev) => prev.filter((item) => item.id !== id));
      void storageAdapter.dismiss?.(id)?.catch(() => {});
    },
    [storageAdapter]
  );

  const clearAll = useCallback(() => {
    setNotifications([]);
    setToastQueue([]);
    notificationsRef.current = [];
    void storageAdapter.clearAll?.()?.catch(() => {});
  }, [storageAdapter]);

  const dismissToast = useCallback((id: string) => {
    setToastQueue((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const updatePreferences = useCallback((patch: Partial<NotificationPreferences>) => {
    setPreferences((prev) => ({ ...prev, ...patch }));
  }, []);

  // Only invoked on explicit user click — never called on page load
  const requestBrowserPermission = useCallback(async (): Promise<NotificationPermission | 'unsupported'> => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setBrowserPermission('unsupported');
      return 'unsupported';
    }
    try {
      const result = await window.Notification.requestPermission();
      setBrowserPermission(result);
      if (result === 'granted') {
        setPreferences((prev) => ({ ...prev, browserPush: true }));
      }
      return result;
    } catch {
      const current = getBrowserPermission();
      setBrowserPermission(current);
      return current;
    }
  }, []);

  const requestUserLocation = useCallback(async (): Promise<boolean> => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return false;
    }
    return new Promise<boolean>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setUserLocation({
            lat: Number(pos.coords.latitude.toFixed(6)),
            lng: Number(pos.coords.longitude.toFixed(6)),
          });
          setLocationSource('gps');
          resolve(true);
        },
        () => resolve(false),
        { timeout: 8000, maximumAge: 60_000 }
      );
    });
  }, []);

  const registerActionHandler = useCallback(
    (handler: (actionUrl: string, notification: AppNotification) => void) => {
      actionHandlerRef.current = handler;
    },
    []
  );

  const triggerAction = useCallback(
    (notification: AppNotification) => {
      markAsRead(notification.id);
      setToastQueue((prev) => prev.filter((t) => t.id !== notification.id));
      setDrawerOpen(false);
      if (notification.actionUrl) {
        if (actionHandlerRef.current) {
          actionHandlerRef.current(notification.actionUrl, notification);
        } else if (typeof window !== 'undefined') {
          window.history.pushState({}, '', notification.actionUrl);
        }
      }
    },
    [markAsRead]
  );

  const scanListings = useCallback(
    (listings: FoodListing[], nowMs: number = Date.now()): number => {
      const candidates = scanListingsForAlerts(listings, locationRef.current, prefsRef.current, nowMs);
      let createdCount = 0;
      for (const candidate of candidates) {
        const res = notify(candidate);
        if (res) createdCount += 1;
      }
      return createdCount;
    },
    [notify]
  );

  const setMonitoredListings = useCallback((listings: FoodListing[]) => {
    monitoredListingsRef.current = listings;
  }, []);

  // Lightweight initial scan (1.5s) + 60-second background expiry & escalation scanner
  useEffect(() => {
    const initialTimerId = window.setTimeout(() => {
      if (monitoredListingsRef.current.length > 0) {
        scanListings(monitoredListingsRef.current, Date.now());
      }
    }, 1500);
    const intervalId = window.setInterval(() => {
      if (monitoredListingsRef.current.length > 0) {
        scanListings(monitoredListingsRef.current, Date.now());
      }
    }, 60_000);
    return () => {
      window.clearTimeout(initialTimerId);
      window.clearInterval(intervalId);
    };
  }, [scanListings]);

  const simulateNotification = useCallback(
    (kind: 'urgent_rescue' | 'expiry_warning' | 'biogas_route') => {
      const isTe = prefsRef.current.language === 'te';
      if (kind === 'urgent_rescue') {
        notify({
          title: isTe ? 'అత్యవసర ఆహార రెస్క్యూ (డెమో)' : 'Urgent Rescue Nearby (Demo)',
          message: isTe
            ? 'భీమవరం హోటల్ నుండి 45 భోజనాలు సిద్ధంగా ఉన్నాయి (1.8 km). వెంటనే పికప్ క్లెయిమ్ చేయండి.'
            : '45 freshly prepared meals available at Sri Sai Kitchen (1.8 km from Bhimavaram). Claim pickup now.',
          type: 'urgent_rescue',
          priority: 'critical',
          actionUrl: '/food-donation',
          metadata: { distanceKm: 1.8, category: 'cooked-meals', remainingMinutes: 55 },
          bypassCooldown: true,
        });
      } else if (kind === 'expiry_warning') {
        notify({
          title: isTe ? '28 నిమిషాల్లో సురక్షిత సమయం ముగింపు (డెమో)' : 'Expiry Warning: 28 min left (Demo)',
          message: isTe
            ? 'బేకరీ ప్యాక్‌ల సురక్షిత సమయం త్వరలో ముగుస్తుంది (3.2 km). వెంటనే పికప్ పంపండి.'
            : '30 baked meal packs near Balusumudi (3.2 km) have 28 min left in their safe window.',
          type: 'expiry_warning',
          priority: 'high',
          actionUrl: '/food-donation',
          metadata: { distanceKm: 3.2, category: 'baked-goods', remainingMinutes: 28 },
          bypassCooldown: true,
        });
      } else {
        notify({
          title: isTe ? 'బయోగ్యాస్ రూట్ సిఫార్సు (డెమో)' : 'Route to Biogas Recommended (Demo)',
          message: isTe
            ? 'క్లెయిమ్ కాని ఆహార బ్యాచ్‌ను గ్రీన్‌ఎనర్జీ బయోగ్యాస్ ప్లాంట్‌కు మళ్లించండి (4.6 km).'
            : 'Unclaimed surplus batch reached safe threshold. Recommend immediate routing to Bhimavaram Biogas Plant (4.6 km).',
          type: 'biogas_route',
          priority: 'high',
          actionUrl: '/waste-to-biogas',
          metadata: { distanceKm: 4.6, category: 'cooked-meals', escalated: true },
          bypassCooldown: true,
        });
      }
    },
    [notify]
  );

  const sendTestNotification = useCallback(() => {
    const isTe = prefsRef.current.language === 'te';
    notify({
      title: isTe ? 'EcoNova పరీక్ష నోటిఫికేషన్' : 'EcoNova Test Notification',
      message: isTe
        ? 'ఇన్-యాప్ టోస్ట్, బెల్ బ్యాడ్జ్ మరియు అనుమతించబడిన పుష్ అలర్ట్‌లు సరిగ్గా పనిచేస్తున్నాయి.'
        : 'Your in-app toasts, notification center, and permitted browser push alerts are working.',
      type: 'system',
      priority: 'medium',
      actionUrl: '/overview',
      bypassCooldown: true,
    });
  }, [notify]);

  const unreadCount = useMemo(
    () => notifications.reduce((count, item) => count + (item.read ? 0 : 1), 0),
    [notifications]
  );

  const hasCriticalUnread = useMemo(
    () => notifications.some((item) => !item.read && item.priority === 'critical'),
    [notifications]
  );

  const visibleToasts = useMemo(() => toastQueue.slice(0, MAX_VISIBLE_TOASTS), [toastQueue]);
  const queuedToastCount = Math.max(0, toastQueue.length - MAX_VISIBLE_TOASTS);
  const dict = NOTIFICATION_I18N[preferences.language];

  const value = useMemo<NotificationContextValue>(
    () => ({
      notifications,
      unreadCount,
      hasCriticalUnread,
      visibleToasts,
      queuedToastCount,
      preferences,
      browserPermission,
      userLocation,
      locationSource,
      isDrawerOpen,
      isSettingsOpen,
      dict,
      setDrawerOpen,
      setSettingsOpen,
      notify,
      markAsRead,
      markAllAsRead,
      dismiss,
      clearAll,
      dismissToast,
      updatePreferences,
      requestBrowserPermission,
      requestUserLocation,
      sendTestNotification,
      simulateNotification,
      scanListings,
      setMonitoredListings,
      registerActionHandler,
      triggerAction,
    }),
    [
      notifications,
      unreadCount,
      hasCriticalUnread,
      visibleToasts,
      queuedToastCount,
      preferences,
      browserPermission,
      userLocation,
      locationSource,
      isDrawerOpen,
      isSettingsOpen,
      dict,
      notify,
      markAsRead,
      markAllAsRead,
      dismiss,
      clearAll,
      dismissToast,
      updatePreferences,
      requestBrowserPermission,
      requestUserLocation,
      sendTestNotification,
      simulateNotification,
      scanListings,
      setMonitoredListings,
      registerActionHandler,
      triggerAction,
    ]
  );

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
};

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error('useNotifications must be used within a NotificationProvider');
  }
  return ctx;
}
