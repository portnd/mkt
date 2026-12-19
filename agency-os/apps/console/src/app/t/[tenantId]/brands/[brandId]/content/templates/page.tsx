import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { switchTemplateAction } from '../../../../../../actions';
import { loadTemplates } from '../../../../../../../server/content/workshop-pages';
import { load, membershipOf, requireApi } from '../../../../../../../server/request';
import { EmptyState, GO_CLASS, Icon, ICON } from '../../../../../../../ui/components';
import { TemplateList } from '../../../../../../../ui/workshop-view';

export const metadata: Metadata = { title: 'แม่แบบ' };

/**
 * The brand's templates (ADR 0067): pieces the founder approved, kept as cut sheets. The team
 * switches one off when it should not be used any more, and back on; nothing is deleted here.
 */
export default async function WorkshopTemplatesPage({
  params,
}: {
  readonly params: Promise<{ readonly tenantId: string; readonly brandId: string }>;
}): Promise<ReactNode> {
  const { tenantId, brandId } = await params;
  const content = `/t/${tenantId}/brands/${brandId}/content`;
  const base = `${content}/templates`;
  const [api, { permissions }] = await Promise.all([requireApi(base), membershipOf(tenantId)]);
  const cards = await load(base, () => loadTemplates(api, tenantId, brandId));
  const switchTo = permissions.includes('content.write')
    ? ({ name, file, on }: { name: string; file: { sha256: string }; on: boolean }) =>
        switchTemplateAction.bind(null, tenantId, brandId, name, file.sha256, !on)
    : undefined;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-3xl font-semibold text-ink">แม่แบบ</h2>
          <p className="mt-1 text-muted">Claude ใช้เฉพาะแม่แบบที่ใช้อยู่ แบบที่ปิดไว้เอากลับมาใช้ได้ทุกเมื่อ</p>
        </div>
        <Link href={content} className={GO_CLASS}>
          <Icon path={ICON.back} className="size-4" />
          กลับไปงานที่ทำอยู่
        </Link>
      </div>
      {cards === null ? (
        <EmptyState>workspace นี้ยังไม่ได้เปิดที่เก็บไฟล์ของแบรนด์</EmptyState>
      ) : (
        <TemplateList cards={cards} switchTo={switchTo} />
      )}
    </div>
  );
}
