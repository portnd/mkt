import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { reviewPortalItemAction } from '../../../../../../../../portal-actions';
import { stageOf } from '../../../../../../../../../server/content/stages';
import { portalAccess, portalBrandPath } from '../../../../../../../../../server/portal/access';
import { approvalPath } from '../../../../../../../../../server/portal/handlers';
import { pendingApprovals } from '../../../../../../../../../server/portal/loaders';
import { load, membershipOf, requireApi } from '../../../../../../../../../server/request';
import { StageTag } from '../../../../../../../../../ui/content-cards';
import { clientAbout } from '../../../../../../../../../ui/content-labels';
import { mediaFolder } from '../../../../../../../../../ui/content-media';
import { ContentPreview, GuardrailFindings } from '../../../../../../../../../ui/content-view';
import { buttonClass, GO_CLASS, ICON, Icon } from '../../../../../../../../../ui/components';
import { formatDateTime, formatPostTime } from '../../../../../../../../../ui/format';
import { PortalReviewForm } from '../../../../../../../../../ui/forms/portal-review-form';
import { TakeAway } from '../../../../../../../../../ui/ready-files';
import { PiecePage } from '../../../../../../../../../ui/piece-page';
import { posted, postShape } from '../../../../../../../../../ui/post-look';
import { APPROVED, nextAfter, queueOf, SENT_BACK } from '../../../../../../../../../ui/queue';
import { WhatChanged } from '../../../../../../../../../ui/what-changed';

export const metadata: Metadata = { title: 'ตรวจคอนเทนต์' };

/**
 * One piece for the client (ADR 0055): its files large and dressed as the post will look in its
 * app, when it goes out, and the decision beside them. While pieces wait, the page says which one
 * of how many this is; once decided, it leads to the next. What the word check found is shown only
 * when it found something.
 */
export default async function PortalContentReviewPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{
    readonly tenantId: string;
    readonly brandId: string;
    readonly itemId: string;
  }>;
  readonly searchParams: Promise<{
    readonly sent?: string | string[];
    readonly approved?: string | string[];
  }>;
}): Promise<ReactNode> {
  const { tenantId, brandId, itemId } = await params;
  const { sent, approved } = await searchParams;
  const list = portalBrandPath(tenantId, brandId, '/approvals');
  const here = `${list}/content/${itemId}`;
  const access = portalAccess(await membershipOf(tenantId));
  if (!access.seeContent) notFound();
  const api = await requireApi(here);
  const [item, files, brand, pending, rounds] = await load(here, () =>
    Promise.all([
      api.getContent(tenantId, brandId, itemId),
      api.contentMedia.itemMedia(tenantId, brandId, itemId),
      api.getBrand(tenantId, brandId),
      pendingApprovals(api, tenantId, brandId, access),
      api.contentRounds(tenantId, brandId, itemId),
    ]),
  );
  // The client's own last word on this piece, when it was "please fix" and the fix is back.
  const asked =
    item.status === 'client_review' && rounds[0]?.outcome === 'changes_requested'
      ? rounds[0]
      : undefined;
  const pieceHref = (id: string) => approvalPath(tenantId, brandId, 'content', id);
  const queue = queueOf(pending.content, itemId, pieceHref);
  const nextUp = queue === undefined ? pending.content[0] : undefined;
  const framed = postShape(item.channel, undefined) !== undefined;
  const open = (item.allowedActions as readonly string[]).includes('approve');
  const ready = stageOf(item.status) === 'ready';
  const folder = mediaFolder(tenantId, brandId);
  const check = item.guardrailCheck;
  const flagged =
    check !== undefined && check.findings.length + check.missingDisclaimers.length > 0;

  return (
    <PiecePage
      title={item.title}
      files={files}
      folder={folder}
      downloadable={ready}
      back={
        ready
          ? { href: portalBrandPath(tenantId, brandId, '/approved'), label: 'อนุมัติแล้ว' }
          : { href: list, label: 'รออนุมัติ' }
      }
      tag={<StageTag status={item.status} forClient />}
      about={clientAbout({ format: item.format, channel: item.channel })}
      {...(queue !== undefined && { queue })}
      {...(framed && {
        post: {
          channel: item.channel,
          brandName: brand.name,
          caption: item.body,
          hashtags: item.hashtags,
        },
      })}
    >
      <div className="space-y-7">
        {sent === '1' ? (
          <p role="status" className="text-ok">
            {SENT_BACK}
          </p>
        ) : null}
        {approved === '1' ? (
          <p role="status" className="text-ok">
            {APPROVED}
          </p>
        ) : null}
        {asked === undefined ? null : (
          <WhatChanged
            asked={asked}
            caption={posted(item.body, item.hashtags)}
            files={files}
            folder={folder}
          />
        )}
        <WhenItGoesOut item={item} />
        {open && access.approveContent ? (
          <section>
            <h3 className="mb-3 text-xl font-semibold max-sm:sr-only">ชิ้นนี้โอเคไหม</h3>
            <PortalReviewForm
              action={reviewPortalItemAction.bind(null, 'content', tenantId, brandId, itemId)}
              idPrefix={`content-${itemId}`}
              approveLabel={files.length > 1 ? 'อนุมัติทั้งชุด' : 'อนุมัติ'}
              example={files.length > 1 ? 'เช่น เปลี่ยนเป็นรูปหน้าร้าน' : 'เช่น เปลี่ยนเพลงให้เบาลง'}
              pin
              caption={item.body}
              next={nextAfter(pending.content, itemId)}
              changesHint="ทีมงานจะแก้แล้วส่งให้ดูอีกครั้ง"
            />
          </section>
        ) : open ? (
          <p className="text-muted">รอผู้อนุมัติฝั่งลูกค้าตัดสิน บัญชีของคุณดูได้อย่างเดียว</p>
        ) : (
          <div className="space-y-4">
            <p className={`rounded-xl px-4 py-3 ${ready ? 'bg-ok-soft text-ok' : 'bg-panel'}`}>
              {ready ? <b>อนุมัติแล้ว</b> : 'รายการนี้ไม่ได้รออนุมัติแล้ว'}
              {item.decision === undefined ? '' : ` ${formatDateTime(item.decision.at)}`}
              {item.decision?.comment === undefined ? null : (
                <span className="block whitespace-pre-line">{item.decision.comment}</span>
              )}
            </p>
            {queue === undefined && access.approveContent ? (
              <NextUp
                href={nextUp === undefined ? undefined : pieceHref(nextUp.id)}
                left={pending.content.length}
                home={portalBrandPath(tenantId, brandId)}
              />
            ) : null}
            {ready ? <TakeAway item={item} hasFiles={files.length > 0} folder={folder} /> : null}
          </div>
        )}
        {framed ? null : (
          <section className="border-t border-line pt-5">
            <h3 className="mb-3 text-xl font-semibold">แคปชัน</h3>
            <ContentPreview item={item} captionOnly />
          </section>
        )}
        {flagged ? (
          <section className="border-t border-line pt-5">
            <h3 className="mb-3 text-xl font-semibold">คำที่ระบบอยากให้ดู</h3>
            <GuardrailFindings item={item} />
          </section>
        ) : null}
      </div>
    </PiecePage>
  );
}

