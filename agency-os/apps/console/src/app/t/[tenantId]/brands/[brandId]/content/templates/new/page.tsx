import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { keepTemplateAction, orderTemplateTrialAction } from '../../../../../../../actions';
import { loadTemplateSources } from '../../../../../../../../server/content/workshop-pages';
import { load, membershipOf, requireApi } from '../../../../../../../../server/request';
import { CHIP_CLASS, EmptyState, Icon, ICON } from '../../../../../../../../ui/components';
import { mediaFolder } from '../../../../../../../../ui/content-media';
import {
  KeepTemplateForm,
  TemplateTrialForm,
} from '../../../../../../../../ui/forms/template-forms';
import {
  keepablePieces,
  parseTemplateWay,
  TemplateWays,
} from '../../../../../../../../ui/template-keep';

export const metadata: Metadata = { title: 'สร้างแม่แบบใหม่' };

/**
 * A new template (ADR 0068): from an approved piece the team names and says when to use, which
 * Claude turns into the template's file; or, when no approved piece tells the story, a trial piece
 * reviewed as any other and kept once approved.
 */
export default async function NewTemplatePage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly tenantId: string; readonly brandId: string }>;
  readonly searchParams: Promise<{ readonly from?: string; readonly piece?: string }>;
}): Promise<ReactNode> {
  const [{ tenantId, brandId }, query] = await Promise.all([params, searchParams]);
  const templates = `/t/${tenantId}/brands/${brandId}/content/templates`;
  const base = `${templates}/new`;
  const [api, { permissions }] = await Promise.all([requireApi(base), membershipOf(tenantId)]);
  if (!permissions.includes('content.write')) notFound();
  const way = parseTemplateWay(query.from);
  const back =
    way === undefined
      ? { href: templates, label: 'แม่แบบทั้งหมด' }
      : { href: base, label: 'เลือกทางอื่น' };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-3xl font-semibold text-ink">สร้างแม่แบบใหม่</h2>
          <p className="mt-1 text-muted">
            แม่แบบคือชิ้นที่อนุมัติแล้ว Claude ใช้ลำดับและจังหวะเดิม เปลี่ยนแค่คำในชิ้นต่อไป
          </p>
        </div>
        <Link href={back.href} className={CHIP_CLASS}>
          <Icon path={ICON.back} className="size-4" />
          {back.label}
        </Link>
      </div>
      {way === undefined ? <TemplateWays base={base} /> : null}
      {way === 'piece' ? (
        <FromPiece tenantId={tenantId} brandId={brandId} chosen={query.piece} api={api} />
      ) : null}
      {way === 'story' ? (
        <section className="max-w-3xl space-y-3">
          <h3 className="text-xl font-semibold text-ink">เล่าเรื่องที่อยากได้</h3>
          <TemplateTrialForm action={orderTemplateTrialAction.bind(null, tenantId, brandId)} />
        </section>
      ) : null}
    </div>
  );
}

async function FromPiece({
  tenantId,
  brandId,
  chosen,
  api,
}: {
  readonly tenantId: string;
  readonly brandId: string;
  readonly chosen: string | undefined;
  readonly api: Awaited<ReturnType<typeof requireApi>>;
}): Promise<ReactNode> {
  const base = `/t/${tenantId}/brands/${brandId}/content/templates/new`;
  const [sources, items, jobs] = await load(`${base}?from=piece`, () =>
    Promise.all([
      loadTemplateSources(api, tenantId, brandId),
      api.listContent(tenantId, brandId),
      api.contentProduction.queue(tenantId, brandId),
    ]),
  );
  if (sources === null) {
    return <EmptyState>workspace นี้ยังไม่ได้เปิดที่เก็บไฟล์ของแบรนด์</EmptyState>;
  }
  const pieces = keepablePieces(items, sources, jobs, mediaFolder(tenantId, brandId));
  if (pieces.length === 0) {
    return (
      <div className="space-y-4">
        <EmptyState>ยังไม่มีชิ้นที่อนุมัติแล้วซึ่งยังไม่ได้เป็นแม่แบบ</EmptyState>
        <Link href={`${base}?from=story`} className={CHIP_CLASS}>
          เล่าเรื่องใหม่ให้ Claude ทำชิ้นทดลอง
          <Icon path={ICON.forward} className="size-4" />
        </Link>
      </div>
    );
  }
  return (
    <KeepTemplateForm
      action={keepTemplateAction.bind(null, tenantId, brandId)}
      pieces={pieces}
      chosen={chosen}
    />
  );
}
