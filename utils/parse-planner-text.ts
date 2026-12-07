import { matchOcrSubjectPrefix } from '@/utils/match-ocr-subject';

export type ProposedStudyDraft = {
  id: string;
  subject: string | null;
  title: string;
  studiedOn: string | null;
  /** Heuristic confidence for confirm UI (unchecked when low). */
  confidence: 'high' | 'low';
  sourceLine: string;
};

export type ParsePlannerTextOptions = {
  subjectNames: readonly string[];
  /** Fallback date when a line has no date (usually the open day). */
  defaultStudiedOn: string;
  now?: Date;
  /**
   * Optional per-line OCR confidence (0–1) keyed by raw OCR line text.
   * Lines under the threshold are forced to low confidence.
   */
  ocrConfidenceByLine?: ReadonlyMap<string, number>;
  /** OCR confidence below this → low (default 0.45). */
  ocrConfidenceFloor?: number;
};

const DATE_PATTERNS: RegExp[] = [
  /\b(20\d{2})[./-](\d{1,2})[./-](\d{1,2})\b/,
  /\b(\d{2})[./-](\d{1,2})[./-](\d{1,2})\b/,
  /(\d{1,2})\s*월\s*(\d{1,2})\s*일/,
  /\b(\d{1,2})[./](\d{1,2})\b/,
];

