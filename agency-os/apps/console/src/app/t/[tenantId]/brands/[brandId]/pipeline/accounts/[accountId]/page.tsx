import type { Metadata } from 'next';
import { BackLink } from '../../../../../../../../ui/back-link';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  addContactAction,
  createDealAction,
  optOutContactAction,
  reviewAccountAction,
} from '../../../../../../../actions';
import { load, requireApi } from '../../../../../../../../server/request';
import { Card, EmptyState } from '../../../../../../../../ui/components';
import { formatMoney } from '../../../../../../../../ui/format';
import { ActionButton } from '../../../../../../../../ui/forms/action-button';
import {
  AccountReviewForm,
  ContactForm,
  DealForm,
} from '../../../../../../../../ui/forms/pipeline-forms';
import { stageLabel } from '../../../../../../../../ui/pipeline-labels';
import { AccountDetails, ContactList } from '../../../../../../../../ui/pipeline-view';

export const metadata: Metadata = { title: 'องค์กร' };

/** One organisation: its details, contacts (with opt-out) and deals. */
export default async function AccountPage({
  params,
}: {
  readonly params: Promise<{
    readonly tenantId: string;
    readonly brandId: string;
    readonly accountId: string;
  }>;
}): Promise<ReactNode> {
  const { tenantId, brandId, accountId } = await params;
  const base = `/t/${tenantId}/brands/${brandId}/pipeline`;
  const here = `${base}/accounts/${accountId}`;
  const api = await requireApi(here);
  const [account, contacts, deals] = await Promise.all([
    load(here, () => api.pipeline.getAccount(tenantId, brandId, accountId)),
    load(here, () => api.pipeline.listContacts(tenantId, brandId, accountId)),
    load(here, () => api.pipeline.listDeals(tenantId, brandId, { accountId })),
  ]);

  return (
    <div className="space-y-6">
      <BackLink href={`${base}/accounts`} label="รายชื่อลูกค้าเป้าหมาย" />
      <h2 className="text-xl font-semibold text-ink">{account.name}</h2>
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          <Card title="ข้อมูลองค์กร">
            <AccountDetails account={account} />
          </Card>
          <Card title="ผู้ติดต่อ">
            <ContactList
              contacts={contacts}
              optOut={(contact) => (
                <ActionButton
                  action={optOutContactAction.bind(null, tenantId, brandId, accountId, contact.id)}
                  label="ขอเลิกรับการติดต่อ"
                  pendingLabel="กำลังบันทึก…"
                />
              )}
            />
          </Card>
          <Card title="ดีล">
            {deals.length === 0 ? (
              <EmptyState>ยังไม่มีดีลกับองค์กรนี้</EmptyState>
            ) : (
              <ul className="divide-y divide-line">
                {deals.map((deal) => (
                  <li key={deal.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                    <Link href={`${base}/deals/${deal.id}`} className="font-medium hover:underline">
                      {deal.title}
                    </Link>
                    <span className="text-muted">
                      {stageLabel(deal.stage)} · {formatMoney(deal.valueMinor, deal.currency)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        <div className="space-y-6 lg:col-span-2">
          <Card title="สถานะและความเหมาะสม">
            <AccountReviewForm
              account={account}
              action={reviewAccountAction.bind(null, tenantId, brandId, accountId)}
            />
          </Card>
          <Card title="เพิ่มผู้ติดต่อ">
            <ContactForm action={addContactAction.bind(null, tenantId, brandId, accountId)} />
          </Card>
          <Card title="เปิดดีล">
            <DealForm action={createDealAction.bind(null, tenantId, brandId, accountId)} />
          </Card>
        </div>
      </div>
    </div>
  );
}
