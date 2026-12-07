import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

import PlannerOcr from '@/modules/planner-ocr';
import type { PlannerOcrResult } from '@/modules/planner-ocr';

/**
 * On-device planner OCR (Apple Vision / ko-KR).
 * Images are ephemeral: callers must discard the source URI after recognize.
 * No cloud upload path in MVP — privacy stays local.
 */

export function isPlannerOcrAvailable(): boolean {
  if (Platform.OS === 'web') return false;
  try {
    return PlannerOcr.isAvailable();
  } catch {
    return false;
  }
}

export async function recognizePlannerImage(
  uri: string,
): Promise<PlannerOcrResult> {
  if (!isPlannerOcrAvailable()) {
    throw new Error('OCR_UNAVAILABLE');
  }
  return PlannerOcr.recognizeText(uri);
}

/** Best-effort delete of a picker/camera temp file after OCR. */
export async function discardEphemeralImage(uri: string | null | undefined): Promise<void> {
  if (!uri || Platform.OS === 'web') return;
  try {
    // Only delete cache / temporary picker copies — never touch documentDirectory studies.
    const cache = FileSystem.cacheDirectory;
    const tmpHints = [
      'ImagePicker',
      'Camera',
      'ImageManipulator',
      'manipulate',
      'inbox',
      'tmp',
      'TEMP',
      'Caches',
      'cache',
      'ReactNative',
      'ExponentExperienceData',
    ];
    const inCache = Boolean(cache && uri.startsWith(cache));
    const looksTemp = tmpHints.some((h) => uri.includes(h));
    if (!inCache && !looksTemp) return;
    const info = await FileSystem.getInfoAsync(uri);
    if (info.exists) {
      await FileSystem.deleteAsync(uri, { idempotent: true });
    }
  } catch (err) {
    console.warn('[planner-ocr] discard failed', err);
  }
}

/** Platform-aware copy when native Vision is missing (Expo Go / Android / web). */
export function ocrUnavailableMessage(): string {
  if (Platform.OS === 'android') {
    return '지금은 iPhone에서만 사진으로 공부 기록을 만들 수 있어요.';
  }
  if (Platform.OS === 'web') {
    return '웹에서는 사진 인식을 쓸 수 없어요. iPhone 앱에서 해 주세요.';
  }
  return '사진으로 공부 기록을 만들려면 네이티브 빌드가 필요해요. TestFlight나 개발 클라이언트를 써 주세요.';
}

/** @deprecated Prefer ocrUnavailableMessage() for platform-specific copy. */
export const OCR_UNAVAILABLE_MESSAGE =
  '사진으로 공부 기록을 만들려면 네이티브 빌드가 필요해요. TestFlight나 개발 클라이언트를 써 주세요.';

export const OCR_PRIVACY_NOTE =
  '사진을 업로드해서 자동으로 기록을 입력해요.';
