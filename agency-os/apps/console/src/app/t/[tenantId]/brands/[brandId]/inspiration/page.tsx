import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { addInspirationAction, setInspirationStatusAction } from '../../../../../actions';
import { load, requireApi } from '../../../../../../server/request';
import { Card } from '../../../../../../ui/components';
import { ActionButton } from '../../../../../../ui/forms/action-button';
import { AddInspirationForm } from '../../../../../../ui/forms/inspiration-forms';
import { InspirationBoard } from '../../../../../../ui/inspiration-view';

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
  const links = await load(here, () => api.growth.listInspiration(tenantId, brandId));

  return (
    <div className="space-y-6">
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
    </div>
  );
}
