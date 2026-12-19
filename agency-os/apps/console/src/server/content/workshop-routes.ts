import { z } from 'zod';
import type { ApiClient } from '../api/client';
import { ApiProblem, problemMessage } from '../api/problem';
import { MAX_ADD_BYTES, placeFor } from './workshop';

/**
 * The work behind the workshop's route handler (ADR 0067), free of Next.js: pictures, clips and
 * songs pass through the console as streams, both ways; the browser never talks to the API.
 */

const NO_STORE = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const uuid = z.uuid();
const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const shown = z
  .string()
  .max(100)
  .regex(/^(?:pictures|raw|music)\/[A-Za-z0-9][A-Za-z0-9._-]*\.(?:jpe?g|png|mp4|mov|mp3|m4a)$/);
const PASSED_ON = [
  'content-type',
  'content-length',
  'content-range',
  'accept-ranges',
  'etag',
  'cache-control',
] as const;

const refuse = (status: number, message: string) =>
  Response.json({ message }, { status, headers: NO_STORE });

/** Lets go of an answer that is not passed on, without waiting (see media-routes). */
const drop = (answer: Response) => {
  answer.body?.cancel().catch(() => undefined);
};

const known = (ids: { readonly tenantId: string; readonly brandId: string }) =>
  [ids.tenantId, ids.brandId].every((one) => uuid.safeParse(one).success);

/** Serves one picture, clip or song of the workshop to a signed-in user; the API decides. */
export async function serveWorkshopFile(
  api: ApiClient | undefined,
  ids: { readonly tenantId: string; readonly brandId: string },
  url: URL,
  headers: Headers,
): Promise<Response> {
  if (!api) return new Response(null, { status: 401, headers: NO_STORE });
  const path = shown.safeParse(url.searchParams.get('path'));
  const version = url.searchParams.get('v');
  const sha = version === null ? undefined : sha256.safeParse(version);
  if (!known(ids) || !path.success || sha?.success === false) {
    return new Response(null, { status: 404, headers: NO_STORE });
  }
  const answer = await api.contentWorkshop.open(
    ids.tenantId,
    ids.brandId,
    { path: path.data, sha256: sha?.data },
    {
      range: headers.get('range') ?? undefined,
      ifNoneMatch: headers.get('if-none-match') ?? undefined,
    },
  );
  if (!answer.ok && answer.status !== 304 && answer.status !== 416) {
    drop(answer);
    const status = [401, 403, 404, 409].includes(answer.status) ? answer.status : 502;
    return new Response(null, { status, headers: NO_STORE });
  }
  const passed = new Headers({
    'X-Content-Type-Options': 'nosniff',
    // A file opened on its own is only ever a picture, a clip or a song, never a page with scripts.
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cache-Control': 'no-store',
  });
  for (const name of PASSED_ON) {
    const value = answer.headers.get(name);
    if (value !== null) passed.set(name, value);
  }
  return new Response(answer.status === 304 ? null : answer.body, {
    status: answer.status,
    headers: passed,
  });
}

const REASONS: Readonly<Record<string, string>> = {
  workshop_file_changed: 'มีไฟล์ชื่อนี้อยู่แล้ว เปลี่ยนชื่อไฟล์แล้วลองใหม่',
  workshop_full: 'ที่เก็บไฟล์ของแบรนด์นี้เต็มแล้ว ลบไฟล์ที่ไม่ใช้ก่อน',
  storage_quota_reached: 'พื้นที่เก็บไฟล์ของ workspace นี้เต็มแล้ว',
};

/**
 * Takes one file from our own page and streams it into the workshop's `raw/` or `music/`. Server
 * Actions buffer their body, so this is a route; like Next.js does for them, it refuses a POST
 * from another origin. The browser names the bytes' SHA-256, and the API checks it.
 */
export async function receiveWorkshopFile(
  api: ApiClient | undefined,
  ids: { readonly tenantId: string; readonly brandId: string },
  request: Request,
  appOrigin: string,
): Promise<Response> {
  if (request.headers.get('origin') !== appOrigin) return refuse(403, 'คำขอไม่ได้มาจากหน้านี้');
  if (!api) return refuse(401, 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
  const query = new URL(request.url).searchParams;
  const sha = sha256.safeParse(query.get('sha256'));
  const path = query.get('path') ?? '';
  const name = path.slice(path.indexOf('/') + 1);
  // Only a place the page itself would choose: raw/ or music/ by type, in the path rules.
  if (
    !known(ids) ||
    !sha.success ||
    placeFor(name, sha.data)?.path !== path ||
    request.body === null
  ) {
    return refuse(400, 'ข้อมูลที่ส่งไม่ถูกต้อง กรุณารีเฟรชหน้าแล้วลองใหม่');
  }
  if (Number(request.headers.get('content-length') ?? '0') > MAX_ADD_BYTES) {
    return refuse(413, 'ไฟล์ใหญ่เกิน 50 MB');
  }
  try {
    const file = await api.contentWorkshop.upload(
      ids.tenantId,
      ids.brandId,
      { path, sha256: sha.data },
      request.body,
    );
    return Response.json(file, { status: 201, headers: NO_STORE });
  } catch (error) {
    if (error instanceof ApiProblem) {
      const reason = error.reason === undefined ? undefined : REASONS[error.reason];
      return refuse(
        error.status >= 500 ? 502 : error.status,
        reason ??
          (error.code === 'VALIDATION_FAILED'
            ? 'ใช้ไฟล์นี้ไม่ได้ ไฟล์ต้องไม่เกิน 50 MB และส่งมาครบทั้งไฟล์'
            : problemMessage(error)),
      );
    }
    return refuse(502, 'ส่งไฟล์ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
  }
}
