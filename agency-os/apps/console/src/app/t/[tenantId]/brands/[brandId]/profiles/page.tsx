import type { ReactNode } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, membershipOf, requireApi } from '../../../../../../server/request';
import {
  Badge,
  Card,
  CHIP_CLASS,
  EmptyState,
  GO_CLASS,
  Icon,
  ICON,
} from '../../../../../../ui/components';
import { formatDateTime } from '../../../../../../ui/format';
import { actorLabel, profileStatusLabel } from '../../../../../../ui/labels';
import { profileGate, ProfileWaiting } from '../../../../../../ui/profile-gate';

export const metadata: Metadata = { title: 'โปรไฟล์แบรนด์' };

const STATUS_TONE = { draft: 'warning', approved: 'success', superseded: 'neutral' } as const;

export default async function ProfilesPage({
  params,
}: {
  readonly params: Promise<{ readonly tenantId: string; readonly brandId: string }>;
}): Promise<ReactNode> {
  const { tenantId, brandId } = await params;
  const base = `/t/${tenantId}/brands/${brandId}`;
  const here = `${base}/profiles`;
  const [api, { permissions }] = await Promise.all([requireApi(here), membershipOf(tenantId)]);
  const profiles = await load(here, () => api.listProfiles(tenantId, brandId));
  const gate = profileGate(profiles);
  const mayApprove = permissions.includes('brand.profile.approve');

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        {gate.state === 'draft' ? (
          <ProfileWaiting gate={gate} profiles={here} mayApprove={mayApprove} />
        ) : null}
        <Card title="เวอร์ชันของโปรไฟล์">
          {profiles.length === 0 ? (
            <EmptyState>ยังไม่มีโปรไฟล์ ร่างด้วย Claude จากเอกสารของแบรนด์ได้ (ดูวิธีทางขวา)</EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {profiles.map((profile) => {
                const waiting = profile.status === 'draft' && mayApprove;
                return (
                  <li key={profile.version} className="flex flex-wrap items-center gap-3 py-3">
                    <span className="font-medium">เวอร์ชัน {profile.version}</span>
                    <Badge tone={STATUS_TONE[profile.status]}>
                      {profileStatusLabel(profile.status)}
                    </Badge>
                    <span className="text-xs text-muted">
                      สร้างโดย {actorLabel(profile.createdBy.type)} ·{' '}
                      {formatDateTime(profile.createdAt)}
                    </span>
                    <Link
                      href={`${here}/${String(profile.version)}`}
                      className={`ml-auto ${waiting ? GO_CLASS : CHIP_CLASS}`}
                    >
                      {waiting ? 'ตรวจและอนุมัติ' : 'เปิดดู'}
                      <Icon path={ICON.forward} className="size-4" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
      <Card title="ร่างโปรไฟล์ด้วย Claude">
        <div className="space-y-3 text-sm text-ink">
          <p>
            ใน Claude (เว็บ เดสก์ท็อป หรือ Claude Code) ที่เชื่อม connector Agency OS แล้ว เลือก prompt{' '}
            <code>draft_brand_profile</code> หรือพิมพ์ว่า “ร่างโปรไฟล์แบรนด์นี้จากเอกสาร”
          </p>
          <p>
            Claude จะอ่านเอกสารทั้งหมดแล้วบันทึกเป็นฉบับร่างเวอร์ชันใหม่ในหน้านี้ ร่างต้องมีคนอนุมัติก่อนเอเจนต์จะนำไปใช้
          </p>
        </div>
      </Card>
    </div>
  );
}
