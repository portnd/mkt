import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { reviewGapDocumentAction } from '../../../../../../../actions';
import { load, requireApi } from '../../../../../../../../server/request';
import { Card, CHIP_CLASS, Icon, ICON } from '../../../../../../../../ui/components';
import { GapDocumentPreview, SourceQuestions } from '../../../../../../../../ui/feedback-view';
import { formatDateTime } from '../../../../../../../../ui/format';
import { GapDocumentReviewForm } from '../../../../../../../../ui/forms/feedback-forms';
import { actorLabel } from '../../../../../../../../ui/labels';

export const metadata: Metadata = { title: 'ตรวจเอกสารที่ร่าง' };

/**
 * One drafted gap document (ADR 0038): the words, the questions it answers, and the decision.
 * Approving it adds it to Brand Brain and resolves its topic in one step.
 */
export default async function GapDocumentPage({
  params,
}: {
  readonly params: Promise<{
    readonly tenantId: string;
    readonly brandId: string;
    readonly documentId: string;
  }>;
}): Promise<ReactNode> {
  const { tenantId, brandId, documentId } = await params;
  const feedback = `/t/${tenantId}/brands/${brandId}/feedback`;
  const here = `${feedback}/documents/${documentId}`;
  const api = await requireApi(here);
  const document = await load(here, () => api.feedback.getDocument(tenantId, brandId, documentId));
  const canDecide = (document.allowedActions as readonly string[]).includes('approve');

  return (
    <div className="space-y-6">
      <Link href={feedback} className={CHIP_CLASS}>
        <Icon path={ICON.back} className="size-4" />
        ช่องว่างความรู้
      </Link>

      {document.decision?.outcome === 'changes_requested' &&
      document.decision.comment !== undefined ? (
        <p role="alert" className="rounded-md bg-warn-soft px-3 py-2 text-sm text-warn">
          ผู้ตรวจขอให้แก้ไข: {document.decision.comment}
        </p>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card title="เอกสารที่ร่าง">
            <GapDocumentPreview document={document} />
          </Card>
        </div>
        <Card title="คำถามที่เอกสารนี้ตอบ">
          <SourceQuestions questions={document.sources} />
        </Card>
      </div>

      {canDecide ? (
        <Card title="ตรวจและอนุมัติ">
          <p className="mb-3 text-sm text-muted">
            ตรวจว่าข้อมูลตรงกับที่แบรนด์ให้มา ไม่มีราคา คำกล่าวอ้าง หรือคำสัญญาที่แบรนด์ไม่ได้ยืนยัน เมื่ออนุมัติ เอกสารจะเข้า
            Brand Brain ทันทีและแชตจะใช้ตอบลูกค้าต่อจากนี้
            {document.review === undefined
              ? ''
              : ` · ส่งตรวจโดย${actorLabel(document.review.submittedBy.type)} เมื่อ ${formatDateTime(document.review.submittedAt)}`}
          </p>
          <GapDocumentReviewForm
            action={reviewGapDocumentAction.bind(null, tenantId, brandId, documentId)}
          />
        </Card>
      ) : null}

      {document.decision?.outcome === 'approved' ? (
        <p className="text-sm text-ok">
          อนุมัติและเพิ่มเข้า Brand Brain เมื่อ {formatDateTime(document.decision.at)}
          {document.decision.comment === undefined ? '' : `: ${document.decision.comment}`}
        </p>
      ) : null}
    </div>
  );
}
