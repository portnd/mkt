import type { ReactNode } from 'react';
import { BackLink } from '../../../../../../../ui/back-link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { approveProfileAction } from '../../../../../../../app/actions';
import { load, requireApi } from '../../../../../../../server/request';
import { Badge, Card } from '../../../../../../../ui/components';
import { formatDateTime } from '../../../../../../../ui/format';
import { ActionButton } from '../../../../../../../ui/forms/action-button';
import { actorLabel, profileStatusLabel } from '../../../../../../../ui/labels';
import { ProfileView } from '../../../../../../../ui/profile-view';

export const metadata: Metadata = { title: 'โปรไฟล์แบรนด์' };

export default async function ProfileVersionPage({
  params,
}: {
  readonly params: Promise<{
    readonly tenantId: string;
    readonly brandId: string;
    readonly version: string;
  }>;
}): Promise<ReactNode> {
  const { tenantId, brandId, version: rawVersion } = await params;
  const version = Number(rawVersion);
  if (!Number.isSafeInteger(version) || version < 1) notFound();
  const here = `/t/${tenantId}/brands/${brandId}/profiles/${String(version)}`;
  const api = await requireApi(here);
  const profile = await load(here, () => api.getProfile(tenantId, brandId, version));

  return (
    <div className="space-y-6">
      <BackLink href={`/t/${tenantId}/brands/${brandId}/profiles`} label="เวอร์ชันของโปรไฟล์ทั้งหมด" />
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-semibold">เวอร์ชัน {profile.version}</h2>
        <Badge tone={profile.status === 'approved' ? 'success' : 'neutral'}>
          {profileStatusLabel(profile.status)}
        </Badge>
        <span className="text-sm text-muted">
          สร้างโดย {actorLabel(profile.createdBy.type)} · {formatDateTime(profile.createdAt)}
          {profile.approval === undefined
            ? ''
            : ` · อนุมัติเมื่อ ${formatDateTime(profile.approval.at)}`}
        </span>
      </div>
      {profile.status === 'draft' ? (
        <Card>
          <ActionButton
            action={approveProfileAction.bind(null, tenantId, brandId, profile.version)}
            label="อนุมัติเวอร์ชันนี้"
            pendingLabel="กำลังอนุมัติ…"
            explanation="ตรวจข้อมูลด้านล่างให้ถูกต้องก่อน เมื่ออนุมัติแล้ว เอเจนต์ทุกตัวจะใช้เวอร์ชันนี้ และเวอร์ชันที่ใช้อยู่เดิมจะถูกแทนที่"
          />
        </Card>
      ) : null}
      <ProfileView profile={profile.profile} />
    </div>
  );
}
