import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import {
  createReviewRequestAction,
  decideReviewReplyAction,
  decideReviewRequestAction,
  draftReviewReplyAction,
  generateAreaPagesAction,
  importLocalReviewsAction,
  markReviewReplyPostedAction,
  markReviewRequestSentAction,
  recordGeoFactCheckAction,
  recordLocalLocationAction,
  recordLocalRatingAction,
  resolveGeoFactCheckAction,
  resolveReviewEscalationAction,
  submitReviewReplyAction,
  submitReviewRequestAction,
  updateLocalLocationAction,
  updateReviewReplyAction,
  updateReviewRequestAction,
} from '../../../../../actions';
import { localSearchAccess } from '../../../../../../server/local-search/access';
import { load, membershipOf, requireApi } from '../../../../../../server/request';
import { Card } from '../../../../../../ui/components';
import { ActionButton } from '../../../../../../ui/forms/action-button';
import {
  FactCheckForm,
  LocalDecisionForm,
  LocationForm,
  RatingForm,
  ReplyForm,
  RequestEditForm,
  RequestForm,
  ResolveForm,
  ReviewImportForm,
} from '../../../../../../ui/forms/local-search-forms';
import { GbpPerformance } from '../../../../../../ui/gbp-performance';
import { bangkokDate } from '../../../../../../ui/local-search-labels';
import {
  AreaPageList,
  FactCheckList,
  GbpBanner,
  GeoSummary,
  LocationList,
  ReplyList,
  RequestList,
  ReviewList,
} from '../../../../../../ui/local-search-view';

export const metadata: Metadata = { title: 'Local / รีวิว' };

/**
 * Local Search v1 (ADR 0050): the brand's Google Business Profile listings and ratings (recorded
 * by hand until GBP API access), its own reviews imported from CSV and de-identified, owner
 * replies and review requests that a person approves and then posts or sends by hand, service-area
 * page ideas and GEO fact checks. The page offers each action only to roles the API allows.
 */
