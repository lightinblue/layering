/**
 * Daily local reminder — copy + defaults.
 * Title/body are product-facing (해요체); edit here or via Settings later.
 */

/** Default local wall-clock time (19:00). */
export const DEFAULT_REMINDER_HOUR = 19;
export const DEFAULT_REMINDER_MINUTE = 0;

/** Stable id so we cancel/replace one daily schedule. */
export const DAILY_REMINDER_NOTIFICATION_ID = 'poogae-daily-review';

/** Android channel for the evening reminder. */
export const DAILY_REMINDER_CHANNEL_ID = 'daily-review';

/**
 * Notification copy (해요체, no mid-dots).
 * Listed in the PR description for Y to edit.
 */
export const DAILY_REMINDER_COPY = {
  title: '복습할 시간이에요',
  body: '포개에서 오늘 할 복습을 확인해 보세요!',
} as const;
