import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  LayoutChangeEvent,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeIn, runOnJS } from 'react-native-reanimated';

import { fonts } from '@/constants/fonts';
import { durations } from '@/constants/motion';
import { radii } from '@/constants/tokens';
import { useThemeColors } from '@/theme/ThemeProvider';
import { haptics } from '@/utils/haptics';

/** Normalized crop rectangle in image content space (0–1). */
export type NormCrop = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type ImageSize = { width: number; height: number };

type LayoutBox = { width: number; height: number };

type ContentBox = {
  left: number;
  top: number;
  width: number;
  height: number;
};

type HandleCorner = 'nw' | 'ne' | 'sw' | 'se';

type PlannerCropEditorProps = {
  uri: string;
  onCancel: () => void;
  /** Receives a new cache URI of the cropped JPEG. Caller must discard it after OCR. */
  onConfirm: (croppedUri: string) => void;
};

const MIN_NORM = 0.12;
const HANDLE_HIT = 40;
const HANDLE_DOT = 14;
const STAGE_HEIGHT = 320;

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function defaultCrop(): NormCrop {
  return { x: 0.06, y: 0.06, width: 0.88, height: 0.88 };
}

function contentBoxFor(
  layout: LayoutBox,
  image: ImageSize,
): ContentBox | null {
  if (layout.width <= 0 || layout.height <= 0) return null;
  if (image.width <= 0 || image.height <= 0) return null;
  const scale = Math.min(
    layout.width / image.width,
    layout.height / image.height,
  );
  const width = image.width * scale;
  const height = image.height * scale;
  return {
    left: (layout.width - width) / 2,
    top: (layout.height - height) / 2,
    width,
    height,
  };
}

function clampCrop(crop: NormCrop): NormCrop {
  const width = clamp(crop.width, MIN_NORM, 1);
  const height = clamp(crop.height, MIN_NORM, 1);
  const x = clamp(crop.x, 0, 1 - width);
  const y = clamp(crop.y, 0, 1 - height);
  return { x, y, width, height };
}

function toPixelCrop(
  crop: NormCrop,
  image: ImageSize,
): { originX: number; originY: number; width: number; height: number } {
  const originX = Math.round(crop.x * image.width);
  const originY = Math.round(crop.y * image.height);
  let width = Math.round(crop.width * image.width);
  let height = Math.round(crop.height * image.height);
  width = Math.max(1, Math.min(width, image.width - originX));
  height = Math.max(1, Math.min(height, image.height - originY));
  return { originX, originY, width, height };
}

function resizeFromCorner(
  origin: NormCrop,
  corner: HandleCorner,
  dx: number,
  dy: number,
): NormCrop {
  if (corner === 'nw') {
    const x = clamp(origin.x + dx, 0, origin.x + origin.width - MIN_NORM);
    const y = clamp(origin.y + dy, 0, origin.y + origin.height - MIN_NORM);
    return clampCrop({
      x,
      y,
      width: origin.x + origin.width - x,
      height: origin.y + origin.height - y,
    });
  }
  if (corner === 'ne') {
    const y = clamp(origin.y + dy, 0, origin.y + origin.height - MIN_NORM);
    const right = clamp(origin.x + origin.width + dx, origin.x + MIN_NORM, 1);
    return clampCrop({
      x: origin.x,
      y,
      width: right - origin.x,
      height: origin.y + origin.height - y,
    });
  }
  if (corner === 'sw') {
    const x = clamp(origin.x + dx, 0, origin.x + origin.width - MIN_NORM);
    const bottom = clamp(origin.y + origin.height + dy, origin.y + MIN_NORM, 1);
    return clampCrop({
      x,
      y: origin.y,
      width: origin.x + origin.width - x,
      height: bottom - origin.y,
    });
  }
  const right = clamp(origin.x + origin.width + dx, origin.x + MIN_NORM, 1);
  const bottom = clamp(origin.y + origin.height + dy, origin.y + MIN_NORM, 1);
  return clampCrop({
    x: origin.x,
    y: origin.y,
    width: right - origin.x,
    height: bottom - origin.y,
  });
}

/**
 * In-sheet crop window for planner photos.
 * Drag inside to move; corner handles resize; pinch scales around center.
 */
