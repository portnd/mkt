import type { Metadata } from 'next';
import { BackLink } from '../../../../../../../../ui/back-link';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { moveDealStageAction } from '../../../../../../../actions';
import { load, requireApi } from '../../../../../../../../server/request';
import { Badge, Card, EmptyState } from '../../../../../../../../ui/components';
import { formatMoney } from '../../../../../../../../ui/format';
import { StageForm } from '../../../../../../../../ui/forms/pipeline-forms';
import {
  channelLabel,
  reviewStatusLabel,
  reviewTone,
} from '../../../../../../../../ui/pipeline-labels';
import { DealSummary } from '../../../../../../../../ui/pipeline-view';

export const metadata: Metadata = { title: 'ดีล' };

/** One deal: its details, its stage (moved here, including won and lost), outreach and proposals. */
export default async function DealPage({
  params,
}: {
  readonly params: Promise<{
    readonly tenantId: string;
    readonly brandId: string;
    readonly dealId: string;
  }>;
}): Promise<ReactNode> {
  const { tenantId, brandId, dealId } = await params;
  const base = `/t/${tenantId}/brands/${brandId}/pipeline`;
  const here = `${base}/deals/${dealId}`;
  const api = await requireApi(here);
  const deal = await load(here, () => api.pipeline.getDeal(tenantId, brandId, dealId));
  const [account, proposals, outreach] = await Promise.all([
    load(here, () => api.pipeline.getAccount(tenantId, brandId, deal.accountId)),
    load(here, () => api.pipeline.listProposals(tenantId, brandId, { dealId })),
    load(here, () => api.pipeline.listOutreach(tenantId, brandId, { accountId: deal.accountId })),
  ]);
  const forDeal = outreach.filter((draft) => draft.dealId === dealId);

  return (
    <div className="space-y-6">
      <BackLink href={base} label="ดีลทั้งหมด" />
      <h2 className="text-xl font-semibold text-ink">{deal.title}</h2>
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          <Card title="รายละเอียด">
            <DealSummary deal={deal} accountName={account.name} />
            <p className="mt-3 text-sm">
              <Link href={`${base}/accounts/${account.id}`} className="hover:underline">
                ไปที่หน้าองค์กร
              </Link>
            </p>
          </Card>
          <Card title="ข้อเสนอและใบเสนอราคา">
            {proposals.length === 0 ? (
              <EmptyState>ยังไม่มีข้อเสนอ ให้ AI ร่างผ่านแชตด้วย prompt draft_proposal</EmptyState>
            ) : (
              <ul className="divide-y divide-line">
                {proposals.map((proposal) => (
                  <li key={proposal.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                    <Badge tone={reviewTone(proposal.status)}>
                      {reviewStatusLabel(proposal.status)}
                    </Badge>
                    <Link
                      href={`${base}/proposals/${proposal.id}`}
                      className="font-medium hover:underline"
                    >
                      {proposal.title}
                    </Link>
                    <span className="text-muted">
                      {formatMoney(proposal.totalMinor, proposal.currency)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="ข้อความติดต่อ">
            {forDeal.length === 0 ? (
              <EmptyState>ยังไม่มีข้อความสำหรับดีลนี้</EmptyState>
            ) : (
              <ul className="divide-y divide-line">
                {forDeal.map((draft) => (
                  <li key={draft.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                    <Badge tone={reviewTone(draft.status)}>{reviewStatusLabel(draft.status)}</Badge>
                    <Link
                      href={`${base}/outreach/${draft.id}`}
                      className="font-medium hover:underline"
                    >
                      {channelLabel(draft.channel)}
                      {draft.subject === undefined ? '' : `: ${draft.subject}`}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        <div className="lg:col-span-2">
          <Card title="ย้ายขั้นของดีล">
            <StageForm
              stage={deal.stage}
              action={moveDealStageAction.bind(null, tenantId, brandId, dealId)}
            />
          </Card>
        </div>
      </div>
    </div>
  );
}
