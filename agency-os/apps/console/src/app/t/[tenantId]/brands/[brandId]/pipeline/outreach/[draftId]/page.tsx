import type { Metadata } from 'next';
import { BackLink } from '../../../../../../../../ui/back-link';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  decideReviewAction,
  markSentAction,
  submitForApprovalAction,
} from '../../../../../../../actions';
import { load, requireApi } from '../../../../../../../../server/request';
import { Card } from '../../../../../../../../ui/components';
import { ActionButton } from '../../../../../../../../ui/forms/action-button';
import { DecisionForm } from '../../../../../../../../ui/forms/decision-form';
import { OutreachDetail } from '../../../../../../../../ui/pipeline-view';

export const metadata: Metadata = { title: 'ข้อความติดต่อ' };

/** One outreach draft and the next step in its approval: submit, decide, or record the send. */
export default async function OutreachPage({
  params,
}: {
  readonly params: Promise<{
    readonly tenantId: string;
    readonly brandId: string;
    readonly draftId: string;
  }>;
}): Promise<ReactNode> {
  const { tenantId, brandId, draftId } = await params;
  const base = `/t/${tenantId}/brands/${brandId}/pipeline`;
  const here = `${base}/outreach/${draftId}`;
  const api = await requireApi(here);
  const draft = await load(here, () => api.pipeline.getOutreach(tenantId, brandId, draftId));
  const contacts = await load(here, () =>
    api.pipeline.listContacts(tenantId, brandId, draft.accountId),
  );
  const contact = contacts.find((candidate) => candidate.id === draft.contactId);

  return (
    <div className="space-y-6">
      <BackLink href={`${base}/accounts/${draft.accountId}`} label="กลับไปที่ลูกค้าเป้าหมาย" />
      <OutreachDetail draft={draft} contact={contact} />
      <Card title="ขั้นตอนถัดไป">
        {draft.status === 'draft' ? (
          <ActionButton
            action={submitForApprovalAction.bind(null, 'outreach', tenantId, brandId, draftId)}
            label="ส่งให้อนุมัติ"
            pendingLabel="กำลังส่ง…"
            explanation="ผู้มีสิทธิ์อนุมัติ (pipeline.approve) จะเห็นรายการนี้ในหน้าไปป์ไลน์"
          />
        ) : draft.status === 'pending_approval' ? (
          <DecisionForm
            approvalId={draftId}
            action={decideReviewAction.bind(null, 'outreach', tenantId, brandId, draftId)}
          />
        ) : draft.status === 'approved' ? (
          <ActionButton
            action={markSentAction.bind(null, 'outreach', tenantId, brandId, draftId)}
            label="บันทึกว่าส่งแล้ว"
            pendingLabel="กำลังบันทึก…"
            explanation="ส่งข้อความเองทางช่องทางที่เลือก แล้วกดปุ่มนี้ ระบบไม่ส่งให้"
          />
        ) : (
          <p className="text-sm text-muted">รายการนี้จบแล้ว ถ้าต้องการแก้ ให้ร่างใหม่ผ่านแชต</p>
        )}
      </Card>
      <p className="text-sm">
        <Link href={`${base}/accounts/${draft.accountId}`} className="hover:underline">
          ไปที่หน้าองค์กร
        </Link>
      </p>
    </div>
  );
}
