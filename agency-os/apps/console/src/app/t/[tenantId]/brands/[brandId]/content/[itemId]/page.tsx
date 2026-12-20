import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  cancelPieceAction,
  checkContentAction,
  markNotPostedAction,
  moveContentAction,
  orderPieceAction,
  publishContentAction,
  recordContentMetricsAction,
  reviewContentAction,
  reviewContentMediaAction,
  scheduleContentAction,
  setContentMediaAction,
  updateContentAction,
} from '../../../../../../actions';
import { MAX_MEDIA_FILES } from '../../../../../../../server/actions/content-media-handlers';
import { inStage, neighboursOf, stageOf } from '../../../../../../../server/content/stages';
import { isTeamDecision, nextAfter, TEAM_DECIDED } from '../../../../../../../ui/queue';
import { portalBrandPath } from '../../../../../../../server/portal/access';
import { load, membershipOf, requireApi } from '../../../../../../../server/request';
import { buttonClass, CHIP_CLASS, GO_CLASS, Icon, ICON } from '../../../../../../../ui/components';
import { StageTag } from '../../../../../../../ui/content-cards';
import {
  contentActionLabel,
  contentAudienceLabel,
  contentChannelLabel,
  contentFormatLabel,
  contentStatusLabel,
} from '../../../../../../../ui/content-labels';
import { mediaFolder } from '../../../../../../../ui/content-media';
import { ItemPublishingCard } from '../../../../../../../ui/content-publishing';
import {
  ContentBrief,
  ContentPreview,
  GuardrailFindings,
} from '../../../../../../../ui/content-view';
import { formatDateTime } from '../../../../../../../ui/format';
import { ActionButton } from '../../../../../../../ui/forms/action-button';
import { OrderPieceForm } from '../../../../../../../ui/forms/order-piece-form';
import {
  ContentEditorForm,
  ContentMetricsForm,
  ContentPublishForm,
  ContentScheduleForm,
} from '../../../../../../../ui/forms/content-forms';
import { ContentMediaForm } from '../../../../../../../ui/forms/content-media-form';
import { MediaReviewForm } from '../../../../../../../ui/forms/media-review-form';
import { needsListening } from '../../../../../../../server/content/listening';
import { TeamDecisionForm } from '../../../../../../../ui/forms/team-decision-form';
import { MediaReviewSummary } from '../../../../../../../ui/media-review';
import { PiecePage } from '../../../../../../../ui/piece-page';
import { isOpen, WorkStatus, workTitle } from '../../../../../../../ui/production';
import { KeepAsTemplate } from '../../../../../../../ui/template-keep';
import { TakeAway } from '../../../../../../../ui/ready-files';

export const metadata: Metadata = { title: 'คอนเทนต์' };

/** Moves that take no input, besides submitting, with the API's name for each. */
const SIMPLE = [
  ['unschedule', 'unschedule'],
  ['revise', 'revise'],
  ['archive', 'archive'],
] as const;

/** A part of the page people open when they need it; what matters now is above. */
function Fold({
  title,
  open = false,
  children,
}: {
  readonly title: string;
  readonly open?: boolean;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <details open={open} className="border-t border-line">
      <summary className="cursor-pointer py-4 text-lg font-semibold">{title}</summary>
      <div className="pb-6">{children}</div>
    </details>
  );
}

function Block({
  title,
  atThumb = false,
  children,
}: {
  readonly title: string;
  /** Its buttons stand at the foot of a phone's window, so the title would head nothing. */
  readonly atThumb?: boolean;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <section className="border-t border-line py-[18px] first:border-0 first:pt-0">
      <h3 className={`mb-3 text-xl font-semibold ${atThumb ? 'max-sm:sr-only' : ''}`}>{title}</h3>
      {children}
    </section>
  );
}

/**
 * One piece of work (ADR 0037, 0055): its files large on the left; on the right the one thing to
 * do at this step, the caption and what the system checked. Editing, scheduling and results are
 * folded below, open only when the step needs them.
 */