/** When the post goes out, or went out, in words; a link to it once it is live. */
function WhenItGoesOut({
  item,
}: {
  readonly item: {
    readonly plannedAt?: string;
    readonly publishedAt?: string;
    readonly liveUrl?: string;
  };
}): ReactNode {
  const line =
    item.publishedAt !== undefined
      ? `ลงแล้ว${formatPostTime(item.publishedAt)}`
      : item.plannedAt !== undefined
        ? `จะลง${formatPostTime(item.plannedAt)}`
        : 'ยังไม่ได้กำหนดวันลง';
  return (
    <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-lg">
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        className="size-5 shrink-0 fill-none stroke-current stroke-[1.8] text-muted"
      >
        <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
        <path d="M3.5 10h17M8 3v4M16 3v4" />
      </svg>
      <span>{line}</span>
      {item.liveUrl === undefined ? null : (
        <a href={item.liveUrl} target="_blank" rel="noreferrer" className={`${GO_CLASS} text-base`}>
          ดูโพสต์จริง
          <Icon path={ICON.out} className="size-4" />
        </a>
      )}
    </p>
  );
}

/** After a decision: the next piece that waits, or the news that none does. */
function NextUp({
  href,
  left,
  home,
}: {
  readonly href: string | undefined;
  readonly left: number;
  readonly home: string;
}): ReactNode {
  return href === undefined ? (
    <p className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-panel px-4 py-3">
      <span>ดูครบทุกชิ้นแล้ว</span>
      <Link href={home} className={GO_CLASS}>
        กลับหน้าแรก
        <Icon path={ICON.forward} />
      </Link>
    </p>
  ) : (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-panel px-4 py-3">
      <span>ยังมีอีก {left} ชิ้นรอคุณ</span>
      <Link href={href} className={`${buttonClass('primary')} min-h-[52px] px-7`}>
        ดูชิ้นถัดไป
        <Icon path={ICON.forward} />
      </Link>
    </div>
  );
}
