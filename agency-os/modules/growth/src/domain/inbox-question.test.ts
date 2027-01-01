import { describe, expect, it } from 'vitest';
import {
  checkAnswer,
  checkQuestion,
  MAX_ANSWER_CHARS,
  MAX_QUESTION_CHARS,
} from './inbox-question.js';

describe('questions for a client’s bot', () => {
  it('keeps one clean line', () => {
    expect(checkQuestion('  ชอบเล็บ\n ทรงไหน? ')).toEqual({ ok: true, value: 'ชอบเล็บ ทรงไหน?' });
    expect(checkAnswer('ทรงอัลมอนด์\nสีนู้ด')).toEqual({ ok: true, value: 'ทรงอัลมอนด์ สีนู้ด' });
  });

  it.each([
    [checkQuestion, MAX_QUESTION_CHARS, 'question'],
    [checkAnswer, MAX_ANSWER_CHARS, 'answer'],
  ] as const)('takes up to the limit and refuses blank or longer text', (check, max, field) => {
    expect(check('ก'.repeat(max)).ok).toBe(true);
    for (const bad of ['', ' \n ', 'ก'.repeat(max + 1)]) {
      expect(check(bad)).toMatchObject({
        ok: false,
        error: { code: 'VALIDATION_FAILED', details: { field } },
      });
    }
  });
});
