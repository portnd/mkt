import type { Metadata } from 'next';
import { isTeamDecision, TEAM_DECIDED_LAST } from '../../../../../../ui/queue';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  byUrgency,
  countStages,
  inStage,
  parseStage,
  STAGE_LABEL,
  stageOf,
} from '../../../../../../server/content/stages';
import { load, membershipOf, requireApi } from '../../../../../../server/request';
import {
  buttonClass,
  Card,
  CHIP_CLASS,
  EmptyState,
  Icon,
  ICON,
} from '../../../../../../ui/components';
import { PieceGrid } from '../../../../../../ui/content-cards';
import { mediaFolder } from '../../../../../../ui/content-media';
import { PostingProblems } from '../../../../../../ui/content-publishing';
import { ContentSteps } from '../../../../../../ui/content-steps';
import { ContentArchive } from '../../../../../../ui/content-view';
import { ordersToShow, QueueSummary } from '../../../../../../ui/production';
import { reelPiece } from '../../../../../../ui/piece-page';
import { Reel } from '../../../../../../ui/reel';

export const metadata: Metadata = { title: 'คอนเทนต์' };

/** How many posters stand in the row; more than this is a list to look through, not a screening. */
const ON_SCREEN = 12;

/**
 * The work in hand (ADR 0055): pieces as pictures, by the step they are at. Finished files have
 * their own page; AI work arrives here from Claude over MCP and a person looks at each piece.
 */
