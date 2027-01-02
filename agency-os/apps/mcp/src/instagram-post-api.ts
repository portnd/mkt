import { z } from 'zod';
import type { Send } from './pipeline-api.js';

/** Public Instagram posts read through the brand's own account (ADR 0084), in the Agency OS API. */
const readSchema = z.object({
  id: z.uuid(),
  status: z.enum(['waiting', 'found', 'not_found', 'failed', 'forgotten']),
  error: z.string().optional(),
  post: z
    .object({
      permalink: z.string(),
      kind: z.string(),
      caption: z.string().optional(),
      likes: z.number().optional(),
      comments: z.number().optional(),
      postedAt: z.string(),
      pictures: z.array(z.object({ url: z.string(), of: z.enum(['image', 'video']) })),
    })
    .optional(),
});
export type InstagramPostRead = z.infer<typeof readSchema>;

export interface InstagramPostApi {
  requestInstagramPost(
    token: string,
    tenantId: string,
    brandId: string,
    input: { readonly url: string; readonly account?: string | undefined },
  ): Promise<InstagramPostRead>;
  instagramPost(
    token: string,
    tenantId: string,
    brandId: string,
    readId: string,
  ): Promise<InstagramPostRead>;
}

const segment = (value: string) => encodeURIComponent(z.uuid().parse(value));

export function createInstagramPostApi(send: Send): InstagramPostApi {
  const base = (tenantId: string, brandId: string) =>
    `/v1/tenants/${segment(tenantId)}/brands/${segment(brandId)}/instagram-posts`;
  return {
    requestInstagramPost: (token, tenantId, brandId, { url, account }) =>
      send(
        token,
        {
          method: 'POST',
          path: base(tenantId, brandId),
          body: { url, ...(account !== undefined && { account }) },
        },
        readSchema,
      ),
    instagramPost: (token, tenantId, brandId, readId) =>
      send(
        token,
        { method: 'GET', path: `${base(tenantId, brandId)}/${segment(readId)}` },
        readSchema,
      ),
  };
}
