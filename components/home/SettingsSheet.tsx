import DateTimePicker, {
  type DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  LayoutChangeEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import {
  AddStudyForm,
  type SubjectAddResult,
  type SubjectOption,
} from '@/components/home/AddStudyForm';
import { fonts } from '@/constants/fonts';
import { durations, springs } from '@/constants/motion';
import { radii } from '@/constants/tokens';
import { APP_THEMES } from '@/constants/themes';
import { MAX_SUBJECTS } from '@/storage/app-data';
import { WEEKDAY_START_OPTIONS } from '@/storage/calendar-prefs';
import {
  formatReminderTimeLabel,
} from '@/storage/reminder-prefs';
import { useCalendarPrefs } from '@/theme/CalendarPrefsProvider';
import { useReminderPrefs } from '@/theme/ReminderPrefsProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { haptics } from '@/utils/haptics';

export type SettingsSheetProps = {
  /** Subject chips for add/delete/reorder (Settings only). */
  subjects?: SubjectOption[];
  onAddSubject?: (name: string, color: string) => SubjectAddResult | boolean;
  onRemoveSubject?: (name: string) => void;
  onReorderSubjects?: (orderedNames: string[]) => void;
  /** __DEV__ only: write rich screenshot AppData and refresh home. */
  onScreenshotSeed?: () => void | Promise<void>;
  /** __DEV__ only: restore empty `전공` seed. */
  onScreenshotReset?: () => void | Promise<void>;
};

/**
 * Settings body: subjects, daily reminder time, calendar week start + theme.
 * Appearance always follows the device system setting (no in-app toggle).
 * Screenshot helpers render only when `__DEV__` and handlers are passed.
 */
export function SettingsSheet({
  subjects,
  onAddSubject,
  onRemoveSubject,
  onReorderSubjects,
  onScreenshotSeed,
  onScreenshotReset,
}: SettingsSheetProps) {
  const { colors, themeId, setTheme } = useTheme();
  const { weekStartsOn, setWeekStartsOn } = useCalendarPrefs();
  const {
    enabled: reminderEnabled,
    hour,
    minute,
    permissionStatus,
    setReminderEnabled,
    setReminderTime,
    promptPermissionIfNeeded,
    openSystemNotificationSettings,
  } = useReminderPrefs();
  const [busy, setBusy] = useState<'seed' | 'reset' | null>(null);
  const [timePickerOpen, setTimePickerOpen] = useState(false);
  const showScreenshotTools =
    __DEV__ && onScreenshotSeed != null && onScreenshotReset != null;
  const showSubjects =
    subjects != null &&
    onAddSubject != null &&
    onRemoveSubject != null &&
    onReorderSubjects != null;

  // Contextual permission ask when Settings opens (only if reminder is on).
  useEffect(() => {
    void promptPermissionIfNeeded();
  }, [promptPermissionIfNeeded]);

  useEffect(() => {
    if (!reminderEnabled) setTimePickerOpen(false);
  }, [reminderEnabled]);

  const run = async (kind: 'seed' | 'reset') => {
    if (busy) return;
    setBusy(kind);
    try {
      haptics.themePick();
      if (kind === 'seed') await onScreenshotSeed?.();
      else await onScreenshotReset?.();
    } finally {
      setBusy(null);
    }
  };

  const reminderLabel = formatReminderTimeLabel(hour, minute);
  const permissionDenied = permissionStatus === 'denied';
  const permissionUnavailable = permissionStatus === 'unavailable';

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      bounces={false}
      style={styles.scroll}
      contentContainerStyle={styles.content}>
      <Text style={[styles.title, { color: colors.black }]}>설정</Text>

      {showSubjects ? (
        <View style={styles.subjectsBlock}>
          <AddStudyForm
            subjectsOnly
            subjects={subjects}
            onSave={() => {}}
            onAddSubject={onAddSubject}
            onRemoveSubject={onRemoveSubject}
            onReorderSubjects={onReorderSubjects}
            maxSubjects={MAX_SUBJECTS}
          />
        </View>
      ) : null}

      <View style={styles.field}>
        <View style={styles.reminderHeader}>
          <Text style={[styles.label, { color: colors.sectionLabel }]}>
            매일 알림
          </Text>
          <Switch
            accessibilityLabel="매일 알림"
            accessibilityState={{ checked: reminderEnabled }}
            value={reminderEnabled}
            onValueChange={(next) => {
              haptics.themePick();
              void setReminderEnabled(next);
            }}
            trackColor={{
              false: colors.mutedLight,
              true: colors.primary,
            }}
            thumbColor="#FFFFFF"
            ios_backgroundColor={colors.mutedLight}
          />
        </View>
        <ReminderTimeField
          label={reminderLabel}
          hour={hour}
          minute={minute}
          open={timePickerOpen}
          enabled={reminderEnabled}
          surface={colors.surface}
          ink={colors.black}
          muted={colors.muted}
          primary={colors.primary}
          denied={permissionDenied}
          unavailable={permissionUnavailable}
          onToggleOpen={() => {
            if (!reminderEnabled) return;
            haptics.themePick();
            setTimePickerOpen((v) => !v);
          }}
          onChangeTime={(nextHour, nextMinute) => {
            void setReminderTime(nextHour, nextMinute);
          }}
          onOpenSystemSettings={() => {
            haptics.themePick();
            openSystemNotificationSettings();
          }}
        />
      </View>

      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.sectionLabel }]}>
          복습 주기 설정
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: true }}
          accessibilityLabel="복습 주기 설정, 업데이트 예정이에요"
          disabled
          style={[
            styles.stubRow,
            { backgroundColor: colors.surface },
          ]}>
          <Text style={[styles.stubText, { color: colors.muted }]}>
            업데이트 예정이에요
          </Text>
        </Pressable>
      </View>

      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.sectionLabel }]}>
          시작 요일
        </Text>
        <SegmentedPicker
          options={WEEKDAY_START_OPTIONS}
          value={weekStartsOn}
          onChange={setWeekStartsOn}
          accessibilityGroupLabel="시작 요일"
          surface={colors.surface}
          primary={colors.primary}
          ink={colors.black}
        />
      </View>

      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.sectionLabel }]}>테마</Text>
        <View style={styles.swatchRow}>
          {APP_THEMES.map((theme) => (
            <ThemeSwatch
              key={theme.id}
              label={theme.label}
              fill={theme.swatch ?? theme.primary}
              chips={theme.chips}
              multicolor={theme.id === 'multicolor'}
              selected={theme.id === themeId}
              borderColor={colors.black}
              onPress={() => {
                if (theme.id === themeId) return;
                haptics.themePick();
                setTheme(theme.id);
              }}
            />
          ))}
        </View>
      </View>

      {showScreenshotTools ? (
        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.sectionLabel }]}>
            스크린샷 (개발 전용)
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="스크린샷 데이터 넣기"
            disabled={busy != null}
            onPress={() => void run('seed')}
            style={[
              styles.actionRow,
              { backgroundColor: colors.primarySoft },
            ]}>
            {busy === 'seed' ? (
              <ActivityIndicator color={colors.primary} />
            ) : (
              <Text style={[styles.actionText, { color: colors.primary }]}>
                스크린샷 데이터 넣기
              </Text>
            )}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="기본으로 되돌리기"
            disabled={busy != null}
            onPress={() => void run('reset')}
            style={[
              styles.actionRow,
              { backgroundColor: colors.surface },
            ]}>
            {busy === 'reset' ? (
              <ActivityIndicator color={colors.body} />
            ) : (
              <Text style={[styles.actionText, { color: colors.body }]}>
                기본으로 되돌리기
              </Text>
            )}
          </Pressable>
          <Text style={[styles.hint, { color: colors.muted }]}>
            넣기 후 홈이 바로 갱신돼요. 캡처가 끝나면 기본으로 되돌리세요.
          </Text>
        </View>
      ) : null}
    </ScrollView>
  );
}

