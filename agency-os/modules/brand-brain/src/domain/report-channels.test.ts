import { describe, expect, it } from 'vitest';
import { validateReportChannels } from './report-channels.js';

describe('validateReportChannels', () => {
  it('keeps each channel once, in catalogue order; none means all', () => {
    expect(validateReportChannels(['facebook', 'instagram', 'facebook'])).toEqual({
      ok: true,
      value: ['instagram', 'facebook'],
    });
    expect(validateReportChannels([])).toEqual({ ok: true, value: [] });
  });

  it('refuses a name that is not on the list', () => {
    expect(validateReportChannels(['web', 'Instagram'])).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_FAILED', details: { field: 'reportChannels' } },
    });
  });
});
