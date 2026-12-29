import helmet from '@fastify/helmet';
import rateLimit, { normalizeIP } from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import { AppError, err, ok, parseId, type IdGenerator, type Result } from '@agency-os/kernel';
import {
  currentContext,
  isHealthCheck,
  runWithContext,
  type Logger,
} from '@agency-os/observability';
import Fastify, {
  LogController,
  type FastifyInstance,
  type FastifyRequest,
  type RawReplyDefaultExpression,
  type RawRequestDefaultExpression,
  type RawServerDefault,
} from 'fastify';
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { roleGrants } from '../auth/permissions.js';
import type { ValkeyClient } from '../adapters/valkey.js';
import type { AccessTokenVerifier } from '../auth/token-verifier.js';
import type {
  ApprovalsPort,
  AnalyticsPort,
  AuditVerifier,
  BookingPort,
  BrandBrainPort,
  ContentMediaPort,
  ContentIdeasPort,
  ContentProductionPort,
  ContentProductionHelperPort,
  ContentWorkshopPort,
  ContentPublishingPort,
  ContentPort,
  FeedbackPort,
  GrowthPort,
  IdentityDirectory,
  InsightPort,
  ClientReadPort,
  LaunchPort,
  LocalSearchPort,
  MediaPort,
  OnboardingPort,
  PipelinePort,
  ResearchPort,
  ReadinessProbe,
  ReportingPort,
  TenantReader,
} from '../ports.js';
import { analyticsRoutes } from '../routes/analytics.js';
import { approvalRoutes } from '../routes/approvals.js';
import {
  bookingRoutes,
  DEFAULT_BOOKING_LIMITS,
  type BookingRouteLimits,
} from '../routes/booking.js';
import {
  brandBrainRoutes,
  DEFAULT_BRAND_BRAIN_LIMITS,
  type BrandBrainRouteLimits,
} from '../routes/brand-brain.js';
import { contentRoutes } from '../routes/content.js';
import { contentMediaRoutes } from '../routes/content-media.js';
import { contentIdeasRoutes } from '../routes/content-ideas.js';
import { contentWorkshopRoutes } from '../routes/content-workshop.js';
import { contentProductionRoutes } from '../routes/content-production.js';
import {
  contentProductionHelperRoutes,
  DEFAULT_PRODUCTION_HELPER_LIMITS,
  DEFAULT_PRODUCTION_HELPER_WAIT,
  type ProductionHelperRouteLimits,
  type ProductionHelperWait,
} from '../routes/content-production-helpers.js';
import { contentPublishingRoutes } from '../routes/content-publishing.js';
import { feedbackRoutes } from '../routes/feedback.js';
import { growthRoutes } from '../routes/growth.js';
import { healthRoutes } from '../routes/health.js';
import { insightRoutes } from '../routes/insight.js';
import { clientReadRoutes } from '../routes/client-read.js';
import { launchRoutes } from '../routes/launch.js';
import { localSearchRoutes } from '../routes/local-search.js';
import { reportingRoutes } from '../routes/reporting.js';
import { researchRoutes } from '../routes/research.js';
import { mediaRoutes } from '../routes/media.js';
import { meRoutes } from '../routes/me.js';
import { onboardingRoutes } from '../routes/onboarding.js';
import { openApiRoutes } from '../routes/openapi.js';
import { pipelineRoutes } from '../routes/pipeline.js';
import {
  DEFAULT_INVITATION_LIMITS,
  provisioningRoutes,
  type InvitationRouteLimits,
} from '../routes/provisioning.js';
import type { ProvisioningPort } from '../provisioning-port.js';
import { tenantRoutes } from '../routes/tenants.js';
import { helperMayCall, type Principal, type RouteAccess } from './access.js';
import { mapError } from './problem.js';
import { requestIdGenerator } from './request-id.js';

