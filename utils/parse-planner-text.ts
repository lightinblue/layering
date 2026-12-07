import { matchSubjectPrefix } from '@/utils/parse-subject-prefix';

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
  return false;
}

function newDraftId(): string {
  return `draft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * "과목: 내용" when prefix match missed (spacing / OCR colon variants).
 * Longest known subject wins; not capped at 4 graphemes.
 */
function matchSubjectColon(
  cleaned: string,
  subjectNames: readonly string[],
): { subject: string; title: string } | null {
  const names = [...subjectNames]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  for (const name of names) {
    const pattern = new RegExp(
      `^${escapeRegExp(name)}\\s*[:：\\-–—]\\s*(.+)$`,
      'u',
    );
    const hit = pattern.exec(cleaned);
    if (hit?.[1]?.trim()) {
      return { subject: name, title: hit[1].trim() };
    }
  }
  return null;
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
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => stripDecorators(l))
    .filter((l) => !isNoiseLine(l));

  const drafts: ProposedStudyDraft[] = [];
  const seen = new Set<string>();
  // Date-only header lines set context for following rows (common planner layout).
  let currentDate = options.defaultStudiedOn;

  for (const sourceLine of lines) {
    const { dateKey, rest } = extractDate(sourceLine, now);
    const cleaned = stripDecorators(rest);

    if (dateKey && isNoiseLine(cleaned)) {
      currentDate = dateKey;
      continue;
    }

    if (isNoiseLine(cleaned)) continue;

    const prefix = matchSubjectPrefix(cleaned, options.subjectNames);
    let subject = prefix.subject;
    let title = prefix.title.replace(/^[:：\-–—\s]+/u, '').trim();

    if (!subject) {
      const colon = matchSubjectColon(cleaned, options.subjectNames);
      if (colon) {
        subject = colon.subject;
        title = colon.title;
      }
    }

    if (!title) continue;
    // Cap title length soft — persist layer clamps to 40.
    if (title.length > 80) title = title.slice(0, 80).trim();

    const studiedOn = dateKey ?? currentDate;
    if (dateKey) currentDate = dateKey;

    const key = `${studiedOn}|${subject ?? ''}|${title}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const ocrScore = lookupOcrConfidence(sourceLine, options.ocrConfidenceByLine);
    const ocrLow = typeof ocrScore === 'number' && ocrScore < floor;
    const confidence: ProposedStudyDraft['confidence'] =
      subject && title.length >= 2 && !ocrLow ? 'high' : 'low';

    drafts.push({
      id: newDraftId(),
      subject,
      title,
      studiedOn,
      confidence,
      sourceLine,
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
