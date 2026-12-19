import type { NextRequest } from 'next/server';
import {
  receiveWorkshopFile,
  serveWorkshopFile,
} from '../../../../../server/content/workshop-routes';
import { optionalApi, runtime } from '../../../../../server/request';

export const dynamic = 'force-dynamic';

interface Params {
  readonly params: Promise<{ readonly tenantId: string; readonly brandId: string }>;
}

/** A picture, clip or song of the brand's workshop (ADR 0067), by `?path=` and `v=` its SHA-256. */
export async function GET(request: NextRequest, { params }: Params): Promise<Response> {
  return serveWorkshopFile(
    await optionalApi(),
    await params,
    new URL(request.url),
    request.headers,
  );
}

/** Adds one file to the workshop. Outside the proxy's matcher, which would buffer the body. */
export async function POST(request: NextRequest, { params }: Params): Promise<Response> {
  return receiveWorkshopFile(
    await optionalApi(),
    await params,
    request,
    runtime().config.APP_URL.origin,
  );
}