export default async function ContentPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly tenantId: string; readonly brandId: string }>;
  readonly searchParams: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}): Promise<ReactNode> {
  const { tenantId, brandId } = await params;
  const query = await searchParams;
  const archived = query['status'] === 'archived';
  const stage = parseStage(query['stage']);
  const base = `/t/${tenantId}/brands/${brandId}/content`;
  // The inspiration board lives beside the content, not under it (ADR 0076).
  const inspiration = `/t/${tenantId}/brands/${brandId}/inspiration`;
  const [api, { permissions }] = await Promise.all([requireApi(base), membershipOf(tenantId)]);
  const [items, channels, jobs, presence] = await load(base, () =>
    Promise.all([
      api.listContent(tenantId, brandId, archived ? 'archived' : undefined),
      api.contentPublishing.channels(tenantId, brandId),
      archived ? [] : api.contentProduction.queue(tenantId, brandId),
      archived ? null : api.contentProduction.presence(tenantId),
    ]),
  );
  const itemHref = (id: string) => `${base}/${id}`;
  if (archived || presence === null) {
    return (
      <Card title="คอนเทนต์ในคลัง">
        <ContentArchive items={items} itemHref={itemHref} />
        <Link href={base} className={`${buttonClass('secondary')} mt-4`}>
          กลับไปงานที่ทำอยู่
        </Link>
      </Card>
    );
  }
  const counts = countStages(items);
  const shown = stage === undefined ? byUrgency(items) : inStage(items, stage);
  const folder = mediaFolder(tenantId, brandId);

  const decided = query['decided'];
  return (
    <div className="space-y-4">
      {isTeamDecision(decided) && query['last'] === '1' ? (
        <p role="status" className="rounded-xl bg-ok-soft px-4 py-3 text-ok">
          {TEAM_DECIDED_LAST[decided]}
        </p>
      ) : null}
      <div className="flex items-center justify-between gap-x-6 gap-y-1 max-sm:flex-col-reverse max-sm:items-stretch">
        <h2 className="sr-only">คอนเทนต์</h2>
        <div className="min-w-0">
          <ContentSteps base={base} counts={counts} current={stage ?? 'all'} />
        </div>
        {/* On a phone the button shares the line with the brand's name. */}
        <div className="flex shrink-0 gap-2.5 max-sm:-mt-12 max-sm:self-end">
          <Link href={`${base}/calendar`} className={`${buttonClass('ghost')} max-sm:hidden`}>
            <Icon path={ICON.calendar} className="size-4" />
            ปฏิทิน
          </Link>
          <Link href={`${base}/library`} className={`${buttonClass('ghost')} max-lg:hidden`}>
            <Icon path={ICON.picture} className="size-4" />
            คลังรูปและวิดีโอ
          </Link>
          <Link href={`${base}/templates`} className={`${buttonClass('ghost')} max-lg:hidden`}>
            <Icon path={ICON.template} className="size-4" />
            แม่แบบ
          </Link>
          {permissions.includes('growth.read') ? (
            <Link href={inspiration} className={`${buttonClass('ghost')} max-lg:hidden`}>
              <Icon path={ICON.bookmark} className="size-4" />
              แรงบันดาลใจ
            </Link>
          ) : null}
          {permissions.includes('content.write') ? (
            <Link href={`${base}/new`} className={buttonClass('secondary')}>
              สั่งผลิตชิ้นใหม่
            </Link>
          ) : null}
        </div>
      </div>
      <QueueSummary
        jobs={ordersToShow(jobs, (id) => items.find((item) => item.id === id)?.status)}
        titleOf={(id) => items.find((item) => item.id === id)?.title}
        base={base}
        presence={presence}
      />
      {channels.problems.length === 0 ? null : (
        <Card title="โพสต์ที่ต้องดู">
          <PostingProblems problems={channels.problems} itemHref={itemHref} />
        </Card>
      )}
      {shown.length === 0 ? (
        <EmptyState>
          {stage === undefined ? 'ยังไม่มีงานที่ทำอยู่ เริ่มจากสั่งผลิตชิ้นใหม่' : 'ไม่มีงานในขั้นนี้'}
        </EmptyState>
      ) : (
        <Reel
          key={stage ?? 'all'}
          label="งานที่ทำอยู่"
          pieces={shown.slice(0, ON_SCREEN).map((item) =>
            reelPiece(item, folder, {
              href: itemHref(item.id),
              line: STAGE_LABEL[stageOf(item.status) ?? 'making'],
              action: stageOf(item.status) === 'team' ? 'ตรวจงานนี้' : 'เปิดดู',
            }),
          )}
        />
      )}
      {shown.length <= ON_SCREEN ? null : (
        <section>
          <h3 className="mb-4 text-xl font-semibold">ชิ้นอื่น</h3>
          <PieceGrid
            items={shown.slice(ON_SCREEN)}
            itemHref={itemHref}
            folder={folder}
            label="ชิ้นอื่น"
          />
        </section>
      )}
      <nav aria-label="หน้าอื่นของคอนเทนต์" className="flex flex-wrap justify-center gap-2">
        <Link href={`${base}/calendar`} className={`${CHIP_CLASS} sm:hidden`}>
          <Icon path={ICON.calendar} className="size-4" />
          ปฏิทิน
        </Link>
        <Link href={`${base}/library`} className={`${CHIP_CLASS} lg:hidden`}>
          <Icon path={ICON.picture} className="size-4" />
          คลังรูปและวิดีโอ
        </Link>
        <Link href={`${base}/templates`} className={`${CHIP_CLASS} lg:hidden`}>
          <Icon path={ICON.template} className="size-4" />
          แม่แบบ
        </Link>
        {permissions.includes('growth.read') ? (
          <Link href={inspiration} className={`${CHIP_CLASS} lg:hidden`}>
            <Icon path={ICON.bookmark} className="size-4" />
            แรงบันดาลใจ
          </Link>
        ) : null}
        <Link href={`${base}?status=archived`} className={CHIP_CLASS}>
          ดูงานที่เก็บเข้าคลัง
          <Icon path={ICON.forward} className="size-4" />
        </Link>
        {permissions.includes('content.write') ? (
          <Link href={`${base}/write`} className={CHIP_CLASS}>
            <Icon path={ICON.edit} className="size-4" />
            เขียนโพสต์เอง
          </Link>
        ) : null}
        <Link href={`${base}/channels`} className={CHIP_CLASS}>
          ตั้งค่าโพสต์อัตโนมัติ
          <Icon path={ICON.forward} className="size-4" />
        </Link>
      </nav>
    </div>
  );
}
