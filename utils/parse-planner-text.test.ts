import { describe, expect, it } from 'vitest';

import { parsePlannerTextToDrafts } from '@/utils/parse-planner-text';

const subjects = ['전공', '교육학', '국어'];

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
      { subject: null, title: '그냥 애매한 한 줄', studiedOn: '2026-12-07' },
    ]);
    expect(drafts.find((d) => d.subject == null)?.confidence).toBe('low');
    expect(drafts.find((d) => d.subject === '전공')?.confidence).toBe('high');
  });

  it('returns empty for blank OCR', () => {
    expect(
      parsePlannerTextToDrafts('  \n•\n', {
        subjectNames: subjects,
        defaultStudiedOn: '2026-12-07',
      }),
    ).toEqual([]);
  });
});