export function PlannerCropEditor({
  uri,
  onCancel,
  onConfirm,
}: PlannerCropEditorProps) {
  const colors = useThemeColors();
  const [layout, setLayout] = useState<LayoutBox>({ width: 0, height: 0 });
  const [imageSize, setImageSize] = useState<ImageSize | null>(null);
  const [crop, setCrop] = useState<NormCrop>(defaultCrop);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const cropRef = useRef(crop);
  const contentRef = useRef<ContentBox | null>(null);
  const gestureOriginRef = useRef<NormCrop>(crop);

  const content = useMemo(
    () => (imageSize ? contentBoxFor(layout, imageSize) : null),
    [imageSize, layout],
  );

  useEffect(() => {
    cropRef.current = crop;
  }, [crop]);

  useEffect(() => {
    contentRef.current = content;
  }, [content]);

  useEffect(() => {
    let cancelled = false;
    Image.getSize(
      uri,
      (width, height) => {
        if (cancelled) return;
        setImageSize({ width, height });
      },
      () => {
        if (cancelled) return;
        setLoadError(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [uri]);

  const onStageLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setLayout({ width, height });
  }, []);

  const beginGesture = useCallback(() => {
    gestureOriginRef.current = cropRef.current;
  }, []);

  const beginHandle = useCallback(() => {
    gestureOriginRef.current = cropRef.current;
    haptics.select();
  }, []);

  const onMove = useCallback((translationX: number, translationY: number) => {
    const box = contentRef.current;
    if (!box || box.width <= 0 || box.height <= 0) return;
    const o = gestureOriginRef.current;
    setCrop(
      clampCrop({
        ...o,
        x: o.x + translationX / box.width,
        y: o.y + translationY / box.height,
      }),
    );
  }, []);

  const onResize = useCallback(
    (corner: HandleCorner, translationX: number, translationY: number) => {
      const box = contentRef.current;
      if (!box || box.width <= 0 || box.height <= 0) return;
      setCrop(
        resizeFromCorner(
          gestureOriginRef.current,
          corner,
          translationX / box.width,
          translationY / box.height,
        ),
      );
    },
    [],
  );

  const onPinch = useCallback((scale: number) => {
    const o = gestureOriginRef.current;
    const nextW = clamp(o.width * scale, MIN_NORM, 1);
    const nextH = clamp(o.height * scale, MIN_NORM, 1);
    const cx = o.x + o.width / 2;
    const cy = o.y + o.height / 2;
    setCrop(
      clampCrop({
        x: cx - nextW / 2,
        y: cy - nextH / 2,
        width: nextW,
        height: nextH,
      }),
    );
  }, []);

  const moveGesture = useMemo(
    () =>
      Gesture.Pan()
        .onBegin(() => {
          runOnJS(beginGesture)();
        })
        .onUpdate((e) => {
          runOnJS(onMove)(e.translationX, e.translationY);
        }),
    [beginGesture, onMove],
  );

  const pinchGesture = useMemo(
    () =>
      Gesture.Pinch()
        .onBegin(() => {
          runOnJS(beginGesture)();
        })
        .onUpdate((e) => {
          runOnJS(onPinch)(e.scale);
        }),
    [beginGesture, onPinch],
  );

  const frameGesture = useMemo(
    () => Gesture.Simultaneous(moveGesture, pinchGesture),
    [moveGesture, pinchGesture],
  );

  const makeHandleGesture = useCallback(
    (corner: HandleCorner) =>
      Gesture.Pan()
        .onBegin(() => {
          runOnJS(beginHandle)();
        })
        .onUpdate((e) => {
          runOnJS(onResize)(corner, e.translationX, e.translationY);
        }),
    [beginHandle, onResize],
  );

  const nwGesture = useMemo(
    () => makeHandleGesture('nw'),
    [makeHandleGesture],
  );
  const neGesture = useMemo(
    () => makeHandleGesture('ne'),
    [makeHandleGesture],
  );
  const swGesture = useMemo(
    () => makeHandleGesture('sw'),
    [makeHandleGesture],
  );
  const seGesture = useMemo(
    () => makeHandleGesture('se'),
    [makeHandleGesture],
  );

  const handleConfirm = useCallback(async () => {
    if (!imageSize || busy) return;
    setBusy(true);
    try {
      const rect = toPixelCrop(crop, imageSize);
      const result = await manipulateAsync(
        uri,
        [{ crop: rect }],
        { compress: 0.92, format: SaveFormat.JPEG },
      );
      haptics.select();
      onConfirm(result.uri);
    } catch (err) {
      console.warn('[planner-crop] manipulate failed', err);
      haptics.reject();
      setBusy(false);
    }
  }, [busy, crop, imageSize, onConfirm, uri]);

  const cropPx = content
    ? {
        left: content.left + crop.x * content.width,
        top: content.top + crop.y * content.height,
        width: crop.width * content.width,
        height: crop.height * content.height,
      }
    : null;

  return (
    <Animated.View
      entering={FadeIn.duration(durations.fadeIn)}
      style={styles.root}>
      <Text style={[styles.hint, { color: colors.muted }]}>
        모서리를 끌거나 집어서 읽을 영역을 맞춰 주세요
      </Text>

      <View
        style={[styles.stage, { backgroundColor: colors.surface }]}
        onLayout={onStageLayout}>
        {loadError ? (
          <Text style={[styles.error, { color: colors.muted }]}>
            사진을 불러오지 못했어요
          </Text>
        ) : (
          <Image
            source={{ uri }}
            style={StyleSheet.absoluteFill}
            resizeMode="contain"
            accessibilityLabel="자를 플래너 사진"
          />
        )}

        {cropPx ? (
          <>
            <View
              pointerEvents="none"
              style={[
                styles.dim,
                {
                  backgroundColor: colors.backdrop,
                  left: 0,
                  top: 0,
                  right: 0,
                  height: cropPx.top,
                },
              ]}
            />
            <View
              pointerEvents="none"
              style={[
                styles.dim,
                {
                  backgroundColor: colors.backdrop,
                  left: 0,
                  top: cropPx.top + cropPx.height,
                  right: 0,
                  bottom: 0,
                },
              ]}
            />
            <View
              pointerEvents="none"
              style={[
                styles.dim,
                {
                  backgroundColor: colors.backdrop,
                  left: 0,
                  top: cropPx.top,
                  width: cropPx.left,
                  height: cropPx.height,
                },
              ]}
            />
            <View
              pointerEvents="none"
              style={[
                styles.dim,
                {
                  backgroundColor: colors.backdrop,
                  left: cropPx.left + cropPx.width,
                  top: cropPx.top,
                  right: 0,
                  height: cropPx.height,
                },
              ]}
            />

            <GestureDetector gesture={frameGesture}>
              <View
                accessibilityLabel="자를 영역"
                accessibilityHint="끌어서 위치를 옮기거나 집어서 크기를 바꿔요"
                style={[
                  styles.cropFrame,
                  {
                    left: cropPx.left,
                    top: cropPx.top,
                    width: cropPx.width,
                    height: cropPx.height,
                    borderColor: colors.primary,
                  },
                ]}
              />
            </GestureDetector>

            {(
              [
                ['nw', nwGesture, cropPx.left, cropPx.top],
                ['ne', neGesture, cropPx.left + cropPx.width, cropPx.top],
                ['sw', swGesture, cropPx.left, cropPx.top + cropPx.height],
                [
                  'se',
                  seGesture,
                  cropPx.left + cropPx.width,
                  cropPx.top + cropPx.height,
                ],
              ] as const
            ).map(([corner, gesture, cx, cy]) => (
              <GestureDetector key={corner} gesture={gesture}>
                <View
                  accessibilityLabel={`${corner} 모서리 조절`}
                  style={[
                    styles.handleHit,
                    {
                      left: cx - HANDLE_HIT / 2,
                      top: cy - HANDLE_HIT / 2,
                    },
                  ]}>
                  <View
                    style={[
                      styles.handleDot,
                      {
                        backgroundColor: colors.white,
                        borderColor: colors.primary,
                      },
                    ]}
                  />
                </View>
              </GestureDetector>
            ))}
          </>
        ) : null}

        {!imageSize && !loadError ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : null}
      </View>

      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="다시 선택"
          disabled={busy}
          onPress={() => {
            haptics.select();
            onCancel();
          }}
          style={[styles.secondaryBtn, { backgroundColor: colors.surface }]}>
          <Text style={[styles.secondaryBtnText, { color: colors.muted }]}>
            다시
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="이 영역 읽기"
          disabled={busy || !imageSize || loadError}
          onPress={() => void handleConfirm()}
          style={[
            styles.primaryBtn,
            {
              backgroundColor: colors.primary,
              opacity: busy || !imageSize || loadError ? 0.55 : 1,
            },
          ]}>
          {busy ? (
            <ActivityIndicator color={colors.onAccent} />
          ) : (
            <Text style={[styles.primaryBtnText, { color: colors.onAccent }]}>
              이 영역 읽기
            </Text>
          )}
        </Pressable>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: 12,
  },
  hint: {
    fontFamily: fonts.nexonMedium,
    fontSize: 13,
    lineHeight: 18,
  },
  stage: {
    height: STAGE_HEIGHT,
    borderRadius: radii.chip,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
  },
  dim: {
    position: 'absolute',
  },
  cropFrame: {
    position: 'absolute',
    borderWidth: 2,
    borderRadius: 2,
  },
  handleHit: {
    position: 'absolute',
    width: HANDLE_HIT,
    height: HANDLE_HIT,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 4,
  },
  handleDot: {
    width: HANDLE_DOT,
    height: HANDLE_DOT,
    borderRadius: HANDLE_DOT / 2,
    borderWidth: 2,
  },
  loading: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  error: {
    fontFamily: fonts.nexonMedium,
    fontSize: 14,
    paddingHorizontal: 16,
    textAlign: 'center',
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2,
  },
  primaryBtn: {
    flex: 1,
    height: 48,
    borderRadius: radii.chip,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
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
});
