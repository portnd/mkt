import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import rateLimit from '@fastify/rate-limit';
import Fastify, {
  type FastifyBaseLogger,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';
import type { AgencyApi } from './api.js';
import { BOT_INSTRUCTIONS, botKey, registerBotTools } from './bot-tools.js';
import { bearerChallenge, type VerifyResult } from './auth.js';
import { registerPrompts } from './prompts.js';
import { registerInstagramPostTools } from './instagram-post-tools.js';
import { createPictureLoader, type PictureLoader } from './post-pictures.js';
import { registerTools } from './tools.js';

export interface McpServerDependencies {
  /** This server's public base URL, e.g. https://mcp.agency.how.co.th */
  readonly publicUrl: URL;
  /** The OAuth authorization server (the Keycloak realm's issuer). */
  readonly issuer: string;
  readonly verify: (authorization: string | undefined) => Promise<VerifyResult>;
  readonly api: AgencyApi;
  readonly version: string;
  /** Trust X-Forwarded-For (only behind the server's own reverse proxy). */
  readonly trustProxy?: boolean;
  /** Per client address, before authentication. One instance, so the memory store suffices. */
  readonly rateLimit?: { readonly max: number; readonly timeWindowMs: number };
  readonly logger?: FastifyBaseLogger;
  /** Loads the pictures of a post Claude looks at; Meta's servers only, by default. */
  readonly pictures?: PictureLoader;
}

export const MCP_PATH = '/mcp';
/** The connector for a client's own bot (ADR 0083): a key instead of a sign-in, three tools. */
export const BOT_PATH = '/bot';
const DEFAULT_RATE_LIMIT = { max: 120, timeWindowMs: 60_000 } as const;
const METADATA_PATH = '/.well-known/oauth-protected-resource';

/** Answers one request with its own protocol server (stateless: no session, JSON replies). */
async function answer(
  server: McpServer,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply> {
  // No sessionIdGenerator: stateless mode. JSON responses: every tool answers in one reply.
  const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true });
  reply.hijack();
  reply.raw.on('close', () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(request.raw, reply.raw, request.body);
  return reply;
}

/**
 * The MCP endpoint (ADR 0029): Streamable HTTP, stateless (a fresh protocol server per request,
 * bound to the caller's token), behind OAuth 2.1 bearer authentication with RFC 9728 resource
 * metadata so clients can find the authorization server.
 */
export async function buildMcpServer(deps: McpServerDependencies): Promise<FastifyInstance> {
  const app = Fastify({
    ...(deps.logger !== undefined && { loggerInstance: deps.logger }),
    bodyLimit: 1_048_576,
    connectionTimeout: 10_000,
    keepAliveTimeout: 65_000,
    requestTimeout: 60_000,
    return503OnClosing: true,
    trustProxy: deps.trustProxy ?? false,
  });

  const pictures = deps.pictures ?? createPictureLoader();
  const limit = deps.rateLimit ?? DEFAULT_RATE_LIMIT;
  await app.register(rateLimit, {
    max: limit.max,
    timeWindow: limit.timeWindowMs,
    errorResponseBuilder: (_request, context) => ({
      statusCode: 429,
      error: 'rate_limited',
      error_description: `Too many requests; retry in ${context.after}`,
    }),
  });

  const resource = new URL(MCP_PATH, deps.publicUrl).href;
  const metadataUrl = new URL(`${METADATA_PATH}${MCP_PATH}`, deps.publicUrl).href;
  const metadata = {
    resource,
    authorization_servers: [deps.issuer],
    bearer_methods_supported: ['header'],
    scopes_supported: ['openid'],
    resource_name: 'Agency OS',
  };

  app.addHook('onSend', (_request, reply, payload, done) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('cache-control', 'no-store');
    done(null, payload);
  });

  app.get('/health/ready', { config: { rateLimit: false } }, () => ({ status: 'ok' }));
  // RFC 9728 §3: metadata for the resource at /mcp, and at the root for clients that ask there.
  app.get(`${METADATA_PATH}${MCP_PATH}`, () => metadata);
  app.get(METADATA_PATH, () => metadata);

  app.post(MCP_PATH, async (request, reply) => {
    const verified = await deps.verify(request.headers.authorization);
    if (!verified.ok) {
      return reply
        .code(401)
        .header('www-authenticate', bearerChallenge(metadataUrl, verified))
        .send({ error: verified.error, error_description: verified.description });
    }

    const server = new McpServer({ name: 'agency-os', version: deps.version });
    registerTools(server, deps.api, verified.caller.token);
    registerInstagramPostTools(server, deps.api, verified.caller.token, { pictures });
    registerPrompts(server);
    return answer(server, request, reply);
  });

  app.post(BOT_PATH, async (request, reply) => {
    const key = botKey(request.headers.authorization);
    if (key === undefined) {
      // No resource metadata here: a bot signs in with its key, never through the login page.
      return reply
        .code(401)
        .header('www-authenticate', 'Bearer error="invalid_token"')
        .send({ error: 'invalid_token', error_description: 'An Agency OS bot key is required' });
    }
    const server = new McpServer(
      { name: 'agency-os-bot', version: deps.version },
      { instructions: BOT_INSTRUCTIONS },
    );
    registerBotTools(server, deps.api, { key, clientIp: request.ip });
    return answer(server, request, reply);
  });

  // Stateless: no server-sent event stream to open and no session to end.
  for (const url of [MCP_PATH, BOT_PATH]) {
    app.route({
      method: ['GET', 'DELETE'],
      url,
      handler: (_request, reply) =>
        reply.code(405).header('allow', 'POST').send({ error: 'method_not_allowed' }),
    });
  }

  return app;
}
