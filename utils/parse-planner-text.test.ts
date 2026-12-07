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

  it('pairs subject chips and titles when Vision splits a day-UI row', () => {
    // Realistic layout from 포개 day chips (left) + titles (right): Vision emits
    // left→right observations as separate lines after top→bottom sort.
    const text = [
      '교육학',
      '만능틀',
      '기타',
      '앱 개발',
      '+ 오전 공부',
      '교육학',
      '만능틀 적용, 연습',
      '교육학',
      '4-2강 완강',
      '점검',
      '주요 내용 암기',
      '점검',
      '기본 풀이',
    ].join('\n');

    const drafts = parsePlannerTextToDrafts(text, {
      subjectNames: ['교육학', '기타', '점검', '전공'],
      defaultStudiedOn: '2026-12-07',
    });

    expect(
      drafts.map((d) => ({ subject: d.subject, title: d.title, confidence: d.confidence })),
    ).toEqual([
      { subject: '교육학', title: '만능틀', confidence: 'high' },
      { subject: '기타', title: '앱 개발', confidence: 'high' },
      { subject: '교육학', title: '만능틀 적용, 연습', confidence: 'high' },
      { subject: '교육학', title: '4-2강 완강', confidence: 'high' },
      { subject: '점검', title: '주요 내용 암기', confidence: 'high' },
      { subject: '점검', title: '기본 풀이', confidence: 'high' },
    ]);
  });

  it('skips section headers and keeps same-line subject prefixes', () => {
    const drafts = parsePlannerTextToDrafts(
      ['+ 오후 공부', '교육학 별 개수 표시', '오후 공부'].join('\n'),
      {
        subjectNames: ['교육학', '점검'],
        defaultStudiedOn: '2026-12-07',
      },
    );
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({
      subject: '교육학',
      title: '별 개수 표시',
      confidence: 'high',
    });
  });

  it('drops an orphan subject chip with no following title', () => {
    const drafts = parsePlannerTextToDrafts('교육학\n', {
      subjectNames: subjects,
      defaultStudiedOn: '2026-12-07',
    });
    expect(drafts).toEqual([]);
  });

  it('rematches OCR near-miss subject chips to settings names', () => {
    const text = [
      '고육학',
      '만능틀',
      '전고',
      '기출 3회',
      '고육학: 측정평가 요약',
      '미분적분',
      '웹 개발',
    ].join('\n');

    const drafts = parsePlannerTextToDrafts(text, {
      subjectNames: subjects,
      defaultStudiedOn: '2026-12-07',
    });

    expect(
      drafts.map((d) => ({ subject: d.subject, title: d.title })),
    ).toEqual([
      { subject: '교육학', title: '만능틀' },
      { subject: '전공', title: '기출 3회' },
      { subject: '교육학', title: '측정평가 요약' },
      { subject: null, title: '미분적분' },
      { subject: null, title: '웹 개발' },
    ]);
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
