import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

import {
  DAILY_REMINDER_CHANNEL_ID,
  DAILY_REMINDER_COPY,
  DAILY_REMINDER_NOTIFICATION_ID,
} from '@/constants/reminder';
import type { ReminderPrefs } from '@/storage/reminder-prefs';

export type ReminderPermissionStatus =
  | 'granted'
  | 'denied'
  | 'undetermined'
  | 'unavailable';

let handlerReady = false;

/** Present banners while the app is foregrounded (local daily ping). */
export function ensureReminderNotificationHandler(): void {
  if (handlerReady) return;
  if (Platform.OS === 'web') return;
  handlerReady = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  // Numeric DEFAULT (5) — avoids lint/namespace issues with enum re-exports.
  await Notifications.setNotificationChannelAsync(DAILY_REMINDER_CHANNEL_ID, {
    name: '매일 복습 알림',
    importance: 5,
    vibrationPattern: [0, 180],
  });
}

function mapPermission(
  status: Notifications.PermissionStatus,
): ReminderPermissionStatus {
  if (status === 'granted') return 'granted';
  if (status === 'denied') return 'denied';
  return 'undetermined';
}

export async function getReminderPermissionStatus(): Promise<ReminderPermissionStatus> {
  if (Platform.OS === 'web') return 'unavailable';
  try {
    const current = await Notifications.getPermissionsAsync();
    return mapPermission(current.status);
  } catch {
    return 'unavailable';
  }
}

/**
 * Request alert/sound permission (no badge). Returns final status.
 * No-ops on web / when already decided.
 */
export async function requestReminderPermission(): Promise<ReminderPermissionStatus> {
  if (Platform.OS === 'web') return 'unavailable';
  try {
    const existing = await Notifications.getPermissionsAsync();
    if (existing.status === 'granted') return 'granted';
    if (existing.status === 'denied' && existing.canAskAgain === false) {
      return 'denied';
    }
    const next = await Notifications.requestPermissionsAsync({
      ios: {
        allowAlert: true,
        allowBadge: false,
        allowSound: true,
      },
    });
    return mapPermission(next.status);
  } catch {
    return 'unavailable';
  }
}

/** Cancel the stable daily reminder id (safe if none scheduled). */
export async function cancelDailyReminder(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await Notifications.cancelScheduledNotificationAsync(
      DAILY_REMINDER_NOTIFICATION_ID,
    );
  } catch {
    // Missing id / Expo Go stub — ignore.
  }
}

/**
 * Replace the daily local notification for `prefs` when enabled + granted.
 * Cancels when disabled or permission denied (time prefs stay in storage).
 */
export async function syncDailyReminderSchedule(
  prefs: ReminderPrefs,
  permission: ReminderPermissionStatus = 'granted',
): Promise<void> {
  if (Platform.OS === 'web') return;
  ensureReminderNotificationHandler();
  await cancelDailyReminder();
  if (!prefs.enabled || permission !== 'granted') return;

  await ensureAndroidChannel();
  await Notifications.scheduleNotificationAsync({
    identifier: DAILY_REMINDER_NOTIFICATION_ID,
    content: {
      title: DAILY_REMINDER_COPY.title,
      body: DAILY_REMINDER_COPY.body,
      sound: true,
      ...(Platform.OS === 'android'
        ? { channelId: DAILY_REMINDER_CHANNEL_ID }
        : {}),
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour: prefs.hour,
      minute: prefs.minute,
      ...(Platform.OS === 'android'
        ? { channelId: DAILY_REMINDER_CHANNEL_ID }
        : {}),
    },
  });
}
