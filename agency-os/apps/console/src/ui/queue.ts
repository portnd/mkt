/** Where one piece stands among the pieces waiting for the client, and the ones either side. */
export interface Queue {
  /** Counted from 1. */
  readonly position: number;
  readonly total: number;
  readonly previous?: string;
  readonly next?: string;
}

/**
 * The piece's place in the waiting list, in the list's own order (oldest first, as the reel and
 * the home page show them). Undefined once the piece no longer waits.
 */
export function queueOf(
  waiting: readonly { readonly id: string }[],
  id: string,
  href: (id: string) => string,
): Queue | undefined {
  const at = waiting.findIndex((piece) => piece.id === id);
  if (at < 0) return undefined;
  const previous = waiting[at - 1];
  const next = waiting[at + 1];
  return {
    position: at + 1,
    total: waiting.length,
    ...(previous !== undefined && { previous: href(previous.id) }),
    ...(next !== undefined && { next: href(next.id) }),
  };
}

/**
 * The piece to show once this one leaves the list (sent back to the team): the one after it, or
 * the first when it was last. Undefined when no other piece waits.
 */
export function nextAfter(
  waiting: readonly { readonly id: string }[],
  id: string,
): string | undefined {
  const at = waiting.findIndex((piece) => piece.id === id);
  const others = waiting.filter((piece) => piece.id !== id);
  return (others[Math.max(at, 0)] ?? others[0])?.id;
}

/** What the client sees on arriving after sending a piece back. */
export const SENT_BACK = 'ส่งให้ทีมแก้แล้ว ทีมจะแก้แล้วส่งกลับมาให้ดูอีกครั้ง';

/** What the team sees on the next piece after deciding on one (`?decided=`), in order of the buttons. */
export const TEAM_DECIDED = {
  pass_to_client: 'ส่งให้ลูกค้าแล้ว นี่คือชิ้นถัดไป',
  approve: 'อนุมัติแล้ว ไฟล์อยู่ในไฟล์พร้อมใช้ นี่คือชิ้นถัดไป',
  request_changes: 'ส่งกลับไปแก้แล้ว นี่คือชิ้นถัดไป',
} as const;

/** The same words when there is no next piece, so the page is the list. */
export const TEAM_DECIDED_LAST = {
  pass_to_client: 'ส่งให้ลูกค้าแล้ว ไม่มีชิ้นอื่นรอตรวจแล้ว',
  approve: 'อนุมัติแล้ว ไม่มีชิ้นอื่นรอตรวจแล้ว',
  request_changes: 'ส่งกลับไปแก้แล้ว ไม่มีชิ้นอื่นรอตรวจแล้ว',
} as const;

export type TeamDecision = keyof typeof TEAM_DECIDED;

export const isTeamDecision = (value: unknown): value is TeamDecision =>
  typeof value === 'string' && Object.hasOwn(TEAM_DECIDED, value);

/** What the client sees after approving one piece: they are already on the next one. */
export const APPROVED = 'อนุมัติแล้ว ขอบคุณค่ะ นี่คือชิ้นถัดไปที่รอคุณ';
export const APPROVED_LAST = 'อนุมัติแล้ว ไม่มีชิ้นอื่นรออนุมัติแล้ว';
