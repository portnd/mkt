import { AppError, err, type UserId } from '@agency-os/kernel';
import { z } from 'zod';
import { access } from '../src/http/access.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ALICE,
  APPROVAL_1,
  createTestApi,
  pendingApproval,
  TENANT_A,
  TENANT_B,
  type TestApi,
} from './fakes.js';
import { encodeCursor } from '../src/http/cursor.js';

let api: TestApi;

beforeEach(async () => {
  api = await createTestApi();
});

afterEach(async () => {
  await api.app.close();
});

const bearer = async (subject = 'idp|alice') => ({
  authorization: `Bearer ${await api.tokenFor(subject)}`,
});

describe('health probes', () => {
  it('reports liveness without authentication', async () => {
    const response = await api.app.inject({ method: 'GET', url: '/health/live' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
  });

  it('reports readiness from the dependency probe', async () => {
    expect((await api.app.inject({ method: 'GET', url: '/health/ready' })).statusCode).toBe(200);
    api.world.ready = false;
    const response = await api.app.inject({ method: 'GET', url: '/health/ready' });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: 'unavailable' });
  });
});

describe('cross-cutting HTTP behaviour', () => {
  it('sets strict security headers and disables caching', async () => {
    const response = await api.app.inject({ method: 'GET', url: '/health/live' });
    expect(response.headers['content-security-policy']).toContain("default-src 'none'");
    expect(response.headers).toMatchObject({
      'strict-transport-security': 'max-age=63072000; includeSubDomains; preload',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'cache-control': 'no-store',
    });
    expect(response.headers).not.toHaveProperty('x-powered-by');
  });

  it('generates a request id and echoes a well-formed upstream one', async () => {
    const generated = await api.app.inject({ method: 'GET', url: '/health/live' });
    expect(generated.headers['x-request-id']).toMatch(/^00000000-0000-7000-8000-/);

    const propagated = await api.app.inject({
      method: 'GET',
      url: '/health/live',
      headers: { 'x-request-id': 'alb-trace-1234' },
    });
    expect(propagated.headers['x-request-id']).toBe('alb-trace-1234');
  });

  it('replaces an unsafe upstream request id (log injection guard)', async () => {
    const response = await api.app.inject({
      method: 'GET',
      url: '/health/live',
      headers: { 'x-request-id': 'bad id\n{"level":"fatal"}' },
    });
    expect(response.headers['x-request-id']).toMatch(/^00000000-0000-7000-8000-/);
  });

  it('answers unknown routes with a 404 problem document', async () => {
    const response = await api.app.inject({ method: 'GET', url: '/v1/nope' });
    expect(response.statusCode).toBe(404);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(response.json()).toMatchObject({ code: 'NOT_FOUND', status: 404 });
  });

  it('refuses to register a route that does not declare an access policy', () => {
    expect(() => api.app.get('/naked', () => 'exposed')).toThrow(/must declare config.access/);
  });

  it('publishes an OpenAPI 3.1 contract without the health probes', async () => {
    const response = await api.app.inject({ method: 'GET', url: '/openapi.json' });
    const document = response.json<{ openapi: string; paths: Record<string, unknown> }>();
    expect(document.openapi).toBe('3.1.0');
    expect(Object.keys(document.paths).sort()).toEqual([
      '/v1/invitations/accept',
      '/v1/invitations/preview',
      '/v1/me',
      '/v1/platform/tenants',
      '/v1/platform/tenants/{tenantId}',
      '/v1/platform/tenants/{tenantId}/budget',
      '/v1/platform/tenants/{tenantId}/invitations',
      '/v1/public/inspiration-inbox',
      '/v1/public/inspiration-inbox/questions',
      '/v1/public/inspiration-inbox/questions/{questionId}/answer',
      '/v1/public/production-helper/jobs/{jobId}/progress',
      '/v1/public/production-helper/wait',
      '/v1/tenants/{tenantId}',
      '/v1/tenants/{tenantId}/approvals',
      '/v1/tenants/{tenantId}/approvals/{approvalId}/decision',
      '/v1/tenants/{tenantId}/audit/verification',
      '/v1/tenants/{tenantId}/brands',
      '/v1/tenants/{tenantId}/brands/{brandId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/anomalies',
      '/v1/tenants/{tenantId}/brands/{brandId}/anomalies/{anomalyId}/acknowledge',
      '/v1/tenants/{tenantId}/brands/{brandId}/booking/areas',
      '/v1/tenants/{tenantId}/brands/{brandId}/booking/areas/{areaId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/booking/availability',
      '/v1/tenants/{tenantId}/brands/{brandId}/booking/bookings',
      '/v1/tenants/{tenantId}/brands/{brandId}/booking/bookings/{bookingId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/booking/bookings/{bookingId}/cancel',
      '/v1/tenants/{tenantId}/brands/{brandId}/booking/bookings/{bookingId}/complete',
      '/v1/tenants/{tenantId}/brands/{brandId}/booking/bookings/{bookingId}/confirm',
      '/v1/tenants/{tenantId}/brands/{brandId}/booking/bookings/{bookingId}/no-show',
      '/v1/tenants/{tenantId}/brands/{brandId}/booking/bookings/{bookingId}/reschedule',
      '/v1/tenants/{tenantId}/brands/{brandId}/booking/customers',
      '/v1/tenants/{tenantId}/brands/{brandId}/booking/customers/search',
      '/v1/tenants/{tenantId}/brands/{brandId}/booking/customers/{customerId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/booking/providers',
      '/v1/tenants/{tenantId}/brands/{brandId}/booking/providers/{providerId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/booking/providers/{providerId}/time-off',
      '/v1/tenants/{tenantId}/brands/{brandId}/booking/providers/{providerId}/time-off/{timeOffId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/booking/providers/{providerId}/weekly-hours',
      '/v1/tenants/{tenantId}/brands/{brandId}/booking/services',
      '/v1/tenants/{tenantId}/brands/{brandId}/booking/services/{serviceId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/booking/settings',
      '/v1/tenants/{tenantId}/brands/{brandId}/business-model',
      '/v1/tenants/{tenantId}/brands/{brandId}/client-read',
      '/v1/tenants/{tenantId}/brands/{brandId}/client-read/checks',
      '/v1/tenants/{tenantId}/brands/{brandId}/client-read/designs',
      '/v1/tenants/{tenantId}/brands/{brandId}/client-read/statements',
      '/v1/tenants/{tenantId}/brands/{brandId}/client-read/statements/{statementId}/erase',
      '/v1/tenants/{tenantId}/brands/{brandId}/connections',
      '/v1/tenants/{tenantId}/brands/{brandId}/connections/{connectionId}/status',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/calendar',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/channels',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/channels/{channel}',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/ideas',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/ideas/order',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/ideas/research',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/ideas/research/cancel',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/ideas/weekly',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/items',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/approve',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/archive',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/draft',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/guardrail-check',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/media',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/media-review',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/media/archive',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/metrics',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/pass-to-client',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/production',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/production/cancel',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/production/template',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/publish',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/publishing',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/publishing/not-posted',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/request-changes',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/revise',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/rounds',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/schedule',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/submit',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/unschedule',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/media',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/media/files',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/media/imports',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/media/uploads',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/media/{assetId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/media/{assetId}/content',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/metrics/summary',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/production',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/production/{jobId}/learned',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/production/{jobId}/plan',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/production/{jobId}/report',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/production/{jobId}/template',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/workshop',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/workshop/downloads',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/workshop/file',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/workshop/file/bytes',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/workshop/file/move',
      '/v1/tenants/{tenantId}/brands/{brandId}/content/workshop/uploads',
      '/v1/tenants/{tenantId}/brands/{brandId}/documents',
      '/v1/tenants/{tenantId}/brands/{brandId}/documents/{documentId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/documents/{documentId}/text',
      '/v1/tenants/{tenantId}/brands/{brandId}/feedback/documents',
      '/v1/tenants/{tenantId}/brands/{brandId}/feedback/documents/{documentId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/feedback/documents/{documentId}/approve',
      '/v1/tenants/{tenantId}/brands/{brandId}/feedback/documents/{documentId}/discard',
      '/v1/tenants/{tenantId}/brands/{brandId}/feedback/documents/{documentId}/request-changes',
      '/v1/tenants/{tenantId}/brands/{brandId}/feedback/documents/{documentId}/submit',
      '/v1/tenants/{tenantId}/brands/{brandId}/feedback/questions',
      '/v1/tenants/{tenantId}/brands/{brandId}/feedback/questions/weekly',
      '/v1/tenants/{tenantId}/brands/{brandId}/feedback/topics',
      '/v1/tenants/{tenantId}/brands/{brandId}/feedback/topics/{topicId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/feedback/topics/{topicId}/dismiss',
      '/v1/tenants/{tenantId}/brands/{brandId}/feedback/topics/{topicId}/questions',
      '/v1/tenants/{tenantId}/brands/{brandId}/feedback/topics/{topicId}/reopen',
      '/v1/tenants/{tenantId}/brands/{brandId}/growth/examples',
      '/v1/tenants/{tenantId}/brands/{brandId}/growth/inspiration',
      '/v1/tenants/{tenantId}/brands/{brandId}/growth/inspiration/keys',
      '/v1/tenants/{tenantId}/brands/{brandId}/growth/inspiration/keys/{keyId}/revoke',
      '/v1/tenants/{tenantId}/brands/{brandId}/growth/inspiration/questions',
      '/v1/tenants/{tenantId}/brands/{brandId}/growth/inspiration/questions/{questionId}/withdraw',
      '/v1/tenants/{tenantId}/brands/{brandId}/growth/inspiration/reading',
      '/v1/tenants/{tenantId}/brands/{brandId}/growth/inspiration/{linkId}/learned',
      '/v1/tenants/{tenantId}/brands/{brandId}/growth/inspiration/{linkId}/status',
      '/v1/tenants/{tenantId}/brands/{brandId}/growth/lessons',
      '/v1/tenants/{tenantId}/brands/{brandId}/growth/lessons/{lessonId}/approve',
      '/v1/tenants/{tenantId}/brands/{brandId}/growth/lessons/{lessonId}/propose-retirement',
      '/v1/tenants/{tenantId}/brands/{brandId}/growth/lessons/{lessonId}/reject',
      '/v1/tenants/{tenantId}/brands/{brandId}/growth/recommendations',
      '/v1/tenants/{tenantId}/brands/{brandId}/growth/scorecard',
      '/v1/tenants/{tenantId}/brands/{brandId}/growth/settings',
      '/v1/tenants/{tenantId}/brands/{brandId}/growth/trends',
      '/v1/tenants/{tenantId}/brands/{brandId}/growth/trends/{signalId}/status',
      '/v1/tenants/{tenantId}/brands/{brandId}/insight/evidence',
      '/v1/tenants/{tenantId}/brands/{brandId}/insight/findings',
      '/v1/tenants/{tenantId}/brands/{brandId}/insight/findings/{findingId}/evidence',
      '/v1/tenants/{tenantId}/brands/{brandId}/insight/owned-audience',
      '/v1/tenants/{tenantId}/brands/{brandId}/insight/persona-leads',
      '/v1/tenants/{tenantId}/brands/{brandId}/insight/personas',
      '/v1/tenants/{tenantId}/brands/{brandId}/insight/personas/{personaId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/insight/personas/{personaId}/confirm',
      '/v1/tenants/{tenantId}/brands/{brandId}/insight/personas/{personaId}/reject',
      '/v1/tenants/{tenantId}/brands/{brandId}/insight/personas/{personaId}/retire',
      '/v1/tenants/{tenantId}/brands/{brandId}/insight/personas/{personaId}/submit',
      '/v1/tenants/{tenantId}/brands/{brandId}/insight/planner-exports',
      '/v1/tenants/{tenantId}/brands/{brandId}/insight/planner-exports/{exportId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/insight/planner-exports/{exportId}/approve',
      '/v1/tenants/{tenantId}/brands/{brandId}/insight/planner-exports/{exportId}/reject',
      '/v1/tenants/{tenantId}/brands/{brandId}/instagram-posts',
      '/v1/tenants/{tenantId}/brands/{brandId}/instagram-posts/{readId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/launch',
      '/v1/tenants/{tenantId}/brands/{brandId}/launch/intake',
      '/v1/tenants/{tenantId}/brands/{brandId}/launch/intake/approve',
      '/v1/tenants/{tenantId}/brands/{brandId}/launch/reopen',
      '/v1/tenants/{tenantId}/brands/{brandId}/launch/strategy/start',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/area-pages',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/area-pages/generate',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/gbp/sync',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/geo',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/geo/fact-checks',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/geo/fact-checks/{factCheckId}/resolve',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/locations',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/locations/{locationId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/locations/{locationId}/performance',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/locations/{locationId}/ratings',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/locations/{locationId}/reviews/import',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/locations/{locationId}/search-terms',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/performance',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/performance/import',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/replies',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/replies/{replyId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/replies/{replyId}/approve',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/replies/{replyId}/mark-posted',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/replies/{replyId}/reject',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/replies/{replyId}/submit',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/review-requests',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/review-requests/{requestId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/review-requests/{requestId}/approve',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/review-requests/{requestId}/mark-sent',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/review-requests/{requestId}/reject',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/review-requests/{requestId}/submit',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/reviews',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/reviews/{reviewId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/reviews/{reviewId}/replies',
      '/v1/tenants/{tenantId}/brands/{brandId}/local-search/reviews/{reviewId}/resolve-escalation',
      '/v1/tenants/{tenantId}/brands/{brandId}/media/guardrails',
      '/v1/tenants/{tenantId}/brands/{brandId}/media/kill-switch',
      '/v1/tenants/{tenantId}/brands/{brandId}/media/performance',
      '/v1/tenants/{tenantId}/brands/{brandId}/media/proposals',
      '/v1/tenants/{tenantId}/brands/{brandId}/media/proposals/preview',
      '/v1/tenants/{tenantId}/brands/{brandId}/media/proposals/{proposalId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/media/proposals/{proposalId}/approve',
      '/v1/tenants/{tenantId}/brands/{brandId}/media/proposals/{proposalId}/mark-applied',
      '/v1/tenants/{tenantId}/brands/{brandId}/media/proposals/{proposalId}/reject',
      '/v1/tenants/{tenantId}/brands/{brandId}/media/proposals/{proposalId}/submit',
      '/v1/tenants/{tenantId}/brands/{brandId}/onboarding/readiness',
      '/v1/tenants/{tenantId}/brands/{brandId}/onboarding/requirements/{key}',
      '/v1/tenants/{tenantId}/brands/{brandId}/pipeline/accounts',
      '/v1/tenants/{tenantId}/brands/{brandId}/pipeline/accounts/{accountId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/pipeline/accounts/{accountId}/contacts',
      '/v1/tenants/{tenantId}/brands/{brandId}/pipeline/contacts/{contactId}/opt-out',
      '/v1/tenants/{tenantId}/brands/{brandId}/pipeline/deals',
      '/v1/tenants/{tenantId}/brands/{brandId}/pipeline/deals/{dealId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/pipeline/deals/{dealId}/stage',
      '/v1/tenants/{tenantId}/brands/{brandId}/pipeline/forecast',
      '/v1/tenants/{tenantId}/brands/{brandId}/pipeline/icp',
      '/v1/tenants/{tenantId}/brands/{brandId}/pipeline/outreach',
      '/v1/tenants/{tenantId}/brands/{brandId}/pipeline/outreach/{draftId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/pipeline/outreach/{draftId}/decision',
      '/v1/tenants/{tenantId}/brands/{brandId}/pipeline/outreach/{draftId}/sent',
      '/v1/tenants/{tenantId}/brands/{brandId}/pipeline/outreach/{draftId}/submission',
      '/v1/tenants/{tenantId}/brands/{brandId}/pipeline/proposals',
      '/v1/tenants/{tenantId}/brands/{brandId}/pipeline/proposals/{proposalId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/pipeline/proposals/{proposalId}/decision',
      '/v1/tenants/{tenantId}/brands/{brandId}/pipeline/proposals/{proposalId}/outcome',
      '/v1/tenants/{tenantId}/brands/{brandId}/pipeline/proposals/{proposalId}/sent',
      '/v1/tenants/{tenantId}/brands/{brandId}/pipeline/proposals/{proposalId}/submission',
      '/v1/tenants/{tenantId}/brands/{brandId}/profile-extractions',
      '/v1/tenants/{tenantId}/brands/{brandId}/profile-extractions/{extractionId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/profiles',
      '/v1/tenants/{tenantId}/brands/{brandId}/profiles/approved',
      '/v1/tenants/{tenantId}/brands/{brandId}/profiles/{version}',
      '/v1/tenants/{tenantId}/brands/{brandId}/profiles/{version}/approval',
      '/v1/tenants/{tenantId}/brands/{brandId}/progress/baselines',
      '/v1/tenants/{tenantId}/brands/{brandId}/progress/observations',
      '/v1/tenants/{tenantId}/brands/{brandId}/progress/report',
      '/v1/tenants/{tenantId}/brands/{brandId}/promotions',
      '/v1/tenants/{tenantId}/brands/{brandId}/promotions/{promotionId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/report-channels',
      '/v1/tenants/{tenantId}/brands/{brandId}/reports/channels',
      '/v1/tenants/{tenantId}/brands/{brandId}/reports/marketing-daily',
      '/v1/tenants/{tenantId}/brands/{brandId}/reports/meta-ads-daily',
      '/v1/tenants/{tenantId}/brands/{brandId}/reports/seo-page-two',
      '/v1/tenants/{tenantId}/brands/{brandId}/reports/weekly',
      '/v1/tenants/{tenantId}/brands/{brandId}/research',
      '/v1/tenants/{tenantId}/brands/{brandId}/research/competitors',
      '/v1/tenants/{tenantId}/brands/{brandId}/research/competitors/{competitorId}/gaps',
      '/v1/tenants/{tenantId}/brands/{brandId}/research/decide',
      '/v1/tenants/{tenantId}/brands/{brandId}/research/dossier',
      '/v1/tenants/{tenantId}/brands/{brandId}/research/geo',
      '/v1/tenants/{tenantId}/brands/{brandId}/research/geo/baseline',
      '/v1/tenants/{tenantId}/brands/{brandId}/research/geo/observations',
      '/v1/tenants/{tenantId}/brands/{brandId}/research/keyword-metrics',
      '/v1/tenants/{tenantId}/brands/{brandId}/research/keywords',
      '/v1/tenants/{tenantId}/brands/{brandId}/research/opportunities',
      '/v1/tenants/{tenantId}/brands/{brandId}/research/opportunities/{opportunityId}/send-to-content',
      '/v1/tenants/{tenantId}/brands/{brandId}/research/performance',
      '/v1/tenants/{tenantId}/brands/{brandId}/research/performance/runs',
      '/v1/tenants/{tenantId}/brands/{brandId}/research/performance/waiver',
      '/v1/tenants/{tenantId}/brands/{brandId}/research/reopen',
      '/v1/tenants/{tenantId}/brands/{brandId}/research/scope',
      '/v1/tenants/{tenantId}/brands/{brandId}/research/submit',
      '/v1/tenants/{tenantId}/brands/{brandId}/search',
      '/v1/tenants/{tenantId}/brands/{brandId}/tools',
      '/v1/tenants/{tenantId}/budget',
      '/v1/tenants/{tenantId}/content/production/helper',
      '/v1/tenants/{tenantId}/content/production/helpers',
      '/v1/tenants/{tenantId}/content/production/helpers/{helperId}',
      '/v1/tenants/{tenantId}/content/production/take',
      '/v1/tenants/{tenantId}/invitations',
      '/v1/tenants/{tenantId}/invitations/{invitationId}',
      '/v1/tenants/{tenantId}/members',
      '/v1/tenants/{tenantId}/members/{membershipId}',
      '/v1/tenants/{tenantId}/members/{membershipId}/account',
      '/v1/tenants/{tenantId}/members/{membershipId}/password-reset',
    ]);
  });
});

describe('authentication', () => {
  const expectUnauthenticated = async (headers: Record<string, string>) => {
    const response = await api.app.inject({ method: 'GET', url: '/v1/me', headers });
    expect(response.statusCode).toBe(401);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(response.json()).toMatchObject({ code: 'UNAUTHENTICATED', status: 401 });
  };

  it('rejects a missing Authorization header', async () => {
    await expectUnauthenticated({});
  });

  it.each(['Basic dXNlcjpwYXNz', 'Bearer', 'Bearer not-a-jwt', 'bearer a.b.c'])(
    'rejects malformed credentials %j',
    async (authorization) => {
      await expectUnauthenticated({ authorization });
    },
  );

  it('rejects a token from an untrusted signer', async () => {
    const other = await createTestApi();
    try {
      await expectUnauthenticated({ authorization: `Bearer ${await other.tokenFor('idp|alice')}` });
    } finally {
      await other.app.close();
    }
  });

  it('treats unknown and disabled users exactly like bad tokens', async () => {
    await expectUnauthenticated(await bearer('idp|stranger'));
    await expectUnauthenticated(await bearer('idp|disabled'));
  });

  it('returns 503 when the identity provider keys are unavailable', async () => {
    const down = await createTestApi({
      tokenVerifier: {
        verify: () => Promise.resolve(err(new AppError('DEPENDENCY_UNAVAILABLE', 'jwks down'))),
      },
    });
    try {
      const response = await down.app.inject({
        method: 'GET',
        url: '/v1/me',
        headers: { authorization: 'Bearer a.b.c' },
      });
      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({ code: 'DEPENDENCY_UNAVAILABLE' });
    } finally {
      await down.app.close();
    }
  });

  it('never writes the bearer token to the logs', async () => {
    const headers = await bearer();
    await api.app.inject({ method: 'GET', url: '/v1/me', headers });
    const token = headers.authorization.slice('Bearer '.length);
    expect(JSON.stringify(api.logs)).not.toContain(token);
  });
});

describe('GET /v1/me', () => {
  it('returns the caller and their memberships', async () => {
    const response = await api.app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: await bearer(),
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      userId: ALICE,
      platformOperator: false,
      memberships: [
        {
          tenantId: TENANT_A,
          tenantName: 'Sound Healing',
          role: 'strategist',
          permissions: [
            'tenant.read',
            'approval.read',
            'approval.decide',
            'brand.read',
            'brand.write',
            'brand.promotion.write',
            'analytics.read',
            'analytics.manage',
            'booking.read',
            'pipeline.read',
            'pipeline.write',
            'pipeline.approve',
            'content.read',
            'content.draft.read',
            'content.write',
            'feedback.read',
            'feedback.write',
            'growth.read',
            'growth.write',
            'insight.read',
            'insight.write',
            'media.read',
            'media.write',
            'web.launch.read',
            'web.launch.manage',
            'web.client_read.read',
            'web.client_read.write',
            'research.read',
            'research.write',
            'research.manage',
            'local_search.read',
            'local_search.write',
            'member.read',
            'budget.read',
          ],
        },
      ],
    });
  });

  it('lists a client viewer read-only permissions, so the portal hides every decision', async () => {
    api.world.memberships = [
      { tenantId: TENANT_A, tenantName: 'Sound Healing', role: 'client_viewer' },
    ];
    const response = await api.app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: await bearer(),
    });
    expect(response.statusCode).toBe(200);
    expect(
      response.json<{ memberships: { permissions: string[] }[] }>().memberships[0]?.permissions,
    ).toEqual([
      'tenant.read',
      'approval.read',
      'brand.read',
      'analytics.read',
      'booking.read',
      'pipeline.read',
      'content.read',
      'feedback.read',
      'growth.read',
      'insight.read',
      'media.read',
      'web.launch.read',
      'research.read',
      'local_search.read',
    ]);
  });

  it('fails closed with a generic 500 when the response would violate its schema', async () => {
    api.world.memberships = [{ tenantId: TENANT_A, tenantName: 'X', role: 'root' as 'ops' }];
    const response = await api.app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: await bearer(),
    });
    expect(response.statusCode).toBe(500);
    expect(response.json()).toMatchObject({ code: 'INTERNAL' });
  });
});