const SEGMENT_PAD = 4;
const SEGMENT_GAP = 4;
const SEGMENT_SLIDE = {
  duration: durations.dateShift,
  easing: Easing.out(Easing.cubic),
} as const;
const PICKER_EXPAND = {
  duration: durations.dateShift,
  easing: Easing.out(Easing.cubic),
} as const;
/** Approximate iOS spinner height for expand animation. */
const TIME_PICKER_HEIGHT = Platform.OS === 'ios' ? 196 : 0;

function reminderDateFromParts(hour: number, minute: number): Date {
  const d = new Date();
  d.setHours(hour, minute, 0, 0);
  return d;
}

function ReminderTimeField({
  label,
  hour,
  minute,
  open,
  enabled,
  surface,
  ink,
  muted,
  primary,
  denied,
  unavailable,
  onToggleOpen,
  onChangeTime,
  onOpenSystemSettings,
}: {
  label: string;
  hour: number;
  minute: number;
  open: boolean;
  enabled: boolean;
  surface: string;
  ink: string;
  muted: string;
  primary: string;
  denied: boolean;
  unavailable: boolean;
  onToggleOpen: () => void;
  onChangeTime: (hour: number, minute: number) => void;
  onOpenSystemSettings: () => void;
}) {
  const expand = useSharedValue(open ? 1 : 0);

  useEffect(() => {
    expand.value = withTiming(open && enabled ? 1 : 0, PICKER_EXPAND);
  }, [enabled, expand, open]);

  const pickerStyle = useAnimatedStyle(() => ({
    height: expand.value * TIME_PICKER_HEIGHT,
    opacity: expand.value,
    overflow: 'hidden' as const,
  }));

  const onPickerChange = (event: DateTimePickerEvent, date?: Date) => {
    if (Platform.OS === 'android') {
      // Android dialog dismisses itself; close our open flag.
      onToggleOpen();
      if (event.type !== 'set' || !date) return;
      onChangeTime(date.getHours(), date.getMinutes());
      return;
    }
    if (!date) return;
    onChangeTime(date.getHours(), date.getMinutes());
  };

  const statusHint = !enabled
    ? '알림을 켜면 이 시간에 매일 보내 드려요'
    : unavailable
      ? '이 환경에서는 알림을 쓸 수 없어요'
      : denied
        ? '알림 권한이 꺼져 있어요. 시간을 저장해 두고, 시스템 설정에서 허용하면 매일 보내 드려요'
        : '매일 이 시간에 복습 알림을 보내 드려요';

  return (
    <View style={[styles.reminderBlock, !enabled && styles.reminderDimmed]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open, disabled: !enabled }}
        accessibilityLabel={`매일 알림 시간, ${label}`}
        disabled={!enabled}
        onPress={() => {
          if (!enabled) return;
          if (Platform.OS === 'android' && !open) {
            // Android uses the system dialog; flip open so onChange can close.
            onToggleOpen();
            return;
          }
          onToggleOpen();
        }}
        style={[styles.timeRow, { backgroundColor: surface }]}>
        <Text style={[styles.timeText, { color: ink }]}>{label}</Text>
        <Text style={[styles.timeChevron, { color: muted }]}>
          {!enabled
            ? '꺼짐'
            : open && Platform.OS === 'ios'
              ? '접기'
              : '변경'}
        </Text>
      </Pressable>

      {enabled && Platform.OS === 'ios' ? (
        <Animated.View style={pickerStyle}>
          {open ? (
            <DateTimePicker
              value={reminderDateFromParts(hour, minute)}
              mode="time"
              display="spinner"
              minuteInterval={1}
              onChange={onPickerChange}
              style={styles.timePicker}
            />
          ) : null}
        </Animated.View>
      ) : null}
      {enabled && Platform.OS !== 'ios' && open ? (
        <DateTimePicker
          value={reminderDateFromParts(hour, minute)}
          mode="time"
          display="default"
          minuteInterval={1}
          onChange={onPickerChange}
        />
      ) : null}

      <Text style={[styles.hint, { color: muted }]}>{statusHint}</Text>
      {enabled && denied ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="시스템 알림 설정 열기"
          onPress={onOpenSystemSettings}
          style={[styles.actionRow, { backgroundColor: surface }]}>
          <Text style={[styles.actionText, { color: primary }]}>
            알림 설정 열기
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

type SegmentOption<T extends string | number> = {
  value: T;
  label: string;
  accessibilityLabel: string;
};

function SegmentedPicker<T extends string | number>({
  options,
  value,
  onChange,
  accessibilityGroupLabel,
  surface,
  primary,
  ink,
}: {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (next: T) => void;
  accessibilityGroupLabel: string;
  surface: string;
  primary: string;
  ink: string;
}) {
  const selectedIndex = useMemo(
    () => options.findIndex((o) => o.value === value),
    [options, value],
  );
  const count = options.length;
  const [trackWidth, setTrackWidth] = useState(0);
  const pillWidth =
    trackWidth > 0 && count > 0
      ? (trackWidth - SEGMENT_PAD * 2 - SEGMENT_GAP * (count - 1)) / count
      : 0;
  const pillX = useSharedValue(0);
  const primed = useRef(false);
  const pillWidthRef = useRef(0);

  useEffect(() => {
    if (pillWidth <= 0 || selectedIndex < 0) return;
    const targetX = SEGMENT_PAD + selectedIndex * (pillWidth + SEGMENT_GAP);
    const widthChanged = pillWidthRef.current !== pillWidth;
    pillWidthRef.current = pillWidth;

    if (!primed.current || widthChanged) {
      cancelAnimation(pillX);
      pillX.value = targetX;
      primed.current = true;
      return;
    }

    cancelAnimation(pillX);
    pillX.value = withTiming(targetX, SEGMENT_SLIDE);
  }, [pillWidth, pillX, selectedIndex]);

  const pillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pillX.value }],
  }));

  const onTrackLayout = (e: LayoutChangeEvent) => {
    setTrackWidth(e.nativeEvent.layout.width);
  };

  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityGroupLabel}
      onLayout={onTrackLayout}
      style={[styles.segmentRow, { backgroundColor: surface }]}>
      {pillWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.segmentPill,
            { backgroundColor: primary, width: pillWidth },
            pillStyle,
          ]}
        />
      ) : null}
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={`${accessibilityGroupLabel}, ${option.accessibilityLabel}`}
            onPress={() => {
              if (selected) return;
              haptics.themePick();
              onChange(option.value);
            }}
            style={styles.segmentBtn}>
            <Text
              style={[
                styles.segmentText,
                { color: selected ? '#FFFFFF' : ink },
              ]}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const SWATCH_SIZE = 40;