export default async function ContentItemPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{
    readonly tenantId: string;
    readonly brandId: string;
    readonly itemId: string;
  }>;
  readonly searchParams: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}): Promise<ReactNode> {
  const { tenantId, brandId, itemId } = await params;
  const { decided } = await searchParams;
  const content = `/t/${tenantId}/brands/${brandId}/content`;
  const here = `${content}/${itemId}`;
  const [api, { permissions }] = await Promise.all([requireApi(here), membershipOf(tenantId)]);
  const [item, files, mediaReview, publishing, job, presence, all] = await load(here, () =>
    Promise.all([
      api.getContent(tenantId, brandId, itemId),
      api.contentMedia.itemMedia(tenantId, brandId, itemId),
      api.contentMedia.review(tenantId, brandId, itemId),
      api.contentPublishing.item(tenantId, brandId, itemId),
      api.contentProduction.job(tenantId, brandId, itemId),
      api.contentProduction.presence(tenantId),
      api.listContent(tenantId, brandId),
    ]),
  );
  const can = (action: string) => (item.allowedActions as readonly string[]).includes(action);
  const mayWrite = permissions.includes('content.write');
  const mayApprove = permissions.includes('content.approve');
  const mayPass = permissions.includes('content.review');
  const editable = mayWrite && ['idea', 'draft', 'changes_requested'].includes(item.status);
  const library = editable
    ? await load(here, () => api.contentMedia.library(tenantId, brandId))
    : [];
  const folder = mediaFolder(tenantId, brandId);
  const stage = stageOf(item.status);
  const ready = stage === 'ready';
  // The pieces at the same step, in the order the list shows them: previous and next without
  // going back to the list each time (founder, 20 Dec 2026).
  const queue = neighboursOf(all, item, (id) => `${content}/${id}`);
  // Nothing to say about a post that a person published, or about a channel the system never uses.
  const postsByItself =
    (item.channel === 'facebook' || item.channel === 'instagram') &&
    (publishing.publication !== undefined || !['published', 'archived'].includes(item.status));
  const review = mediaReview.status;
  const claudeHasIt = isOpen(job);
  const stuck = job?.status === 'blocked';
  const decide = (
    <TeamDecisionForm
      action={reviewContentAction.bind(null, tenantId, brandId, itemId)}
      canPass={mayPass && can('pass_to_client')}
      canApprove={mayApprove && can('approve')}
      canSendBack={mayApprove && can('request_changes')}
      needsListening={needsListening({ stage, hasSound: mediaReview.hasSound, review })}
      sendBackLabel={stage === 'client' ? 'ดึงกลับมาแก้' : 'ขอให้แก้'}
      next={stage === undefined ? undefined : nextAfter(inStage(all, stage), itemId)}
    />
  );

  return (
    <div className="space-y-10">
      <PiecePage
        title={item.title}
        files={files}
        folder={folder}
        downloadable={ready}
        {...(queue !== undefined && { queue })}
        back={
          ready
            ? { href: `${content}/files`, label: 'ไฟล์พร้อมใช้' }
            : { href: content, label: 'งานที่ทำอยู่' }
        }
        tag={<StageTag status={item.status} />}
        about={[
          contentFormatLabel(item.format),
          contentChannelLabel(item.channel),
          contentAudienceLabel(item.audience),
          ...(item.plannedAt === undefined ? [] : [`วางแผน ${formatDateTime(item.plannedAt)}`]),
        ].join(' · ')}
      >
        <div>
          {isTeamDecision(decided) ? (
            <p role="status" className="mb-5 rounded-xl bg-ok-soft px-4 py-3 text-ok">
              {TEAM_DECIDED[decided]}
            </p>
          ) : null}
          {item.decision?.outcome === 'changes_requested' && stage !== 'ready' ? (
            <p role="alert" className="mb-5 rounded-xl bg-bad-soft px-4 py-3 text-bad">
              <b>{item.decision.side === 'client' ? 'ลูกค้าขอให้แก้' : 'ทีมเราขอให้แก้'}</b>
              <span className="block whitespace-pre-line">{item.decision.comment}</span>
            </p>
          ) : null}

          {editable ? (
            <Block
              title={job !== null && (claudeHasIt || stuck) ? workTitle(job) : 'ให้ Claude ทำต่อ'}
            >
              <div className="space-y-4">
                {job !== null && (claudeHasIt || stuck) ? (
                  <WorkStatus job={job} presence={presence} />
                ) : null}
                {claudeHasIt ? (
                  <ActionButton
                    action={cancelPieceAction.bind(null, tenantId, brandId, itemId)}
                    label="ยกเลิก"
                    pendingLabel="กำลังยกเลิก…"
                    variant="secondary"
                  />
                ) : (
                  <OrderPieceForm
                    action={orderPieceAction.bind(null, tenantId, brandId, itemId)}
                    label={stuck ? 'สั่งอีกครั้ง' : stage === 'fix' ? 'ให้ Claude แก้' : 'ให้ Claude ทำ'}
                    pendingLabel="กำลังส่ง…"
                    hint={
                      stuck
                        ? 'เช่น "ลองหารูปจาก Pixabay ด้วย" หรือ "ใช้มือผิวอื่นได้เลย" Claude จะอ่านข้อความนี้ก่อนเริ่มทำใหม่'
                        : 'เช่น "เน้นราคาโปรโมชัน" หรือ "ใช้รูปจากร้านเป็นหลัก" Claude จะอ่านข้อความนี้ก่อนเริ่มทำ'
                    }
                  />
                )}
              </div>
            </Block>
          ) : null}
          {item.status === 'idea' ? (
            <Block title="บรีฟ">
              {item.hook === undefined ? null : <p className="mb-2 font-semibold">“{item.hook}”</p>}
              <p className="break-words whitespace-pre-line text-ink">
                {item.mediaNotes ?? 'ยังไม่ได้บอกรายละเอียด'}
              </p>
              {can('start_draft') && mayWrite && !claudeHasIt ? (
                <div className="mt-4">
                  <ActionButton
                    action={moveContentAction.bind(null, tenantId, brandId, itemId, 'draft')}
                    label="เริ่มทำเอง"
                    pendingLabel="กำลังบันทึก…"
                    variant="secondary"
                  />
                </div>
              ) : null}
            </Block>
          ) : null}
          {can('submit') && mayWrite && !claudeHasIt ? (
            <Block title={stage === 'fix' ? 'แก้แล้วส่งตรวจใหม่' : 'พร้อมแล้วส่งให้ทีมตรวจ'}>
              <p className="mb-3 text-muted">ส่งแล้วจะแก้ไฟล์ไม่ได้จนกว่าจะตรวจเสร็จ</p>
              <ActionButton
                action={moveContentAction.bind(null, tenantId, brandId, itemId, 'submit')}
                label="ส่งตรวจ"
                pendingLabel="กำลังส่ง…"
              />
            </Block>
          ) : null}
          {stage === 'team' ? (
            <Block title="ชิ้นนี้ผ่านไหม" atThumb>
              {mayPass || mayApprove ? decide : <p className="text-muted">รอผู้มีสิทธิ์ตรวจของทีมเรา</p>}
            </Block>
          ) : null}
          {stage === 'client' ? (
            <Block title="รอลูกค้าอนุมัติ">
              <p className="mb-3 text-muted">
                ลูกค้าเห็นชิ้นนี้แล้ว
                {item.teamPass === undefined ? '' : ` ตั้งแต่ ${formatDateTime(item.teamPass.at)}`}
              </p>
              <Link
                href={portalBrandPath(tenantId, brandId, `/approvals/content/${itemId}`)}
                className={`${GO_CLASS} mb-3`}
              >
                ดูแบบที่ลูกค้าเห็น
                <Icon path={ICON.forward} className="size-4" />
              </Link>
              {mayApprove ? decide : null}
            </Block>
          ) : null}
          {ready ? (
            <div className="mb-5 space-y-4">
              <p className="rounded-xl bg-ok-soft px-4 py-3 text-ok">
                <b>{item.decision?.side === 'client' ? 'ลูกค้าอนุมัติแล้ว' : 'อนุมัติแล้ว'}</b>
                {item.decision === undefined ? '' : ` ${formatDateTime(item.decision.at)}`}
                {item.status === 'approved' ? '' : ` · ${contentStatusLabel(item.status)}`}
                {item.decision?.comment === undefined ? null : (
                  <>
                    <br />
                    {item.decision.comment}
                  </>
                )}
              </p>
              <TakeAway item={item} hasFiles={files.length > 0} folder={folder} />
            </div>
          ) : null}
          {ready && mayWrite && job !== null ? (
            <Block title="แม่แบบ">
              <KeepAsTemplate
                job={job}
                newHref={`${content}/templates/new?from=piece&piece=${itemId}`}
                templatesHref={`${content}/templates`}
                presence={presence}
              />
            </Block>
          ) : null}

          {item.status === 'idea' && item.body === '' ? null : (
            <Block title="แคปชัน">
              <ContentPreview item={item} captionOnly />
            </Block>
          )}
          <Block title="ผลตรวจ">
            <div className="space-y-4">
              <GuardrailFindings item={item} />
              {editable ? (
                <ActionButton
                  action={checkContentAction.bind(null, tenantId, brandId, itemId)}
                  label="ตรวจคำ"
                  pendingLabel="กำลังตรวจ…"
                  variant="secondary"
                />
              ) : null}
              {review === 'not_needed' ? null : <MediaReviewSummary review={mediaReview} />}
            </div>
          </Block>
        </div>
      </PiecePage>

      <div>
        {editable ? (
          <Fold title="ใส่หรือเปลี่ยนรูปและวิดีโอ" open={item.status !== 'idea'}>
            <ContentMediaForm
              files={files}
              library={library}
              folder={folder}
              maxFiles={item.format === 'media_set' ? MAX_MEDIA_FILES.set : MAX_MEDIA_FILES.post}
              action={setContentMediaAction.bind(null, tenantId, brandId, itemId)}
            />
          </Fold>
        ) : null}
        {editable && review !== 'not_needed' ? (
          <Fold title="ตรวจคุณภาพสื่อเอง" open={review === 'missing' || review === 'outdated'}>
            <MediaReviewForm
              hasSound={mediaReview.hasSound}
              action={reviewContentMediaAction.bind(null, tenantId, brandId, itemId)}
            />
          </Fold>
        ) : null}
        {editable ? (
          <Fold title="แก้ข้อความ">
            <ContentEditorForm
              action={updateContentAction.bind(null, tenantId, brandId, itemId)}
              item={item}
              submitLabel="บันทึกการแก้ไข"
            />
          </Fold>
        ) : null}
        {mayWrite && (can('schedule') || can('publish')) ? (
          <Fold title="วันเผยแพร่">
            <div className="grid gap-8 lg:grid-cols-2">
              <section>
                <h4 className="mb-2 font-medium">ตั้งเวลาเผยแพร่</h4>
                <ContentScheduleForm
                  action={scheduleContentAction.bind(null, tenantId, brandId, itemId)}
                  plannedAt={item.plannedAt}
                />
              </section>
              <section>
                <h4 className="mb-2 font-medium">เผยแพร่แล้ว</h4>
                <ContentPublishForm
                  action={publishContentAction.bind(null, tenantId, brandId, itemId)}
                />
              </section>
            </div>
          </Fold>
        ) : null}
        {postsByItself ? (
          <Fold title="โพสต์อัตโนมัติ" open>
            <ItemPublishingCard
              publishing={publishing}
              notPostedAction={markNotPostedAction.bind(null, tenantId, brandId, itemId)}
            />
          </Fold>
        ) : null}
        {item.liveUrl === undefined ? null : (
          <Fold title="ผลลัพธ์" open>
            <p className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
              <span>
                เผยแพร่เมื่อ {formatDateTime(item.publishedAt)}
                {item.metrics === undefined
                  ? ''
                  : ` · บันทึกผลล่าสุด ${formatDateTime(item.metrics.recordedAt)}`}
              </span>
              <a
                href={item.liveUrl}
                rel="noopener noreferrer"
                target="_blank"
                className={CHIP_CLASS}
              >
                ดูโพสต์
                <Icon path={ICON.out} className="size-4" />
              </a>
            </p>
            <ContentMetricsForm
              action={recordContentMetricsAction.bind(null, tenantId, brandId, itemId)}
              metrics={item.metrics}
            />
          </Fold>
        )}
        <Fold title="บรีฟและลิงก์ติดตาม">
          <ContentBrief item={item} />
        </Fold>
      </div>

      {mayWrite ? (
        <div className="flex flex-wrap gap-3 border-t border-line pt-5">
          {SIMPLE.filter(([action]) => can(action)).map(([action, path]) => (
            <ActionButton
              key={action}
              action={moveContentAction.bind(null, tenantId, brandId, itemId, path)}
              label={contentActionLabel(action)}
              pendingLabel="กำลังบันทึก…"
              variant="secondary"
            />
          ))}
          <Link href={`${content}/calendar`} className={buttonClass('ghost')}>
            <Icon path={ICON.calendar} className="size-4" />
            ดูในปฏิทิน
          </Link>
        </div>
      ) : null}
    </div>
  );
}