describe('tenant authorization', () => {
  it('returns the tenant to a member with tenant.read', async () => {
    const response = await api.app.inject({
      method: 'GET',
      url: `/v1/tenants/${TENANT_A}`,
      headers: await bearer(),
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      id: TENANT_A,
      slug: 'sound-healing',
      name: 'Sound Healing',
      status: 'active',
    });
  });

  it('answers 404 — not 403 — for tenants the caller is not a member of', async () => {
    const response = await api.app.inject({
      method: 'GET',
      url: `/v1/tenants/${TENANT_B}`,
      headers: await bearer(),
    });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('answers 403 when the role lacks the permission', async () => {
    const response = await api.app.inject({
      method: 'GET',
      url: `/v1/tenants/${TENANT_A}/audit/verification`,
      headers: await bearer(),
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: 'FORBIDDEN' });
  });

  it('allows audit verification for a role that holds audit.verify', async () => {
    api.world.roles.set(`${ALICE}:${TENANT_A}`, 'client_admin');
    const response = await api.app.inject({
      method: 'GET',
      url: `/v1/tenants/${TENANT_A}/audit/verification`,
      headers: await bearer(),
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ verified: true, lastVerifiedSeq: '42' });
  });

  it('rejects a malformed tenant id with a 400 that lists the issue', async () => {
    const response = await api.app.inject({
      method: 'GET',
      url: '/v1/tenants/not-a-uuid',
      headers: await bearer(),
    });
    expect(response.statusCode).toBe(400);
    const problem = response.json<{ code: string; issues: { path: string }[] }>();
    expect(problem.code).toBe('VALIDATION_FAILED');
    expect(problem.issues.map((issue) => issue.path)).toEqual(['/tenantId']);
  });

  it('returns 404 when the tenant disappears between authorization and read', async () => {
    api.world.tenants.clear();
    const response = await api.app.inject({
      method: 'GET',
      url: `/v1/tenants/${TENANT_A}`,
      headers: await bearer(),
    });
    expect(response.statusCode).toBe(404);
  });

  it('checks authentication before validation, so anonymous probing learns nothing', async () => {
    const response = await api.app.inject({ method: 'GET', url: '/v1/tenants/not-a-uuid' });
    expect(response.statusCode).toBe(401);
  });
});

describe('failure handling', () => {
  it('masks unexpected errors as a generic 500 and logs the detail server-side', async () => {
    api.world.failIdentity = true;
    const response = await api.app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: await bearer(),
    });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      type: 'urn:agency-os:problem:internal',
      title: 'An unexpected error occurred.',
      status: 500,
      code: 'INTERNAL',
      requestId: response.headers['x-request-id'],
    });
    expect(response.body).not.toContain('hunter2');
    expect(
      api.logs.some((line) => line['level'] === 'error' && line['message'] === 'request failed'),
    ).toBe(true);
  });
});

