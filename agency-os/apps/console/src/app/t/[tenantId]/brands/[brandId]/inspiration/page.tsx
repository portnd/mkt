import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  addInspirationAction,
  createInboxKeyAction,
  requestInspirationReadingAction,
  revokeInboxKeyAction,
  setInspirationStatusAction,
} from '../../../../../actions';
import { load, membershipOf, requireApi } from '../../../../../../server/request';
import { Card, GO_CLASS, Icon, ICON } from '../../../../../../ui/components';
import { ActionButton } from '../../../../../../ui/forms/action-button';
import {
  AddInspirationForm,
  CreateInboxKeyForm,
} from '../../../../../../ui/forms/inspiration-forms';
import {
  InboxKeyList,
  InspirationBoard,
  mayAskToRead,
  readingLine,
} from '../../../../../../ui/inspiration-view';
import { holdUp } from '../../../../../../ui/production';

export const metadata: Metadata = { title: 'แรงบันดาลใจ' };

/**
 * The inspiration board (ADR 0076): links to posts people like, for Claude to learn the brand's
 * taste from. New links queue an order that a connected computer starts Claude on by itself (ADR
 * 0078). Claude never opens Instagram or Facebook, which forbid automated reading: it learns from
 * the words that came with the link. No password is ever needed or asked for.
 */
export default async function InspirationPage({
  params,
}: {
  readonly params: Promise<{ readonly tenantId: string; readonly brandId: string }>;
}): Promise<ReactNode> {
  const { tenantId, brandId } = await params;
  const here = `/t/${tenantId}/brands/${brandId}/inspiration`;
  const api = await requireApi(here);
  const membership = await membershipOf(tenantId);
  // Making keys for bots is the owner's and the client admin's (ADR 0077).
  const keys = membership.permissions.includes('growth.inbox.manage')
    ? await load(here, () => api.growth.listInspirationKeys(tenantId, brandId))
    : null;
  const [links, reading, presence] = await load(here, () =>
    Promise.all([
      api.growth.listInspiration(tenantId, brandId),
      api.growth.inspirationReading(tenantId, brandId),
      // Whether a computer with Claude is on is the team's to know.
      membership.permissions.includes('content.draft.read')
        ? api.contentProduction.presence(tenantId)
        : undefined,
    ]),
  );
  const waiting = links.filter((link) => link.status === 'new').length;
  const line = readingLine(reading, waiting);
  const held =
    reading?.status === 'queued' && presence !== undefined ? holdUp(presence) : undefined;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-3xl font-semibold text-ink">แรงบันดาลใจ</h2>
        <Link href={`/t/${tenantId}/brands/${brandId}/content`} className={GO_CLASS}>
          <Icon path={ICON.back} className="size-4" />
          กลับไปงานที่ทำอยู่
        </Link>
      </div>
      <p className="max-w-3xl text-sm text-muted">
        วางลิงก์โพสต์ที่ชอบ Claude จะเรียนรู้ว่าแบรนด์ชอบแบบไหนแล้วเอาไปใช้ตอนคิดคอนเทนต์ โพสต์ Instagram และ
        Facebook ให้ใส่คำอธิบายมาด้วย เพราะสองที่นี้ไม่อนุญาตให้ระบบอัตโนมัติเปิดอ่าน Claude จะเรียนรู้จากคำอธิบายแทน
        ไม่ต้องให้รหัสผ่านบัญชีใดๆ
      </p>
      <Card title="เพิ่มลิงก์">
        <AddInspirationForm action={addInspirationAction.bind(null, tenantId, brandId)} />
      </Card>
      <Card title="ลิงก์ที่เพิ่มไว้">
        {line === undefined ? null : (
          <div className="mb-4 flex flex-wrap items-center gap-3" role="status">
            <p className="text-sm">{held ?? line}</p>
            {mayAskToRead(reading, waiting) && membership.permissions.includes('growth.write') ? (
              <ActionButton
                action={requestInspirationReadingAction.bind(null, tenantId, brandId)}
                label="ให้ Claude เรียนรู้ตอนนี้"
                pendingLabel="กำลังส่ง…"
              />
            ) : null}
          </div>
        )}
        <InspirationBoard
          links={links}
          actions={(link) =>
            link.status === 'dismissed' ? null : (
              <ActionButton
                action={setInspirationStatusAction.bind(
                  null,
                  tenantId,
                  brandId,
                  link.id,
                  'dismissed',
                )}
                label="ซ่อน"
                pendingLabel="กำลังบันทึก…"
              />
            )
          }
        />
      </Card>
      {keys === null ? null : (
        <Card title="กุญแจสำหรับบอต (ส่งลิงก์เข้าระบบเอง)">
          <div className="space-y-4">
            <p className="max-w-3xl text-sm text-muted">
              ถ้าบอตของคุณ (เช่น Grok Bot) ส่งคำขอออกเว็บได้ ให้มันส่งลิงก์เข้ามาที่นี่เองได้ด้วยกุญแจนี้
              กุญแจทำได้อย่างเดียวคือเพิ่มลิงก์เข้าคลังของแบรนด์นี้ อ่านข้อมูลหรืออนุมัติอะไรไม่ได้ เพิกถอนได้ทุกเมื่อ
              และเห็นตัวกุญแจได้ครั้งเดียวตอนสร้าง
            </p>
            <InboxKeyList
              keys={keys}
              revoke={(key) => (
                <ActionButton
                  action={revokeInboxKeyAction.bind(null, tenantId, brandId, key.id)}
                  label="เพิกถอน"
                  pendingLabel="กำลังเพิกถอน…"
                />
              )}
            />
            <CreateInboxKeyForm action={createInboxKeyAction.bind(null, tenantId, brandId)} />
          </div>
        </Card>
      )}
    </div>
  );
}
