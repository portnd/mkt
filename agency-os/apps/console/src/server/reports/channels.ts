import type { Brand, ReportChannel, WeeklySummary } from '../api/client';
import type { ChannelResult } from '../api/content-publishing-client';

/** Which channels a brand's report is about, and what of each there is to show (ADR 0081). */

const ALL: readonly ReportChannel[] = ['web', 'instagram', 'facebook'];

/** The channels to report on: the chosen ones, or all when the brand has not chosen. */
export function reportChannels(brand: Pick<Brand, 'reportChannels'>): readonly ReportChannel[] {
  return brand.reportChannels.length === 0
    ? ALL
    : ALL.filter((channel) => brand.reportChannels.includes(channel));
}

/** The chosen channels that are social accounts, in order. */
export function socialChannels(
  channels: readonly ReportChannel[],
): readonly ChannelResult['channel'][] {
  return channels.filter((channel) => channel !== 'web');
}

export type ReportSummary = Pick<
  WeeklySummary,
  'metrics' | 'channels' | 'campaigns' | 'freshness'
> & {
  /** Some source shown here has not synced through the week. Never true without a source. */
  readonly lagging: boolean;
};

/**
 * The weekly summary for a report about `channels`. Without the web, the website's figures leave;
 * ads stay whatever is chosen, because what the client pays for is never hidden.
 */
export function reportSummary(
  summary: WeeklySummary,
  channels: readonly ReportChannel[],
): ReportSummary {
  const web = channels.includes('web');
  const freshness = web
    ? summary.freshness
    : summary.freshness.filter((source) => source.provider === 'meta_ads');
  return {
    metrics: web
      ? summary.metrics
      : summary.metrics.filter((row) => row.metric.startsWith('meta_')),
    channels: web ? summary.channels : [],
    campaigns: summary.campaigns,
    freshness,
    lagging: freshness.some((source) => source.lagging),
  };
}

/** The account has something to show for this week or its posts. */
export function hasResults(result: ChannelResult): boolean {
  return (
    result.thisWeek !== undefined || result.lastWeek !== undefined || result.topPosts.length > 0
  );
}

/** The change in percent, one decimal; undefined when either is unknown or there was nothing. */
export function changePct(now: number, before: number | undefined): number | undefined {
  if (before === undefined || before === 0) return undefined;
  return Math.round(((now - before) / before) * 1000) / 10;
}