describe('request validation', () => {
  it('reports body issues, including a wrong top-level type, without echoing input', async () => {
    api.app.post(
      '/v1/test-echo',
      {
        config: { access: access.public() },
        schema: { body: z.object({ name: z.string().min(1) }) },
      },
      () => ({ ok: true }),
    );
    const wrongField = await api.app.inject({
      method: 'POST',
      url: '/v1/test-echo',
      payload: { name: 42 },
    });
    expect(wrongField.statusCode).toBe(400);
    expect(wrongField.json<{ issues: { path: string }[] }>().issues.map((i) => i.path)).toEqual([
      '/name',
    ]);

    const wrongRoot = await api.app.inject({
      method: 'POST',
      url: '/v1/test-echo',
      payload: ['secret-value'],
    });
    expect(wrongRoot.statusCode).toBe(400);
    expect(wrongRoot.json<{ issues: { path: string }[] }>().issues[0]?.path).toBe('(body)');
    expect(wrongRoot.body).not.toContain('secret-value');
  });

  it('rejects malformed JSON with a 400 problem', async () => {
    api.app.post('/v1/test-json', { config: { access: access.public() } }, () => ({ ok: true }));
    const response = await api.app.inject({
      method: 'POST',
      url: '/v1/test-json',
      headers: { 'content-type': 'application/json' },
      payload: '{"unterminated',
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'VALIDATION_FAILED' });
  });
});