/** Vision / heuristic floor — below this, drafts stay off until confirmed. */
export const DEFAULT_OCR_CONFIDENCE_FLOOR = 0.45;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toDateKey(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(y, m - 1, d);
  if (
    dt.getFullYear() !== y ||
    dt.getMonth() !== m - 1 ||
    dt.getDate() !== d
  ) {
    return null;
  }
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

function extractDate(
  line: string,
  now: Date,
): { dateKey: string | null; rest: string } {
  for (const pattern of DATE_PATTERNS) {
    const match = pattern.exec(line);
    if (!match) continue;
    let y: number;
    let m: number;
    let d: number;
    if (match[0].includes('월')) {
      y = now.getFullYear();
      m = Number(match[1]);
      d = Number(match[2]);
    } else if (match.length >= 4 && match[3] != null && match[1]!.length === 4) {
      y = Number(match[1]);
      m = Number(match[2]);
      d = Number(match[3]);
    } else if (match.length >= 4 && match[3] != null && match[1]!.length === 2) {
      y = 2000 + Number(match[1]);
      m = Number(match[2]);
      d = Number(match[3]);
    } else {
      y = now.getFullYear();
      m = Number(match[1]);
      d = Number(match[2]);
    }
    const dateKey = toDateKey(y, m, d);
    const rest = `${line.slice(0, match.index)}${line.slice(match.index + match[0].length)}`
      .replace(/[\s|/·•\-–—]+/g, ' ')
      .trim();
    return { dateKey, rest };
  }
  return { dateKey: null, rest: line };
}

function stripDecorators(line: string): string {
  let next = line.trim();
  next = next.replace(/^[\s\-–—*•▪◦●○◆◇□■▶▷]+/u, '');
  next = next.replace(/[\s\-–—*•▪◦●○◆◇□■▶▷]+$/u, '');
  // Unwrap a single pair of common brackets around the whole line.
  const wrapped = next.match(/^[[(【「『](.+)[\])】」』]$/u);
  if (wrapped?.[1]) next = wrapped[1].trim();
  return next.replace(/\s{2,}/g, ' ').trim();
}

function isNoiseLine(line: string): boolean {
  if (!line) return true;
  if (line.length < 2) return true;
  // Pure punctuation / page markers — keep calendar date headers for context.
  if (/^[\d\s./\-–—:：~～]+$/.test(line)) {
    if (DATE_PATTERNS.some((pattern) => pattern.test(line))) return false;
    return true;
  }
  if (/^(am|pm|오전|오후|메모|note)$/i.test(line)) return true;
  // Day planner section chips: "+ 오전 공부", "오후 공부", etc.
  if (/^[＋+]?\s*(오전|오후)(\s*공부)?$/u.test(line)) return true;
  if (/^[＋+]\s*(오전|오후).{0,8}$/u.test(line)) return true;
  return false;
}

/** True when a cleaned line is only a known (or near-miss OCR) subject chip. */
function isSubjectOnlyLine(
  cleaned: string,
  subjectNames: readonly string[],
): string | null {
  const prefix = matchOcrSubjectPrefix(cleaned, subjectNames);
  if (!prefix.subject) return null;
  const title = prefix.title.replace(/^[:：\-–—\s|/]+/u, '').trim();
  if (title) return null;
  return prefix.subject;
}

function newDraftId(): string {
  return `draft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * "과목: 내용" when prefix match missed (spacing / OCR colon variants).
 * Longest known subject wins; not capped at 4 graphemes.
 * Left side may be a near-miss OCR token rematched to settings.
 */
function matchSubjectColon(
  cleaned: string,
  subjectNames: readonly string[],
): { subject: string; title: string } | null {
  const colon = /^(.*?)\s*[:：\-–—]\s*(.+)$/u.exec(cleaned);
  if (!colon?.[1]?.trim() || !colon[2]?.trim()) return null;
  const left = colon[1].trim();
  const title = colon[2].trim();
  const prefix = matchOcrSubjectPrefix(left, subjectNames);
  // Whole left side must be the subject (no leftover title before colon).
  if (!prefix.subject || prefix.title.trim()) return null;
  return { subject: prefix.subject, title };
}

function lookupOcrConfidence(
  sourceLine: string,
  byLine: ReadonlyMap<string, number> | undefined,
): number | undefined {
  if (!byLine || byLine.size === 0) return undefined;
  const direct = byLine.get(sourceLine);
  if (typeof direct === 'number') return direct;
  const trimmed = sourceLine.trim();
  if (byLine.has(trimmed)) return byLine.get(trimmed);
  // Soft match: block text may differ only by leading bullets we stripped later.
  for (const [key, value] of byLine) {
    if (key.trim() === trimmed || stripDecorators(key) === stripDecorators(sourceLine)) {
      return value;
    }
  }
  return undefined;
}

/**
 * Turn OCR lines into proposed study drafts for confirm UI.
 * Never auto-saves — caller must present edits + explicit confirm.
 */
export function parsePlannerTextToDrafts(
  rawText: string,
  options: ParsePlannerTextOptions,
): ProposedStudyDraft[] {
  const now = options.now ?? new Date();
  const floor = options.ocrConfidenceFloor ?? DEFAULT_OCR_CONFIDENCE_FLOOR;
  // Keep noise lines in the walk so section headers can clear a pending chip.
  const lines = rawText.split(/\r?\n/).map((l) => stripDecorators(l));

  const drafts: ProposedStudyDraft[] = [];
  const seen = new Set<string>();
  // Date-only header lines set context for following rows (common planner layout).
  let currentDate = options.defaultStudiedOn;
  /**
   * Vision often returns subject chip + title as two left→right observations
   * on the same row (chip, then title). Carry the chip until the title line.
   */
  let pendingSubject: string | null = null;
  let pendingSubjectSource: string | null = null;

  for (const sourceLine of lines) {
    if (!sourceLine) continue;
    const { dateKey, rest } = extractDate(sourceLine, now);
    const cleaned = stripDecorators(rest);

    if (dateKey && isNoiseLine(cleaned)) {
      currentDate = dateKey;
      pendingSubject = null;
      pendingSubjectSource = null;
      continue;
    }

    if (isNoiseLine(cleaned)) {
      // "+ 오전 공부" etc. — drop orphan chips so the next row starts clean.
      pendingSubject = null;
      pendingSubjectSource = null;
      continue;
    }

    const subjectOnly = isSubjectOnlyLine(cleaned, options.subjectNames);
    if (subjectOnly) {
      pendingSubject = subjectOnly;
      pendingSubjectSource = sourceLine;
      continue;
    }

    const prefix = matchOcrSubjectPrefix(cleaned, options.subjectNames);
    let subject = prefix.subject;
    let title = prefix.title.replace(/^[:：\-–—\s]+/u, '').trim();

    if (!subject) {
      const colon = matchSubjectColon(cleaned, options.subjectNames);
      if (colon) {
        subject = colon.subject;
        title = colon.title;
      }
    }

    // Title-only line after a subject chip observation.
    let pairedSource: string | null = null;
    if (!subject && pendingSubject) {
      subject = pendingSubject;
      pairedSource = pendingSubjectSource;
    }
    pendingSubject = null;
    pendingSubjectSource = null;

    if (!title) continue;
    // Cap title length soft — persist layer clamps to 40.
    if (title.length > 80) title = title.slice(0, 80).trim();

    const studiedOn = dateKey ?? currentDate;
    if (dateKey) currentDate = dateKey;

    const key = `${studiedOn}|${subject ?? ''}|${title}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const ocrScore = lookupOcrConfidence(sourceLine, options.ocrConfidenceByLine);
    const chipScore = pairedSource
      ? lookupOcrConfidence(pairedSource, options.ocrConfidenceByLine)
      : undefined;
    const worstOcr = [ocrScore, chipScore].filter(
      (n): n is number => typeof n === 'number',
    );
    const ocrLow =
      worstOcr.length > 0 && Math.min(...worstOcr) < floor;
    const confidence: ProposedStudyDraft['confidence'] =
      subject && title.length >= 2 && !ocrLow ? 'high' : 'low';

    drafts.push({
      id: newDraftId(),
      subject,
      title,
      studiedOn,
      confidence,
      sourceLine: pairedSource ? `${pairedSource} ${sourceLine}` : sourceLine,
    });
  }

  return drafts;
}

/** Build line → confidence map from Vision blocks for parse options. */
export function ocrConfidenceMapFromBlocks(
  blocks: readonly { text: string; confidence?: number }[],
): Map<string, number> {
  const map = new Map<string, number>();
  for (const block of blocks) {
    const text = block.text?.trim();
    if (!text) continue;
    const score = block.confidence;
    if (typeof score !== 'number' || Number.isNaN(score)) continue;
    const prev = map.get(text);
    // Keep the lowest score when duplicate keys appear.
    map.set(text, prev == null ? score : Math.min(prev, score));
  }
  return map;
}
