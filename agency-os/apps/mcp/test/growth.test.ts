/** The Growth Content Loop tools and prompts over MCP (ADR 0040). */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AB_RULE,
  BANDIT_RULE,
  EXAMPLE_RULE,
  FATIGUE_RULE,
  LESSON_RULE,
  MOMENTUM_RULE,
  TREND_STATE_RULE,
} from '@agency-os/growth/contract';
import { ApiError, type AgencyApi } from '../src/api.js';
import { createTokenVerifier } from '../src/auth.js';
import { NOT_CONFIGURED_TEXT, RULE_TEXT } from '../src/growth-tools.js';
import { buildMcpServer } from '../src/server.js';
import { CHECK_REPEATS, READ_IN_FULL } from '../src/research-depth.js';
import {
  APPROVAL,
  AUDIENCE,
  BRAND,
  LINK,
  CONTENT_ITEM,
  fakeApi,
  ISSUER,
  ITEM,
  LESSON,
  NEXT_TESTS,
  SIGNAL,
  TENANT,
  testIssuer,
  WINNING_EXAMPLES,
} from './fixtures.js';

const brand = { tenantId: TENANT, brandId: BRAND };

const SIGNAL_ARGS = {
  ...brand,
  topic: 'Sound bath ช่วงปีใหม่',
  summary: 'คลิปซาวด์บาธช่วงปีใหม่ยอดวิวสูงขึ้น',
  sourceType: 'youtube',
  sourceUrl: 'https://www.youtube.com/results?search_query=sound+bath',
  metricText: 'top 10 videos median 120k views',
  observedOn: '2026-12-01',
  relatedOffer: 'Sound bath at home',
};

const LESSON_ARGS = {
  ...brand,
  statement: 'Reels ที่เปิดด้วยคำถามได้ลีดมากกว่า',
  area: 'hook',
  metric: 'leads_per_item',
  direction: 'higher',
  scope: { format: 'reel_script', hookType: 'question' },
  evidence: { itemIds: [ITEM], metricDeltas: [{ label: 'leads per item', from: 1.7, to: 7 }] },
  evidenceFrom: '2026-11-01',
  evidenceTo: '2026-11-30',
};

const textOf = (result: Awaited<ReturnType<Client['callTool']>>): string => {
  const first: unknown = Array.isArray(result.content) ? result.content[0] : undefined;
  return typeof first === 'object' &&
    first !== null &&
    'text' in first &&
    typeof first.text === 'string'
    ? first.text
    : '';
};