describe('tenant authorization wiring', () => {
  it('fails closed with a 500 when a tenant route has no :tenantId parameter', async () => {
    api.app.get('/v1/misconfigured', { config: { access: access.tenant('tenant.read') } }, () => ({
      leaked: true,
    }));
    const response = await api.app.inject({
      method: 'GET',
      url: '/v1/misconfigured',
      headers: await bearer(),
    });
    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain('leaked');
  });

  it('fails closed with a 500 when the role lookup fails', async () => {
    api.world.failRoleLookup = true;
    const response = await api.app.inject({
      method: 'GET',
      url: `/v1/tenants/${TENANT_A}`,
      headers: await bearer(),
    });
    expect(response.statusCode).toBe(500);
  });
});

describe('rate limiting', () => {
  const BOB = '01938f3e-0000-7000-8000-0000000000b0' as UserId;

  it('gives each signed-in person a budget of their own, whatever address they share', async () => {
    const limited = await createTestApi({ rateLimit: { max: 2, timeWindowMs: 60_000 } });
    limited.world.users.set('idp|bob', { userId: BOB, status: 'active' });
    try {
      const me = async (subject: string) => {
        const headers = { authorization: `Bearer ${await limited.tokenFor(subject)}` };
        return (await limited.app.inject({ method: 'GET', url: '/v1/me', headers })).statusCode;
      };
      expect([await me('idp|alice'), await me('idp|alice'), await me('idp|alice')]).toEqual([
        200, 200, 429,
      ]);
      expect(await me('idp|bob')).toBe(200);
      // A visitor without a session is counted by address, apart from both.
      const open = await limited.app.inject({ method: 'GET', url: '/openapi.json' });
      expect(open.statusCode).toBe(200);
    } finally {
      await limited.app.close();
    }
  });

  it('returns 429 once the per-client budget is spent, but never limits health probes', async () => {
    const limited = await createTestApi({ rateLimit: { max: 2, timeWindowMs: 60_000 } });
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 3; i += 1) {
        statuses.push(
          (await limited.app.inject({ method: 'GET', url: '/openapi.json' })).statusCode,
        );
      }
      expect(statuses).toEqual([200, 200, 429]);

      const limitedResponse = await limited.app.inject({ method: 'GET', url: '/openapi.json' });
      expect(limitedResponse.json()).toMatchObject({ code: 'RATE_LIMITED', status: 429 });
      expect(limitedResponse.headers['retry-after']).toBeDefined();

      for (let i = 0; i < 5; i += 1) {
        expect((await limited.app.inject({ method: 'GET', url: '/health/live' })).statusCode).toBe(
          200,
        );
      }
    } finally {
      await limited.app.close();
    }
  });
});