export default async function LocalSearchPage({
  params,
}: {
  readonly params: Promise<{ readonly tenantId: string; readonly brandId: string }>;
}): Promise<ReactNode> {
  const { tenantId, brandId } = await params;
  const here = `/t/${tenantId}/brands/${brandId}/local`;
  const api = await requireApi(here);
  const local = api.localSearch;
  const [overview, performance, reviews, replies, requests, areaPages, geo, membership] =
    await Promise.all([
      load(here, () => local.overview(tenantId, brandId)),
      load(here, () => local.listPerformance(tenantId, brandId)),
      load(here, () => local.listReviews(tenantId, brandId)),
      load(here, () => local.listReplies(tenantId, brandId)),
      load(here, () => local.listRequests(tenantId, brandId)),
      load(here, () => local.listAreaPages(tenantId, brandId)),
      load(here, () => local.geo(tenantId, brandId)),
      membershipOf(tenantId),
    ]);
  const access = localSearchAccess(membership);
  const today = bangkokDate(new Date());
  const listings = overview.locations.map((location) => ({ id: location.id, name: location.name }));
  const liveReply = new Set(
    replies.filter((reply) => reply.status !== 'rejected').map((reply) => reply.reviewId),
  );
  const ratingOf = new Map(reviews.map((review) => [review.id, review.rating]));

  return (
    <div className="space-y-6">
      <GbpBanner gbp={overview.gbp} />

      <Card title="โปรไฟล์ธุรกิจบน Google">
        <p className="mb-3 text-sm text-muted">
          {`รีวิวที่นำเข้า ${String(overview.reviews.total)} รายการ · 1–3 ดาว ${String(overview.reviews.negative)} · รอทีมดูแล ${String(overview.reviews.openEscalations)} · คำตอบรออนุมัติ ${String(overview.pendingReplies)} · คำขอรีวิวรออนุมัติ ${String(overview.pendingRequests)}`}
        </p>
        <LocationList
          locations={overview.locations}
          {...(access.write && {
            actions: (location) => (
              <details className="text-sm">
                <summary className="flex min-h-11 cursor-pointer items-center text-muted">
                  แก้ไขโปรไฟล์
                </summary>
                <div className="mt-2">
                  <LocationForm
                    action={updateLocalLocationAction.bind(null, tenantId, brandId, location.id)}
                    location={location}
                  />
                </div>
              </details>
            ),
          })}
        />
      </Card>

      <Card title="ประสิทธิภาพโปรไฟล์ Google">
        <GbpPerformance view={performance} locations={listings} />
      </Card>

      {access.write ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="บันทึกโปรไฟล์ใหม่">
            <LocationForm action={recordLocalLocationAction.bind(null, tenantId, brandId)} />
          </Card>
          {listings.length === 0 ? null : (
            <div className="space-y-6">
              <Card title="บันทึกคะแนนรีวิว">
                <RatingForm
                  action={recordLocalRatingAction.bind(null, tenantId, brandId)}
                  listings={listings}
                  today={today}
                />
              </Card>
              <Card title="นำเข้ารีวิวของแบรนด์จาก CSV">
                <ReviewImportForm
                  action={importLocalReviewsAction.bind(null, tenantId, brandId)}
                  listings={listings}
                />
              </Card>
            </div>
          )}
        </div>
      ) : null}

      <Card title="รีวิว">
        <ReviewList
          reviews={reviews}
          {...(access.write && {
            actions: (review) => (
              <div className="space-y-2">
                {review.escalation === 'open' ? (
                  <ResolveForm
                    action={resolveReviewEscalationAction.bind(null, tenantId, brandId, review.id)}
                    id={`resolve-${review.id}`}
                    label="ดูแลอย่างไร (ไม่บังคับ)"
                    submitLabel="บันทึกว่าดูแลแล้ว"
                  />
                ) : null}
                {liveReply.has(review.id) ? null : (
                  <ReplyForm
                    action={draftReviewReplyAction.bind(null, tenantId, brandId, review.id)}
                    id={`reply-new-${review.id}`}
                    negative={review.rating <= 3}
                  />
                )}
              </div>
            ),
          })}
        />
      </Card>

      <Card title="คำตอบรีวิว">
        <ReplyList
          replies={replies}
          actions={(reply) => (
            <div className="space-y-2">
              {access.write && reply.status === 'draft' ? (
                <>
                  <ReplyForm
                    action={updateReviewReplyAction.bind(null, tenantId, brandId, reply.id)}
                    id={`reply-edit-${reply.id}`}
                    defaultBody={reply.body}
                    negative={(ratingOf.get(reply.reviewId) ?? 5) <= 3}
                  />
                  <ActionButton
                    action={submitReviewReplyAction.bind(null, tenantId, brandId, reply.id)}
                    label="ส่งขออนุมัติ"
                    pendingLabel="กำลังส่ง…"
                  />
                </>
              ) : null}
              {access.approve && reply.status === 'pending_approval' ? (
                <LocalDecisionForm
                  action={decideReviewReplyAction.bind(null, tenantId, brandId, reply.id)}
                  id={`reply-decision-${reply.id}`}
                  label="ตัดสินคำตอบรีวิว"
                />
              ) : null}
              {access.write && reply.status === 'approved' ? (
                <ActionButton
                  action={markReviewReplyPostedAction.bind(null, tenantId, brandId, reply.id)}
                  label="บันทึกว่าโพสต์บน Google แล้ว"
                  pendingLabel="กำลังบันทึก…"
                  explanation="โพสต์ข้อความนี้ตามที่อนุมัติในตัวจัดการโปรไฟล์ธุรกิจก่อน แล้วจึงกดบันทึก"
                />
              ) : null}
            </div>
          )}
        />
      </Card>

      <Card title="คำขอรีวิว">
        <p className="mb-3 text-xs text-muted">
          ระบบสร้างร่างเมื่อ session ที่จองจบหรือปิดดีลได้ ตามรูปแบบธุรกิจของแบรนด์ ขอแต่ละคนได้ไม่เกินหนึ่งครั้งใน 180 วัน
          อนุมัติแล้วคนส่งเอง ระบบไม่ส่งข้อความ
        </p>
        <RequestList
          requests={requests}
          actions={(request) => (
            <div className="space-y-2">
              {access.write && request.status === 'draft' ? (
                <>
                  <RequestEditForm
                    action={updateReviewRequestAction.bind(null, tenantId, brandId, request.id)}
                    request={request}
                  />
                  <ActionButton
                    action={submitReviewRequestAction.bind(null, tenantId, brandId, request.id)}
                    label="ส่งขออนุมัติ"
                    pendingLabel="กำลังส่ง…"
                  />
                </>
              ) : null}
              {access.approve && request.status === 'pending_approval' ? (
                <LocalDecisionForm
                  action={decideReviewRequestAction.bind(null, tenantId, brandId, request.id)}
                  id={`request-decision-${request.id}`}
                  label="ตัดสินคำขอรีวิว"
                />
              ) : null}
              {access.write && request.status === 'approved' ? (
                <ActionButton
                  action={markReviewRequestSentAction.bind(null, tenantId, brandId, request.id)}
                  label="บันทึกว่าส่งแล้ว"
                  pendingLabel="กำลังบันทึก…"
                  explanation="ส่งข้อความตามที่อนุมัติทางช่องทางที่เลือกก่อน แล้วจึงกดบันทึก"
                />
              ) : null}
            </div>
          )}
        />
        {access.write ? (
          <div className="mt-4 border-t border-line pt-4">
            <RequestForm
              action={createReviewRequestAction.bind(null, tenantId, brandId)}
              listings={listings}
            />
          </div>
        ) : null}
      </Card>

      <Card title="หน้าบริการตามพื้นที่">
        <p className="mb-3 text-xs text-muted">
          หนึ่งไอเดียต่อพื้นที่ให้บริการใน Brand Profile ที่มี keyword จากงานวิจัยแบรนด์
          ส่งเข้าหน้าคอนเทนต์เป็นไอเดียบทความเว็บไซต์ พื้นที่ที่ไม่มีคนค้นหาจะไม่ได้หน้า (กันหน้าซ้ำที่ Google ลดอันดับ)
        </p>
        <AreaPageList pages={areaPages} />
        {access.write ? (
          <div className="mt-3">
            <ActionButton
              action={generateAreaPagesAction.bind(null, tenantId, brandId)}
              label="สร้างไอเดียหน้าพื้นที่"
              pendingLabel="กำลังสร้าง…"
            />
          </div>
        ) : null}
      </Card>

      <Card title="GEO: คำตอบของ AI เทียบกับ Brand Profile">
        <div className="space-y-4">
          <GeoSummary research={geo.research} />
          <p className="text-sm text-muted">{`รอแก้ที่ต้นทาง ${String(geo.open)} รายการ`}</p>
          <FactCheckList
            checks={geo.factChecks}
            {...(access.write && {
              actions: (check) =>
                check.status === 'open' ? (
                  <ResolveForm
                    action={resolveGeoFactCheckAction.bind(null, tenantId, brandId, check.id)}
                    id={`fact-resolve-${check.id}`}
                    label="แก้อย่างไร (ไม่บังคับ)"
                    submitLabel="บันทึกว่าแก้ที่ต้นทางแล้ว"
                  />
                ) : null,
            })}
          />
          {access.write ? (
            <div className="border-t border-line pt-4">
              <FactCheckForm
                action={recordGeoFactCheckAction.bind(null, tenantId, brandId)}
                observations={geo.research.observations}
                today={today}
              />
            </div>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
