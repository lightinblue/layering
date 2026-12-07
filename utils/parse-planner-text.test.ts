import { describe, expect, it } from 'vitest';

import {
  ocrConfidenceMapFromBlocks,
  parsePlannerTextToDrafts,
} from '@/utils/parse-planner-text';

const subjects = ['전공', '교육학', '국어', '사회문화'];

describe('parsePlannerTextToDrafts', () => {
  it('parses subject-prefixed lines and dates without auto-saving noise', () => {
    const text = [
      '2026.12.07',
      '전공 만능틀 암기',
      '교육학: 측정평가 요약',
      '메모',
      '•',
      '12/8 국어 문학사 흐름',
      '그냥 애매한 한 줄',
    ].join('\n');

    const drafts = parsePlannerTextToDrafts(text, {
      subjectNames: subjects,
      defaultStudiedOn: '2026-12-07',
      now: new Date('2026-12-07T03:00:00+09:00'),
    });

    expect(drafts.map((d) => ({ subject: d.subject, title: d.title, studiedOn: d.studiedOn }))).toEqual([
      { subject: '전공', title: '만능틀 암기', studiedOn: '2026-12-07' },
      { subject: '교육학', title: '측정평가 요약', studiedOn: '2026-12-07' },
      { subject: '국어', title: '문학사 흐름', studiedOn: '2026-12-08' },
      // Inline date on the previous line updates context for undated rows.
      { subject: null, title: '그냥 애매한 한 줄', studiedOn: '2026-12-08' },
    ]);
    expect(drafts.find((d) => d.subject == null)?.confidence).toBe('low');
    expect(drafts.find((d) => d.subject === '전공')?.confidence).toBe('high');
  });

  it('carries a date-only header forward to following lines', () => {
    const text = [
      '12월 9일',
      '전공 기출 3회',
      '교육학 지도안',
    ].join('\n');

    const drafts = parsePlannerTextToDrafts(text, {
      subjectNames: subjects,
      defaultStudiedOn: '2026-12-01',
      now: new Date('2026-12-07T03:00:00+09:00'),
    });

    expect(drafts.map((d) => d.studiedOn)).toEqual([
      '2026-12-09',
      '2026-12-09',
    ]);
  });

  it('matches long subject names with a colon separator', () => {
    const drafts = parsePlannerTextToDrafts('사회문화: 계층이동 정리', {
      subjectNames: subjects,
      defaultStudiedOn: '2026-12-07',
    });
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({
      subject: '사회문화',
      title: '계층이동 정리',
      confidence: 'high',
    });
  });

  it('forces low confidence when Vision score is below the floor', () => {
    const line = '전공 만능틀 암기';
    const drafts = parsePlannerTextToDrafts(line, {
      subjectNames: subjects,
      defaultStudiedOn: '2026-12-07',
      ocrConfidenceByLine: new Map([[line, 0.2]]),
    });
    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.confidence).toBe('low');
  });

  it('returns empty for blank OCR', () => {
    expect(
      parsePlannerTextToDrafts('  \n•\n', {
        subjectNames: subjects,
        defaultStudiedOn: '2026-12-07',
      }),
    ).toEqual([]);
  });

  it('dedupes identical subject/title/date rows', () => {
    const drafts = parsePlannerTextToDrafts(
      ['전공 같은 줄', '전공 같은 줄'].join('\n'),
      {
        subjectNames: subjects,
        defaultStudiedOn: '2026-12-07',
      },
    );
    expect(drafts).toHaveLength(1);
  });
});

describe('ocrConfidenceMapFromBlocks', () => {
  it('keeps the lowest score for duplicate lines', () => {
    const map = ocrConfidenceMapFromBlocks([
      { text: '전공 A', confidence: 0.9 },
      { text: '전공 A', confidence: 0.3 },
      { text: '  ', confidence: 1 },
      { text: '국어 B' },
    ]);
    expect(map.get('전공 A')).toBe(0.3);
    expect(map.has('국어 B')).toBe(false);
  });
});