describe('approvals', () => {
  const list = async (query = '') =>
    api.app.inject({
      method: 'GET',
      url: `/v1/tenants/${TENANT_A}/approvals${query}`,
      headers: await bearer(),
    });
  const decide = async (payload: unknown, approvalId = APPROVAL_1) =>
    api.app.inject({
      method: 'POST',
      url: `/v1/tenants/${TENANT_A}/approvals/${approvalId}/decision`,
      headers: await bearer(),
      payload: payload as Record<string, unknown>,
    });

  it('lists pending approvals with a cursor for the next page', async () => {
    const second = '00000000-0000-7000-8000-0000000000e2';
    api.world.approvals.set(second, {
      ...pendingApproval(second),
      createdAt: '2026-12-01T03:05:00.000Z',
    });

    const first = await list('?limit=1');
    expect(first.statusCode).toBe(200);
    const body = first.json<{ items: { id: string }[]; nextCursor?: string }>();
    expect(body.items.map((item) => item.id)).toEqual([APPROVAL_1]);
    expect(body.nextCursor).toBeDefined();

    await list(`?limit=1&cursor=${body.nextCursor ?? ''}`);
    expect(api.approvalsPort.lastPage).toEqual({
      limit: 1,
      after: { createdAt: new Date('2026-12-01T03:00:00.000Z'), id: APPROVAL_1 },
    });
  });

  it('never tells a client that content waits for the team', async () => {
    api.world.roles.set(`${ALICE}:${TENANT_A}`, 'client_viewer');
    expect((await list()).statusCode).toBe(200);
    expect(api.approvalsPort.lastPage).toEqual({ limit: 20, hiddenKinds: ['content.review'] });
  });

  it('defaults the page size and omits the cursor on the last page', async () => {
    const response = await list();
    expect(response.json()).toEqual({ items: [pendingApproval()] });
    expect(api.approvalsPort.lastPage).toEqual({ limit: 20 });
  });

  it.each(['?limit=0', '?limit=101', '?limit=abc', '?cursor=not!base64'])(
    'rejects invalid paging %s',
    async (query) => {
      const response = await list(query);
      expect(response.statusCode).toBe(400);
    },
  );

  it('rejects a well-formed but forged cursor', async () => {
    const forged = Buffer.from(JSON.stringify({ c: 'x', i: 'y' })).toString('base64url');
    const response = await list(`?cursor=${forged}`);
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('records a decision by the caller and returns the decided approval', async () => {
    const response = await decide({ decision: 'approve', note: 'ok' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      id: APPROVAL_1,
      status: 'approved',
      decision: { by: ALICE, note: 'ok' },
    });
  });

  it('answers 409 when the approval was already decided', async () => {
    await decide({ decision: 'reject' });
    const again = await decide({ decision: 'approve' });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ code: 'CONFLICT' });
  });

  it('answers 404 for an unknown approval', async () => {
    const response = await decide({ decision: 'approve' }, '00000000-0000-7000-8000-0000000000ff');
    expect(response.statusCode).toBe(404);
  });

  it.each([
    { decision: 'maybe' },
    {},
    { decision: 'approve', note: 'x'.repeat(2_001) },
    { decision: 'approve', approvedBy: 'someone-else' },
  ])('rejects an invalid body %#', async (payload) => {
    const response = await decide(payload);
    expect(response.statusCode).toBe(400);
    expect(api.world.approvals.get(APPROVAL_1)?.status).toBe('pending');
  });

  it('forbids roles without approval.decide from deciding', async () => {
    api.world.roles.set(`${ALICE}:${TENANT_A}`, 'client_viewer');
    const response = await decide({ decision: 'approve' });
    expect(response.statusCode).toBe(403);
    expect(api.world.approvals.get(APPROVAL_1)?.status).toBe('pending');
  });

  it('lets client_viewer read the queue', async () => {
    api.world.roles.set(`${ALICE}:${TENANT_A}`, 'client_viewer');
    expect((await list()).statusCode).toBe(200);
  });

  it('accepts an upper-case approval id and normalises it', async () => {
    const response = await decide({ decision: 'approve' }, APPROVAL_1.toUpperCase());
    expect(response.statusCode).toBe(200);
  });
});

describe('cursor encoding used by the API', () => {
  it('is stable for a given position', () => {
    const cursor = { createdAt: new Date('2026-12-01T03:00:00.000Z'), id: APPROVAL_1 };
    expect(encodeCursor(cursor)).toBe(encodeCursor(cursor));
  });
});
