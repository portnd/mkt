import Link from 'next/link';
import type { ReactNode } from 'react';
import { CHIP_CLASS } from '../../../../../../ui/components';

/** The B2B pipeline's sections (ADR 0036): the board, the accounts and the ICP. */
export default async function PipelineLayout({
  children,
  params,
}: {
  readonly children: ReactNode;
  readonly params: Promise<{ readonly tenantId: string; readonly brandId: string }>;
}): Promise<ReactNode> {
  const { tenantId, brandId } = await params;
  const base = `/t/${tenantId}/brands/${brandId}/pipeline`;
  const links = [
    { href: base, label: 'ภาพรวมและดีล' },
    { href: `${base}/accounts`, label: 'องค์กรและผู้ติดต่อ' },
    { href: `${base}/icp`, label: 'ICP และโอกาสปิดการขาย' },
  ];
  return (
    <div className="space-y-6">
      <nav aria-label="ส่วนของไปป์ไลน์" className="flex flex-wrap gap-2">
        {links.map((link) => (
          <Link key={link.href} href={link.href} className={CHIP_CLASS}>
            {link.label}
          </Link>
        ))}
      </nav>
      <p className="text-xs text-muted">
        ระบบไม่ส่งข้อความหรือข้อเสนอเอง: AI ร่างผ่านแชต ผู้มีสิทธิ์อนุมัติ แล้วคนในทีมส่งเองและกดบันทึกว่าส่งแล้ว
      </p>
      {children}
    </div>
  );
}