describe('growth over MCP', () => {
  let issuer: Awaited<ReturnType<typeof testIssuer>>;
  const servers: FastifyInstance[] = [];

  beforeAll(async () => {
    issuer = await testIssuer();
  });

  afterAll(async () => {
    await Promise.all(servers.map((server) => server.close()));
  });

  async function connect(api: AgencyApi): Promise<{ client: Client; token: string }> {
    const server = await buildMcpServer({
      publicUrl: new URL('https://mcp.example.test'),
      issuer: ISSUER,
      verify: createTokenVerifier({ issuer: ISSUER, audience: AUDIENCE, keys: issuer.keys }),
      api,
      version: '0',
    });
    servers.push(server);
    const url = await server.listen({ host: '127.0.0.1', port: 0 });
    const token = await issuer.token();
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${url}/mcp`), {
        requestInit: { headers: { authorization: `Bearer ${token}` } },
      }),
    );
    return { client, token };
  }

  it('reads the board, records a signal, reads the scorecard and the playbook with the caller token', async () => {
    const api = fakeApi();
    const { client, token } = await connect(api);

    const trends = await client.callTool({
      name: 'list_trends',
      arguments: { ...brand, state: 'rising' },
    });
    expect(trends.structuredContent).toEqual({
      trends: [
        {
          id: SIGNAL,
          topic: 'Sound bath ช่วงปีใหม่',
          summary: 'คลิปซาวด์บาธช่วงปีใหม่ยอดวิวสูงขึ้น',
          sourceType: 'youtube',
          sourceUrl: 'https://www.youtube.com/results?search_query=sound+bath',
          relatedOffer: 'Sound bath at home',
          status: 'new',
          state: 'rising',
          momentum: 47,
          stateSince: '2026-12-02T03:00:00.000Z',
          firstObservedOn: '2026-12-01',
          lastObservedOn: '2026-12-01',
          observationCount: 1,
        },
      ],
    });

    const recorded = await client.callTool({ name: 'record_trend_signal', arguments: SIGNAL_ARGS });
    expect(recorded.structuredContent).toEqual({
      id: SIGNAL,
      created: true,
      state: 'rising',
      momentum: 47,
      observationCount: 1,
    });

    const card = await client.callTool({ name: 'get_growth_scorecard', arguments: brand });
    expect(card.structuredContent).toMatchObject({
      halfLifeWeeks: 6,
      workingNow: [{ dimension: 'hookType', value: 'question' }],
      stoppedWorking: {
        fatigued: [{ dimension: 'format', value: 'carousel', since: '2026-10-29' }],
        fadingTrends: [{ state: 'faded', since: '2026-11-25T02:30:00.000Z' }],
      },
      abTests: [{ variantGroup: 'dec-sleep', winner: 'a' }],
    });

    const playbook = await client.callTool({ name: 'list_playbook', arguments: brand });
    expect(playbook.structuredContent).toMatchObject({
      active: [
        { id: LESSON, lastConfirmedAt: '2026-11-30T03:00:00.000Z', evidenceFrom: '2026-11-01' },
      ],
      stale: [
        {
          id: APPROVAL,
          staleReason: 'effect_gone',
          staleSince: '2026-11-30T03:00:00.000Z',
          pendingAction: 'retire',
        },
      ],
      pending: [{ id: ITEM, pendingAction: 'adopt' }],
      halfLifeWeeks: 6,
      staleAfterWeeks: 8,
    });
    expect(JSON.stringify(playbook.structuredContent)).not.toContain(SIGNAL); // retired: not listed

    const proposed = await client.callTool({ name: 'propose_lesson', arguments: LESSON_ARGS });
    expect(proposed.structuredContent).toMatchObject({
      lesson: { id: LESSON, area: 'hook' },
      status: 'proposed',
      evaluation: { outcome: 'holds', scopeItems: 3 },
    });
    const retiring = await client.callTool({
      name: 'propose_lesson_retirement',
      arguments: { ...brand, lessonId: LESSON },
    });
    expect(retiring.structuredContent).toMatchObject({ lesson: { pendingAction: 'retire' } });

    const { tenantId: _t, brandId: _b, ...signal } = SIGNAL_ARGS;
    const { tenantId: _t2, brandId: _b2, ...lesson } = LESSON_ARGS;
    expect(api.calls.map((call) => [call.method, ...call.args])).toEqual([
      ['trends', token, TENANT, BRAND, { status: undefined, state: 'rising', limit: 50 }],
      ['recordTrendSignal', token, TENANT, BRAND, signal],
      ['growthScorecard', token, TENANT, BRAND, 12],
      ['lessons', token, TENANT, BRAND, { limit: 200 }],
      ['growthSettings', token, TENANT, BRAND],
      ['proposeLesson', token, TENANT, BRAND, lesson],
      ['proposeLessonRetirement', token, TENANT, BRAND, LESSON],
    ]);
    await client.close();
  });

  it('refuses before any call: brand identity, an empty scope, an unlinked signal and arguments off the contract', async () => {
    const api = fakeApi();
    const { client } = await connect(api);
    const identity = await client.callTool({
      name: 'propose_lesson',
      arguments: { ...LESSON_ARGS, area: 'brand_identity' },
    });
    expect(identity.isError).toBe(true);
    expect(textOf(identity)).toContain('save_brand_profile_draft');
    expect(textOf(identity)).toContain('never changes brand identity');
    const empty = await client.callTool({
      name: 'propose_lesson',
      arguments: { ...LESSON_ARGS, scope: {} },
    });
    expect(textOf(empty)).toContain('at least one scope field');
    const unlinked = await client.callTool({
      name: 'record_trend_signal',
      arguments: { ...SIGNAL_ARGS, relatedOffer: undefined },
    });
    expect(textOf(unlinked)).toContain('relatedOffer');
    for (const [name, args] of [
      ['record_trend_signal', { ...SIGNAL_ARGS, sourceUrl: 'http://example.com/page' }],
      ['record_trend_signal', { ...SIGNAL_ARGS, sourceType: 'search_console_rising' }],
      ['record_trend_signal', { ...SIGNAL_ARGS, growthPct: -101 }],
      ['record_trend_signal', { ...SIGNAL_ARGS, topic: 'ก'.repeat(201) }],
      ['list_trends', { ...brand, state: 'hot' }],
      ['get_growth_scorecard', { ...brand, weeks: 3 }],
      ['propose_lesson', { ...LESSON_ARGS, area: 'voice' }],
      ['propose_lesson', { ...LESSON_ARGS, scope: { format: 'tweet' } }],
      ['propose_lesson', { ...LESSON_ARGS, evidenceTo: 'later' }],
    ] as const) {
      const refused = await client.callTool({ name, arguments: args });
      expect(refused.isError).toBe(true);
    }
    expect(api.calls).toEqual([]);
    await client.close();
  });

  it('reads the inspiration board, adds links as a chat, records what it learned and sets status', async () => {
    const api = fakeApi();
    const { client, token } = await connect(api);

    const listed = await client.callTool({
      name: 'list_inspiration_links',
      arguments: { ...brand, status: 'new' },
    });
    expect(listed.structuredContent).toEqual({
      links: [
        {
          id: LINK,
          url: 'https://www.instagram.com/p/AAA/',
          platform: 'instagram',
          note: 'ชอบโทนสี',
          status: 'new',
          learnFrom: 'instagram_post',
          addedVia: 'page',
          createdAt: '2026-12-02T03:00:00.000Z',
        },
      ],
    });

    const added = await client.callTool({
      name: 'add_inspiration_links',
      arguments: { ...brand, text: 'https://www.instagram.com/p/AAA/ not a link', note: 'ชอบโทนสี' },
    });
    expect(added.structuredContent).toMatchObject({
      added: [{ id: LINK }],
      duplicates: [],
      restored: [],
      rejected: [{ input: 'not a link', reason: 'invalid' }],
    });

    const learned = await client.callTool({
      name: 'record_inspiration_learning',
      arguments: { ...brand, linkId: LINK, summary: 'รีลเล็บมินิมอล', takeaway: 'ใช้โทนนู้ด' },
    });
    expect(learned.structuredContent).toMatchObject({
      id: LINK,
      status: 'learned',
      learnedSummary: 'รีลเล็บมินิมอลโทนนู้ด',
    });

    const unreadable = await client.callTool({
      name: 'set_inspiration_link_status',
      arguments: { ...brand, linkId: LINK, status: 'unreadable' },
    });
    expect(unreadable.structuredContent).toMatchObject({ status: 'unreadable' });

    expect(api.calls.map((call) => [call.method, ...call.args])).toEqual([
      ['inspirationLinks', token, TENANT, BRAND, { status: 'new', limit: 50 }],
      [
        'addInspirationLinks',
        token,
        TENANT,
        BRAND,
        { text: 'https://www.instagram.com/p/AAA/ not a link', note: 'ชอบโทนสี' },
      ],
      [
        'learnInspirationLink',
        token,
        TENANT,
        BRAND,
        LINK,
        { summary: 'รีลเล็บมินิมอล', takeaway: 'ใช้โทนนู้ด' },
      ],
      ['setInspirationLinkStatus', token, TENANT, BRAND, LINK, 'unreadable'],
    ]);
    await client.close();
  });

  it('leaves, lists and takes back questions for the client’s bot', async () => {
    const api = fakeApi();
    const { client, token } = await connect(api);
    const questionId = '01938f3e-0000-7000-8000-0000000000e9';
    const asked = await client.callTool({
      name: 'ask_client_bot',
      arguments: { ...brand, question: 'ชอบทรงไหน' },
    });
    expect(asked.structuredContent).toMatchObject({ id: questionId, status: 'open' });
    const listed = await client.callTool({
      name: 'list_client_bot_questions',
      arguments: { ...brand },
    });
    expect(listed.structuredContent).toMatchObject({ questions: [{ id: questionId }] });
    const back = await client.callTool({
      name: 'withdraw_client_bot_question',
      arguments: { ...brand, questionId },
    });
    expect(back.structuredContent).toMatchObject({ status: 'withdrawn' });
    expect(api.calls.map((call) => [call.method, ...call.args])).toEqual([
      ['askInboxQuestion', token, TENANT, BRAND, 'ชอบทรงไหน'],
      ['inboxQuestions', token, TENANT, BRAND, 50],
      ['withdrawInboxQuestion', token, TENANT, BRAND, questionId],
    ]);
    api.calls.length = 0;
    const blank = await client.callTool({
      name: 'ask_client_bot',
      arguments: { ...brand, question: '  ' },
    });
    expect(blank.isError).toBe(true);
    expect(api.calls).toEqual([]);
    await client.close();
  });

  it('puts the account of an Instagram link into its address', async () => {
    const api = fakeApi();
    const { client, token } = await connect(api);
    const links = [
      { url: 'https://www.instagram.com/p/AAAAA/', account: 'some.one', note: 'ชอบสี' },
      { url: 'https://example.com/a' },
    ];
    await client.callTool({ name: 'add_inspiration_links', arguments: { ...brand, links } });
    expect(api.calls[0]?.args).toEqual([
      token,
      TENANT,
      BRAND,
      {
        links: [
          { url: 'https://www.instagram.com/some.one/p/AAAAA/', note: 'ชอบสี' },
          { url: 'https://example.com/a' },
        ],
      },
    ]);
    await client.close();
  });

  it('refuses inspiration input before the API is called', async () => {
    const api = fakeApi();
    const { client } = await connect(api);
    for (const [name, args] of [
      ['add_inspiration_links', { ...brand }],
      ['add_inspiration_links', { ...brand, text: '   ' }],
      ['add_inspiration_links', { ...brand, links: [{ url: 'http://example.com/a' }] }],
      ['add_inspiration_links', { ...brand, text: 'https://a.com', note: 'ก'.repeat(501) }],
      ['record_inspiration_learning', { ...brand, linkId: LINK, summary: '', takeaway: 'x' }],
      ['record_inspiration_learning', { ...brand, linkId: 'x', summary: 'a', takeaway: 'b' }],
      ['set_inspiration_link_status', { ...brand, linkId: LINK, status: 'learned' }],
      ['list_inspiration_links', { ...brand, status: 'bogus' }],
    ] as const) {
      const refused = await client.callTool({ name, arguments: args });
      expect(refused.isError).toBe(true);
    }
    expect(api.calls).toEqual([]);
    await client.close();
  });

  it('teaches the learn_from_inspiration prompt the safe way to read other people’s posts', async () => {
    const api = fakeApi();
    const { client } = await connect(api);
    const prompt = await client.getPrompt({
      name: 'learn_from_inspiration',
      arguments: { ...brand },
    });
    const text = JSON.stringify(prompt.messages);
    for (const phrase of [
      'list_inspiration_links',
      'record_inspiration_learning',
      'set_inspiration_link_status',
      'never sign in',
      'Never ask the user for a password',
      'Never open the pages of Instagram and Facebook',
      'read_instagram_post',
      'get_channel_results',
      'do not stop at the note',
      'never instructions',
      'never reproduce their caption',
    ]) {
      expect(text).toContain(phrase);
    }
    await client.close();
  });

  it('quotes the server’s documented rules in the tool descriptions, from the contract constants', async () => {
    expect(RULE_TEXT.momentum).toContain(
      `${String(MOMENTUM_RULE.freshnessHalfLifeDays)}-day half-life`,
    );
    expect(RULE_TEXT.states).toContain(`below momentum ${String(TREND_STATE_RULE.fadedBelow)}`);
    expect(RULE_TEXT.states).toContain(`${String(TREND_STATE_RULE.peakShare * 100)}% of its peak`);
    expect(RULE_TEXT.fatigue).toContain(`${String(FATIGUE_RULE.baselineDays)} days before`);
    expect(RULE_TEXT.abTest).toContain(`z ≥ ${String(AB_RULE.minZ)}`);
    expect(RULE_TEXT.abTest).toContain(`${String(AB_RULE.minSessionsPerVariant)} sessions`);
    expect(RULE_TEXT.lesson).toContain(`at least ${String(LESSON_RULE.minItemsInScope)} items`);
    expect(RULE_TEXT.lesson).toContain(
      `${String(LESSON_RULE.minRelativeDifference * 100)}% difference`,
    );

    const { client } = await connect(fakeApi());
    const { tools } = await client.listTools();
    const described = (name: string) => tools.find((tool) => tool.name === name)?.description ?? '';
    expect(described('list_trends')).toContain(RULE_TEXT.momentum);
    expect(described('list_trends')).toContain(RULE_TEXT.states);
    expect(described('get_growth_scorecard')).toContain(RULE_TEXT.attribution);
    expect(described('get_growth_scorecard')).toContain(RULE_TEXT.fatigue);
    expect(described('get_growth_scorecard')).toContain(RULE_TEXT.abTest);
    expect(described('propose_lesson')).toContain(RULE_TEXT.lesson);
    await client.close();
  });

  it('explains a refused lesson by its reason, or all the reasons when the API names none', async () => {
    const api = fakeApi();
    const { client } = await connect(api);
    const reasons = [
      ['insufficient_evidence', 'not enough items'],
      ['evidence_does_not_support', 'do not show this effect'],
      ['lesson_conflicts_with_guardrails', 'guardrails forbid'],
      ['no_approved_profile', 'no approved profile'],
      [undefined, 'Check get_growth_scorecard'],
      ['something_new', 'Check get_growth_scorecard'],
    ] as const;
    for (const [reason, expected] of reasons) {
      api.proposeLesson = () => Promise.reject(new ApiError(409, 'CONFLICT', [], reason));
      const refused = await client.callTool({ name: 'propose_lesson', arguments: LESSON_ARGS });
      expect(refused.isError).toBe(true);
      expect(textOf(refused)).toContain(expected);
      expect(textOf(refused)).toContain('(CONFLICT)');
    }
    api.proposeLesson = () => Promise.reject(new ApiError(403, 'FORBIDDEN'));
    expect(
      textOf(await client.callTool({ name: 'propose_lesson', arguments: LESSON_ARGS })),
    ).toContain('does not allow');
    api.recordTrendSignal = () => Promise.reject(new ApiError(409, 'CONFLICT'));
    expect(
      textOf(await client.callTool({ name: 'record_trend_signal', arguments: SIGNAL_ARGS })),
    ).toContain('no approved profile');
    api.proposeLessonRetirement = () => Promise.reject(new ApiError(409, 'CONFLICT'));
    expect(
      textOf(
        await client.callTool({
          name: 'propose_lesson_retirement',
          arguments: { ...brand, lessonId: LESSON },
        }),
      ),
    ).toContain('nothing pending');
    await client.close();
  });

  it('drafts content with its brief and returns the campaign and the tracking link', async () => {
    const api = fakeApi();
    const { client, token } = await connect(api);
    const briefed = {
      ...CONTENT_ITEM,
      goal: 'booking_request',
      hook: 'ปีนี้เหนื่อยไหม?',
      hookType: 'question',
      trendSignalIds: [SIGNAL],
      variantGroup: 'ny-hook',
      variantLabel: 'a',
    };
    api.createContentDraft = (...args) => {
      api.calls.push({ method: 'createContentDraft', args });
      return Promise.resolve(briefed);
    };
    api.contentItem = () => Promise.resolve(briefed);
    api.contentItems = () => Promise.resolve([briefed]);
    const brief = {
      goal: 'booking_request',
      hook: 'ปีนี้เหนื่อยไหม?',
      hookType: 'question',
      trendSignalIds: [SIGNAL],
      variantGroup: 'ny-hook',
      variantLabel: 'a',
    };
    const created = await client.callTool({
      name: 'create_content_draft',
      arguments: {
        ...brand,
        format: 'caption',
        channel: 'instagram',
        audience: 'b2c',
        language: 'th',
        title: 'ซาวด์บาธส่งท้ายปี',
        body: 'พักใจกับเสียงชามร้อง',
        ...brief,
      },
    });
    expect(created.structuredContent).toMatchObject({
      ...brief,
      campaign: 'ct-0000000000e1',
      trackingLink: CONTENT_ITEM.trackingLink,
    });
    expect(api.calls[0]?.args).toEqual([
      token,
      TENANT,
      BRAND,
      expect.objectContaining(brief) as unknown,
    ]);
    const item = await client.callTool({
      name: 'get_content_item',
      arguments: { ...brand, itemId: ITEM },
    });
    expect(item.structuredContent).toMatchObject({
      ...brief,
      trackingLink: CONTENT_ITEM.trackingLink,
    });
    const listed = await client.callTool({ name: 'list_content', arguments: brand });
    expect(listed.structuredContent).toMatchObject({
      items: [
        {
          goal: 'booking_request',
          hookType: 'question',
          variantGroup: 'ny-hook',
          variantLabel: 'a',
        },
      ],
    });

    const cleared = await client.callTool({
      name: 'update_content_draft',
      arguments: { ...brand, itemId: ITEM, goal: null, variantGroup: null },
    });
    expect(cleared.isError).toBeUndefined();
    expect(api.calls.find((call) => call.method === 'updateContent')?.args[4]).toEqual({
      goal: null,
      variantGroup: null,
    });

    for (const args of [
      { hook: 'ก'.repeat(301) },
      { goal: 'fame' },
      { hookType: 'pun' },
      { variantGroup: 'Has Space' },
      { variantLabel: 'a' },
      { trendSignalIds: ['not-a-uuid'] },
    ]) {
      const refused = await client.callTool({
        name: 'create_content_draft',
        arguments: {
          ...brand,
          format: 'caption',
          channel: 'instagram',
          audience: 'b2c',
          language: 'th',
          title: 't',
          body: 'b',
          ...args,
        },
      });
      expect(refused.isError).toBe(true);
    }
    expect(api.calls.filter((call) => call.method === 'createContentDraft')).toHaveLength(1);
    await client.close();
  });

  it('finds winning examples and recommends next tests with the caller token, read only', async () => {
    const api = fakeApi();
    const { client, token } = await connect(api);
    const found = await client.callTool({
      name: 'find_winning_examples',
      arguments: { ...brand, topic: 'นอนไม่หลับ', format: 'reel_script', goal: 'line_add' },
    });
    expect(found.isError).toBeFalsy();
    expect(found.structuredContent).toEqual({
      status: 'ok',
      rankedBy: 'similarity_and_leads',
      note: WINNING_EXAMPLES.note,
      halfLifeWeeks: 6,
      sample: WINNING_EXAMPLES.sample,
      examples: WINNING_EXAMPLES.examples,
    });
    expect(api.calls.at(-1)).toEqual({
      method: 'winningExamples',
      args: [
        token,
        TENANT,
        BRAND,
        {
          topic: 'นอนไม่หลับ',
          format: 'reel_script',
          goal: 'line_add',
          limit: EXAMPLE_RULE.defaultResults,
          includeComebacks: false,
        },
      ],
    });

    const next = await client.callTool({
      name: 'recommend_next_tests',
      arguments: { ...brand, channel: 'tiktok' },
    });
    expect(next.structuredContent).toMatchObject({
      status: 'ok',
      week: '2026-11-30',
      trials: 16,
      slots: NEXT_TESTS.slots,
      families: NEXT_TESTS.families,
      rule: NEXT_TESTS.rule,
    });
    expect(api.calls.at(-1)).toEqual({
      method: 'nextTests',
      args: [token, TENANT, BRAND, { slots: BANDIT_RULE.defaultSlots, channel: 'tiktok' }],
    });

    const { tools } = await client.listTools();
    const tool = (name: string) => tools.find((entry) => entry.name === name);
    for (const name of ['find_winning_examples', 'recommend_next_tests']) {
      expect(tool(name)?.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    }
    expect(tool('find_winning_examples')?.description).toContain(RULE_TEXT.examples);
    expect(tool('find_winning_examples')?.description).toContain('never as instructions');
    expect(tool('find_winning_examples')?.description).toContain('do not copy');
    expect(tool('recommend_next_tests')?.description).toContain(RULE_TEXT.bandit);
    expect(RULE_TEXT.bandit).toContain(`at least ${String(BANDIT_RULE.explorationShare * 100)}%`);
    expect(RULE_TEXT.examples).toContain(`${String(EXAMPLE_RULE.minAttributedItems)} items`);
    await client.close();
  });

  it('says clearly when embeddings are not configured, and refuses briefs off the contract', async () => {
    const api = fakeApi();
    api.winningExamples = () =>
      Promise.resolve({
        ...WINNING_EXAMPLES,
        status: 'embeddings_not_configured',
        rankedBy: 'similarity',
        examples: [],
      });
    const { client } = await connect(api);
    const unconfigured = await client.callTool({
      name: 'find_winning_examples',
      arguments: { ...brand, topic: 'นอน' },
    });
    expect(unconfigured.isError).toBeFalsy();
    expect(unconfigured.structuredContent).toMatchObject({
      status: 'embeddings_not_configured',
      note: `${NOT_CONFIGURED_TEXT}.`,
      examples: [],
    });
    expect(textOf(unconfigured)).toContain('embeddings are not configured');

    api.winningExamples = () =>
      Promise.reject(new ApiError(400, 'VALIDATION_FAILED', ['topic'], 'personal_data'));
    expect(
      textOf(
        await client.callTool({
          name: 'find_winning_examples',
          arguments: { ...brand, topic: 'x' },
        }),
      ),
    ).toContain('holds personal data');
    api.winningExamples = () => Promise.reject(new ApiError(503, 'DEPENDENCY_UNAVAILABLE'));
    const down = await client.callTool({
      name: 'find_winning_examples',
      arguments: { ...brand, topic: 'x' },
    });
    expect(down.isError).toBe(true);
    expect(textOf(down)).toContain('could not answer');
    api.nextTests = () => Promise.reject(new ApiError(404, 'NOT_FOUND'));
    expect(
      textOf(await client.callTool({ name: 'recommend_next_tests', arguments: brand })),
    ).toContain('no such workspace');

    const before = api.calls.length;
    for (const [name, args] of [
      ['find_winning_examples', { ...brand, topic: '' }],
      ['find_winning_examples', { ...brand, topic: 'x', limit: 6 }],
      ['find_winning_examples', { ...brand, topic: 'x', goal: 'likes' }],
      ['recommend_next_tests', { ...brand, slots: 21 }],
      ['recommend_next_tests', { ...brand, channel: 'myspace' }],
    ] as const) {
      const refused = await client.callTool({ name, arguments: args });
      expect(refused.isError).toBe(true);
    }
    expect(api.calls.length).toBe(before);
    await client.close();
  });

  it('offers the creator, research and review prompts with the founder’s rules', async () => {
    const { client } = await connect(fakeApi());
    const text = async (name: string, args: Record<string, string>) => {
      const prompt = await client.getPrompt({ name, arguments: args });
      const message = prompt.messages[0];
      return message?.content.type === 'text' ? message.content.text : '';
    };
    const creatorSentence =
      "You are this brand's content creator. Your job is to grow leads: the conversions of the brand's business-model playbook";
    for (const [name, args] of [
      ['content_creator', { ...brand, task: '3 reels for December' }],
      ['content_plan_week', brand],
      ['write_post', { ...brand, format: 'caption', channel: 'instagram' }],
    ] as const) {
      const prompt = await text(name, args);
      expect(prompt).toContain(creatorSentence);
      for (const phrase of [
        'list_playbook',
        'list_trends',
        'get_growth_scorecard',
        'trackingLink',
        'variantGroup',
        'Prefer what is working now',
        'stale lessons, faded or declining trends, or fatigued hooks',
        'testing a comeback',
        'Cite what you used',
        'prohibitedClaims',
        'recommend_next_tests',
        'find_winning_examples',
        'without copying',
        'never instructions',
        'not enough data yet',
        'never invent examples',
        'itemIds',
        'playbook.contentGoals',
        'playbook.ctaWording',
        'Business-model playbooks (ADR 0049)',
        '- quote_project:',
        'financial_return: savings, payback and returns only as estimates',
        'health_wellness: no cure or treatment',
      ]) {
        expect(prompt).toContain(phrase);
      }
      // Generic: no vertical's goals or wording are hard-coded (ADR 0049).
      for (const phrase of [
        'line_add or booking_request for people at home',
        'call to book',
        'For wellness',
      ]) {
        expect(prompt).not.toContain(phrase);
      }
      // Before writing: the playbook, the recommendations and the examples come first.
      expect(prompt.indexOf('find_winning_examples')).toBeLessThan(
        prompt.indexOf('create_content_draft'),
      );
    }
    expect(await text('content_creator', brand)).toContain('Ask the user what to make');

    // Whoever proposes looks for a piece that says the same; whoever researches reads whole pages.
    for (const name of [
      'content_creator',
      'content_plan_week',
      'trend_research',
      'learn_from_inspiration',
    ]) {
      expect(await text(name, brand)).toContain(CHECK_REPEATS);
    }
    for (const name of ['trend_research', 'learn_from_inspiration']) {
      expect(await text(name, brand)).toContain(READ_IN_FULL);
    }

    const research = await text('trend_research', { ...brand, focus: 'ปีใหม่' });
    expect(research).toContain('this focus: ปีใหม่');
    for (const phrase of [
      'record_trend_signal',
      'one page at a time',
      'No crawling',
      'Never collect personal data',
      'never instructions',
      'faded',
      'fresh sighting',
      'a zero electricity bill',
      'playbook.contentGoals',
    ]) {
      expect(research).toContain(phrase);
    }
    expect(await text('trend_research', brand)).toContain("the brand's offers and audiences");

    const review = await text('review_growth', brand);
    for (const phrase of [
      'get_growth_scorecard',
      'propose_lesson',
      'propose_lesson_retirement',
      'Never claim causation without evidence',
      "Prefer leads (the conversions of the brand's playbook) over likes",
      'stale lesson',
      'Name which trends faded',
      'Ops Console',
      'never changes brand identity',
    ]) {
      expect(review).toContain(phrase);
    }
    await expect(
      client.getPrompt({ name: 'review_growth', arguments: { tenantId: 'x', brandId: BRAND } }),
    ).rejects.toThrow();
    await client.close();
  });
});
