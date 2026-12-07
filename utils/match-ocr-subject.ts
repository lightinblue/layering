/**
 * Rematch OCR subject tokens to configured subject names.
 * Exact (NFC) first; then small visual edit-distance for short Korean labels.
 * Never invents names outside the provided list.
 */

import {
  matchSubjectPrefix,
  type SubjectPrefixMatch,
} from '@/utils/parse-subject-prefix';

/** Subject chips are short; fuzzy only applies in this band. */
const MIN_FUZZY_LEN = 2;
const MAX_FUZZY_LEN = 6;
/** Accept at most one real edit (similar-char subs count as free). */
const MAX_VISUAL_DISTANCE = 1;

/**
 * Handwriting / Vision confusable Hangul syllables (undirected).
 * Keep tight — these zero the substitution cost only.
 */
const CONFUSABLE_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['교', '고'],
  ['검', '점'],
  ['학', '확'],
  ['타', '라'],
  ['국', '곡'],
  ['미', '며'],
  ['원', '워'],
  ['일', '닐'],
  ['봉', '퐁'],
  ['대', '데'],
];

const CONFUSABLE = (() => {
  const map = new Map<string, Set<string>>();
  for (const [a, b] of CONFUSABLE_PAIRS) {
    if (!map.has(a)) map.set(a, new Set());
    if (!map.has(b)) map.set(b, new Set());
    map.get(a)!.add(b);
    map.get(b)!.add(a);
  }
  return map;
})();

export function normalizeOcrLabel(raw: string): string {
  return raw.normalize('NFC').trim();
}

function graphemes(value: string): string[] {
  return [...normalizeOcrLabel(value)];
}

function isConfusable(a: string, b: string): boolean {
  if (a === b) return true;
  return CONFUSABLE.get(a)?.has(b) === true;
}

/** Visual edit distance: confusable syllable substitution costs 0. */
export function subjectVisualDistance(a: string, b: string): number {
  const A = graphemes(a);
  const B = graphemes(b);
  const m = A.length;
  const n = B.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const prev = new Array<number>(n + 1);
  const cur = new Array<number>(n + 1);
  for (let j = 0; j <= n; j += 1) prev[j] = j;

  for (let i = 1; i <= m; i += 1) {
    cur[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const subCost = isConfusable(A[i - 1]!, B[j - 1]!) ? 0 : 1;
      cur[j] = Math.min(
        prev[j]! + 1,
        cur[j - 1]! + 1,
        prev[j - 1]! + subCost,
      );
    }
    for (let j = 0; j <= n; j += 1) prev[j] = cur[j]!;
  }
  return prev[n]!;
}

function inFuzzyBand(len: number): boolean {
  return len >= MIN_FUZZY_LEN && len <= MAX_FUZZY_LEN;
}

/**
 * Map one OCR token to a configured subject name, or null.
 * Exact match wins; fuzzy only for short near-misses with a unique winner.
 */
export function matchOcrSubjectToken(
  token: string,
  subjectNames: readonly string[],
): string | null {
  const needle = normalizeOcrLabel(token);
  if (!needle || subjectNames.length === 0) return null;

  const names = subjectNames.filter((n) => normalizeOcrLabel(n).length > 0);
  // Exact NFC match (preserve first configured casing/form).
  for (const name of names) {
    if (normalizeOcrLabel(name) === needle) return name;
  }

  const needleLen = graphemes(needle).length;
  if (!inFuzzyBand(needleLen)) return null;

  let best: string | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  let tie = false;

  for (const name of names) {
    const label = normalizeOcrLabel(name);
    const labelLen = graphemes(label).length;
    if (!inFuzzyBand(labelLen)) continue;
    if (Math.abs(labelLen - needleLen) > 1) continue;

    const dist = subjectVisualDistance(needle, label);
    if (dist > MAX_VISUAL_DISTANCE) continue;
    if (dist < bestDist) {
      best = name;
      bestDist = dist;
      tie = false;
    } else if (dist === bestDist && name !== best) {
      // Same distance to two configured names — do not guess.
      if (normalizeOcrLabel(name) !== normalizeOcrLabel(best ?? '')) {
        tie = true;
      }
    }
  }

  if (tie || best == null) return null;
  return best;
}

/**
 * OCR-oriented prefix match: exact `matchSubjectPrefix` first, then fuzzy
 * leading token against known subjects (longest candidates first).
 */
export function matchOcrSubjectPrefix(
  raw: string,
  subjectNames: readonly string[],
): SubjectPrefixMatch {
  const exact = matchSubjectPrefix(raw, subjectNames);
  if (exact.subject) return exact;

  const text = raw.replace(/^\s+/, '');
  if (!text || subjectNames.length === 0) {
    return { subject: null, title: text };
  }

  const chars = graphemes(text);
  const names = [...subjectNames]
    .filter((n) => normalizeOcrLabel(n).length > 0)
    .sort(
      (a, b) =>
        graphemes(normalizeOcrLabel(b)).length -
        graphemes(normalizeOcrLabel(a)).length,
    );

  for (const name of names) {
    const labelLen = graphemes(normalizeOcrLabel(name)).length;
    if (!inFuzzyBand(labelLen)) continue;
    // Same-length prefix first, then ±1 for drop/extra syllable OCR glitches.
    for (const delta of [0, -1, 1] as const) {
      const take = labelLen + delta;
      if (!inFuzzyBand(take) || take > chars.length) continue;
      const token = chars.slice(0, take).join('');
      const matched = matchOcrSubjectToken(token, [name]);
      if (!matched) continue;
      // Prefer unique among all subjects, not only this candidate.
      const global = matchOcrSubjectToken(token, subjectNames);
      if (global !== matched) continue;

      const after = chars.slice(take).join('');
      const title = after.replace(/^\s+/, '');
      // Whole-chip lines may use distance ≤ 1 at any short length.
      // Leading fuzzy + leftover title: require 3+ syllables, or confusable-only
      // (dist 0), so "기본 풀이" does not steal a 2-char subject like 기타.
      if (title) {
        const dist = subjectVisualDistance(token, matched);
        if (labelLen < 3 && dist > 0) continue;
      }

      return { subject: matched, title };
    }
  }

  return { subject: null, title: text };
}
