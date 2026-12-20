import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { MembersContent } from '../../../_members/members-content';
import { PageFrame } from '../../../../ui/components';

export const metadata: Metadata = { title: 'สมาชิก' };

export default async function MembersPage({
  params,
}: {
  readonly params: Promise<{ readonly tenantId: string }>;
}): Promise<ReactNode> {
  const { tenantId } = await params;
  return (
    <PageFrame>
      <MembersContent
        tenantId={tenantId}
        path={`/t/${tenantId}/members`}
        back={{ href: `/t/${tenantId}`, label: 'กลับหน้าหลัก' }}
      />
    </PageFrame>
  );
}
