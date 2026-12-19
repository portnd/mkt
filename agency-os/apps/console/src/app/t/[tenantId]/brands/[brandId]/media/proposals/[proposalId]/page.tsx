import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  decideBudgetProposalAction,
  markBudgetProposalAppliedAction,
} from '../../../../../../../actions';
import { load, requireApi } from '../../../../../../../../server/request';
import { Badge, Card, CHIP_CLASS, Icon, ICON } from '../../../../../../../../ui/components';
import { formatDate, formatDateTime } from '../../../../../../../../ui/format';
import {
  MarkAppliedForm,
  ProposalDecisionForm,
} from '../../../../../../../../ui/forms/media-forms';
import { actorLabel } from '../../../../../../../../ui/labels';
import { PROPOSAL_TONE, proposalStatusLabel } from '../../../../../../../../ui/media-labels';
import {
  KillSwitchStatus,
  ProjectionTable,
  ProposalChanges,
} from '../../../../../../../../ui/media-view';

export const metadata: Metadata = { title: 'ข้อเสนอปรับงบ' };

/**
 * One budget proposal (ADR 0042): each campaign's change with the performance numbers it cites
 * (stored when drafted), the projection against the caps, the rationale, and the decision. An
 * approved proposal is applied by a person in Ads Manager, then marked applied here.
 */
export default async function BudgetProposalPage({
  params,
}: {
  readonly params: Promise<{
    readonly tenantId: string;
    readonly brandId: string;
    readonly proposalId: string;
  }>;
}): Promise<ReactNode> {
  const { tenantId, brandId, proposalId } = await params;
  const media = `/t/${tenantId}/brands/${brandId}/media`;
  const here = `${media}/proposals/${proposalId}`;
  const api = await requireApi(here);
  const proposal = await load(here, () => api.media.getProposal(tenantId, brandId, proposalId));
  const can = (action: string) => (proposal.allowedActions as readonly string[]).includes(action);

  return (
    <div className="space-y-6">
      <Link href={media} className={CHIP_CLASS}>
        <Icon path={ICON.back} className="size-4" />
        โฆษณา
      </Link>

      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold text-ink">
          {`ข้อเสนอปรับงบ ${String(proposal.changes.length)} แคมเปญ`}
        </h1>
        <Badge tone={PROPOSAL_TONE[proposal.status] ?? 'neutral'}>
          {proposalStatusLabel(proposal.status)}
        </Badge>
      </div>
      <p className="text-sm text-muted">
        {`อ้างอิงข้อมูล ${String(proposal.windowDays)} วัน ${formatDate(proposal.snapshot.current.from)} – ${formatDate(proposal.asOf)} · ร่างโดย${actorLabel(proposal.createdBy.type)} เมื่อ ${formatDateTime(proposal.createdAt)}`}
        {proposal.submission === undefined
          ? ''
          : ` · หมดอายุ ${formatDateTime(proposal.submission.expiresAt)}`}
      </p>

      {proposal.killSwitch.state === 'stopped' ? (
        <Card title="สวิตช์หยุดโฆษณาเปิดอยู่">
          <KillSwitchStatus killSwitch={proposal.killSwitch} />
        </Card>
      ) : null}

      <Card title="การปรับงบและตัวเลขที่อ้างอิง">
        <div className="space-y-4">
          <ProposalChanges changes={proposal.changes} />
          <ProjectionTable projections={proposal.projections} />
        </div>
      </Card>

      <Card title="เหตุผล">
        <p className="whitespace-pre-wrap text-sm text-ink">{proposal.rationale}</p>
      </Card>

      {can('approve') || can('reject') ? (
        <Card title="ตัดสิน">
          <p className="mb-3 text-sm text-muted">
            ระบบตรวจขอบเขตและสวิตช์หยุดโฆษณาอีกครั้งตอนอนุมัติ อนุมัติแล้วยังไม่มีอะไรเปลี่ยนใน Ads Manager
            ต้องเข้าไปปรับงบเองแล้วกลับมาบันทึก
          </p>
          <ProposalDecisionForm
            action={decideBudgetProposalAction.bind(null, tenantId, brandId, proposalId)}
          />
        </Card>
      ) : null}

      {can('mark_applied') ? (
        <Card title="ปรับใน Ads Manager แล้ว">
          <p className="mb-3 text-sm text-muted">
            ปรับงบต่อวันของแต่ละแคมเปญใน Meta Ads Manager ตามตารางด้านบนก่อน แล้วบันทึกว่าปรับอะไรไป
          </p>
          <MarkAppliedForm
            action={markBudgetProposalAppliedAction.bind(null, tenantId, brandId, proposalId)}
          />
        </Card>
      ) : null}

      {proposal.decision === undefined ? null : (
        <p className="text-sm text-ink">
          {`${proposal.decision.outcome === 'approved' ? 'อนุมัติ' : 'ไม่อนุมัติ'}เมื่อ ${formatDateTime(proposal.decision.at)}`}
          {proposal.decision.note === undefined ? '' : `: ${proposal.decision.note}`}
        </p>
      )}
      {proposal.application === undefined ? null : (
        <p className="text-sm text-ok">
          {`ปรับใน Ads Manager แล้วเมื่อ ${formatDateTime(proposal.application.at)}: ${proposal.application.note}`}
        </p>
      )}
    </div>
  );
}