export interface ApiDependencies {
  readonly logger: Logger;
  readonly version: string;
  readonly ids: IdGenerator;
  readonly tokenVerifier: AccessTokenVerifier;
  readonly identity: IdentityDirectory;
  readonly tenants: TenantReader;
  readonly audit: AuditVerifier;
  readonly approvals: ApprovalsPort;
  readonly brandBrain: BrandBrainPort;
  readonly analytics: AnalyticsPort;
  readonly onboarding: OnboardingPort;
  readonly booking: BookingPort;
  readonly pipeline: PipelinePort;
  readonly content: ContentPort;
  readonly contentMedia: ContentMediaPort;
  readonly contentProduction: ContentProductionPort;
  /** Computers that start Claude when an order waits (ADR 0062). */
  readonly contentProductionHelpers: ContentProductionHelperPort;
  /** How long a helper's question is held; DEFAULT_PRODUCTION_HELPER_WAIT. */
  readonly productionHelperWait?: ProductionHelperWait;
  readonly contentIdeas: ContentIdeasPort;
  readonly contentWorkshop: ContentWorkshopPort;
  readonly contentPublishing: ContentPublishingPort;
  readonly media: MediaPort;
  readonly feedback: FeedbackPort;
  readonly growth: GrowthPort;
  readonly insight: InsightPort;
  readonly clientRead: ClientReadPort;
  readonly launch: LaunchPort;
  readonly research: ResearchPort;
  readonly localSearch: LocalSearchPort;
  /** Baselines and weekly/monthly progress (ADR 0052). */
  readonly reporting: ReportingPort;
  /** Tenant, member and budget provisioning (ADR 0048). */
  readonly provisioning: ProvisioningPort;
  readonly readiness: ReadinessProbe;
  readonly rateLimit: {
    readonly max: number;
    readonly timeWindowMs: number;
    /** Shared store so limits hold across all API instances. Omitted only in local dev and tests. */
    readonly store?: ValkeyClient;
    /** Tighter limits on costly Brand Brain routes; defaults to DEFAULT_BRAND_BRAIN_LIMITS. */
    readonly brandBrain?: BrandBrainRouteLimits;
    /** Tighter limits on routes that open customers' personal data; DEFAULT_BOOKING_LIMITS. */
    readonly booking?: BookingRouteLimits;
    /** Public invite preview/accept routes; DEFAULT_INVITATION_LIMITS. */
    readonly invitations?: InvitationRouteLimits;
    /** The public route production helpers wait on; DEFAULT_PRODUCTION_HELPER_LIMITS. */
    readonly productionHelpers?: ProductionHelperRouteLimits;
  };
  readonly trustProxy: boolean;
}

export type ApiServer = FastifyInstance<
  RawServerDefault,
  RawRequestDefaultExpression,
  RawReplyDefaultExpression,
  Logger,
  ZodTypeProvider
>;

const BEARER = /^Bearer ([A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]*)$/;
/** A connected computer's key (ADR 0066), which Claude on it also signs in with (ADR 0069). */
const HELPER_KEY = /^Helper ([A-Za-z0-9_-]{43})$/;

