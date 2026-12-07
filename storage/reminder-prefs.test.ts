import { describe, expect, it } from 'vitest';

import {
  formatReminderTimeLabel,
  normalizeReminderPrefs,
} from '@/storage/reminder-prefs';

describe('normalizeReminderPrefs', () => {
  it('defaults missing / invalid values to enabled 19:00', () => {
    expect(normalizeReminderPrefs(null)).toEqual({
      enabled: true,
      hour: 19,
      minute: 0,
    });
    expect(normalizeReminderPrefs({})).toEqual({
      enabled: true,
      hour: 19,
      minute: 0,
    });
    expect(normalizeReminderPrefs({ hour: 99, minute: -1 })).toEqual({
      enabled: true,
      hour: 19,
      minute: 0,
    });
  });

  it('accepts synced-prefs field names including off', () => {
    expect(
      normalizeReminderPrefs({
        reminderEnabled: false,
        reminderHour: 8,
        reminderMinute: 5,
      }),
    ).toEqual({ enabled: false, hour: 8, minute: 5 });
  });
});

describe('formatReminderTimeLabel', () => {
  it('formats morning and afternoon in Korean', () => {
    expect(formatReminderTimeLabel(19, 0)).toBe('오후 7:00');
    expect(formatReminderTimeLabel(0, 5)).toBe('오전 12:05');
    expect(formatReminderTimeLabel(12, 30)).toBe('오후 12:30');
  });
});
