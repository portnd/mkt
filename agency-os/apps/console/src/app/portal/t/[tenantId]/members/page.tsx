import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { portalBase } from '../../../../../server/portal/access';
import { MembersContent } from '../../../../_members/members-content';

export const metadata: Metadata = { title: 'ทีมของคุณ' };

/** The client admin runs the client's own team here (client roles only, ADR 0048). */
export default async function PortalMembersPage({
  params,
}: {
  readonly params: Promise<{ readonly tenantId: string }>;
}): Promise<ReactNode> {
  const { tenantId } = await params;
  return (
    <MembersContent
      tenantId={tenantId}
      path={`/portal/t/${tenantId}/members`}
      back={{ href: portalBase(tenantId), label: 'กลับหน้าหลัก' }}
    />
  );
}
