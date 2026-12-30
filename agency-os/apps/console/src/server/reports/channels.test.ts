import { describe, expect, it } from 'vitest';
import { channelResult } from '../../../test/content-publishing-fixtures';
import type { WeeklySummary } from '../api/client';
import { changePct, hasResults, reportChannels, reportSummary, socialChannels } from './channels';

const WEEK = { start: '2026-12-21', end: '2026-12-27' };
const row = (metric: WeeklySummary['metrics'][number]['metric']) => ({
  metric,
  thisWeek: 1,
  lastWeek: 1,
  fourWeekAverage: 1,
});
const source = (provider: WeeklySummary['freshness'][number]['provider'], lagging: boolean) => ({
  provider,
  account: 'a',
  status: 'active' as const,
  lagging,
});
const pair = { thisWeek: 1, lastWeek: 1 };
const summary: WeeklySummary = {
  week: WEEK,
  previousWeek: WEEK,
  averageWeeks: WEEK,
  complete: false,
  metrics: [row('sessions'), row('meta_spend')],
  channels: [
    { channel: 'Direct', currency: 'THB', sessions: pair, keyEvents: pair, revenueMinor: pair },
  ],
  campaigns: [],
  freshness: [source('ga4', true), source('meta_ads', false)],
};

describe('reportChannels', () => {
  it('is all until the brand chooses, then the chosen ones in order', () => {
    expect(reportChannels({ reportChannels: [] })).toEqual(['web', 'instagram', 'facebook']);
    const chosen = reportChannels({ reportChannels: ['facebook', 'web'] });
    expect(chosen).toEqual(['web', 'facebook']);
    expect(socialChannels(chosen)).toEqual(['facebook']);
  });
});

describe('reportSummary', () => {
  it('keeps everything with the web, and says what lags', () => {
    expect(reportSummary(summary, ['web'])).toEqual({
      metrics: summary.metrics,
      channels: summary.channels,
      campaigns: [],
      freshness: summary.freshness,
      lagging: true,
    });
  });

  it('keeps the ads alone without the web', () => {
    expect(reportSummary(summary, ['instagram'])).toEqual({
      metrics: [row('meta_spend')],
      channels: [],
      campaigns: [],
      freshness: [source('meta_ads', false)],
      lagging: false,
    });
  });

  it('does not call a report without any source incomplete', () => {
    expect(reportSummary({ ...summary, freshness: [] }, ['web']).lagging).toBe(false);
  });
});

describe('hasResults', () => {
  it('needs a week or a post', () => {
    expect(hasResults(channelResult())).toBe(true);
    const { thisWeek: _this, lastWeek: _last, ...bare } = channelResult();
    expect(hasResults(bare)).toBe(true);
    expect(hasResults({ ...bare, topPosts: [] })).toBe(false);
  });
});

describe('changePct', () => {
  it('has one decimal, and is unknown without something to compare', () => {
    expect(changePct(1200, 1000)).toBe(20);
    expect(changePct(2, 3)).toBe(-33.3);
    expect(changePct(5, 0)).toBeUndefined();
    expect(changePct(5, undefined)).toBeUndefined();
  });
});
