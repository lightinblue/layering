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
};

const DATE_PATTERNS: RegExp[] = [
  /\b(20\d{2})[./-](\d{1,2})[./-](\d{1,2})\b/,
  /\b(\d{2})[./-](\d{1,2})[./-](\d{1,2})\b/,
  /(\d{1,2})\s*월\s*(\d{1,2})\s*일/,
  /\b(\d{1,2})[./](\d{1,2})\b/,
];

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
  // Pure punctuation / page markers.
  if (/^[\d\s./\-–—:：~～]+$/.test(line)) return true;
  if (/^(am|pm|오전|오후|메모|note)$/i.test(line)) return true;
  return false;
}

function newDraftId(): string {
  return `draft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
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
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => stripDecorators(l))
    .filter((l) => !isNoiseLine(l));

  const drafts: ProposedStudyDraft[] = [];
  const seen = new Set<string>();

  for (const sourceLine of lines) {
    const { dateKey, rest } = extractDate(sourceLine, now);
    const cleaned = stripDecorators(rest);
    if (isNoiseLine(cleaned)) continue;

    const prefix = matchSubjectPrefix(cleaned, options.subjectNames);
    let subject = prefix.subject;
    let title = prefix.title.replace(/^[:：\-–—\s]+/u, '').trim();

    // Also support "과목: 내용" when prefix match missed (spacing variants).
    if (!subject) {
      const colon = /^([가-힣A-Za-z0-9]{1,4})\s*[:：\-–—]\s*(.+)$/u.exec(cleaned);
      if (colon) {
        const maybe = colon[1]!;
        const hit = options.subjectNames.find((n) => n === maybe);
        if (hit) {
          subject = hit;
          title = colon[2]!.trim();
        }
      }
    }

    if (!title) continue;
    // Cap title length soft — persist layer clamps to 40.
    if (title.length > 80) title = title.slice(0, 80).trim();

    const studiedOn = dateKey ?? options.defaultStudiedOn;
    const key = `${studiedOn}|${subject ?? ''}|${title}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const confidence: ProposedStudyDraft['confidence'] =
      subject && title.length >= 2 ? 'high' : 'low';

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
