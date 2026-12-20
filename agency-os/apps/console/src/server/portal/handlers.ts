import type { ApiClient } from '../api/client';
import { ApiProblem, problemMessage } from '../api/problem';
import { invalidForm, type FormState } from '../actions/form-state';
import type { Outcome } from '../actions/handlers';
import { id } from '../actions/inputs';
import { parseReviewForm } from '../actions/content-inputs';
import * as booking from '../booking/handlers';
import { portalBrandPath } from './access';

/**
 * The work behind the portal's Server Actions (ADR 0039), free of Next.js so it is tested
 * directly. Every handler validates its ids (a Server Action is a public POST endpoint) and calls
 * the module's own route: content.approve for content, pipeline.approve for outreach and
 * proposals, never the generic approvals decision. The API authorizes each call.
 */

export type ReviewKind = 'content' | 'outreach' | 'proposals';

const REVIEW_KINDS: readonly ReviewKind[] = ['content', 'outreach', 'proposals'];

const BAD_REFERENCE: Outcome = {
  state: { status: 'error', message: 'รหัสอ้างอิงไม่ถูกต้อง กรุณารีเฟรชหน้าแล้วลองใหม่' },
};

const UNREACHABLE = 'ไม่สามารถติดต่อระบบได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง';
const ALREADY_DECIDED = 'รายการนี้มีการตัดสินไปแล้ว หรือเปลี่ยนสถานะแล้ว กรุณารีเฟรชหน้า';

const DONE: Readonly<Record<ReviewKind, Readonly<Record<'approve' | 'request_changes', string>>>> =
  {
    content: {
      approve: 'อนุมัติแล้ว ไฟล์อยู่ในหน้าอนุมัติแล้ว ทีมงานหยิบไปใช้ต่อได้เลย',
      request_changes: 'ส่งความเห็นให้ทีมงานแก้ไขแล้ว',
    },
    outreach: {
      approve: 'อนุมัติแล้ว ทีมงานจะส่งข้อความนี้ให้',
      request_changes: 'ส่งความเห็นให้ทีมงานแล้ว ทีมจะร่างใหม่ตามที่ขอ',
    },
    proposals: {
      approve: 'อนุมัติแล้ว ทีมงานจะส่งข้อเสนอนี้ให้',
      request_changes: 'ส่งความเห็นให้ทีมงานแล้ว ทีมจะทำข้อเสนอใหม่ตามที่ขอ',
    },
  };

function ids(...values: readonly unknown[]): readonly string[] | undefined {
  const parsed: string[] = [];
  for (const value of values) {
    const result = id.safeParse(value);
    if (!result.success) return undefined;
    parsed.push(result.data);
  }
  return parsed;
}

function isReviewKind(value: unknown): value is ReviewKind {
  return (REVIEW_KINDS as readonly unknown[]).includes(value);
}

/** Where an item waiting for approval is read and decided in the portal. */
export function approvalPath(
  tenantId: string,
  brandId: string,
  kind: ReviewKind,
  itemId: string,
): string {
  return portalBrandPath(tenantId, brandId, `/approvals/${kind}/${itemId}`);
}

async function run(call: () => Promise<void>, success: string): Promise<FormState> {
  try {
    await call();
    return { status: 'success', message: success };
  } catch (error) {
    if (error instanceof ApiProblem) {
      return {
        status: 'error',
        message: error.code === 'CONFLICT' ? ALREADY_DECIDED : problemMessage(error),
      };
    }
    return { status: 'error', message: UNREACHABLE };
  }
}

/**
 * Approve, or request changes with a comment (required). For outreach and proposals a request
 * for changes is the module's `reject` with the comment as its note: the item closes and the
 * team drafts a new one (ADR 0036), which the client reviews again.
 */
export async function reviewItem(
  api: ApiClient,
  rawKind: unknown,
  rawTenantId: unknown,
  rawBrandId: unknown,
  rawItemId: unknown,
  form: FormData,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId, rawItemId);
  if (checked === undefined || !isReviewKind(rawKind)) return BAD_REFERENCE;
  const [tenantId = '', brandId = '', itemId = ''] = checked;
  const input = parseReviewForm(form);
  if (!input.success) return { state: invalidForm(input.error) };
  const { decision, comment } = input.data;
  const pipelineDecision = {
    decision: decision === 'approve' ? ('approve' as const) : ('reject' as const),
    ...(comment === undefined ? {} : { note: comment }),
  };
  const call: Readonly<Record<ReviewKind, () => Promise<void>>> = {
    content: async () => {
      await api.reviewContent(tenantId, brandId, itemId, decision, comment);
    },
    outreach: async () => {
      await api.pipeline.decideOutreach(tenantId, brandId, itemId, pipelineDecision);
    },
    proposals: async () => {
      await api.pipeline.decideProposal(tenantId, brandId, itemId, pipelineDecision);
    },
  };
  const state = await run(call[rawKind], DONE[rawKind][decision]);
  const revalidate = approvalPath(tenantId, brandId, rawKind, itemId);
  // A piece sent back leaves the client's sight with the team (ADR 0055): staying would show
  // "not found". An approved one is done. Either way the person is reviewing a line of pieces, so
  // go on to the next waiting one, or back to the list when none is left, saying what happened
  // (founder, 20 Dec 2026: after approving the page left for the list with no way to the next).
  if (rawKind === 'content' && state.status === 'success') {
    const next = id.safeParse(form.get('next'));
    const said = decision === 'approve' ? 'approved=1' : 'sent=1';
    return {
      state,
      revalidate,
      redirectTo: next.success
        ? `${approvalPath(tenantId, brandId, 'content', next.data)}?${said}`
        : portalBrandPath(tenantId, brandId, `/approvals?${said}`),
    };
  }
  return { state, revalidate };
}

/** The booking handler's outcome, refreshing the portal's bookings page, not the console's. */
function onPortal(outcome: Outcome, tenantId: string, brandId: string): Outcome {
  return outcome.revalidate === undefined
    ? outcome
    : { state: outcome.state, revalidate: portalBrandPath(tenantId, brandId, '/bookings') };
}

/** Confirms a request that already names its customer (the API requires booking.write). */
export async function confirmBooking(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  rawBookingId: unknown,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId, rawBookingId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', brandId = '', bookingId = ''] = checked;
  return onPortal(
    await booking.moveBooking(api, tenantId, brandId, bookingId, 'confirm'),
    tenantId,
    brandId,
  );
}

/** Cancels with a reason, under the brand's cancellation policy (booking.write). */
export async function cancelBooking(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  rawBookingId: unknown,
  form: FormData,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId, rawBookingId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', brandId = '', bookingId = ''] = checked;
  return onPortal(
    await booking.cancelBooking(api, tenantId, brandId, bookingId, form),
    tenantId,
    brandId,
  );
}
