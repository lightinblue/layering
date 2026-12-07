import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, Linking, Platform } from 'react-native';

import {
  DEFAULT_REMINDER_PREFS,
  loadReminderPrefs,
  saveReminderPrefs,
  type ReminderPrefs,
} from '@/storage/reminder-prefs';
import {
  pushSyncedPrefsToICloud,
  subscribeSyncedPrefs,
} from '@/storage/icloud-sync';
import {
  ensureReminderNotificationHandler,
  getReminderPermissionStatus,
  requestReminderPermission,
  syncDailyReminderSchedule,
  type ReminderPermissionStatus,
} from '@/utils/daily-reminder';

type ReminderPrefsContextValue = {
  prefs: ReminderPrefs;
  hour: number;
  minute: number;
  permissionStatus: ReminderPermissionStatus;
  hydrated: boolean;
  setReminderTime: (hour: number, minute: number) => Promise<void>;
  /** Ask OS if undetermined; refresh status + schedule. */
  promptPermissionIfNeeded: () => Promise<ReminderPermissionStatus>;
  refreshPermissionStatus: () => Promise<ReminderPermissionStatus>;
  openSystemNotificationSettings: () => void;
};

const ReminderPrefsContext = createContext<ReminderPrefsContextValue | null>(
  null,
);

export function ReminderPrefsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<ReminderPrefs>(DEFAULT_REMINDER_PREFS);
  const [permissionStatus, setPermissionStatus] =
    useState<ReminderPermissionStatus>('undetermined');
  const [hydrated, setHydrated] = useState(false);
  const prefsRef = useRef(prefs);
  const permissionRef = useRef(permissionStatus);

  useEffect(() => {
    prefsRef.current = prefs;
  }, [prefs]);

  useEffect(() => {
    permissionRef.current = permissionStatus;
  }, [permissionStatus]);

  const applySchedule = useCallback(
    async (next: ReminderPrefs, status: ReminderPermissionStatus) => {
      await syncDailyReminderSchedule(next, status);
    },
    [],
  );

  const refreshPermissionStatus = useCallback(async () => {
    const status = await getReminderPermissionStatus();
    setPermissionStatus(status);
    await applySchedule(prefsRef.current, status);
    return status;
  }, [applySchedule]);

  useEffect(() => {
    ensureReminderNotificationHandler();
    let cancelled = false;
    void (async () => {
      const stored = await loadReminderPrefs();
      const status = await getReminderPermissionStatus();
      if (cancelled) return;
      setPrefs(stored);
      setPermissionStatus(status);
      setHydrated(true);
      await applySchedule(stored, status);
    })();
    return () => {
      cancelled = true;
    };
  }, [applySchedule]);

  useEffect(() => {
    return subscribeSyncedPrefs((next) => {
      const remote: ReminderPrefs = {
        hour: next.reminderHour,
        minute: next.reminderMinute,
      };
      setPrefs(remote);
      void applySchedule(remote, permissionRef.current);
    });
  }, [applySchedule]);

  // Re-check when returning from system Settings (user may have toggled).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refreshPermissionStatus();
      }
    });
    return () => sub.remove();
  }, [refreshPermissionStatus]);

  const setReminderTime = useCallback(
    async (hour: number, minute: number) => {
      const next = { hour, minute };
      setPrefs(next);
      await saveReminderPrefs(next);
      void pushSyncedPrefsToICloud({
        reminderHour: hour,
        reminderMinute: minute,
      });
      let status = permissionStatus;
      if (status === 'undetermined') {
        status = await requestReminderPermission();
        setPermissionStatus(status);
      }
      await applySchedule(next, status);
    },
    [applySchedule, permissionStatus],
  );

  const promptPermissionIfNeeded = useCallback(async () => {
    let status = await getReminderPermissionStatus();
    if (status === 'undetermined') {
      status = await requestReminderPermission();
    }
    setPermissionStatus(status);
    await applySchedule(prefsRef.current, status);
    return status;
  }, [applySchedule]);

  const openSystemNotificationSettings = useCallback(() => {
    if (Platform.OS === 'ios') {
      void Linking.openURL('app-settings:');
      return;
    }
    void Linking.openSettings();
  }, []);

  const value = useMemo<ReminderPrefsContextValue>(
    () => ({
      prefs,
      hour: prefs.hour,
      minute: prefs.minute,
      permissionStatus,
      hydrated,
      setReminderTime,
      promptPermissionIfNeeded,
      refreshPermissionStatus,
      openSystemNotificationSettings,
    }),
    [
      prefs,
      permissionStatus,
      hydrated,
      setReminderTime,
      promptPermissionIfNeeded,
      refreshPermissionStatus,
      openSystemNotificationSettings,
    ],
  );

  return (
    <ReminderPrefsContext.Provider value={value}>
      {children}
    </ReminderPrefsContext.Provider>
  );
}

export function useReminderPrefs(): ReminderPrefsContextValue {
  const ctx = useContext(ReminderPrefsContext);
  if (!ctx) {
    throw new Error(
      'useReminderPrefs must be used within ReminderPrefsProvider',
    );
  }
  return ctx;
}
