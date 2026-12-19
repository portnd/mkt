import type { ReactNode } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { homeRedirect, tenantHome } from '../server/portal/access';
import { load, requireApi } from '../server/request';
import { Card, EmptyState } from '../ui/components';
import { roleLabel } from '../ui/labels';

export const metadata: Metadata = { title: 'เลือก tenant' };

/**
 * Home: straight to the only tenant, or a choice when the user belongs to several. Each tenant
 * opens in the user's own area there: the Client Portal for a client role, the console otherwise.
 */
export default async function HomePage(): Promise<ReactNode> {
  const api = await requireApi('/');
  const me = await load('/', () => api.me());
  // An operator with one tenant also lands in it; the tenant's menu links to the platform admin.
  const home = homeRedirect(me.memberships);
  if (home !== undefined) redirect(home);

  return (
    <main className="mx-auto mt-16 max-w-xl px-4">
      <h1 className="mb-6 text-2xl font-semibold">เลือก tenant</h1>
      {me.platformOperator ? (
        <div className="mb-4">
          <Card>
            <Link
              href="/admin"
              className="-m-2 flex items-center justify-between rounded-xl p-2 transition-colors hover:bg-ink/10"
            >
              <span className="font-medium">ผู้ดูแลแพลตฟอร์ม</span>
              <span className="text-xs text-muted">สร้าง workspace · งบ · เชิญคน</span>
            </Link>
          </Card>
        </div>
      ) : null}
      <Card>
        {me.memberships.length === 0 ? (
          <EmptyState>บัญชีนี้ยังไม่ได้รับสิทธิ์เข้าถึง tenant ใด กรุณาติดต่อผู้ดูแลระบบ</EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {me.memberships.map((membership) => (
              <li key={membership.tenantId}>
                <Link
                  href={tenantHome(membership)}
                  className="-mx-3 flex items-center justify-between rounded-xl px-3 py-3 transition-colors hover:bg-ink/10"
                >
                  <span className="font-medium">{membership.tenantName}</span>
                  <span className="text-xs text-muted">{roleLabel(membership.role)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </main>
  );
}
