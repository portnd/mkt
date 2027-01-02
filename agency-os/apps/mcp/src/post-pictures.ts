/** A picture as a tool result carries it. */
export interface LoadedPicture {
  readonly data: string;
  readonly mimeType: string;
}

/** Downloads one picture of a post; undefined when it may not or cannot be had. */
export type PictureLoader = (url: string) => Promise<LoadedPicture | undefined>;

/** Meta's picture servers, and nothing else: the address came from outside. */
const PICTURE_HOST = /^(?:[a-z0-9-]+\.)+(?:cdninstagram\.com|fbcdn\.net)$/;
const PICTURE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const MAX_PICTURE_BYTES = 2 * 1_048_576;

export function mayLoad(url: string): boolean {
  if (!URL.canParse(url)) return false;
  const { protocol, hostname, port, username } = new URL(url);
  return protocol === 'https:' && port === '' && username === '' && PICTURE_HOST.test(hostname);
}

async function readAtMost(body: ReadableStream<Uint8Array>): Promise<Buffer | undefined> {
  const parts: Uint8Array[] = [];
  let size = 0;
  // Leaving the loop early cancels the download.
  for await (const part of body) {
    size += part.byteLength;
    if (size > MAX_PICTURE_BYTES) return undefined;
    parts.push(part);
  }
  return Buffer.concat(parts);
}

/**
 * Loads a picture so that Claude can look at it (ADR 0084). It is passed on and never stored. A
 * redirect is refused, because it could point anywhere; a picture that fails is left out.
 */
export function createPictureLoader(
  options: { readonly fetch?: typeof fetch } = {},
): PictureLoader {
  const send = options.fetch ?? fetch;
  return async (url) => {
    if (!mayLoad(url)) return undefined;
    try {
      const response = await send(url, { redirect: 'error', signal: AbortSignal.timeout(10_000) });
      const type = response.headers.get('content-type')?.split(';')[0]?.trim() ?? '';
      if (!response.ok || response.body === null || !PICTURE_TYPES.has(type)) {
        await response.body?.cancel();
        return undefined;
      }
      const bytes = await readAtMost(response.body);
      return bytes === undefined ? undefined : { data: bytes.toString('base64'), mimeType: type };
    } catch {
      return undefined;
    }
  };
}
