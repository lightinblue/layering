import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
} from 'react-native-reanimated';

import type { SubjectOption } from '@/components/home/AddStudyForm';
import { PlannerCropEditor } from '@/components/home/PlannerCropEditor';
import { fonts } from '@/constants/fonts';
import { durations } from '@/constants/motion';
import { radii, subjectColor } from '@/constants/tokens';
import { MAX_STUDY_TITLE_LENGTH } from '@/storage/app-data';
import { useThemeColors } from '@/theme/ThemeProvider';
import {
  ocrConfidenceMapFromBlocks,
  parsePlannerTextToDrafts,
  type ProposedStudyDraft,
} from '@/utils/parse-planner-text';
import {
  discardEphemeralImage,
  isPlannerOcrAvailable,
  OCR_PRIVACY_NOTE,
  ocrUnavailableMessage,
  recognizePlannerImage,
} from '@/utils/planner-ocr';
import { haptics } from '@/utils/haptics';

export type ConfirmedPlannerStudy = {
  subject: string;
  title: string;
  studiedOn: string;
};

type PlannerScanSheetProps = {
  /** Default studiedOn when OCR line has no date. */
  defaultStudiedOn: string;
  subjects: SubjectOption[];
  onConfirm: (rows: ConfirmedPlannerStudy[]) => void;
  onClose: () => void;
};

type RowState = ProposedStudyDraft & {
  selected: boolean;
};

type Phase = 'pick' | 'crop' | 'reading' | 'confirm' | 'empty';

async function ensureLibraryPermission(): Promise<boolean> {
  const current = await ImagePicker.getMediaLibraryPermissionsAsync();
  if (current.granted) return true;
  const asked = await ImagePicker.requestMediaLibraryPermissionsAsync();
  return asked.granted;
}

async function ensureCameraPermission(): Promise<boolean> {
  const current = await ImagePicker.getCameraPermissionsAsync();
  if (current.granted) return true;
  const asked = await ImagePicker.requestCameraPermissionsAsync();
  return asked.granted;
}

/**
 * Ephemeral planner photo → crop → on-device OCR → confirm drafts → text-only save.
 * Never persists the image on a study record.
 */
