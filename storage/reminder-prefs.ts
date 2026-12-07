import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  DEFAULT_REMINDER_HOUR,
  DEFAULT_REMINDER_MINUTE,
} from '@/constants/reminder';
import { STORAGE_KEYS } from '@/storage/keys';

/**
 * Daily reminder wall-clock time + on/off (local).
 * Local AsyncStorage mirror; also synced via KVS `prefs`.
 */
export type ReminderPrefs = {
  /** When false, cancel local schedule but keep hour/minute. Default true. */
  enabled: boolean;
  hour: number;
  minute: number;
};

export const DEFAULT_REMINDER_PREFS: ReminderPrefs = {
  enabled: true,
  hour: DEFAULT_REMINDER_HOUR,
  minute: DEFAULT_REMINDER_MINUTE,
};

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const n = Math.trunc(value);
  if (n < min || n > max) return fallback;
  return n;
}

function parseEnabled(raw: unknown): boolean {
  if (typeof raw === 'boolean') return raw;
  return DEFAULT_REMINDER_PREFS.enabled;
}

export function normalizeReminderPrefs(raw: unknown): ReminderPrefs {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_REMINDER_PREFS };
  const obj = raw as Record<string, unknown>;
  return {
    enabled: parseEnabled(obj.enabled ?? obj.reminderEnabled),
    hour: clampInt(obj.hour ?? obj.reminderHour, 0, 23, DEFAULT_REMINDER_HOUR),
    minute: clampInt(
      obj.minute ?? obj.reminderMinute,
      0,
      59,
      DEFAULT_REMINDER_MINUTE,
    ),
  };
}

export async function loadReminderPrefs(): Promise<ReminderPrefs> {
  const raw = await AsyncStorage.getItem(STORAGE_KEYS.reminderPrefs);
  if (!raw) return { ...DEFAULT_REMINDER_PREFS };
  try {
    return normalizeReminderPrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_REMINDER_PREFS };
  }
}

export async function saveReminderPrefs(prefs: ReminderPrefs): Promise<void> {
  await AsyncStorage.setItem(
    STORAGE_KEYS.reminderPrefs,
    JSON.stringify(normalizeReminderPrefs(prefs)),
  );
}

/** `오후 7:00` / `오전 9:05` — settings row label. */
export function formatReminderTimeLabel(hour: number, minute: number): string {
  const period = hour < 12 ? '오전' : '오후';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  const mm = minute.toString().padStart(2, '0');
  return `${period} ${h12}:${mm}`;
}
