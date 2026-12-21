import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  addInspirationAction,
  createInboxKeyAction,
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
import { InboxKeyList, InspirationBoard } from '../../../../../../ui/inspiration-view';

export const metadata: Metadata = { title: 'แรงบันดาลใจ' };

/**
 * The inspiration board (ADR 0076): public links a person pastes (a post saved on Instagram, a
 * reel, an article) for Claude to open, read and learn the brand's taste from. No password is ever
 * needed or asked for: only public pages are read, and a page that needs a sign-in is marked
 * unreadable. Claude does the reading over MCP; what it learned is shown on the link.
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
  const links = await load(here, () => api.growth.listInspiration(tenantId, brandId));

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
        วางลิงก์โพสต์ที่ชอบจาก Instagram, TikTok, Facebook, YouTube หรือเว็บไหนก็ได้ Claude
        จะเปิดอ่านหน้าสาธารณะ แล้วสรุปว่าแบบไหนที่แบรนด์ชอบ เพื่อใช้ตอนคิดคอนเทนต์ ไม่ต้องให้รหัสผ่านบัญชีใดๆ
        หน้าที่ต้องล็อกอินก่อนถึงจะเห็น Claude จะอ่านไม่ได้
      </p>
      <Card title="เพิ่มลิงก์">
        <AddInspirationForm action={addInspirationAction.bind(null, tenantId, brandId)} />
      </Card>
      <Card title="ลิงก์ที่เพิ่มไว้">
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