export async function buildApp(deps: ApiDependencies): Promise<ApiServer> {
  const app = Fastify({
    loggerInstance: deps.logger,
    genReqId: requestIdGenerator(deps.ids),
    logController: new LogController({
      requestIdLogLabel: 'requestId',
      // Load-balancer probes would otherwise dominate the logs.
      disableRequestLogging: (request) => isHealthCheck(request),
    }),
    trustProxy: deps.trustProxy,
    bodyLimit: 1_048_576,
    connectionTimeout: 10_000,
    // Longer than the load balancer's idle timeout so it never reuses a closed socket.
    keepAliveTimeout: 65_000,
    // Long enough for a phone to send a 200 MB video (ADR 0053); headers keep Node's own limit.
    requestTimeout: 600_000,
    return503OnClosing: true,
    routerOptions: { maxParamLength: 400 },
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorateRequest('principal', undefined);

  // Deny by default: refuse to start if any route forgets to declare its access policy.
  // Every route's policy by "METHOD /url", for review and tests (which routes a helper's key opens).
  const routeAccess = new Map<string, RouteAccess>();
  app.decorate('routeAccess', routeAccess as ReadonlyMap<string, RouteAccess>);
  app.addHook('onRoute', (route) => {
    const policy = route.config?.access;
    if (policy === undefined) {
      throw new Error(`Route ${String(route.method)} ${route.url} must declare config.access`);
    }
    for (const method of [route.method].flat()) routeAccess.set(`${method} ${route.url}`, policy);
  });

  app.addHook('onRequest', (request, reply, done) => {
    void reply.header('x-request-id', request.id);
    runWithContext({ requestId: request.id }, done);
  });

  await app.register(helmet, {
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    crossOriginResourcePolicy: { policy: 'same-origin' },
    hsts: { maxAge: 63_072_000, includeSubDomains: true, preload: true },
    referrerPolicy: { policy: 'no-referrer' },
  });

  await app.register(rateLimit, {
    max: deps.rateLimit.max,
    timeWindow: deps.rateLimit.timeWindowMs,
    // A signed-in person has a budget of their own: the console calls from one address for
    // everybody, so counting addresses would let one busy person lock the others out. The limiter
    // runs after authentication, so the id is never one a caller merely claims.
    // Claude on a connected computer counts apart from the person who connected it (ADR 0069).
    keyGenerator: (request) => {
      const principal = request.principal;
      if (principal?.helper) return `helper:${principal.helper.helperId}`;
      return principal?.userId ?? normalizeIP(request.ip);
    },
    errorResponseBuilder: () => new AppError('RATE_LIMITED', 'Rate limit exceeded'),
    ...(deps.rateLimit.store && {
      redis: deps.rateLimit.store,
      nameSpace: 'agency-os:rate-limit:',
      // Fail open: rate limiting protects capacity, so a Valkey outage must not take the
      // whole API down with it. Limits resume as soon as Valkey is reachable (ADR 0007).
      skipOnError: true,
    }),
  });

  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: { title: 'Agency OS API', version: deps.version },
      components: {
        securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
      },
      security: [{ bearerAuth: [] }],
    },
    transform: jsonSchemaTransform,
  });

  /**
   * Claude on a connected computer: the key's own workspace, on behalf of whoever connected it, and
   * never more than that person's role allows (ADR 0069). Revoking the key in the console stops it
   * at the next call; nothing here expires on its own. Undefined when the header holds no known
   * key, so the caller goes on to a person's token; a failed lookup is an error.
   */
  async function helperPrincipal(
    authorization: string,
  ): Promise<Result<Principal | undefined, AppError>> {
    // A header that holds no key is checked like an unknown key: the answer, not the header,
    // decides whether this is a computer.
    const helper = await deps.contentProductionHelpers.authenticate(
      HELPER_KEY.exec(authorization)?.[1] ?? '',
    );
    if (helper.ok) {
      return ok({
        userId: helper.value.connectedBy,
        subject: `production-helper:${helper.value.helperId}`,
        helper: { helperId: helper.value.helperId, tenantId: helper.value.tenantId },
      });
    }
    return helper.error.code === 'UNAUTHENTICATED' ? ok(undefined) : helper;
  }

  async function authenticate(request: FastifyRequest): Promise<Result<Principal, AppError>> {
    const helper = await helperPrincipal(request.headers.authorization ?? '');
    if (!helper.ok) return helper;
    if (helper.value) return ok(helper.value);
    const bearerToken = BEARER.exec(request.headers.authorization ?? '')?.[1];
    if (bearerToken === undefined) {
      return err(new AppError('UNAUTHENTICATED', 'Missing or malformed bearer token'));
    }
    const token = await deps.tokenVerifier.verify(bearerToken);
    if (!token.ok) return token;
    const user = await deps.identity.findUserBySubject(token.value.subject);
    if (user?.status !== 'active') {
      // Unknown and disabled users get the same answer as a bad token.
      return err(new AppError('UNAUTHENTICATED', 'User unknown or disabled'));
    }
    return ok({ userId: user.userId, subject: token.value.subject });
  }

  // Authentication runs before the body is parsed, so anonymous callers cost almost nothing.
  app.addHook('onRequest', (request, _reply, done) => {
    const policy = request.routeOptions.config.access;
    if (policy === undefined || policy.kind === 'public') {
      done();
      return;
    }
    authenticate(request).then(
      (result) => {
        if (!result.ok) {
          done(result.error);
          return;
        }
        const principal = result.value;
        // A helper's key opens tenant routes, which the tenant check narrows, and the few
        // routes outside a workspace marked for it (ADR 0069).
        if (
          principal.helper &&
          policy.kind !== 'tenant' &&
          !helperMayCall(policy, request.method)
        ) {
          done(new AppError('FORBIDDEN', 'Not open to a connected computer'));
          return;
        }
        request.principal = principal;
        const actorId = principal.helper
          ? `production-helper:${principal.helper.helperId}`
          : principal.userId;
        runWithContext({ requestId: request.id, actorId }, done);
      },
      (error: unknown) => {
        done(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });

  // Platform routes (ADR 0048): only platform operators, whatever their tenant roles.
  app.addHook('preHandler', (request, _reply, done) => {
    if (request.routeOptions.config.access?.kind !== 'platform') {
      done();
      return;
    }
    const principal = request.principal;
    if (!principal) {
      done(new Error(`Platform route ${request.routeOptions.url ?? ''} is missing a principal`));
      return;
    }
    deps.identity.isPlatformOperator(principal.userId).then(
      (operator) => {
        if (!operator) {
          done(new AppError('FORBIDDEN', 'Platform operators only'));
          return;
        }
        request.principal = { ...principal, platformOperator: true };
        done();
      },
      (error: unknown) => {
        done(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });

  // Authorization runs after validation, so `tenantId` is already a well-formed UUID.
  app.addHook('preHandler', (request, _reply, done) => {
    const policy = request.routeOptions.config.access;
    if (policy?.kind !== 'tenant') {
      done();
      return;
    }
    const principal = request.principal;
    const tenantId = parseId(
      'TenantId',
      String((request.params as { tenantId?: unknown }).tenantId),
    );
    if (!principal || !tenantId.ok) {
      done(
        new Error(
          `Tenant route ${request.routeOptions.url ?? ''} is missing a principal or :tenantId`,
        ),
      );
      return;
    }
    if (principal.helper) {
      // Its own workspace only, answered like any workspace one is not a member of.
      if (principal.helper.tenantId !== tenantId.value) {
        done(new AppError('NOT_FOUND', 'Tenant not found or not accessible'));
        return;
      }
      if (!helperMayCall(policy, request.method)) {
        done(new AppError('FORBIDDEN', 'Not open to a connected computer'));
        return;
      }
    }
    deps.identity.findRole(principal.userId, tenantId.value).then(
      (role) => {
        if (role === undefined) {
          // Not a member: answer 404 so tenant ids cannot be probed for existence.
          done(new AppError('NOT_FOUND', 'Tenant not found or not accessible'));
          return;
        }
        if (!roleGrants(role, policy.permission)) {
          done(new AppError('FORBIDDEN', `Role lacks ${policy.permission}`));
          return;
        }
        request.principal = { ...principal, tenant: { tenantId: tenantId.value, role } };
        runWithContext(
          { ...currentContext(), requestId: request.id, tenantId: tenantId.value },
          done,
        );
      },
      (error: unknown) => {
        done(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });

  app.addHook('onSend', (_request, reply, payload, done) => {
    if (!reply.hasHeader('cache-control')) void reply.header('cache-control', 'no-store');
    done(null, payload);
  });

  app.setErrorHandler((error, request, reply) => {
    const { problem, logAsError } = mapError(error, request.id);
    if (logAsError) {
      request.log.error({ err: error }, 'request failed');
    } else {
      request.log.info({ code: problem.code, status: problem.status }, 'request rejected');
    }
    return reply.code(problem.status).type('application/problem+json').send(problem);
  });

  app.setNotFoundHandler((request, reply) => {
    const { problem } = mapError(new AppError('NOT_FOUND', 'No such route'), request.id);
    return reply.code(404).type('application/problem+json').send(problem);
  });

  await app.register(healthRoutes, { readiness: deps.readiness });
  await app.register(openApiRoutes);
  await app.register(meRoutes, { identity: deps.identity });
  await app.register(provisioningRoutes, {
    provisioning: deps.provisioning,
    tenants: deps.tenants,
    limits: deps.rateLimit.invitations ?? DEFAULT_INVITATION_LIMITS,
  });
  await app.register(tenantRoutes, { tenants: deps.tenants, audit: deps.audit });
  await app.register(approvalRoutes, { approvals: deps.approvals });
  await app.register(brandBrainRoutes, {
    brandBrain: deps.brandBrain,
    limits: deps.rateLimit.brandBrain ?? DEFAULT_BRAND_BRAIN_LIMITS,
  });
  await app.register(analyticsRoutes, { analytics: deps.analytics });
  await app.register(onboardingRoutes, { onboarding: deps.onboarding });
  await app.register(bookingRoutes, {
    booking: deps.booking,
    limits: deps.rateLimit.booking ?? DEFAULT_BOOKING_LIMITS,
  });
  await app.register(pipelineRoutes, { pipeline: deps.pipeline });
  await app.register(contentRoutes, { content: deps.content });
  await app.register(contentMediaRoutes, { media: deps.contentMedia });
  await app.register(contentProductionRoutes, { production: deps.contentProduction });
  await app.register(contentProductionHelperRoutes, {
    helpers: deps.contentProductionHelpers,
    limits: deps.rateLimit.productionHelpers ?? DEFAULT_PRODUCTION_HELPER_LIMITS,
    wait: deps.productionHelperWait ?? DEFAULT_PRODUCTION_HELPER_WAIT,
  });
  await app.register(contentIdeasRoutes, { ideas: deps.contentIdeas });
  await app.register(contentWorkshopRoutes, { workshop: deps.contentWorkshop });
  await app.register(contentPublishingRoutes, { publishing: deps.contentPublishing });
  await app.register(mediaRoutes, { media: deps.media });
  await app.register(feedbackRoutes, { feedback: deps.feedback });
  await app.register(growthRoutes, { growth: deps.growth });
  await app.register(insightRoutes, { insight: deps.insight });
  await app.register(clientReadRoutes, { clientRead: deps.clientRead });
  await app.register(launchRoutes, { launch: deps.launch });
  await app.register(researchRoutes, { research: deps.research });
  await app.register(localSearchRoutes, { localSearch: deps.localSearch });
  await app.register(reportingRoutes, { reporting: deps.reporting });

  return app;
}