/** Always reserved so select/deselect doesn’t shift layout; ink when selected. */
const SWATCH_BORDER = 3;

function ThemeSwatch({
  label,
  fill,
  chips,
  multicolor,
  selected,
  borderColor,
  onPress,
}: {
  label: string;
  fill: string;
  chips: readonly string[];
  multicolor: boolean;
  selected: boolean;
  borderColor: string;
  onPress: () => void;
}) {
  const scale = useSharedValue(1);
  const primed = useRef(false);

  useEffect(() => {
    if (!primed.current) {
      primed.current = true;
      return;
    }
    if (!selected) return;
    scale.value = withSpring(1.12, springs.snappy, (finished) => {
      if (finished) scale.value = withSpring(1, springs.soft);
    });
  }, [selected, scale]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  // 알록달록: four-quadrant pie from chip hues; others: solid fill/swatch.
  const pie = multicolor
    ? [chips[0], chips[2], chips[4], chips[5]].filter(Boolean)
    : null;
  const half = SWATCH_SIZE / 2;

  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={`테마 ${label}`}
      onPress={onPress}>
      <Animated.View style={[styles.swatch, animStyle]}>
        {/*
          Clip fill on an inner circle — borderWidth + overflow:hidden on the
          same RN view fails to clip to a true circle (looks like a photo tile).
        */}
        <View style={styles.swatchClip}>
          {pie && pie.length >= 4 ? (
            <>
              <View
                style={[
                  styles.pieQuad,
                  {
                    left: 0,
                    top: 0,
                    width: half,
                    height: half,
                    backgroundColor: pie[0],
                  },
                ]}
              />
              <View
                style={[
                  styles.pieQuad,
                  {
                    left: half,
                    top: 0,
                    width: half,
                    height: half,
                    backgroundColor: pie[1],
                  },
                ]}
              />
              <View
                style={[
                  styles.pieQuad,
                  {
                    left: 0,
                    top: half,
                    width: half,
                    height: half,
                    backgroundColor: pie[2],
                  },
                ]}
              />
              <View
                style={[
                  styles.pieQuad,
                  {
                    left: half,
                    top: half,
                    width: half,
                    height: half,
                    backgroundColor: pie[3],
                  },
                ]}
              />
            </>
          ) : (
            <View style={[styles.swatchFill, { backgroundColor: fill }]} />
          )}
        </View>
        <View
          pointerEvents="none"
          style={[
            styles.swatchRing,
            {
              borderColor: selected ? borderColor : 'transparent',
              borderWidth: SWATCH_BORDER,
            },
          ]}
        />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flexGrow: 0,
  },
  content: {
    paddingHorizontal: 24,
    paddingBottom: 8,
    gap: 22,
  },
  title: {
    fontFamily: fonts.nexonMedium,
    fontSize: 18,
  },
  subjectsBlock: {
    marginHorizontal: -24,
  },
  field: {
    gap: 10,
  },
  label: {
    fontFamily: fonts.nexonMedium,
    fontSize: 14,
  },
  reminderHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  reminderBlock: {
    gap: 10,
  },
  reminderDimmed: {
    opacity: 0.72,
  },
  timeRow: {
    minHeight: 48,
    borderRadius: radii.chip,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  timeText: {
    fontFamily: fonts.nexonMedium,
    fontSize: 15,
  },
  timeChevron: {
    fontFamily: fonts.nexonRegular,
    fontSize: 13,
  },
  timePicker: {
    width: '100%',
  },
  stubRow: {
    height: 48,
    borderRadius: radii.chip,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: 0.7,
  },
  stubText: {
    fontFamily: fonts.nexonMedium,
    fontSize: 14,
  },
  segmentRow: {
    position: 'relative',
    flexDirection: 'row',
    borderRadius: radii.chip,
    padding: SEGMENT_PAD,
    gap: SEGMENT_GAP,
  },
  segmentPill: {
    position: 'absolute',
    top: SEGMENT_PAD,
    bottom: SEGMENT_PAD,
    left: 0,
    borderRadius: radii.chip - 2,
  },
  segmentBtn: {
    flex: 1,
    height: 40,
    borderRadius: radii.chip - 2,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  segmentText: {
    fontFamily: fonts.nexonMedium,
    fontSize: 14,
  },
  actionRow: {
    height: 48,
    borderRadius: radii.chip,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: {
    fontFamily: fonts.nexonMedium,
    fontSize: 14,
  },
  hint: {
    fontFamily: fonts.nexonRegular,
    fontSize: 12,
    lineHeight: 18,
  },
  swatchRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  swatch: {
    width: SWATCH_SIZE,
    height: SWATCH_SIZE,
  },
  swatchClip: {
    ...StyleSheet.absoluteFill,
    borderRadius: SWATCH_SIZE / 2,
    overflow: 'hidden',
  },
  swatchFill: {
    ...StyleSheet.absoluteFill,
  },
  swatchRing: {
    ...StyleSheet.absoluteFill,
    borderRadius: SWATCH_SIZE / 2,
  },
  pieQuad: {
    position: 'absolute',
  },
});
