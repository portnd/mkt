import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { reviewPortalItemAction } from '../../../../../../../../portal-actions';
import { portalAccess, portalBrandPath } from '../../../../../../../../../server/portal/access';
import { load, membershipOf, requireApi } from '../../../../../../../../../server/request';
import { Card, CHIP_CLASS, Icon, ICON } from '../../../../../../../../../ui/components';
import { PortalReviewForm } from '../../../../../../../../../ui/forms/portal-review-form';
import { ProposalDetail } from '../../../../../../../../../ui/pipeline-view';

export const metadata: Metadata = { title: 'ตรวจใบเสนอราคา' };

/** One proposal with its prices and totals, for the client to approve before it is sent. */
export default async function PortalProposalReviewPage({
  params,
}: {
  readonly params: Promise<{
    readonly tenantId: string;
    readonly brandId: string;
    readonly proposalId: string;
  }>;
}): Promise<ReactNode> {
  const { tenantId, brandId, proposalId } = await params;
  const list = portalBrandPath(tenantId, brandId, '/approvals');
  const here = `${list}/proposals/${proposalId}`;
  const access = portalAccess(await membershipOf(tenantId));
  if (!access.seePipeline) notFound();
  const api = await requireApi(here);
  const proposal = await load(here, () => api.pipeline.getProposal(tenantId, brandId, proposalId));
  const open = proposal.status === 'pending_approval';

  return (
    <div className="space-y-6">
      <Link href={list} className={CHIP_CLASS}>
        <Icon path={ICON.back} className="size-4" />
        รออนุมัติ
      </Link>
      <h2 className="text-xl font-semibold break-words text-ink">{proposal.title}</h2>
      <ProposalDetail proposal={proposal} />
      <Card title="การตัดสินใจของคุณ">
        {open && access.approvePipeline ? (
          <PortalReviewForm
            action={reviewPortalItemAction.bind(null, 'proposals', tenantId, brandId, proposalId)}
            idPrefix={`proposal-${proposalId}`}
            changesHint="จำเป็นเมื่อขอให้แก้ไข เช่น ราคา ขอบเขตงาน หรือเงื่อนไข ทีมงานจะทำข้อเสนอใหม่แล้วส่งให้อนุมัติอีกครั้ง"
          />
        ) : open ? (
          <p className="text-sm text-muted">รอผู้อนุมัติฝั่งลูกค้าตัดสิน บัญชีของคุณดูได้อย่างเดียว</p>
        ) : (
          <p className="text-sm text-muted">รายการนี้ไม่ได้รออนุมัติแล้ว</p>
        )}
      </Card>
    </div>
  );
}
