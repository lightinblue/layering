import { describe, expect, it } from 'vitest';

import {
  formatReminderTimeLabel,
  normalizeReminderPrefs,
} from '@/storage/reminder-prefs';

describe('normalizeReminderPrefs', () => {
  it('defaults missing / invalid values to 19:00', () => {
    expect(normalizeReminderPrefs(null)).toEqual({ hour: 19, minute: 0 });
    expect(normalizeReminderPrefs({})).toEqual({ hour: 19, minute: 0 });
    expect(normalizeReminderPrefs({ hour: 99, minute: -1 })).toEqual({
      hour: 19,
      minute: 0,
    });
  });

  it('accepts synced-prefs field names', () => {
    expect(
      normalizeReminderPrefs({ reminderHour: 8, reminderMinute: 5 }),
    ).toEqual({ hour: 8, minute: 5 });
  });
});

describe('formatReminderTimeLabel', () => {
  it('formats morning and afternoon in Korean', () => {
    expect(formatReminderTimeLabel(19, 0)).toBe('오후 7:00');
    expect(formatReminderTimeLabel(0, 5)).toBe('오전 12:05');
    expect(formatReminderTimeLabel(12, 30)).toBe('오후 12:30');
  });
});
