import { globSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Nobody is left on a page with no way out (founder, 20 Dec 2026: "I don't know how to leave this
 * page or where else I can go"). A page that is one item of a list says where it came from with a
 * pill that has words; a page of a workspace outside every brand's tabs does the same.
 */
const WAY_BACK =
  /<BackLink|<PiecePage|backHref=|<QueueNav|<Link\b[^>]*className=\{(?:CHIP_CLASS|GO_CLASS|buttonClass)/;

const pages = globSync('src/app/**/page.tsx');
const ONE_OF_A_LIST = pages.filter((file) =>
  /\/\[(?!tenantId\]|brandId\])[A-Za-z]+\]\//.test(file),
);
/** Pages of a workspace that no brand's tabs surround. */
const OUTSIDE_THE_TABS = pages.filter((file) =>
  /\/(?:t|portal\/t)\/\[tenantId\]\/members\//.test(file),
);

describe('a way back or on', () => {
  it('finds the pages it is meant to check', () => {
    expect(ONE_OF_A_LIST.length).toBeGreaterThanOrEqual(15);
    expect(OUTSIDE_THE_TABS).toHaveLength(2);
  });

  it.each(ONE_OF_A_LIST)('%s names the page it came from', (file) => {
    expect(readFileSync(file, 'utf8')).toMatch(WAY_BACK);
  });

  it('gives the members pages, which have no tabs, a back link through their content', () => {
    for (const file of OUTSIDE_THE_TABS) {
      expect(readFileSync(file, 'utf8')).toContain('back=');
    }
    expect(readFileSync('src/app/_members/members-content.tsx', 'utf8')).toContain('<BackLink');
  });

  it('keeps a way out on every page that stops: errors, missing pages and sign-out', () => {
    for (const file of [
      'src/app/error.tsx',
      'src/app/not-found.tsx',
      'src/app/auth/error/page.tsx',
      'src/app/auth/signed-out/page.tsx',
    ]) {
      expect(readFileSync(file, 'utf8')).toMatch(/href="\/(?:auth\/login)?"|<Link href="\/"/);
    }
  });

  it('shows the client portal’s home in its header as a pill with words', () => {
    const header = readFileSync('src/app/portal/t/[tenantId]/layout.tsx', 'utf8');
    expect(header).toMatch(/<Link href=\{portalBase\(tenantId\)\} className=\{CHIP_CLASS\}>/);
    expect(header).toContain('หน้าหลัก');
  });
});
