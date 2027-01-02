import type { Secret } from '@agency-os/config';
import { err, ok, type Result } from '@agency-os/kernel';
import { z } from 'zod';
import type { PostingError, PostingFailure } from '../domain/publishing.js';

/** The Graph API version the calls below were checked against on 2026-12-17 (ADR 0053). */
export const PUBLISHING_GRAPH_VERSION = 'v27.0';
export const GRAPH = 'https://graph.facebook.com';

const errorBody = z.object({
  error: z.object({ code: z.number(), error_subcode: z.number().optional() }),
});

/** A call Meta refused, in its own numbers: safe to log, since it names no token and no person. */
export interface MetaRefusal {
  readonly status: number;
  readonly code: number | undefined;
  readonly subcode: number | undefined;
  /** What Meta says of the calls used up, for the app and for the account; null when it does not. */
  readonly appUsage: string | null;
  readonly accountUsage: string | null;
}

export interface GraphOptions {
  readonly fetch?: typeof fetch | undefined;
  readonly onRefusal?: ((refusal: MetaRefusal) => void) | undefined;
}

/** Meta's codes for too many calls, per app, user, account or Page. */
const THROTTLED = new Set([4, 17, 32, 341, 613, 80_001, 80_002]);
/** Meta's own "something went wrong, try again": the call may have gone through. */
const UNCERTAIN = new Set([1, 2]);

/** Whether a call that fails without a clear answer may already have made the post public. */
export type Phase = 'before' | 'publishing';

export function failure(outcome: PostingFailure['outcome'], error: PostingError): PostingFailure {
  return { outcome, error };
}

export const noAnswer = (phase: Phase): PostingFailure =>
  phase === 'publishing' ? failure('unknown', 'unknown_outcome') : failure('retry', 'unreachable');

function refusal(status: number, code: number | undefined, phase: Phase): PostingFailure {
  if (code === 190 || status === 401) return failure('retry', 'token_refused');
  if (code !== undefined && (code === 10 || (code >= 200 && code < 300))) {
    return failure('retry', 'permission_missing');
  }
  if (status === 429 || (code !== undefined && THROTTLED.has(code))) {
    return failure('retry', 'rate_limited');
  }
  // "Duplicate post": an earlier try may be the one that is out.
  if (code === 506) return failure('unknown', 'possible_duplicate');
  if (status >= 500 || (code !== undefined && UNCERTAIN.has(code))) return noAnswer(phase);
  return failure('stop', 'rejected');
}

export type Answer = Result<unknown, PostingFailure>;

/** The tokens travel in a header, never in an address, so no access log can hold one. */
export function graphClient(options: GraphOptions) {
  const send = options.fetch ?? fetch;
  return async (
    url: string,
    init: RequestInit & { readonly timeoutMs?: number },
    phase: Phase,
  ): Promise<Answer> => {
    const { timeoutMs = 60_000, ...request } = init;
    let response: Response;
    let body: unknown;
    try {
      response = await send(url, {
        ...request,
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
      body = await response.json().catch(() => undefined);
    } catch {
      return err(noAnswer(phase));
    }
    if (response.ok) return body === undefined ? err(noAnswer(phase)) : ok(body);
    const parsed = errorBody.safeParse(body);
    const code = parsed.success ? parsed.data.error.code : undefined;
    const usage = (name: string) => response.headers.get(name)?.slice(0, 500) ?? null;
    options.onRefusal?.({
      status: response.status,
      code,
      subcode: parsed.success ? parsed.data.error.error_subcode : undefined,
      appUsage: usage('x-app-usage'),
      accountUsage: usage('x-business-use-case-usage'),
    });
    return err(refusal(response.status, code, phase));
  };
}

export const bearer = (token: Secret): { readonly authorization: string } => ({
  authorization: `Bearer ${token.reveal()}`,
});
