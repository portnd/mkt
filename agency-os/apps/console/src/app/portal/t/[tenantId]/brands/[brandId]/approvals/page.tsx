import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { portalAccess, portalBrandPath } from '../../../../../../../server/portal/access';
import { approvalPath } from '../../../../../../../server/portal/handlers';
import { pendingApprovals, pendingCount } from '../../../../../../../server/portal/loaders';
import { load, membershipOf, requireApi } from '../../../../../../../server/request';
import { EmptyState } from '../../../../../../../ui/components';
import { mediaFolder } from '../../../../../../../ui/content-media';
import { reelPiece } from '../../../../../../../ui/piece-page';
import { PendingList } from '../../../../../../../ui/portal-view';
import { APPROVED_LAST, SENT_BACK } from '../../../../../../../ui/queue';
import { Reel } from '../../../../../../../ui/reel';

export const metadata: Metadata = { title: 'รออนุมัติ' };

/** Content, outreach and proposals waiting for the client's sign-off, oldest first. */
export default async function PortalApprovalsPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly tenantId: string; readonly brandId: string }>;
  readonly searchParams: Promise<{
    readonly sent?: string | string[];
    readonly approved?: string | string[];
  }>;
}): Promise<ReactNode> {
  const { tenantId, brandId } = await params;
  const { sent, approved } = await searchParams;
  const here = portalBrandPath(tenantId, brandId, '/approvals');
  const access = portalAccess(await membershipOf(tenantId));
  if (!access.seeApprovals) notFound();
  const api = await requireApi(here);
  const pending = await load(here, () => pendingApprovals(api, tenantId, brandId, access));

  return (
    <div className="reel-titled space-y-3">
      <h2 className="text-center text-3xl font-medium">รออนุมัติ</h2>
      {sent === '1' ? (
        <p role="status" className="text-center text-ok">
          {SENT_BACK}
        </p>
      ) : null}
      {approved === '1' ? (
        <p role="status" className="text-center text-ok">
          {APPROVED_LAST}
        </p>
      ) : null}
      {pendingCount(pending) === 0 ? <EmptyState>ไม่มีงานรออนุมัติ</EmptyState> : null}
      {pending.content.length === 0 ? null : (
        <Reel
          label="คอนเทนต์ที่รออนุมัติ"
          pieces={pending.content.map((item) =>
            reelPiece(item, mediaFolder(tenantId, brandId), {
              href: approvalPath(tenantId, brandId, 'content', item.id),
              action: 'เปิดดู',
            }),
          )}
        />
      )}
      <p className="mx-auto max-w-prose text-center text-sm text-muted">
        {access.approveContent || access.approvePipeline
          ? 'กดเข้าไปดูทีละชิ้น ชอบแล้วกดอนุมัติ หรือบอกจุดที่อยากให้แก้ งานจะยังไม่ถูกนำไปใช้จนกว่าคุณจะอนุมัติ'
          : 'บัญชีของคุณดูได้อย่างเดียว ผู้อนุมัติฝั่งลูกค้าเป็นผู้ตัดสิน'}
      </p>
      <PendingList tenantId={tenantId} brandId={brandId} pending={pending} />
    </div>
  );
}
