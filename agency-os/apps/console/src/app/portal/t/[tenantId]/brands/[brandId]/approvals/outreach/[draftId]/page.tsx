import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { reviewPortalItemAction } from '../../../../../../../../portal-actions';
import { portalAccess, portalBrandPath } from '../../../../../../../../../server/portal/access';
import { load, membershipOf, requireApi } from '../../../../../../../../../server/request';
import { Card, CHIP_CLASS, Icon, ICON } from '../../../../../../../../../ui/components';
import { PortalReviewForm } from '../../../../../../../../../ui/forms/portal-review-form';
import { OutreachDetail } from '../../../../../../../../../ui/pipeline-view';

export const metadata: Metadata = { title: 'ตรวจข้อความติดต่อ' };

/** One outreach draft, as it would be sent and to whom, for the client to approve. */
export default async function PortalOutreachReviewPage({
  params,
}: {
  readonly params: Promise<{
    readonly tenantId: string;
    readonly brandId: string;
    readonly draftId: string;
  }>;
}): Promise<ReactNode> {
  const { tenantId, brandId, draftId } = await params;
  const list = portalBrandPath(tenantId, brandId, '/approvals');
  const here = `${list}/outreach/${draftId}`;
  const access = portalAccess(await membershipOf(tenantId));
  if (!access.seePipeline) notFound();
  const api = await requireApi(here);
  const draft = await load(here, () => api.pipeline.getOutreach(tenantId, brandId, draftId));
  const contacts = await load(here, () =>
    api.pipeline.listContacts(tenantId, brandId, draft.accountId),
  );
  const contact = contacts.find((candidate) => candidate.id === draft.contactId);
  const open = draft.status === 'pending_approval';

  return (
    <div className="space-y-6">
      <Link href={list} className={CHIP_CLASS}>
        <Icon path={ICON.back} className="size-4" />
        รออนุมัติ
      </Link>
      <OutreachDetail draft={draft} contact={contact} />
      <Card title="การตัดสินใจของคุณ">
        {open && access.approvePipeline ? (
          <PortalReviewForm
            action={reviewPortalItemAction.bind(null, 'outreach', tenantId, brandId, draftId)}
            idPrefix={`outreach-${draftId}`}
            changesHint="จำเป็นเมื่อขอให้แก้ไข ทีมงานจะร่างข้อความใหม่ตามความเห็นนี้แล้วส่งให้อนุมัติอีกครั้ง ระบบไม่ส่งข้อความเอง"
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
