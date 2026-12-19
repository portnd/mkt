import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  findWorkshopUsesAction,
  recordWorkshopAddedAction,
  removeWorkshopFilesAction,
} from '../../../../../../actions';
import { loadLibrary } from '../../../../../../../server/content/workshop-pages';
import { load, membershipOf, requireApi } from '../../../../../../../server/request';
import { Card, EmptyState, GO_CLASS, Icon, ICON } from '../../../../../../../ui/components';
import { mediaFolder } from '../../../../../../../ui/content-media';
import { WorkshopAddForm } from '../../../../../../../ui/forms/workshop-forms';
import {
  LibraryTabs,
  parseLibraryTab,
  PictureLibrary,
  RawLibrary,
  SongLibrary,
} from '../../../../../../../ui/workshop-view';

export const metadata: Metadata = { title: 'คลังรูปและวิดีโอ' };

/**
 * The brand's workshop material (ADR 0067): finished pictures, raw stills and clips, and songs.
 * The team adds raw material and takes out what should not be used; Claude finishes the rest.
 */
export default async function WorkshopLibraryPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly tenantId: string; readonly brandId: string }>;
  readonly searchParams: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}): Promise<ReactNode> {
  const { tenantId, brandId } = await params;
  const tab = parseLibraryTab((await searchParams)['tab']);
  const content = `/t/${tenantId}/brands/${brandId}/content`;
  const base = `${content}/library`;
  const [api, { permissions }] = await Promise.all([requireApi(base), membershipOf(tenantId)]);
  const data = await load(base, () => loadLibrary(api, tenantId, brandId));
  const folder = mediaFolder(tenantId, brandId);
  const writer = permissions.includes('content.write');
  const actions = writer
    ? {
        findUses: findWorkshopUsesAction.bind(null, tenantId, brandId),
        remove: removeWorkshopFilesAction.bind(null, tenantId, brandId),
      }
    : undefined;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-3xl font-semibold text-ink">คลังรูปและวิดีโอ</h2>
        <Link href={content} className={GO_CLASS}>
          <Icon path={ICON.back} className="size-4" />
          กลับไปงานที่ทำอยู่
        </Link>
      </div>
      {data === null ? (
        <EmptyState>workspace นี้ยังไม่ได้เปิดที่เก็บไฟล์ของแบรนด์</EmptyState>
      ) : (
        <>
          {writer ? (
            <Card title="เพิ่มรูป วิดีโอ หรือเพลง">
              <WorkshopAddForm
                folder={folder}
                taken={data.paths}
                record={recordWorkshopAddedAction.bind(null, tenantId, brandId)}
              />
            </Card>
          ) : null}
          <LibraryTabs
            base={base}
            current={tab}
            counts={{
              pictures: data.pictures.length,
              raw: data.raw.length,
              music: data.songs.length,
            }}
          />
          {tab === 'pictures' ? (
            <PictureLibrary cards={data.pictures} folder={folder} actions={actions} />
          ) : tab === 'raw' ? (
            <RawLibrary items={data.raw} folder={folder} actions={actions} />
          ) : (
            <SongLibrary items={data.songs} folder={folder} actions={actions} />
          )}
        </>
      )}
    </div>
  );
}
