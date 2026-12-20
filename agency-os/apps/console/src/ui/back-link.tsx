import Link from 'next/link';
import type { ReactNode } from 'react';
import { GO_CLASS, ICON, Icon } from './components';

/**
 * The way out of a page that is not a tab of its own: a pill with an arrow and words, always at
 * least 44 px, never bare text (founder, 20 Dec 2026: pages with no way back or on).
 */
export function BackLink({
  href,
  label,
}: {
  readonly href: string;
  readonly label: string;
}): ReactNode {
  return (
    <nav aria-label="กลับ" className="mb-4">
      <Link href={href} className={GO_CLASS}>
        <Icon path={ICON.back} />
        {label}
      </Link>
    </nav>
  );
}
