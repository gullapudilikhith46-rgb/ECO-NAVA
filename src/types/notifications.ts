export type NotificationType =
  | 'urgent_rescue'
  | 'expiry_warning'
  | 'biogas_route'
  | 'pickup_status'
  | 'system';

export type NotificationPriority = 'low' | 'medium' | 'high' | 'critical';

export type NotificationFilterTab = 'all' | 'unread' | 'urgent' | 'updates';

export type NotificationLocale = 'en' | 'te';

export type AlertRadiusOptionKm = 2 | 5 | 10 | 25;

export interface NotificationMetadata {
  listingId?: string;
  trackingId?: string;
  distanceKm?: number;
  category?: string;
  escalated?: boolean;
  remainingMinutes?: number;
  status?: string;
}

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  type: NotificationType;
  priority: NotificationPriority;
  read: boolean;
  createdAt: string; // ISO timestamp
  expiresAt?: string; // ISO timestamp
  actionUrl?: string;
  metadata?: NotificationMetadata;
}

export interface NotifyInput {
  id?: string;
  title: string;
  message: string;
  type: NotificationType;
  priority?: NotificationPriority;
  expiresAt?: string;
  actionUrl?: string;
  metadata?: NotificationMetadata;
  /** Bypass deduplication and cooldown checks (e.g., manual test or explicit demo trigger). */
  bypassCooldown?: boolean;
  /** Cooldown override in milliseconds for this event. */
  cooldownMs?: number;
}

export interface NotificationPreferences {
  inAppToasts: boolean;
  browserPush: boolean;
  soundEnabled: boolean;
  vibrationEnabled: boolean;
  expiryWarnings: boolean;
  radiusAlerts: boolean;
  radiusKm: AlertRadiusOptionKm;
  language: NotificationLocale;
  /** Escalate unclaimed surplus listings to a wider radius / biogas route after this many minutes. */
  unclaimedEscalationMinutes: number;
  /** Cooldown window in minutes per listingId + event type before re-notifying. */
  cooldownMinutes: number;
}

export interface NotificationApiAdapter {
  loadNotifications(): Promise<AppNotification[]>;
  saveNotifications(items: AppNotification[]): Promise<void>;
  markAsRead?(id: string): Promise<void>;
  markAllAsRead?(): Promise<void>;
  dismiss?(id: string): Promise<void>;
  clearAll?(): Promise<void>;
}

export interface NotificationDictionary {
  bellLabel: string;
  drawerTitle: string;
  tabs: Record<NotificationFilterTab, string>;
  markRead: string;
  markAllRead: string;
  open: string;
  dismiss: string;
  clearAll: string;
  preferences: string;
  emptyTitle: string;
  emptyBody: string;
  demoHeading: string;
  simUrgent: string;
  simExpiry: string;
  simBiogas: string;
  permissionDefaultTitle: string;
  permissionDefaultBody: string;
  permissionEnableBtn: string;
  permissionGranted: string;
  permissionBlockedTitle: string;
  permissionBlockedBody: string;
  permissionUnsupported: string;
  settingsTitle: string;
  settingsSubtitle: string;
  toggleToasts: string;
  togglePush: string;
  toggleSound: string;
  toggleVibration: string;
  toggleExpiry: string;
  toggleRadius: string;
  radiusLabel: string;
  languageLabel: string;
  locationLabel: string;
  useMyLocation: string;
  sendTestBtn: string;
  testSentNotice: string;
  close: string;
  save: string;
  justNow: string;
}

