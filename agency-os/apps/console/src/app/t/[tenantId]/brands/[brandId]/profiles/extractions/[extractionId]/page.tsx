import type { ReactNode } from 'react';
import { extractionFailureText } from '../../../../../../../../ui/extraction-text';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, requireApi } from '../../../../../../../../server/request';
import { Badge, buttonClass, Card } from '../../../../../../../../ui/components';
import { formatDateTime } from '../../../../../../../../ui/format';
import { AutoRefresh } from '../../../../../../../../ui/forms/auto-refresh';
import { extractionStatusLabel } from '../../../../../../../../ui/labels';

export const metadata: Metadata = { title: 'AI กำลังร่างโปรไฟล์' };

const STATUS_TONE = { pending: 'info', succeeded: 'success', failed: 'danger' } as const;

export default async function ExtractionPage({
  params,
}: {
  readonly params: Promise<{
    readonly tenantId: string;
    readonly brandId: string;
    readonly extractionId: string;
  }>;
}): Promise<ReactNode> {
  const { tenantId, brandId, extractionId } = await params;
  const profiles = `/t/${tenantId}/brands/${brandId}/profiles`;
  const here = `${profiles}/extractions/${extractionId}`;
  const api = await requireApi(here);
  const extraction = await load(here, () =>
    api.getProfileExtraction(tenantId, brandId, extractionId),
  );

  return (
    <Card title="การร่างโปรไฟล์ด้วย AI">
      {extraction.status === 'pending' ? <AutoRefresh /> : null}
      <div className="space-y-3">
        <p className="flex items-center gap-2">
          สถานะ{' '}
          <Badge tone={STATUS_TONE[extraction.status]}>
            {extractionStatusLabel(extraction.status)}
          </Badge>
        </p>
        {extraction.status === 'pending' ? (
          <p className="text-sm text-muted">
            AI กำลังอ่านเอกสารของแบรนด์ หน้านี้จะอัปเดตเองทุก 5 วินาที ปิดหน้านี้แล้วกลับมาดูภายหลังได้
          </p>
        ) : null}
        {extraction.status === 'failed' ? (
          <p className="text-sm text-bad">{extractionFailureText(extraction.failureReason)}</p>
        ) : null}
        {extraction.completedAt === undefined ? null : (
          <p className="text-sm text-muted">เสร็จเมื่อ {formatDateTime(extraction.completedAt)}</p>
        )}
        <div className="flex gap-2 pt-2">
          {extraction.profileVersion === undefined ? null : (
            <Link
              href={`${profiles}/${String(extraction.profileVersion)}`}
              className={buttonClass()}
            >
              ดูร่างเวอร์ชัน {extraction.profileVersion}
            </Link>
          )}
          <Link href={profiles} className={buttonClass('secondary')}>
            กลับไปที่โปรไฟล์
          </Link>
        </div>
      </div>
    </Card>
  );
}
