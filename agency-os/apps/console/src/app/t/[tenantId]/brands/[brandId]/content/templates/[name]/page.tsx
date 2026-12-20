import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { switchTemplateAction } from '../../../../../../../actions';
import { sourcePiece } from '../../../../../../../../server/content/workshop';
import { loadTemplate } from '../../../../../../../../server/content/workshop-pages';
import { load, membershipOf, requireApi } from '../../../../../../../../server/request';
import { EmptyState } from '../../../../../../../../ui/components';
import { mediaFolder } from '../../../../../../../../ui/content-media';
import { RoomLight } from '../../../../../../../../ui/room-light';
import { TemplateDetail, templateLight } from '../../../../../../../../ui/workshop-view';

export const metadata: Metadata = { title: 'แม่แบบ' };

/**
 * One template (ADR 0067): the approved piece it was kept from, what it is for, its story place by
 * place, and the pieces made from it. The team may switch it off or back on from here.
 */
export default async function WorkshopTemplatePage({
  params,
}: {
  readonly params: Promise<{
    readonly tenantId: string;
    readonly brandId: string;
    readonly name: string;
  }>;
}): Promise<ReactNode> {
  const { tenantId, brandId, name } = await params;
  const content = `/t/${tenantId}/brands/${brandId}/content`;
  const list = `${content}/templates`;
  const here = `${list}/${name}`;
  const [api, { permissions }] = await Promise.all([requireApi(here), membershipOf(tenantId)]);
  const [data, items] = await load(here, () =>
    Promise.all([
      loadTemplate(api, tenantId, brandId, name),
      permissions.includes('content.read') ? api.listContent(tenantId, brandId) : [],
    ]),
  );
  if (data.status === 'missing') notFound();
  if (data.status === 'no-workshop') {
    return <EmptyState>workspace นี้ยังไม่ได้เปิดที่เก็บไฟล์ของแบรนด์</EmptyState>;
  }
  const { card, pictures } = data;
  const folder = mediaFolder(tenantId, brandId);
  const source = sourcePiece(card, items);
  const madeFrom = new Set(data.made);
  const made = items.filter((item) => madeFrom.has(item.id) && item.status !== 'archived');
  const opening = card.pages
    .map((page) => (page.pic === undefined ? undefined : pictures.get(page.pic)))
    .find((found) => found !== undefined);
  const switchAction = permissions.includes('content.write')
    ? switchTemplateAction.bind(null, tenantId, brandId, card.name, card.file.sha256, !card.on)
    : undefined;

  return (
    <>
      <RoomLight light={templateLight(source, opening, folder)} />
      <TemplateDetail
        card={card}
        folder={folder}
        pictures={pictures}
        source={source}
        made={made}
        backHref={list}
        orderHref={`${content}/new`}
        pieceHref={(id) => `${content}/${id}`}
        switchAction={switchAction}
      />
    </>
  );
}
