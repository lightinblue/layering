import { describe, expect, it } from 'vitest';

import {
  matchOcrSubjectPrefix,
  matchOcrSubjectToken,
  subjectVisualDistance,
} from '@/utils/match-ocr-subject';

const SUBJECTS = ['전공', '교육학', '국어', '기타', '점검', '정검'] as const;

describe('subjectVisualDistance', () => {
  it('treats confusable syllables as free substitutions', () => {
    // 교↔고 is a known handwriting / Vision slip.
    expect(subjectVisualDistance('고육학', '교육학')).toBe(0);
    expect(subjectVisualDistance('정점', '정검')).toBe(0);
    expect(subjectVisualDistance('정점', '점검')).toBe(1);
  });

  it('scores a non-confusable single slip as 1', () => {
    expect(subjectVisualDistance('전고', '전공')).toBe(1);
    expect(subjectVisualDistance('물리학', '교육학')).toBeGreaterThan(1);
  });
});

describe('matchOcrSubjectToken', () => {
  it('prefers exact configured names', () => {
    expect(matchOcrSubjectToken('교육학', SUBJECTS)).toBe('교육학');
    expect(matchOcrSubjectToken(' 전공 ', SUBJECTS)).toBe('전공');
  });

  it('remaps 고육학 → 교육학', () => {
    expect(matchOcrSubjectToken('고육학', SUBJECTS)).toBe('교육학');
  });

  it('remaps other short near-misses', () => {
    expect(matchOcrSubjectToken('전고', SUBJECTS)).toBe('전공');
    expect(matchOcrSubjectToken('정점', SUBJECTS)).toBe('정검');
    expect(matchOcrSubjectToken('기라', SUBJECTS)).toBe('기타');
  });

  it('rejects unrelated strings instead of inventing subjects', () => {
    expect(matchOcrSubjectToken('미분적분', SUBJECTS)).toBeNull();
    expect(matchOcrSubjectToken('물리학', SUBJECTS)).toBeNull();
    expect(matchOcrSubjectToken('웹개발', SUBJECTS)).toBeNull();
    expect(matchOcrSubjectToken('만능틀', SUBJECTS)).toBeNull();
    expect(matchOcrSubjectToken('수학', SUBJECTS)).toBeNull();
  });

  it('rejects ambiguous ties between two configured names', () => {
    // Both are distance 1 from 전고 with no confusable edge.
    expect(matchOcrSubjectToken('전고', ['전공', '전과'])).toBeNull();
  });

  it('does not invent when the settings list is empty', () => {
    expect(matchOcrSubjectToken('교육학', [])).toBeNull();
  });

  it('matches NFC/NFD Hangul exactly after normalize', () => {
    const nfd = '교육학'.normalize('NFD');
    expect(matchOcrSubjectToken(nfd, SUBJECTS)).toBe('교육학');
  });
});

describe('matchOcrSubjectPrefix', () => {
  it('keeps exact prefix match first', () => {
    expect(matchOcrSubjectPrefix('교육학 만능틀', SUBJECTS)).toEqual({
      subject: '교육학',
      title: '만능틀',
    });
  });

  it('fuzzy-matches a leading near-miss chip', () => {
    expect(matchOcrSubjectPrefix('고육학 만능틀', SUBJECTS)).toEqual({
      subject: '교육학',
      title: '만능틀',
    });
    expect(matchOcrSubjectPrefix('고육학만능틀', SUBJECTS)).toEqual({
      subject: '교육학',
      title: '만능틀',
    });
  });

  it('does not steal a 2-char subject from an unrelated title', () => {
    expect(matchOcrSubjectPrefix('기본 풀이', SUBJECTS)).toEqual({
      subject: null,
      title: '기본 풀이',
    });
  });

  it('returns null subject for unrelated titles', () => {
    expect(matchOcrSubjectPrefix('만능틀 적용', SUBJECTS)).toEqual({
      subject: null,
      title: '만능틀 적용',
    });
  });
});