export const NOTIFICATION_I18N: Record<NotificationLocale, NotificationDictionary> = {
  en: {
    bellLabel: 'Open notifications',
    drawerTitle: 'Notifications',
    tabs: {
      all: 'All',
      unread: 'Unread',
      urgent: 'Urgent',
      updates: 'Updates',
    },
    markRead: 'Mark read',
    markAllRead: 'Mark all read',
    open: 'Open',
    dismiss: 'Dismiss',
    clearAll: 'Clear All',
    preferences: 'Notification Preferences',
    emptyTitle: 'You are all caught up',
    emptyBody: 'No notifications match this filter right now. New rescue and pickup alerts will appear here.',
    demoHeading: 'Simulate Notification',
    simUrgent: 'Urgent Rescue',
    simExpiry: 'Expiry Warning',
    simBiogas: 'Biogas Route',
    permissionDefaultTitle: 'Enable browser alerts',
    permissionDefaultBody: 'Get desktop or mobile notifications for urgent nearby food rescues and expiring pickups.',
    permissionEnableBtn: 'Enable Alerts',
    permissionGranted: 'Browser push alerts are enabled.',
    permissionBlockedTitle: 'Browser alerts blocked',
    permissionBlockedBody: 'Open your browser site settings (lock icon in the address bar), set Notifications to Allow, then reload.',
    permissionUnsupported: 'Browser notifications are not supported on this device. In-app alerts remain active.',
    settingsTitle: 'Notification Preferences',
    settingsSubtitle: 'Control channels, distance radius, language, and alert cues for EcoNova / SaveBite Rescue AI.',
    toggleToasts: 'In-app toast alerts',
    togglePush: 'Browser push notifications',
    toggleSound: 'Sound alert ping',
    toggleVibration: 'Mobile vibration cues',
    toggleExpiry: 'Expiry warnings (< 60m & < 30m)',
    toggleRadius: 'Distance / radius alerts',
    radiusLabel: 'Alert Radius (Haversine from location)',
    languageLabel: 'Notification Language',
    locationLabel: 'Reference Location',
    useMyLocation: 'Use GPS',
    sendTestBtn: 'Send Test Notification',
    testSentNotice: 'Test alert sent to your notification center and active channels.',
    close: 'Close',
    save: 'Done',
    justNow: 'Just now',
  },
  te: {
    bellLabel: 'నోటిఫికేషన్లు తెరవండి',
    drawerTitle: 'నోటిఫికేషన్లు',
    tabs: {
      all: 'అన్నీ',
      unread: 'చదవనివి',
      urgent: 'అత్యవసరం',
      updates: 'అప్‌డేట్లు',
    },
    markRead: 'చదివినట్లు గుర్తుపెట్టు',
    markAllRead: 'అన్నీ చదివినట్లు గుర్తుపెట్టు',
    open: 'తెరవండి',
    dismiss: 'తొలగించు',
    clearAll: 'అన్నీ క్లియర్ చేయండి',
    preferences: 'నోటిఫికేషన్ సెట్టింగ్స్',
    emptyTitle: 'కొత్త అలర్ట్‌లు లేవు',
    emptyBody: 'ఈ ఫిల్టర్‌లో ప్రస్తుతం నోటిఫికేషన్లు లేవు. కొత్త రెస్క్యూ మరియు పికప్ అలర్ట్‌లు ఇక్కడ కనిపిస్తాయి.',
    demoHeading: 'నోటిఫికేషన్ పరీక్షించండి',
    simUrgent: 'అత్యవసర రెస్క్యూ',
    simExpiry: 'సమయం ముగింపు హెచ్చరిక',
    simBiogas: 'బయోగ్యాస్ రూట్',
    permissionDefaultTitle: 'బ్రౌజర్ అలర్ట్‌లను ఆన్ చేయండి',
    permissionDefaultBody: 'సమీప అత్యవసర ఆహార రెస్క్యూ మరియు పికప్ సమాచారం కోసం నోటిఫికేషన్లు పొందండి.',
    permissionEnableBtn: 'అలర్ట్‌లను ఆన్ చేయి',
    permissionGranted: 'బ్రౌజర్ పుష్ అలర్ట్‌లు ఆన్‌లో ఉన్నాయి.',
    permissionBlockedTitle: 'బ్రౌజర్ అలర్ట్‌లు బ్లాక్ చేయబడ్డాయి',
    permissionBlockedBody: 'అడ్రస్ బార్‌లోని లాక్ ఐకాన్ తెరిచి, Notifications ను Allow చేసి పేజీని రీలోడ్ చేయండి.',
    permissionUnsupported: 'ఈ పరికరంలో బ్రౌజర్ నోటిఫికేషన్లకు మద్దతు లేదు. ఇన్-యాప్ అలర్ట్‌లు పని చేస్తాయి.',
    settingsTitle: 'నోటిఫికేషన్ సెట్టింగ్స్',
    settingsSubtitle: 'EcoNova / SaveBite Rescue AI అలర్ట్ ఛానెల్స్, దూరం మరియు భాషను నిర్వహించండి.',
    toggleToasts: 'ఇన్-యాప్ టోస్ట్ అలర్ట్‌లు',
    togglePush: 'బ్రౌజర్ పుష్ నోటిఫికేషన్లు',
    toggleSound: 'శబ్ద సూచన (పింగ్)',
    toggleVibration: 'మొబైల్ వైబ్రేషన్',
    toggleExpiry: 'సమయం ముగింపు హెచ్చరికలు (< 60ని & < 30ని)',
    toggleRadius: 'దూరం ఆధారిత అలర్ట్‌లు',
    radiusLabel: 'అలర్ట్ పరిధి (హేవర్‌సైన్ దూరం)',
    languageLabel: 'నోటిఫికేషన్ భాష',
    locationLabel: 'సూచన ప్రదేశం',
    useMyLocation: 'GPS వాడు',
    sendTestBtn: 'పరీక్ష నోటిఫికేషన్ పంపు',
    testSentNotice: 'పరీక్ష అలర్ట్ మీ నోటిఫికేషన్ సెంటర్ మరియు యాక్టివ్ ఛానెల్స్‌కు పంపబడింది.',
    close: 'మూసివేయి',
    save: 'పూర్తి',
    justNow: 'ఇప్పుడే',
  },
};

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  inAppToasts: true,
  browserPush: true,
  soundEnabled: false,
  vibrationEnabled: true,
  expiryWarnings: true,
  radiusAlerts: true,
  radiusKm: 5,
  language: 'en',
  unclaimedEscalationMinutes: 45,
  cooldownMinutes: 10,
};
