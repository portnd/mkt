import { describe, expect, it } from 'vitest';
import {
  checkTemplateName,
  checkTemplateOrder,
  MAX_TEMPLATE_TITLE_CHARS,
  MAX_TEMPLATE_USE_CHARS,
  TEMPLATE_GROUP_IDS,
} from './production-template.js';

const field = (result: ReturnType<typeof checkTemplateOrder>) =>
  result.ok ? 'ok' : result.error.details?.['field'];

describe('checkTemplateOrder', () => {
  it('trims the words and keeps a known group', () => {
    expect(checkTemplateOrder({ title: ' ถาม-ตอบ ', use: ' ราคา ', group: 'care' })).toEqual({
      ok: true,
      value: { title: 'ถาม-ตอบ', use: 'ราคา', group: 'care' },
    });
    expect(TEMPLATE_GROUP_IDS).toEqual(['hook', 'work', 'care']);
  });

  it('names the field that is empty, too long or unknown', () => {
    const fine = { title: 'ก', use: 'ข', group: 'hook' };
    expect(field(checkTemplateOrder({ ...fine, title: '  ' }))).toBe('title');
    expect(
      field(checkTemplateOrder({ ...fine, title: 'ก'.repeat(MAX_TEMPLATE_TITLE_CHARS + 1) })),
    ).toBe('title');
    expect(
      field(checkTemplateOrder({ ...fine, title: 'ก'.repeat(MAX_TEMPLATE_TITLE_CHARS) })),
    ).toBe('ok');
    expect(field(checkTemplateOrder({ ...fine, use: '' }))).toBe('use');
    expect(
      field(checkTemplateOrder({ ...fine, use: 'ข'.repeat(MAX_TEMPLATE_USE_CHARS + 1) })),
    ).toBe('use');
    expect(field(checkTemplateOrder({ ...fine, group: 'sales' }))).toBe('group');
  });
});

describe('checkTemplateName', () => {
  it('takes lower-case words joined by single dashes, up to 40', () => {
    for (const name of ['worry-answer', 'a', 'rest-day-2', 'x'.repeat(40)]) {
      expect(checkTemplateName(name)).toEqual({ ok: true, value: name });
    }
  });

  it('refuses the console page name, capitals, Thai, and stray dashes', () => {
    for (const name of ['new', 'Rest', 'พัก', 'a--b', '-a', 'a-', '', 'x'.repeat(41), 'a/b']) {
      expect(checkTemplateName(name).ok).toBe(false);
    }
  });
});
