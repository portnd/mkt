import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { connectChannelsAction, setAutoPostAction } from '../../../../../../actions';
import { managesPosting } from '../../../../../../../server/content/publishing-access';
import { load, membershipOf, requireApi } from '../../../../../../../server/request';
import { Card, CHIP_CLASS, Icon, ICON } from '../../../../../../../ui/components';
import { ChannelAccounts, PostingProblems } from '../../../../../../../ui/content-publishing';
import { ChannelConnectForm } from '../../../../../../../ui/forms/channel-connect-form';

export const metadata: Metadata = { title: 'โพสต์อัตโนมัติ' };

/** A brand's Facebook Page and Instagram account, and the switch that lets the system post. */
export default async function ContentChannelsPage({
  params,
}: {
  readonly params: Promise<{ readonly tenantId: string; readonly brandId: string }>;
}): Promise<ReactNode> {
  const { tenantId, brandId } = await params;
  const content = `/t/${tenantId}/brands/${brandId}/content`;
  const here = `${content}/channels`;
  const api = await requireApi(here);
  const [{ accounts, problems }, membership] = await Promise.all([
    load(here, () => api.contentPublishing.channels(tenantId, brandId)),
    membershipOf(tenantId),
  ]);
  const manages = managesPosting(membership);

  return (
    <div className="space-y-6">
      <Link href={content} className={CHIP_CLASS}>
        <Icon path={ICON.back} className="size-4" />
        คอนเทนต์
      </Link>
      <Card title="โพสต์อัตโนมัติ">
        <p className="mb-4 max-w-3xl text-sm text-muted">
          เมื่อเปิดแล้ว ระบบจะโพสต์รายการที่คนอนุมัติและตั้งเวลาไว้ให้เอง ปิดได้ทุกเมื่อ
        </p>
        <ChannelAccounts
          accounts={accounts}
          {...(manages && {
            switchAction: (channel, on) =>
              setAutoPostAction.bind(null, tenantId, brandId, channel, on),
          })}
        />
      </Card>
      {problems.length === 0 ? null : (
        <Card title="โพสต์ที่ต้องดู">
          <PostingProblems problems={problems} itemHref={(id) => `${content}/${id}`} />
        </Card>
      )}
      {manages ? (
        <Card title={accounts.length === 0 ? 'เชื่อมเพจ' : 'เชื่อมเพจใหม่'}>
          <ChannelConnectForm action={connectChannelsAction.bind(null, tenantId, brandId)} />
        </Card>
      ) : null}
    </div>
  );
}
