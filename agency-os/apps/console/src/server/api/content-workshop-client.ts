import type { Client } from 'openapi-fetch';
import { sha256Of } from '../content/sha256';
import { ApiProblem } from './problem';
import type { paths } from './schema';

/**
 * A brand's workshop (ADR 0063, ADR 0067) as the console uses it: what it holds, its text files,
 * and the team's changes. Bytes pass through the console as streams, both ways.
 */

const W = '/v1/tenants/{tenantId}/brands/{brandId}/content/workshop' as const;

export type WorkshopListing =
  paths[typeof W]['get']['responses'][200]['content']['application/json'];
export type WorkshopEntry = WorkshopListing['files'][number];
export type WorkshopText =
  paths[`${typeof W}/file`]['get']['responses'][200]['content']['application/json'];

/** Where the API takes the bytes of an upload; nothing else is ever sent to an address it gives. */
const TICKET_PATH = /^\/v1\/public\/workshop\/[A-Za-z0-9_-]{100,400}$/;

interface Outcome<T> {
  readonly data?: T;
  readonly error?: unknown;
  readonly response: Response;
}

function unwrap<T>(outcome: Outcome<T>): T {
  if (outcome.response.ok && outcome.data !== undefined) return outcome.data;
  throw ApiProblem.from(outcome.response, outcome.error);
}

export interface ContentWorkshopClient {
  readonly describe: (tenantId: string, brandId: string) => Promise<WorkshopListing>;
  /** A text file as it is now, or null when there is none. */
  readonly readText: (
    tenantId: string,
    brandId: string,
    path: string,
  ) => Promise<WorkshopText | null>;
  /**
   * Saves a text file over the one with SHA-256 `replaces` (null: there is none yet). 409
   * `workshop_file_changed` when somebody saved it meanwhile.
   */
  readonly saveText: (
    tenantId: string,
    brandId: string,
    path: string,
    text: string,
    replaces: string | null,
  ) => Promise<void>;
  /** Streams a new file in; 409 `workshop_file_changed` when one is at `path` already. */
  readonly upload: (
    tenantId: string,
    brandId: string,
    file: { readonly path: string; readonly sha256: string },
    body: ReadableStream<Uint8Array> | Uint8Array<ArrayBuffer>,
  ) => Promise<WorkshopEntry>;
  readonly remove: (
    tenantId: string,
    brandId: string,
    file: { readonly path: string; readonly sha256: string },
  ) => Promise<void>;
  readonly move: (
    tenantId: string,
    brandId: string,
    move: { readonly from: string; readonly to: string; readonly sha256: string },
  ) => Promise<WorkshopEntry>;
  /** A picture, clip or song as the API answers it: whole, one range, 304 or 416. */
  readonly open: (
    tenantId: string,
    brandId: string,
    file: { readonly path: string; readonly sha256?: string | undefined },
    headers: { readonly range?: string | undefined; readonly ifNoneMatch?: string | undefined },
  ) => Promise<Response>;
}

export function createContentWorkshopClient(
  client: Client<paths>,
  raw: {
    readonly baseUrl: string;
    readonly accessToken: string;
    readonly fetch?: ((request: Request) => Promise<Response>) | undefined;
  },
): ContentWorkshopClient {
  const brand = (tenantId: string, brandId: string) => ({ path: { tenantId, brandId } });
  const send = raw.fetch ?? fetch;

  async function upload(
    tenantId: string,
    brandId: string,
    file: { readonly path: string; readonly sha256: string; readonly replaces: string },
    body: ReadableStream<Uint8Array> | Uint8Array<ArrayBuffer>,
  ): Promise<WorkshopEntry> {
    const { uploadUrl } = unwrap(
      await client.POST(`${W}/uploads`, { params: brand(tenantId, brandId), body: file }),
    );
    // The address is signed for the outside world; this server reaches the API by its own one.
    const ticket = new URL(uploadUrl).pathname;
    if (!TICKET_PATH.test(ticket)) throw new ApiProblem(502, 'UNEXPECTED_RESPONSE', undefined);
    const response = await send(
      new Request(`${raw.baseUrl}${ticket}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body,
        cache: 'no-store',
        ...(body instanceof ReadableStream && { duplex: 'half' }),
      }),
    );
    const answer: unknown = await response.json().catch(() => undefined);
    if (!response.ok) throw ApiProblem.from(response, answer);
    return answer as WorkshopEntry;
  }

  return {
    async describe(tenantId, brandId) {
      return unwrap(await client.GET(W, { params: brand(tenantId, brandId) }));
    },
    async readText(tenantId, brandId, path) {
      const params = { ...brand(tenantId, brandId), query: { path } };
      const outcome = await client.GET(`${W}/file`, { params });
      return outcome.response.status === 404 ? null : unwrap(outcome);
    },
    async saveText(tenantId, brandId, path, text, replaces) {
      const bytes = new TextEncoder().encode(text);
      const sha256 = await sha256Of(bytes);
      await upload(tenantId, brandId, { path, sha256, replaces: replaces ?? 'new' }, bytes);
    },
    upload: (tenantId, brandId, file, body) =>
      upload(tenantId, brandId, { ...file, replaces: 'new' }, body),
    async remove(tenantId, brandId, query) {
      const params = { ...brand(tenantId, brandId), query };
      const { response, error } = await client.DELETE(`${W}/file`, { params });
      if (!response.ok) throw ApiProblem.from(response, error);
    },
    async move(tenantId, brandId, body) {
      return unwrap(
        await client.POST(`${W}/file/move`, { params: brand(tenantId, brandId), body }),
      );
    },
    open(tenantId, brandId, { path, sha256 }, { range, ifNoneMatch }) {
      const query = new URLSearchParams({ path, ...(sha256 !== undefined && { sha256 }) });
      const where = `/v1/tenants/${encodeURIComponent(tenantId)}/brands/${encodeURIComponent(brandId)}`;
      return send(
        new Request(`${raw.baseUrl}${where}/content/workshop/file/bytes?${query.toString()}`, {
          headers: {
            Authorization: `Bearer ${raw.accessToken}`,
            ...(range !== undefined && { Range: range }),
            ...(ifNoneMatch !== undefined && { 'If-None-Match': ifNoneMatch }),
          },
          cache: 'no-store',
        }),
      );
    },
  };
}
