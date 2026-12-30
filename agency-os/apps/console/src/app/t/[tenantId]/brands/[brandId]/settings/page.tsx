import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  connectHelperAction,
  disconnectHelperAction,
  setBrandToolsAction,
  setReportChannelsAction,
  setBusinessModelAction,
} from '../../../../../actions';
import { brandSettingsAccess } from '../../../../../../server/brand/access';
import { otherPages } from '../../../../../../server/brand/navigation';
import { load, membershipOf, requireApi } from '../../../../../../server/request';
import { BusinessModelSummary } from '../../../../../../ui/business-model-view';
import { Card, CHIP_CLASS, Icon, ICON } from '../../../../../../ui/components';
import { BrandToolsForm } from '../../../../../../ui/forms/brand-tools-form';
import { ReportChannelsForm } from '../../../../../../ui/forms/report-channels-form';
import { BusinessModelForm } from '../../../../../../ui/forms/business-model-form';
import { ConnectHelperForm } from '../../../../../../ui/forms/helper-forms';
import { HelperList } from '../../../../../../ui/production-helpers';

export const metadata: Metadata = { title: 'ตั้งค่าแบรนด์' };

/**
 * Brand settings (ADR 0049): how the brand sells and which claim packs apply. Every engine reads
 * its playbook from these (conversions, guards, engine order and wording). Only people who sign
 * off the profile may change them; everyone else sees them. The computers that start Claude
 * (ADR 0066) are listed here too: the workspace has no settings page of its own.
 */
export default async function BrandSettingsPage({
  params,
}: {
  readonly params: Promise<{ readonly tenantId: string; readonly brandId: string }>;
}): Promise<ReactNode> {
  const { tenantId, brandId } = await params;
  const here = `/t/${tenantId}/brands/${brandId}/settings`;
  const api = await requireApi(here);
  const [brand, membership] = await Promise.all([
    load(here, () => api.getBrand(tenantId, brandId)),
    membershipOf(tenantId),
  ]);
  const access = brandSettingsAccess(membership);
  // Connecting the computer that starts Claude is the Creative Director side's (ADR 0066).
  const helpers = membership.permissions.includes('content.review')
    ? await load(here, () => api.contentProduction.helpers(tenantId))
    : null;
  const others = otherPages(
    `/t/${tenantId}/brands/${brandId}`,
    brand.tools,
    membership.permissions,
  );

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {access.setBusinessModel ? (
        <Card title="เครื่องมือที่แบรนด์นี้ใช้">
          <p className="mb-4 text-sm text-muted">
            เปิดเฉพาะที่ใช้จริง เมนูของทีมและของลูกค้าจะเปลี่ยนตาม ปิดแล้วข้อมูลเดิมยังอยู่ครบ
          </p>
          <BrandToolsForm
            action={setBrandToolsAction.bind(null, tenantId, brandId)}
            tools={brand.tools}
          />
        </Card>
      ) : null}
      {access.setBusinessModel ? (
        <Card title="รายงานเน้นช่องทางไหน">
          <p className="mb-4 text-sm text-muted">
            หน้ารายงานของทีมและของลูกค้าจะแสดงเฉพาะช่องทางที่เลือก ตัวเลขของช่องทางอื่นยังเก็บไว้ครบ
          </p>
          <ReportChannelsForm
            action={setReportChannelsAction.bind(null, tenantId, brandId)}
            channels={brand.reportChannels}
          />
        </Card>
      ) : null}
      {helpers === null ? null : (
        <Card title="เครื่องที่มี Claude">
          <div className="space-y-5">
            <p className="text-sm text-muted">
              เปิดเครื่องนี้ไว้ พอมีงานสั่งเข้ามา Claude จะเริ่มทำทันที ใช้กับทุกแบรนด์ของลูกค้ารายนี้
            </p>
            <HelperList
              helpers={helpers}
              disconnect={(helperId) =>
                disconnectHelperAction.bind(null, tenantId, brandId, helperId)
              }
            />
            <ConnectHelperForm action={connectHelperAction.bind(null, tenantId, brandId)} />
          </div>
        </Card>
      )}
      {others.length === 0 ? null : (
        <Card title="หน้าที่ไม่ได้อยู่ในเมนู">
          <ul className="flex flex-wrap gap-2">
            {others.map((page) => (
              <li key={page.href}>
                <Link href={page.href} className={CHIP_CLASS}>
                  {page.label}
                  <Icon path={ICON.forward} className="size-4" />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card title="รูปแบบธุรกิจและคำกล่าวอ้าง">
        <p className="mb-4 text-sm text-muted">
          ระบบใช้รูปแบบธุรกิจเลือก conversion ที่นับเป็น lead ลำดับการเตรียมระบบ และถ้อยคำชวนให้ติดต่อ
          ส่วนหมวดคำกล่าวอ้างกำหนดว่าต้องตรวจคำอ้างแบบไหน เช่น ผลทางการแพทย์ หรือการคืนทุนที่ต้องเป็นค่าประมาณ
        </p>
        <BusinessModelSummary brand={brand} />
      </Card>
      {access.setBusinessModel ? (
        <Card title="แก้ไขรูปแบบธุรกิจ">
          <BusinessModelForm
            action={setBusinessModelAction.bind(null, tenantId, brandId)}
            brand={brand}
          />
        </Card>
      ) : (
        <Card title="แก้ไขรูปแบบธุรกิจ">
          <p className="text-sm text-muted">
            เฉพาะผู้มีสิทธิ์อนุมัติโปรไฟล์แบรนด์เท่านั้นที่เปลี่ยนรูปแบบธุรกิจและหมวดคำกล่าวอ้างได้
          </p>
        </Card>
      )}
    </div>
  );
}
