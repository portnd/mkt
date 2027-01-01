import type { Database, ScopedTransaction } from '@agency-os/db';
import type { IdGenerator, TenantId } from '@agency-os/kernel';
import { sql } from 'kysely';
import type {
  AccountRef,
  ChannelResultsStore,
  ChannelTenantDirectory,
} from '../application/channel-ports.js';
import { CHANNEL_POST_KINDS } from '../domain/channel-results.js';
import type { PostNumbers } from '../domain/post-insights.js';
import { ACCOUNT_COLUMNS, toAccount } from './kysely-publishing.js';
import { narrow } from './narrow.js';

/** Posts written per statement, far below PostgreSQL's limit on parameters. */
const POSTS_PER_INSERT = 100;

const count = (value: string | null): number | null => (value === null ? null : Number(value));

/** Only the numbers that are known: one refused now does not erase one read before. */
const known = (numbers: PostNumbers) => ({
  ...(numbers.reach !== null && { reach: numbers.reach }),
  ...(numbers.engagements !== null && { engagements: numbers.engagements }),
  ...(numbers.saves !== null && { saves: numbers.saves }),
  ...(numbers.shares !== null && { shares: numbers.shares }),
});

export function channelResultsStore(
  trx: ScopedTransaction,
  tenantId: TenantId,
  ids: IdGenerator,
): ChannelResultsStore {
  const accounts = () =>
    trx.selectFrom('content.channel_accounts').where('tenant_id', '=', tenantId);
  const weeksOf = (account: AccountRef) =>
    trx
      .selectFrom('content.channel_weeks')
      .where('tenant_id', '=', tenantId)
      .where('brand_id', '=', account.brandId)
      .where('account_id', '=', account.id)
      .where('external_id', '=', account.externalId);
  const postsOf = (account: AccountRef) =>
    trx
      .selectFrom('content.channel_posts')
      .where('tenant_id', '=', tenantId)
      .where('brand_id', '=', account.brandId)
      .where('account_id', '=', account.id)
      .where('external_id', '=', account.externalId);
  const owner = (account: AccountRef) => ({
    tenant_id: tenantId,
    brand_id: account.brandId,
    account_id: account.id,
    external_id: account.externalId,
  });

  return {
    async activeAccounts() {
      const rows = await accounts()
        .select(ACCOUNT_COLUMNS)
        .where('status', '=', 'active')
        .orderBy('id')
        .execute();
      return rows.map(toAccount);
    },

    async readings(brandId) {
      const rows = await accounts()
        .select([...ACCOUNT_COLUMNS, 'insights_read_at', 'insights_error'])
        .where('brand_id', '=', brandId)
        .orderBy('channel')
        .execute();
      return rows.map((row) => ({
        account: toAccount(row),
        readAt: row.insights_read_at,
        error: row.insights_error,
      }));
    },

    async setReading(account, at, error) {
      await trx
        .updateTable('content.channel_accounts')
        .set({ insights_read_at: at, insights_error: error })
        .where('tenant_id', '=', tenantId)
        .where('id', '=', account.id)
        // The account may have been replaced while it was read.
        .where('external_id', '=', account.externalId)
        .execute();
    },

    async weeks(account, from, to) {
      const rows = await weeksOf(account)
        .select([
          sql<string>`week_start::text`.as('week_start'),
          'followers',
          'reach',
          'views',
          'engagements',
          'profile_views',
          'link_clicks',
          'collected_at',
        ])
        .where('week_start', '>=', sql<Date>`${from}::date`)
        .where('week_start', '<=', sql<Date>`${to}::date`)
        .orderBy('content.channel_weeks.week_start')
        .execute();
      return rows.map((row) => ({
        weekStart: row.week_start,
        followers: count(row.followers),
        reach: count(row.reach),
        views: count(row.views),
        engagements: count(row.engagements),
        profileViews: count(row.profile_views),
        linkClicks: count(row.link_clicks),
        collectedAt: row.collected_at,
      }));
    },

    async saveWeek(account, week) {
      await trx
        .insertInto('content.channel_weeks')
        .values({
          id: ids.next(),
          ...owner(account),
          week_start: sql<Date>`${week.weekStart}::date`,
          followers: week.followers,
          reach: week.reach,
          views: week.views,
          engagements: week.engagements,
          profile_views: week.profileViews,
          link_clicks: week.linkClicks,
          collected_at: week.collectedAt,
        })
        .onConflict((conflict) =>
          conflict
            .columns(['tenant_id', 'brand_id', 'account_id', 'external_id', 'week_start'])
            .doUpdateSet({
              followers: sql`coalesce(excluded.followers, channel_weeks.followers)`,
              reach: sql`coalesce(excluded.reach, channel_weeks.reach)`,
              views: sql`coalesce(excluded.views, channel_weeks.views)`,
              engagements: sql`coalesce(excluded.engagements, channel_weeks.engagements)`,
              profile_views: sql`coalesce(excluded.profile_views, channel_weeks.profile_views)`,
              link_clicks: sql`coalesce(excluded.link_clicks, channel_weeks.link_clicks)`,
              collected_at: sql`excluded.collected_at`,
            }),
        )
        .execute();
    },

    async savePosts(account, posts) {
      // A list that repeats a post would touch its row twice in one statement.
      const unique = [...new Map(posts.map((post) => [post.externalId, post])).values()];
      for (let from = 0; from < unique.length; from += POSTS_PER_INSERT) {
        await trx
          .insertInto('content.channel_posts')
          .values(
            unique.slice(from, from + POSTS_PER_INSERT).map((post) => ({
              id: ids.next(),
              ...owner(account),
              post_external_id: post.externalId,
              kind: post.kind,
              excerpt: post.excerpt,
              permalink: post.permalink,
              posted_at: post.postedAt,
            })),
          )
          .onConflict((conflict) =>
            conflict
              .columns(['tenant_id', 'brand_id', 'account_id', 'external_id', 'post_external_id'])
              .doUpdateSet({
                kind: sql`excluded.kind`,
                excerpt: sql`excluded.excerpt`,
                permalink: sql`excluded.permalink`,
              })
              // Most posts never change: leave their rows alone.
              .where(
                sql<boolean>`(channel_posts.kind, channel_posts.excerpt, channel_posts.permalink)
                  IS DISTINCT FROM (excluded.kind, excluded.excerpt, excluded.permalink)`,
              ),
          )
          .execute();
      }
    },

    async postsToRead(account, window, limit) {
      const rows = await postsOf(account)
        .select(['post_external_id', 'kind'])
        .where('posted_at', '>=', window.from)
        .where((eb) =>
          eb.or([
            eb('asked_at', 'is', null),
            eb.and([
              eb('asked_at', '<=', window.askedBefore),
              eb.or([eb('collected_at', 'is', null), eb('posted_at', '>=', window.youngFrom)]),
            ]),
          ]),
        )
        .orderBy('asked_at', (order) => order.asc().nullsFirst())
        .orderBy('posted_at', 'desc')
        .limit(limit)
        .execute();
      return rows.map((row) => ({
        externalId: row.post_external_id,
        kind: narrow(CHANNEL_POST_KINDS, row.kind, 'channel post kind'),
      }));
    },

    async notePost(account, externalId, at, answer) {
      const metrics = answer?.metrics ?? null;
      await trx
        .updateTable('content.channel_posts')
        .set({
          asked_at: at,
          ...(answer !== undefined && { collected_at: at }),
          ...(metrics !== null && known(metrics)),
        })
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', account.brandId)
        .where('account_id', '=', account.id)
        .where('external_id', '=', account.externalId)
        .where('post_external_id', '=', externalId)
        .execute();
    },

    async countPosts(account, from) {
      const row = await postsOf(account)
        .select((eb) => eb.fn.countAll<string>().as('posts'))
        .where('posted_at', '>=', from)
        .executeTakeFirstOrThrow();
      return Number(row.posts);
    },

    async topPosts(account, from, limit) {
      const rows = await postsOf(account)
        .select([
          'post_external_id',
          'kind',
          'excerpt',
          'permalink',
          'posted_at',
          'reach',
          'engagements',
          'saves',
          'shares',
        ])
        .where('posted_at', '>=', from)
        .orderBy(sql`coalesce(saves, 0) + shares`, (order) => order.desc().nullsLast())
        .orderBy('reach', (order) => order.desc().nullsLast())
        .orderBy('posted_at', 'desc')
        .limit(limit)
        .execute();
      return rows.map((row) => ({
        externalId: row.post_external_id,
        kind: narrow(CHANNEL_POST_KINDS, row.kind, 'channel post kind'),
        excerpt: row.excerpt,
        permalink: row.permalink,
        postedAt: row.posted_at,
        metrics:
          row.reach === null && row.engagements === null && row.shares === null
            ? null
            : {
                reach: count(row.reach),
                engagements: count(row.engagements),
                saves: count(row.saves),
                shares: count(row.shares),
              },
      }));
    },
  };
}

/** Tenants with an active account, read as the scheduler role, which sees nothing else. */
export function createChannelTenantDirectory(scheduler: Database): ChannelTenantDirectory {
  return {
    async withAccounts(page) {
      let query = scheduler
        .selectFrom('content.channel_accounts')
        .select('tenant_id')
        .distinct()
        .where('status', '=', 'active')
        .orderBy('tenant_id')
        .limit(page.limit);
      if (page.after !== undefined) query = query.where('tenant_id', '>', page.after);
      return (await query.execute()).map((row) => row.tenant_id as TenantId);
    },
  };
}
