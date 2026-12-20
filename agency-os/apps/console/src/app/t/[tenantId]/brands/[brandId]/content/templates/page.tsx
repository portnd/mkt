import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { switchTemplateAction } from '../../../../../../actions';
import { loadTemplates } from '../../../../../../../server/content/workshop-pages';
import { load, membershipOf, requireApi } from '../../../../../../../server/request';
import { CHIP_CLASS, EmptyState, GO_CLASS, Icon, ICON } from '../../../../../../../ui/components';
import { mediaFolder } from '../../../../../../../ui/content-media';
import { PreparingTemplates } from '../../../../../../../ui/template-keep';
import { TemplateList, templateCounts } from '../../../../../../../ui/workshop-view';

export const metadata: Metadata = { title: 'แม่แบบ' };

/**
 * The brand's templates (ADR 0067): pieces the founder approved, kept as cut sheets. Each opens on
 * its own page; the team switches one off when it should not be used any more, and back on, and
 * starts a new one from an approved piece. Nothing is deleted here.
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
  const reader = permissions.includes('content.read');
  const [data, items, jobs, presence] = await load(base, () =>
    Promise.all([
      loadTemplates(api, tenantId, brandId),
      reader ? api.listContent(tenantId, brandId) : [],
      reader ? api.contentProduction.queue(tenantId, brandId) : [],
      reader ? api.contentProduction.presence(tenantId) : null,
    ]),
  );
  const writer = permissions.includes('content.write');
  const titles = new Map(items.map((item) => [item.id, item.title]));
  const switchTo = writer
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
        <div className="flex flex-wrap items-center gap-3">
          <Link href={content} className={CHIP_CLASS}>
            <Icon path={ICON.back} className="size-4" />
            กลับไปงานที่ทำอยู่
          </Link>
          {writer && data !== null ? (
            <Link href={`${base}/new`} className={GO_CLASS}>
              <Icon path={ICON.add} className="size-4" />
              สร้างแม่แบบใหม่
            </Link>
          ) : null}
        </div>
      </div>
      {presence === null ? null : (
        <PreparingTemplates
          jobs={jobs}
          titleOf={(id) => titles.get(id)}
          pieceHref={(id) => `${content}/${id}`}
          presence={presence}
        />
      )}
      {data === null ? (
        <EmptyState>workspace นี้ยังไม่ได้เปิดที่เก็บไฟล์ของแบรนด์</EmptyState>
      ) : (
        <TemplateList
          cards={data.cards}
          folder={mediaFolder(tenantId, brandId)}
          hrefOf={(card) => `${base}/${card.name}`}
          covers={data.covers}
          counts={templateCounts(data.made, items)}
          switchTo={switchTo}
        />
      )}
    </div>
  );
}
