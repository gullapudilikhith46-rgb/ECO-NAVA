import type { PendingOfflineAction } from '../types/econova.ts';

const QUEUE_KEY = 'econova_offline_queue_v1';

export function loadOfflineQueue(): PendingOfflineAction[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingOfflineAction[]) : [];
  } catch {
    return [];
  }
}

export function saveOfflineQueue(items: PendingOfflineAction[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(QUEUE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export function enqueueOfflineAction(
  kind: PendingOfflineAction['kind'],
  label: string,
  payload: Record<string, unknown>
): PendingOfflineAction[] {
  const current = loadOfflineQueue();
  const next: PendingOfflineAction[] = [
    ...current,
    {
      id: `off-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      kind,
      label,
      payload,
      createdAt: new Date().toISOString(),
    },
  ];
  saveOfflineQueue(next);
  return next;
}