export function PlannerScanSheet({
  defaultStudiedOn,
  subjects,
  onConfirm,
  onClose,
}: PlannerScanSheetProps) {
  const colors = useThemeColors();
  const [phase, setPhase] = useState<Phase>('pick');
  const [rows, setRows] = useState<RowState[]>([]);
  const [cropUri, setCropUri] = useState<string | null>(null);
  const aliveRef = useRef(true);
  /** Source / cropped temp URIs still on disk; discarded after OCR or cancel. */
  const pendingUrisRef = useRef<Set<string>>(new Set());
  const subjectNames = useMemo(
    () => subjects.map((s) => s.name),
    [subjects],
  );
  const colorByName = useMemo(() => {
    const map: Record<string, string> = {};
    for (const s of subjects) map[s.name] = s.color;
    return map;
  }, [subjects]);

  const selectedCount = rows.filter((r) => r.selected).length;
  const unavailableMessage = useMemo(() => ocrUnavailableMessage(), []);

  const trackUri = useCallback((uri: string | null | undefined) => {
    if (uri) pendingUrisRef.current.add(uri);
  }, []);

  const discardTracked = useCallback(async (uri: string | null | undefined) => {
    if (!uri) return;
    pendingUrisRef.current.delete(uri);
    await discardEphemeralImage(uri);
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      const uris = [...pendingUrisRef.current];
      pendingUrisRef.current.clear();
      for (const uri of uris) void discardEphemeralImage(uri);
    };
  }, []);

  const enterCrop = useCallback(
    (uri: string) => {
      trackUri(uri);
      setCropUri(uri);
      setPhase('crop');
    },
    [trackUri],
  );

  const runOcr = useCallback(
    async (uri: string) => {
      trackUri(uri);
      if (aliveRef.current) {
        setCropUri(null);
        setPhase('reading');
      }
      try {
        if (!isPlannerOcrAvailable()) {
          haptics.reject();
          Alert.alert('플래너 사진 인식', unavailableMessage);
          if (aliveRef.current) setPhase('pick');
          return;
        }
        const result = await recognizePlannerImage(uri);
        if (!aliveRef.current) return;
        const drafts = parsePlannerTextToDrafts(result.text, {
          subjectNames,
          defaultStudiedOn,
          ocrConfidenceByLine: ocrConfidenceMapFromBlocks(result.blocks),
        });
        if (drafts.length === 0) {
          haptics.reject();
          setPhase('empty');
          return;
        }
        setRows(
          drafts.map((d) => ({
            ...d,
            // Low-confidence stays off so we never silent-write bad parses.
            selected: d.confidence === 'high' && Boolean(d.subject),
          })),
        );
        haptics.select();
        setPhase('confirm');
      } catch (err) {
        console.warn('[planner-ocr] recognize failed', err);
        haptics.reject();
        if (aliveRef.current) {
          Alert.alert(
            '플래너 사진 인식',
            err instanceof Error && err.message === 'OCR_UNAVAILABLE'
              ? unavailableMessage
              : '글자를 읽지 못했어요. 다른 사진으로 다시 해 보세요.',
          );
          setPhase('pick');
        }
      } finally {
        await discardTracked(uri);
      }
    },
    [
      defaultStudiedOn,
      discardTracked,
      subjectNames,
      trackUri,
      unavailableMessage,
    ],
  );

  const cancelCrop = useCallback(async () => {
    const uri = cropUri;
    setCropUri(null);
    await discardTracked(uri);
    if (!aliveRef.current) return;
    setPhase('pick');
  }, [cropUri, discardTracked]);

  const confirmCrop = useCallback(
    async (croppedUri: string) => {
      const sourceUri = cropUri;
      setCropUri(null);
      trackUri(croppedUri);
      // Drop the full-frame picker/camera copy; OCR uses the crop only.
      await discardTracked(sourceUri);
      if (!aliveRef.current) {
        await discardTracked(croppedUri);
        return;
      }
      await runOcr(croppedUri);
    },
    [cropUri, discardTracked, runOcr, trackUri],
  );

  const pickLibrary = useCallback(async () => {
    const ok = await ensureLibraryPermission();
    if (!ok) {
      haptics.reject();
      Alert.alert(
        '사진 접근',
        '설정에서 사진 접근을 허용하면 플래너 사진을 읽을 수 있어요.',
      );
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.9,
      exif: false,
    });
    if (result.canceled || !aliveRef.current) return;
    const uri = result.assets[0]?.uri;
    if (uri) enterCrop(uri);
  }, [enterCrop]);

  const pickCamera = useCallback(async () => {
    const ok = await ensureCameraPermission();
    if (!ok) {
      haptics.reject();
      Alert.alert(
        '카메라 접근',
        '설정에서 카메라 접근을 허용하면 플래너 사진을 찍을 수 있어요.',
      );
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 0.9,
      exif: false,
    });
    if (result.canceled || !aliveRef.current) return;
    const uri = result.assets[0]?.uri;
    if (uri) enterCrop(uri);
  }, [enterCrop]);

  const openSourceMenu = useCallback(() => {
    if (!isPlannerOcrAvailable()) {
      haptics.reject();
      Alert.alert('플래너 사진 인식', unavailableMessage);
      return;
    }
    if (subjects.length === 0) {
      haptics.reject();
      Alert.alert(
        '과목 필요',
        '설정에서 과목을 먼저 추가한 뒤 플래너 사진을 읽어 주세요.',
      );
      return;
    }
    haptics.select();
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: ['취소', '사진 보관함', '카메라'],
          cancelButtonIndex: 0,
        },
        (buttonIndex) => {
          if (!aliveRef.current) return;
          if (buttonIndex === 1) void pickLibrary();
          if (buttonIndex === 2) void pickCamera();
        },
      );
      return;
    }
    Alert.alert('플래너 사진', undefined, [
      { text: '사진 보관함', onPress: () => void pickLibrary() },
      { text: '카메라', onPress: () => void pickCamera() },
      { text: '취소', style: 'cancel' },
    ]);
  }, [pickCamera, pickLibrary, subjects.length, unavailableMessage]);

  useEffect(() => {
    // Auto-open picker once when sheet mounts in pick phase.
    if (phase === 'pick') {
      const t = setTimeout(() => openSourceMenu(), 280);
      return () => clearTimeout(t);
    }
    return undefined;
    // Only on first mount intent — phase changes shouldn't re-open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateRow = useCallback((id: string, patch: Partial<RowState>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }, []);

  const pickSubjectForRow = useCallback(
    (id: string) => {
      if (subjects.length === 0) return;
      haptics.select();
      const apply = (name: string) => {
        if (!aliveRef.current) return;
        updateRow(id, { subject: name });
      };
      const names = subjects.map((s) => s.name);
      if (Platform.OS === 'ios') {
        ActionSheetIOS.showActionSheetWithOptions(
          {
            title: '과목 선택',
            options: ['취소', ...names],
            cancelButtonIndex: 0,
          },
          (buttonIndex) => {
            if (buttonIndex == null || buttonIndex <= 0) return;
            const name = names[buttonIndex - 1];
            if (name) apply(name);
          },
        );
        return;
      }
      Alert.alert(
        '과목 선택',
        undefined,
        [
          ...names.map((name) => ({
            text: name,
            onPress: () => apply(name),
          })),
          { text: '취소', style: 'cancel' as const },
        ],
      );
    },
    [subjects, updateRow],
  );

  const handleConfirm = useCallback(() => {
    const chosen: ConfirmedPlannerStudy[] = [];
    // Day sheet already owns the study date — ignore per-draft OCR dates.
    const studiedOn = defaultStudiedOn;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(studiedOn)) {
      haptics.reject();
      Alert.alert('확인', '날짜를 확인할 수 없어요. 하루 화면에서 다시 열어 주세요.');
      return;
    }
    for (const row of rows) {
      if (!row.selected) continue;
      const title = row.title.trim().slice(0, MAX_STUDY_TITLE_LENGTH);
      const subject = row.subject?.trim() ?? '';
      if (!title || !subject) {
        continue;
      }
      chosen.push({ subject, title, studiedOn });
    }
    if (chosen.length === 0) {
      haptics.reject();
      Alert.alert(
        '확인',
        '저장할 항목을 골라 주세요. 과목과 학습 내용이 있어야 해요.',
      );
      return;
    }
    haptics.save();
    onConfirm(chosen);
  }, [defaultStudiedOn, onConfirm, rows]);

  const retryPick = useCallback(() => {
    const leftover = cropUri;
    setCropUri(null);
    setRows([]);
    setPhase('pick');
    if (leftover) void discardTracked(leftover);
    openSourceMenu();
  }, [cropUri, discardTracked, openSourceMenu]);

  const sheetTitle =
    phase === 'crop' ? '영역 자르기' : '플래너 사진 인식';

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      bounces={false}
      scrollEnabled={phase !== 'crop'}
      style={styles.scroll}
      contentContainerStyle={[styles.content, { backgroundColor: colors.white }]}>
      <Text style={[styles.title, { color: colors.black }]}>{sheetTitle}</Text>
      {phase === 'crop' ? null : (
        <Text style={[styles.privacy, { color: colors.muted }]}>
          {OCR_PRIVACY_NOTE}
        </Text>
      )}

      {phase === 'crop' && cropUri ? (
        <PlannerCropEditor
          key={cropUri}
          uri={cropUri}
          onCancel={() => {
            void cancelCrop().then(() => {
              if (aliveRef.current) openSourceMenu();
            });
          }}
          onConfirm={(croppedUri) => {
            void confirmCrop(croppedUri);
          }}
        />
      ) : null}

      {phase === 'reading' ? (
        <Animated.View
          entering={FadeIn.duration(durations.fadeIn)}
          style={styles.centerBlock}
          accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.primary} />
          <Text style={[styles.status, { color: colors.muted }]}>
            글자를 읽는 중이에요
          </Text>
        </Animated.View>
      ) : null}

      {phase === 'pick' ? (
        <Animated.View
          entering={FadeIn.duration(durations.fadeIn)}
          style={styles.centerBlock}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="플래너 사진 선택"
            onPress={openSourceMenu}
            style={[styles.primaryBtn, { backgroundColor: colors.primary }]}>
            <Text style={[styles.primaryBtnText, { color: colors.onAccent }]}>
              사진 선택
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="닫기"
            onPress={onClose}>
            <Text style={[styles.link, { color: colors.muted }]}>닫기</Text>
          </Pressable>
        </Animated.View>
      ) : null}

      {phase === 'empty' ? (
        <Animated.View
          entering={FadeIn.duration(durations.fadeIn)}
          style={styles.centerBlock}>
          <Text style={[styles.status, { color: colors.body }]}>
            공부 기록으로 읽을 줄이 없어요
          </Text>
          <Text style={[styles.emptyHint, { color: colors.muted }]}>
            글자가 또렷한 플래너 사진으로 다시 해 보세요.
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="다시 찍기"
            onPress={retryPick}
            style={[styles.primaryBtn, { backgroundColor: colors.primary }]}>
            <Text style={[styles.primaryBtnText, { color: colors.onAccent }]}>
              다시 찍기
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="닫기"
            onPress={onClose}>
            <Text style={[styles.link, { color: colors.muted }]}>닫기</Text>
          </Pressable>
        </Animated.View>
      ) : null}

      {phase === 'confirm' ? (
        <Animated.View
          entering={FadeInDown.duration(durations.fadeIn).easing(
            Easing.out(Easing.cubic),
          )}
          exiting={FadeOut.duration(durations.fadeOut)}
          style={styles.confirmBlock}>
          <Text style={[styles.hint, { color: colors.muted }]}>
            맞는지 확인한 뒤 저장해요. 애매한 줄은 꺼 두었어요.
          </Text>
          {rows.map((row) => (
            <View
              key={row.id}
              style={[styles.card, { backgroundColor: colors.surface }]}>
              <View style={styles.cardTop}>
                <Switch
                  value={row.selected}
                  onValueChange={(selected) => updateRow(row.id, { selected })}
                  trackColor={{ false: colors.mutedLight, true: colors.primary }}
                  accessibilityLabel={
                    row.selected ? '저장에서 빼기' : '저장에 넣기'
                  }
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`과목 ${row.subject ?? '없음'}, 목록에서 고르기`}
                  onPress={() => pickSubjectForRow(row.id)}
                  style={[
                    styles.subjectChip,
                    {
                      backgroundColor: row.subject
                        ? subjectColor(row.subject, colorByName)
                        : colors.mutedLight,
                    },
                  ]}>
                  <Text
                    style={[styles.subjectChipText, { color: colors.onAccent }]}
                    numberOfLines={1}>
                    {row.subject ?? '과목'}
                  </Text>
                </Pressable>
                {row.confidence === 'low' ? (
                  <Text
                    style={[styles.lowTag, { color: colors.muted }]}
                    accessibilityLabel="확인 필요">
                    확인 필요
                  </Text>
                ) : null}
              </View>
              <TextInput
                value={row.title}
                onChangeText={(title) =>
                  updateRow(row.id, {
                    title: title.slice(0, MAX_STUDY_TITLE_LENGTH),
                  })
                }
                placeholder="학습 내용"
                placeholderTextColor={colors.mutedLight}
                maxLength={MAX_STUDY_TITLE_LENGTH}
                accessibilityLabel="학습 내용"
                style={[
                  styles.titleInput,
                  { color: colors.body, backgroundColor: colors.white },
                ]}
              />
            </View>
          ))}

          <View style={styles.actionRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="다시 선택"
              onPress={retryPick}
              style={[styles.secondaryBtn, { backgroundColor: colors.surface }]}>
              <Text style={[styles.secondaryBtnText, { color: colors.muted }]}>
                다시
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                selectedCount > 0 ? `${selectedCount}개 저장` : '저장'
              }
              onPress={handleConfirm}
              style={[styles.primaryBtn, { backgroundColor: colors.primary, flex: 1 }]}>
              <Text style={[styles.primaryBtnText, { color: colors.onAccent }]}>
                {selectedCount > 0 ? `${selectedCount}개 저장` : '저장'}
              </Text>
            </Pressable>
          </View>
        </Animated.View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    maxHeight: 560,
  },
  content: {
    paddingHorizontal: 24,
    paddingBottom: 12,
    gap: 14,
  },
  title: {
    fontFamily: fonts.nexonMedium,
    fontSize: 18,
  },
  privacy: {
    fontFamily: fonts.nexonMedium,
    fontSize: 13,
    lineHeight: 18,
  },
  centerBlock: {
    alignItems: 'center',
    gap: 14,
    paddingVertical: 28,
  },
  status: {
    fontFamily: fonts.nexonMedium,
    fontSize: 14,
  },
  emptyHint: {
    fontFamily: fonts.nexonMedium,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
    paddingHorizontal: 12,
  },
  confirmBlock: {
    gap: 10,
  },
  hint: {
    fontFamily: fonts.nexonMedium,
    fontSize: 13,
    lineHeight: 18,
  },
  card: {
    borderRadius: radii.chip,
    padding: 12,
    gap: 8,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  subjectChip: {
    minWidth: 64,
    height: 32,
    paddingHorizontal: 10,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subjectChipText: {
    fontFamily: fonts.nexonMedium,
    fontSize: 13,
  },
  lowTag: {
    fontFamily: fonts.nexonMedium,
    fontSize: 12,
  },
  titleInput: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: fonts.nexonMedium,
    fontSize: 14,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  primaryBtn: {
    height: 48,
    borderRadius: radii.chip,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    minWidth: 140,
  },
  primaryBtnText: {
    fontFamily: fonts.nexonMedium,
    fontSize: 15,
  },
  secondaryBtn: {
    height: 48,
    borderRadius: radii.chip,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  secondaryBtnText: {
    fontFamily: fonts.nexonMedium,
    fontSize: 15,
  },
  link: {
    fontFamily: fonts.nexonMedium,
    fontSize: 14,
    paddingVertical: 8,
  },
});
